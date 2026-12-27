import {spendSlot} from './class-levels';
import {z} from 'zod';
import {GameError} from './errors';
import type {Command,Member,WorldState} from './types';
import {rulingInput} from './validation';
import {floorOf,inFloorBounds} from './floors';
import {environmentalDamage} from './battle';
import {healToken,incapacitated,clearConcentration} from './vitality';
import {movementAllowance} from './movement';
import {conditionKey} from './srd-ru';

export type Ruling=NonNullable<WorldState['rulings']>[number];
export type Decision=z.infer<typeof rulingInput>;
export const verdictLabels={success:'Успех',cost:'Успех с последствием',failure:'Провал'};

export function visibleRulings(state:WorldState,userId:string){
 return state.rulings?.flatMap(record=>{
  const mine=record.ownerId===userId;
  const show=record.decision?.verdict.audience==='all'||mine&&record.decision?.verdict.audience==='owner';
  if(!show&&(!mine||!record.proposal))return [];
  // An audience may learn the outcome, never the target, inventory or saved GM instructions.
  return [{...record,ownerId:mine?userId:null,actor:mine?record.actor:'hidden',
   decision:show&&record.decision?rulingInput.parse({
    title:record.title,actor:'hidden',target:'hidden',verdict:record.decision.verdict,
   }):undefined,closed:!!record.decision}];
 });
}

export function applyRuling(state:WorldState,command:Command,member:Member){
 const scene=state.scenes.find(s=>s.id===state.activeScene)!;
 const records=state.rulings??=[];
 if(command.type==='ruling.propose'){
  const id=z.string().uuid().parse(command.id);
  const actor=scene.tokens.find(t=>t.id===command.actor);
  if(!actor||actor.ownerId!==member.userId||actor.hidden||actor.reserve)throw new GameError('Выберите своего героя',403);
  if(records.some(r=>r.id===id))return;
  if(records.filter(r=>!r.decision&&r.ownerId===member.userId).length>=5)throw new GameError('Дождитесь ответа на предыдущие предложения');
  if(records.length>=100)throw new GameError('Мастеру нужно освободить место в истории решений');
  records.push({id,createdAt:Date.now(),sceneId:scene.id,actor:actor.id,actorName:actor.name,ownerId:member.userId,proposal:true,title:rulingInput.shape.title.parse(command.title)});
  return;
 }
 if(member.role!=='gm')throw new GameError('Доступно только ведущему',403);
 if(command.type==='ruling.endSession'){
  state.rulings=records.filter(r=>r.decision?.scope!=='session');
  return;
 }
 const id=z.string().uuid().parse(command.id),record=records.find(r=>r.id===id);
 if(command.type==='ruling.remove'){
  state.rulings=records.filter(r=>r.id!==id);
  return;
 }
 if(command.type==='ruling.undo'){
  const undo=state.combatUndo;
  if(!record||!undo||undo.sceneId!==scene.id||undo.rulingId!==id)throw new GameError('После решения стол изменился. Проверьте последствия вручную.',409);
  scene.tokens=undo.tokens;
  state.combat=undo.combat;
  if(record.proposal)delete record.decision;
  else state.rulings=records.filter(r=>r.id!==id);
  delete state.combatUndo;
  return;
 }
 if(record?.decision)throw new GameError('Решение уже применено',409);
 if(!record&&records.length>=100)throw new GameError('Освободите место в истории решений');
 const decision=rulingInput.parse(command.decision);
 if(record&&(record.sceneId!==scene.id||record.actor!==decision.actor))throw new GameError('Откройте сцену с этим героем',409);
 const actor=scene.tokens.find(t=>t.id===decision.actor),target=scene.tokens.find(t=>t.id===decision.target);
 if(!actor||!target)throw new GameError('Участник покинул сцену',409);
 if(record&&actor.ownerId!==record.ownerId)throw new GameError('Владелец героя изменился',409);
 state.combatUndo={rulingId:id,sceneId:scene.id,tokens:structuredClone(scene.tokens),combat:structuredClone(state.combat)};
 const {resource,slot,item,health,condition,move,refund}=decision;
 if(resource){
  if(!state.combat.active)throw new GameError('Сейчас нет боя');
  if(resource==='movement'){
   state.combat.movement={...state.combat.movement,[actor.id]:refund?0:movementAllowance(state.combat,actor)};
  }else{
   state.combat[resource]={...state.combat[resource],[actor.id]:!refund};
   if(resource==='actions')state.combat.attacksRemaining={...state.combat.attacksRemaining,[actor.id]:0};
  }
 }
 if(slot){
  const remaining=actor.spellSlots?.[slot]??0;
  if(!refund&&!remaining)throw new GameError('Нет ячейки. Выберите действие без расхода.');
  actor.maxSpellSlots??={...actor.spellSlots};
  const amount=remaining+(refund?1:-1);
  if(amount>(actor.maxSpellSlots[slot]??0))throw new GameError('Все ячейки восстановлены');
  if(!refund)spendSlot(actor,slot);
  else{
   actor.spellSlots={...actor.spellSlots,[slot]:amount};
   if(actor.pact?.level===slot&&actor.pact.spent)actor.pact.spent--;
  }
 }
 if(item){
  const entry=actor.inventory?.find(i=>i.id===item);
  if(!entry)throw new GameError('Предмет уже недоступен',409);
  entry.quantity+=refund?1:-1;
  if(!entry.quantity)actor.inventory=actor.inventory!.filter(i=>i.id!==item);
 }
 if(move){
  if(!inFloorBounds(scene,{...move,floorId:floorOf(target)}))throw new GameError('Укажите точку внутри карты');
  Object.assign(target,move);
 }
 if(health<0)environmentalDamage(state,target,-health,{privateTo:decision.verdict.audience==='all'?undefined:decision.verdict.audience==='owner'?actor.ownerId??'gm':'gm'});
 if(health>0)healToken(target,health,true);
 if(condition){
  const key=conditionKey(condition),same=(name:string)=>conditionKey(name)===key;
  if(decision.conditionMode==='remove'){
   target.conditions=target.conditions.filter(name=>!same(name));
   target.statusEffects=target.statusEffects?.filter(effect=>!same(effect.condition));
   if(key==='grappled')delete state.combat.tactics?.grapples?.[target.id];
   if(key==='stunned')delete target.stunnedBy;
  }else{
   if(!target.conditions.some(same))target.conditions.push(condition);
   if(decision.conditionRounds||key==='frightened'||key==='charmed'){
    const effects=(target.statusEffects??[]).filter(effect=>!(effect.sourceId===actor.id&&same(effect.condition)));
    target.statusEffects=[...effects,{id:crypto.randomUUID(),condition,sourceId:actor.id,rounds:decision.conditionRounds??1,
     concentration:false,manual:!decision.conditionRounds||undefined}];
   }
   if(incapacitated(target))clearConcentration(scene,target);
  }
 }
 if(record)record.decision=decision;
 else records.push({id,createdAt:Date.now(),sceneId:scene.id,actor:actor.id,actorName:actor.name,ownerId:actor.ownerId,title:decision.title,decision});
}
