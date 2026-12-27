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
import type {Scene,Token,WorldState,Command} from './types';
import {alarmSchema,customPowerSchema,recordSchema} from './validation';
import {releaseEncounter} from './session';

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

function advanceAlarm(state:WorldState,scene:Scene,delta:number,record:(entry:string)=>void){
 const alarm=scene.alarm;
 if(state.system.id!=='d20'||!alarm||!delta)return;
 const previous=alarm.value;
 alarm.value=Math.min(alarm.max,Math.max(0,previous+delta));
 if(alarm.value===previous)return;
 record(`${alarm.name} · ${alarm.value} / ${alarm.max}`);
 if(previous<alarm.max&&alarm.value===alarm.max&&alarm.reserve&&scene.tokens.some(t=>t.reserve===alarm.reserve)){
  releaseEncounter(state,scene,{type:'encounter.release',name:alarm.reserve,start:alarm.startCombat});
  record(`${alarm.name} · прибыло подкрепление «${alarm.reserve}»`);
 }
}

export function workshop(s:WorldState,c:Command){
 const scene=s.scenes.find(v=>v.id===s.activeScene)!;
 const tools=s.workshop??={cards:[],minutes:0,watch:'',log:[]};
 const record=(event:string)=>{tools.log=[event.slice(0,500),...tools.log].slice(0,40);};
 const target=scene.tokens.find(t=>t.id===c.target);
 if(c.kind==='alarm.save'||c.kind==='alarm.step'||c.kind==='alarm.remove'){
  if(s.system.id!=='d20')throw new GameError('Тревога доступна в кампании D&D 5e');
  if(c.kind==='alarm.remove'){delete scene.alarm;return;}
  if(c.kind==='alarm.step'){
   if(!scene.alarm)throw new GameError('Задайте шкалу тревоги');
   advanceAlarm(s,scene,z.number().int().min(-12).max(12).parse(c.delta),record);return;
  }
  const alarm=alarmSchema.parse(c.alarm);
  if(alarm.reserve&&alarm.reserve!==scene.alarm?.reserve&&!scene.tokens.some(t=>t.reserve===alarm.reserve))throw new GameError('Выберите отряд из резерва сцены');
  alarm.value=Math.min(alarm.max,scene.alarm?.value??0);
  scene.alarm=alarm;return;
 }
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
  record('Прошло '+minutes+' мин.'+(tools.watch?' · дозор '+tools.watch:''));
  if(c.advanceAlarm===true)advanceAlarm(s,scene,1,record);
  return;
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
  if(['monster','lair'].includes(card.type)&&card.formula)rollDice(card.formula,[],[],()=>1);
  if(card.power){
   if(card.type!=='ability'&&card.type!=='spell')throw new GameError('Боевое действие можно создать из способности или заклинания');
   if(card.power.shape&&!card.power.size)throw new GameError('Укажите размер области');
   if(card.power.kind==='save'&&!card.power.ability)throw new GameError('Укажите характеристику спасброска');
   if(card.power.formula)rollDice(card.power.formula,[],[],()=>1);
   card.power.spellLevel=card.type==='spell'?card.power.spellLevel??0:undefined;
  }
  tools.cards=[card,...tools.cards.filter(v=>v.id!==card.id)];return;
 }
 const card=tools.cards.find(v=>v.id===c.id);
 if(!card)throw new GameError('Запись удалена',409);
 if(c.kind==='remove'){
  tools.cards=tools.cards.filter(v=>v!==card);
  for(const map of s.scenes)if(map.lair){
   map.lair.cards=map.lair.cards.filter(id=>id!==card.id);
   if(!map.lair.cards.length)delete map.lair;
  }
  return;
 }
 if(c.kind==='lair.attach'||c.kind==='lair.detach'){
  if(card.type!=='lair'||s.system.id!=='d20'||s.combat.active)throw new GameError('Настройте действия логова D&D 5e до начала боя');
  if(c.kind==='lair.detach'){
   if(!scene.lair)return;
   scene.lair.cards=scene.lair.cards.filter(id=>id!==card.id);
   if(!scene.lair.cards.length)delete scene.lair;
   return;
  }
  if(!target||target.ownerId||target.reserve)throw new GameError('Выберите хозяина логова под управлением мастера');
  const lair=scene.lair??={actorId:target.id,cards:[]};
  if(lair.actorId!==target.id)throw new GameError('Сначала снимите действия прежнего хозяина логова');
  if(lair.cards.includes(card.id))return;
  if(lair.cards.length>=20)throw new GameError('К одному логову можно привязать до 20 действий');
  lair.cards.push(card.id);
  return;
 }
 if(c.kind==='power.attach'||c.kind==='power.detach'){
  if(!target||target.reserve||s.system.id!=='d20')throw new GameError('Выберите участника D&D 5e на текущей сцене');
  const powers=(target.customPowers??[]).filter(power=>power.id!==card.id);
  if(c.kind==='power.attach'){
   if(!card.power)throw new GameError('Сначала сохраните параметры боевого действия');
   if(powers.length>=30)throw new GameError('У персонажа уже 30 собственных действий');
   powers.push(customPowerSchema.parse({...card.power,id:card.id,name:card.name,description:card.body}));
  }
  target.customPowers=powers;
  return;
 }
 if(card.type==='lair'&&s.combat.active)throw new GameError('Используйте окно логова на инициативе 20');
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
  record(card.name+' · '+target.name+' · '+skill+' ('+(bonus>=0?'+':'')+bonus+') · '+roll.total+' против '+card.dc+' · '+(success?'успех':'провал'));
  if(!success)advanceAlarm(s,scene,card.alarmOnFailure??0,record);
  return;
 }
 if(card.type==='trap'&&card.done)throw new GameError('Ловушка обезврежена');
 if(card.type==='trap')card.done=true;
 const result=card.formula?rollDice(card.formula):undefined;
 if(result&&c.damage===true)environmentalDamage(s,target,Math.max(0,result.total),{privateTo:'gm'});
 record(card.name+' · '+target.name+(result?' · '+result.formula+' = '+result.total+(c.damage?' · урон применён':''):' · эффект ведёт мастер'));
}
