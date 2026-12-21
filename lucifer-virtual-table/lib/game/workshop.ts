import {z} from 'zod';
import {setExhaustion} from './vitality';
import {elapseSpell} from './magic-effects';
import {environmentalDamage} from './battle';
import {GameError} from './errors';
import {secureInt,rollDice} from './dice';
import {attributeModifier} from './tokens';
import {abilityFormula} from './equipment';
import {fitSceneTokens} from './scene-map';
import {floorMap,groundFloor} from './floors';
import type {Token,WorldState,Command} from './types';
import {recordSchema} from './validation';

export const labels={npc:'Переговоры',trap:'Ловушка',lock:'Замок',cache:'Тайник',clue:'Улика',monster:'Монстр',item:'Предмет',ability:'Способность',
 spell:'Заклинание',legendary:'Легендарное действие',lair:'Действие логова',table:'Случайные события'};
export type Card=z.infer<typeof recordSchema>;
const thresholds=[
 [25,50,75,100],[50,100,150,200],[75,150,225,400],[125,250,375,500],[250,500,750,1100],
 [300,600,900,1400],[350,750,1100,1700],[450,900,1400,2100],[550,1100,1600,2400],[600,1200,1900,2800],
 [800,1600,2400,3600],[1000,2000,3000,4500],[1100,2200,3400,5100],[1250,2500,3800,5700],[1400,2800,4300,6400],
 [1600,3200,4800,7200],[2000,3900,5900,8800],[2100,4200,6300,9500],[2400,4900,7300,10900],[2800,5700,8500,12700]
];
export function encounterEstimate(heroes:Token[],foes:Token[]){
 if(!heroes.length||!foes.length)return;
 const limits=[0,1,2,3].map(i=>heroes.reduce((n,h)=>n+thresholds[Math.max(0,Math.min(19,(h.level??1)-1))][i],0));
 const count=foes.length;
 const factor=[.5,1,1.5,2,2.5,3,4,5][(count===1?1:count===2?2:count<=6?3:count<=10?4:count<=14?5:6)+(heroes.length<3?1:heroes.length>=6?-1:0)];
 const reward=foes.reduce((n,t)=>n+(t.reward??0),0),adjusted=reward*factor;
 return {reward,adjusted,limits,unknown:foes.filter(t=>t.reward===undefined).length,
  difficulty:['Ниже лёгкой','Лёгкая','Средняя','Тяжёлая','Смертельная'][limits.filter(n=>n<=adjusted).length]};
}

export function workshop(s:WorldState,c:Command){
 const scene=s.scenes.find(v=>v.id===s.activeScene)!;
 const tools=s.workshop??={cards:[],minutes:0,watch:'',log:[]};
 const record=(event:string)=>{tools.log=[event.slice(0,500),...tools.log].slice(0,40);};
 const target=scene.tokens.find(t=>t.id===c.target);
 if(c.kind==='visibility'){
  scene.privateStats=z.object({hp:z.boolean(),armor:z.boolean(),abilities:z.boolean()}).parse(c.stats);
  scene.darkness=c.darkness===true;scene.night=s.timeOfDay==='night';
  return;
 }
 if(c.kind==='march'){
  if(s.combat.active)throw new GameError('В бою время отсчитывается раундами');
  const effect=c.castId?s.combat.effects?.find(e=>e.id===c.castId):undefined;
  if(c.castId&&(!effect?.castMinutes||effect.clockApplied))throw new GameError('Время накладывания уже учтено или запись не найдена',409);
  const minutes=z.number().int().min(1).max(10080).parse(effect?.castMinutes??c.minutes);
  if(effect)effect.clockApplied=true;
  if(!effect)tools.watch=z.string().trim().max(150).parse(c.watch??'');
  tools.minutes+=minutes;
  for(const t of scene.tokens){
   if(effect?.actorId!==t.id)elapseSpell(scene,t,minutes*10);
   if(t.torch)t.torch=Math.max(0,t.torch-minutes);
   if(t.inspirationDie&&(t.inspirationMinutes=(t.inspirationMinutes??10)-minutes)<=0){delete t.inspirationDie;delete t.inspirationMinutes;}
   if(t.wildShape&&(t.wildShape.hours-=minutes/60)<=0)delete t.wildShape;
   if(t.recoveryWait)t.recoveryWait=Math.max(0,t.recoveryWait-minutes/60);
   if(t.hoursSinceLongRest!==undefined)t.hoursSinceLongRest=Math.min(24,t.hoursSinceLongRest+minutes/60);
   delete t.shortRest;
  }
  record('Прошло '+minutes+' мин.'+(tools.watch?' · дозор '+tools.watch:''));return;
 }
 if(c.kind==='travel'){
  if(!target)throw new GameError('Выберите героя');
  setExhaustion(target,scene,z.number().int().min(0).max(6).parse(c.exhaustion));
  target.darkvision=z.number().min(0).max(1000).parse(c.darkvision);
  if(c.torch){
   const item=target.inventory?.find(i=>i.equipmentId==='torch'||i.name.toLowerCase()==='факел');
   if(!item)throw new GameError('В рюкзаке нет факела');
   if(--item.quantity===0)target.inventory=target.inventory!.filter(i=>i!==item);
   target.torch=60;
  }
  record(target.name+' · истощение '+target.exhaustion+(c.torch?' · зажжён факел':''));return;
 }
 if(c.kind==='save'){
  const card=recordSchema.parse(c.card);
  if(card.type==='table'&&!card.body.trim())throw new GameError('Каждое событие запишите отдельной строкой');
  if(card.type==='monster'&&card.formula)rollDice(card.formula);
  tools.cards=[card,...tools.cards.filter(v=>v.id!==card.id)];return;
 }
 const card=tools.cards.find(v=>v.id===c.id);
 if(!card)throw new GameError('Запись удалена',409);
 if(c.kind==='remove'){tools.cards=tools.cards.filter(v=>v!==card);return;}
 if(c.kind==='reset'){delete card.done;delete card.found;return;}
 if(card.type==='table'){
  const lines=card.body.split(/\r?\n/).map(v=>v.trim()).filter(Boolean);
  if(!lines.length)throw new GameError('В таблице нет событий');
  const index=lines.length===1?1:secureInt(lines.length);
  record(card.name+' · '+index+' · '+lines[index-1]);return;
 }
 if(card.type==='monster'){
  if(s.combat.active)throw new GameError('Сначала подготовьте встречу вне боя');
  const floorId=typeof c.floorId==='string'?c.floorId:groundFloor;
  const foe:Token={id:crypto.randomUUID(),name:card.name,x:510,y:390,notes:card.body,portrait:'enemy',color:'#bf6451',hp:card.hp,maxHp:card.hp,armor:card.armor,
   initiative:card.initiative,attackBonus:card.bonus,damage:card.formula||'1d6',speed:9,attackRange:1.5,hidden:true,ownerId:null,
   faction:'hostile',conditions:[],attributes:{},reward:card.reward,floorId,creatureType:card.creature};
  scene.tokens.push(foe);fitSceneTokens(floorMap(scene,floorId));record('На карте скрыт противник · '+foe.name);return;
 }
 if(!target||target.reserve)throw new GameError('Выберите персонажа в текущей сцене');
 if(card.type==='item'){
  (target.inventory??=[]).push({id:crypto.randomUUID(),name:card.name,kind:'item',quantity:1,description:card.body.slice(0,1000)});
  record(target.name+' получает предмет «'+card.name+'»');return;
 }
 if(['trap','clue','lock','cache','npc'].includes(card.type)&&c.kind!=='trigger'){
  if(card.done)throw new GameError('Уже завершено. Для повторения сбросьте состояние');
  const search=c.kind==='find';
  const skill=search?card.searchSkill??'Внимательность':card.skill;
  const extra=z.number().int().min(-100).max(100).default(0).parse(c.modifier);
  const bonus=attributeModifier(target,skill)+extra;
  const roll=rollDice(abilityFormula(target,skill,'1d20')+(bonus>=0?'+':'')+bonus);
  const success=roll.total>=card.dc;
  if(success&&search)card.found=true;
  if(success&&!search&&card.type!=='npc')card.done=true;
  record(card.name+' · '+target.name+' · '+skill+' ('+(bonus>=0?'+':'')+bonus+') · '+roll.total+' против '+card.dc+' · '+(success?'успех':'провал'));return;
 }
 if(card.type==='trap'&&card.done)throw new GameError('Ловушка обезврежена');
 if(card.type==='trap')card.done=true;
 const result=card.formula?rollDice(card.formula):undefined;
 if(result&&c.damage===true)environmentalDamage(s,target,Math.max(0,result.total),{privateTo:'gm'});
 record(card.name+' · '+target.name+(result?' · '+result.formula+' = '+result.total+(c.damage?' · урон применён':''):' · эффект ведёт мастер'));
}
