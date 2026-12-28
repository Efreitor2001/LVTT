import {z} from 'zod';
import type {Command,Member,Scene,Token,WorldState} from './types';
import {GameError} from './errors';
import {inventoryItemSchema} from './validation';
import {activeCombatToken} from './movement';
import {deathSaves,healToken,incapacitated} from './vitality';
import {rollDice} from './dice';
import {registerArrivalInCombat} from './region';
import {abilityFormula,equipment,equip,slot} from './equipment';
import {russianName} from './srd-ru';
import {potions} from './rest';
import {beginFirstTurn} from './battle';

export function availableHero(token:Token) {
 return token.claimable && !token.ownerId && !token.hidden && !token.reserve && token.faction==='party' && !token.monsterId;
}

export function inventoryAction(state:WorldState,token:Token,member:Member,command:Command) {
 const gm=member.role==='gm';
 if(!gm&&(token.hidden||state.paused))throw new GameError('Предметы сейчас недоступны',403);
 const items=token.inventory??=[];
 if(command.type==='item.give'){
  if(!gm)throw new GameError('Предметы выдаёт ведущий',403);
  const item=inventoryItemSchema.omit({id:true,equipped:true}).parse(command.item);
  if(item.equipmentId){
   const gear=equipment(item.equipmentId);
   if(!gear||item.potion||item.healing)throw new GameError('Выберите предмет из справочника');
   item.name=russianName('equipment',gear.name);
   item.kind=slot(gear)==='item'?'item':'gear';
  }
  if(item.kind!=='consumable'&&(item.potion||item.healing))throw new GameError('Лечение доступно только для расходников');
  if(item.potion){item.name=potions[item.potion].name;delete item.healing;}
  if(items.length>=100)throw new GameError('В рюкзаке уже 100 позиций');
  items.push({...item,id:crypto.randomUUID()});
  return;
 }
 const item=items.find(entry=>entry.id===command.itemId);
 if(!item)throw new GameError('Предмет уже недоступен',409);
 switch(command.type){
  case 'item.remove':
   if(!gm)throw new GameError('Убрать предмет может ведущий',403);
   token.inventory=items.filter(entry=>entry!==item);
   return;
  case 'item.equip':
   if(item.kind!=='gear')throw new GameError('Это не снаряжение');
   if(!gm&&state.combat.active)throw new GameError('Менять экипировку можно вне боя');
   item.equipped=z.boolean().parse(command.equipped);
   if(item.equipped)equip(token,item);
   return;
  case 'item.use':
   if(item.kind!=='consumable'||incapacitated(token))throw new GameError('Использовать предмет сейчас нельзя');
   if((item.healing||item.potion)&&token.hp>=token.maxHp)throw new GameError('Здоровье уже восстановлено');
   if(state.combat.active){
    if(activeCombatToken(state)!==token.id||state.combat.actions?.[token.id])throw new GameError('Для предмета требуется действие в свой ход',403);
    state.combat.actions={...state.combat.actions,[token.id]:true};
    state.combat.attacksRemaining={...state.combat.attacksRemaining,[token.id]:0};
   }
   if(item.healing||item.potion){
    const roll=item.potion?rollDice(potions[item.potion].dice):undefined;
    token.lastRecovery={name:item.name,roll,healed:healToken(token,roll?.total??item.healing??0)};
   }
   if(--item.quantity===0)token.inventory=items.filter(entry=>entry!==item);
 }
}

function alive(state:WorldState,token:Token) {
 return state.system.id!=='d20'||deathSaves(token)?.status!=='dead';
}

export function beginEncounter(state:WorldState,scene:Scene,rollInitiative=false,surprised?:string[]) {
 if(state.combat.active)throw new GameError('Бой уже идёт');
 const participants=scene.tokens.filter(token=>!token.reserve&&alive(state,token));
 if(!participants.length)throw new GameError('Добавьте участников боя');
 for(const token of participants)delete token.shortRest;
 if(rollInitiative)for(const token of participants)token.initiative=rollDice(state.system.id==='d20'?abilityFormula(token,'Ловкость','1d20'):'1d20').total+(token.attributes['Ловкость']??0);
 state.combat={
  active:true,round:1,turn:0,encounterId:crypto.randomUUID(),
  order:participants.sort((a,b)=>b.initiative-a.initiative).map(t=>t.id),
  movement:{},actions:{},bonus:{},reactions:{},dash:{},attacksRemaining:{},effects:[],
 };
 const surprisedParticipants=state.system.id==='d20'?state.combat.order.filter(id=>surprised?.includes(id)):[];
 if(surprisedParticipants.length)state.combat.tactics={surprised:surprisedParticipants};
 beginFirstTurn(state);
}

export function prepareEncounter(state:WorldState,scene:Scene,command:Command) {
 if(state.combat.active)throw new GameError('Подготовьте встречу вне боя');
 const group=z.string().trim().min(1).max(80).parse(command.name);
 const ids=new Set(z.array(z.string()).min(1).max(200).parse(command.ids));
 const selected=scene.tokens.filter(t=>ids.has(t.id));
 if(selected.length!==ids.size||selected.some(t=>t.ownerId||t.reserve||t.faction==='party'||!alive(state,t)))
  throw new GameError('Выберите свободных противников или нейтральных персонажей');
 for(const token of selected){
  token.reserve=group;
  token.hidden=true;
 }
}

export function releaseEncounter(state:WorldState,scene:Scene,command:Command) {
 const group=z.string().trim().min(1).parse(command.name);
 const reinforcements=scene.tokens.filter(t=>t.reserve===group);
 if(!reinforcements.length)throw new GameError('Группа уже вышла на сцену',409);
 for(const token of reinforcements){
  delete token.reserve;
  token.hidden=false;
 }
 if(!state.combat.active){
  if(command.start===true)beginEncounter(state,scene);
  return;
 }
 registerArrivalInCombat(state,scene,reinforcements);
}

export function rememberAction(original:WorldState,state:WorldState,command:Command) {
 if(command.type.startsWith('ruling.')){
  if(state.combatUndo?.rulingId&&!state.rulings?.some(r=>r.id===state.combatUndo?.rulingId))delete state.combatUndo;
  return;
 }
 if(command.type==='combat.react'||command.type==='combat.shield'||command.type==='combat.resistance'||command.type==='combat.reveal'||command.type==='combat.undo'||command.type==='rules.combat'||command.type.startsWith('check.')||command.type.startsWith('journal.')||command.type==='pause'||command.type==='ambience'||command.type==='time.set')return;
 delete state.combatUndo;
 const action=command.type.startsWith('combat.')||['move','item.use','token.damage','floor.travel','token.fall','token.altitude','encounter.release'].includes(command.type);
 if(action&&(original.combat.active||state.combat.active||['combat.act','combat.feature','combat.effect.remove','combat.zone','magic.end','magic.mark','token.damage','token.fall'].includes(command.type))){
  const scene=original.scenes.find(s=>s.id===original.activeScene)!;
  state.combatUndo={sceneId:scene.id,combat:original.combat,tokens:scene.tokens};
 }
}
