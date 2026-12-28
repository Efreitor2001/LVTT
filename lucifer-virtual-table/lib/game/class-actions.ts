import {levelsOf,rank,spendSlot} from './class-levels';
import {z} from 'zod';
import {feetToScene} from './area';
import {rollDice} from './dice';
import {GameError} from './errors';
import {floorMap,floorOf} from './floors';
import {activeCombatToken,grantDash,mapDistance} from './movement';
import {concentrationSave,savingBonus} from './battle';
import {clearConcentration,damageToken,cannotMove,deathSaves,healToken,incapacitated} from './vitality';
import {segmentClear,visibleOnMap} from './vision';
import type {Command,Member,RollResult,Token,WorldState} from './types';
import {featureVisual} from './combat-visuals';

type Feature={
 id:string;name:string;hint:string;cost?:'actions'|'bonus';combat?:boolean;outOfCombat?:boolean;
 pool?:string;max?:number;short?:boolean;manual?:boolean;
};
const slotCosts=[0,2,3,5,6,7];

export function classActions(token:Token):Feature[]{
 const list=Object.entries(levelsOf(token)).flatMap(([classId,level])=>features({...token,classId,level}));
 if(token.inspirationDie)list.unshift({id:'spend-inspiration',name:'Использовать вдохновение',hint:'Добавьте 1d'+token.inspirationDie+' к своей проверке, атаке или спасброску до объявления результата.'});
 if(token.wildShape)list.unshift({id:'revert',name:'Вернуть свой облик',cost:'bonus',hint:token.wildShape.name+' · '+token.wildShape.hp+'/'+token.wildShape.maxHp+' хитов формы'});
 return list;
}
function features(token:Token):Feature[]{
 const level=Math.min(20,token.level??1);
 switch(token.classId){
 case 'fighter':{
  const wind:Feature={id:'wind',name:'Второе дыхание',hint:'Восстановить 1d10 + '+level+' хитов.',cost:'bonus',short:true,max:1};
  return level<2?[wind]:[wind,{id:'surge',name:'Всплеск действий',hint:'После обычного действия получите ещё одно. Один раз за ход.',combat:true,short:true,max:level>=17?2:1}];
 }
 case 'paladin':
  const hands:Feature={id:'hands',name:'Наложение рук',hint:'Восстановить хиты касанием. Нежить и конструкты невосприимчивы.',max:level*5,cost:'actions'};
  return level<2?[hands]:[hands,{id:'smite',name:'Божественная кара',combat:true,hint:'После попадания в ближнем бою. До 5d8 урона излучением, ещё 1d8 по нежити или исчадию.'}];
 case 'monk':{
  if(level<2)return [];
  const ki={max:level,pool:'ki',short:true,combat:true,cost:'bonus' as const};
  return [{...ki,id:'defense',name:'Терпеливая оборона',hint:'1 ци за Уклонение до начала следующего хода.'},
   {...ki,id:'flurry',name:'Шквал ударов',hint:'После действия Атака выберите «Безоружный удар» ещё дважды.'},
   ...(level>=5?[{...ki,cost:undefined,id:'stun',name:'Ошеломляющий удар',hint:'При попадании в ближнем бою цель совершает спасбросок Телосложения.'}]:[]),
   {...ki,id:'slip',name:'Шаг ветра · отход',hint:'1 ци за Отход до конца хода.',},
   {...ki,id:'step',name:'Шаг ветра',hint:'1 ци за Рывок. Удвоение дистанции прыжка учитывает мастер.'}];
 }
 case 'rogue':
  return [...(level<2?[]:[{id:'slip',name:'Хитрое действие · отход',hint:'Выход из досягаемости не провоцирует атаки до конца хода.',combat:true,cost:'bonus'},{id:'cunning',name:'Хитрое действие',hint:'Рывок за бонусное действие.',cost:'bonus',combat:true}] as Feature[]),{id:'sneak',combat:true,name:'Скрытая атака',hint:'Раз за ход после подходящего попадания. Дополнительно '+Math.ceil(level/2)+'d6.'}];
 case 'wizard':
  return [{id:'recovery',name:'Магическое восстановление',hint:'После короткого отдыха раз в день. Сумма уровней ячеек до '+Math.ceil(level/2)+', каждая до 5-го уровня.',outOfCombat:true}];
 case 'ranger':
  return level<3?[]:[{id:'awareness',name:'Первозданная осведомлённость',hint:'Потратьте ячейку. Мастер сообщает о присутствии существ, без их числа и местоположения.',cost:'actions'}];
 case 'sorcerer':
  return level<2?[]:[{id:'create-slot',pool:'sorcery',name:'Создать ячейку',hint:'Дополнительная ячейка исчезает после долгого отдыха.',max:level,cost:'bonus'},
   {id:'convert-slot',pool:'sorcery',name:'Преобразовать ячейку',hint:'Вернуть единицы чародейства по уровню ячейки в пределах запаса.',max:level,cost:'bonus'}];
 case 'barbarian':
  return [token.rage?{id:'calm',name:'Закончить ярость',cost:'bonus',hint:'Осталось раундов · '+token.rage.rounds}:
   {id:'rage',name:'Ярость',max:level>=20?undefined:level>=17?6:level>=12?5:level>=6?4:level>=3?3:2,cost:'bonus',combat:true,
    hint:'Сопротивление физическому урону, преимущество по Силе, +'+(level>=16?4:level>=9?3:2)+' к урону в ближнем бою Силой. Прекращает концентрацию. Без тяжёлых доспехов.'},
    ...(level>=2?[{id:'reckless',name:'Безрассудная атака',combat:true,hint:'До первой атаки. Преимущество на атаки Силой вблизи на этом ходу. Враги получают преимущество против вас до начала вашего хода.'}]:[])];
 case 'bard':
  return [{id:'inspiration',name:'Вдохновение барда',max:Math.max(1,Math.min(100,Math.trunc(token.attributes['Харизма']??0))),short:level>=5,cost:'bonus',
   hint:'Передайте другому существу, которое вас слышит, 1d'+(level>=15?12:level>=10?10:level>=5?8:6)+' на 10 минут. Кость появится в листе получателя.'}];
 case 'cleric':
  return level<2?[]:[{id:'channel',name:'Божественный канал',max:level>=18?3:level>=6?2:1,short:true,cost:'actions',hint:'Изгнание нежити. Нежить в пределах 9 м совершает спасбросок Мудрости. Бегство ведёт мастер.'}];
 case 'druid':
  return level<2?[]:[{id:'shape',name:'Дикий облик',max:level>=20?undefined:2,short:true,cost:'actions',hint:'Выберите изученное животное. Хиты формы тратятся первыми, превышение получает друид. Остальные параметры подтверждает мастер.'}];
 case 'warlock':
  return level<20?[]:[{id:'eldritch',name:'Мистический мастер',max:1,outOfCombat:true,hint:'После минуты обращения к покровителю вернуть ячейки магии договора.'}];
 default:return [];
 }
}
export function resourceLeft(token:Token,feature:Feature){
 return feature.max===undefined?undefined:Math.max(0,feature.max-(token.expended?.['class:'+(feature.pool??feature.id)]?.spent??0));
}
export function featureSlots(actor:Token,feature:Feature){
 const available=Object.entries(actor.spellSlots??{}).filter(([key,n])=>/^[1-9]$/.test(key)&&n>0).map(([key])=>Number(key));
 if(feature.id==='create-slot')return slotCosts.flatMap((cost,level)=>level&&cost<=(resourceLeft(actor,feature)??0)?[{level,label:level+' ур. · '+cost+' ед.'}]:[]);
 if(feature.id==='convert-slot'||feature.id==='awareness'||feature.id==='smite')return available.map(level=>({level,label:level+' ур. · '+actor.spellSlots![level]+' шт.'}));
}
export function classProblem(state:WorldState,actor:Token,feature:Feature){
 const fight=state.combat;
 if(incapacitated(actor)||actor.reserve)return 'Герой не может действовать';
 if(fight.active&&feature.outOfCombat)return 'Только вне боя';
 if(!fight.active&&feature.combat)return 'Только в бою';
 if(feature.id==='spend-inspiration')return;
 if(fight.active&&activeCombatToken(state)!==actor.id)return 'Дождитесь своего хода';
 if(feature.id==='convert-slot'){
  if(resourceLeft(actor,feature)===feature.max)return 'Запас полон';
 }else if(resourceLeft(actor,feature)===0)return 'Запас исчерпан';
 if(feature.id==='sneak'&&(!actor.lastStrike?.sneak||actor.sneakUsed))return 'Нужно подходящее попадание в этом ходу';
 if(['smite','stun'].includes(feature.id)&&!actor.lastStrike?.melee)return 'Сначала попадите атакой в ближнем бою';
 if(feature.id==='flurry'&&(fight.tactics?.weaponUsed!==actor.id||fight.attacksRemaining?.[actor.id]))return 'Завершите действие Атака';
 if(feature.id==='reckless'&&(actor.reckless||fight.tactics?.weaponUsed===actor.id))return 'Только перед первой атакой';
 if(feature.id==='wind'&&actor.hp>=actor.maxHp)return 'Хиты полные';
 if(feature.id==='surge'){
  if(fight.surged)return 'Уже применено на этом ходу';
  if(!fight.actions?.[actor.id]||fight.attacksRemaining?.[actor.id])return 'Завершите первое действие';
 }
 if(feature.id==='recovery'){
  if(actor.recoveryWait)return 'До восстановления ещё '+actor.recoveryWait+' ч.';
  if(!actor.shortRest)return 'Сначала короткий отдых';
 }
 if(fight.active&&feature.cost&&fight[feature.cost]?.[actor.id])return feature.cost==='bonus'?'Бонусное действие потрачено':'Действие потрачено';
 if(featureSlots(actor,feature)?.length===0)return 'Нет доступных ячеек';
}

export function applyClassAction(state:WorldState,member:Member,command:Command){
 const scene=state.scenes.find(s=>s.id===state.activeScene)!;
 const actor=scene.tokens.find(t=>t.id===command.actorId);
 if(!actor||state.system.id!=='d20'||member.role!=='gm'&&(actor.ownerId!==member.userId||state.paused))throw new GameError('Способность недоступна',403);
 const feature=classActions(actor).find(f=>f.id===command.feature);
 if(!feature)throw new GameError('Способность недоступна этому герою',403);
 const problem=classProblem(state,actor,feature);
 if(problem)throw new GameError(problem,403);
 const fight=state.combat,key='class:'+(feature.pool??feature.id);
 let amount=0,spend=1,target=actor,detail=feature.manual?'Расход отмечен, эффект ведёт мастер':undefined;
 const rolls:RollResult[]=[];
 const slots=featureSlots(actor,feature),slot=slots?.find(s=>s.level===command.slot)?.level;
 if(slots&&!slot)throw new GameError('Выберите доступную ячейку');
 switch(feature.id){
 case 'rage':
  if(actor.inventory?.some(i=>i.equipped&&['ring-mail','chain-mail','splint','plate'].includes(i.equipmentId??'')))throw new GameError('Снимите тяжёлый доспех');
  clearConcentration(scene,actor);actor.rage={rounds:10,active:false};detail='Ярость';break;
 case 'calm':delete actor.rage;detail='Ярость завершена';break;
 case 'reckless':actor.reckless=true;detail='Преимущество в атаке и у атакующих';break;
 case 'flurry':actor.flurry=2;detail='Доступны два безоружных удара';break;
 case 'inspiration':{
  if(!command.target)break;
  const ally=scene.tokens.find(t=>t.id===command.target);
  const map=floorMap(scene,floorOf(actor));
  if(!ally||ally.id===actor.id||ally.reserve||floorOf(ally)!==floorOf(actor)||member.role!=='gm'&&(ally.hidden||!visibleOnMap(map,ally,member.userId))
     ||mapDistance(map,actor,ally,true)>feetToScene(map,60)+.01)throw new GameError('Выберите видимого союзника в пределах 18 м');
  if(ally.inspirationDie)throw new GameError('У цели уже есть кость вдохновения');
  const level=rank(actor,'bard');
  ally.inspirationMinutes=10;
  ally.inspirationDie=level>=15?12:level>=10?10:level>=5?8:6;target=ally;detail='Передана кость 1d'+ally.inspirationDie;
  break;
 }
 case 'spend-inspiration':{
  const die=rollDice('1d'+actor.inspirationDie);rolls.push(die);delete actor.inspirationDie;delete actor.inspirationMinutes;detail='К результату +'+die.total;break;
 }
 case 'shape':{
  if(!command.form)break;
  const name=z.string().trim().min(1).max(65).parse(command.form);
  const hp=z.number().int().min(1).max(1000).parse(command.hp);
  if(member.role!=='gm'&&!(name==='Волк'&&hp===11||name==='Кошка'&&hp===2||name==='Бурый медведь'&&hp===34&&rank(actor,'druid')>=8))throw new GameError('Особую форму задаёт мастер');
  actor.wildShape={name,hp,maxHp:hp,hours:Math.floor(rank(actor,'druid')/2)};detail=name+' · '+hp+' хитов';break;
 }
 case 'revert':delete actor.wildShape;detail='Облик восстановлен';break;
 case 'channel':{
  const map=floorMap(scene,floorOf(actor));
  let turned=0;
  for(const victim of scene.tokens){
   if(victim.creatureType!=='undead'||victim.reserve||victim.hidden||floorOf(victim)!==floorOf(actor)||victim.hp<=0||
      member.role!=='gm'&&!visibleOnMap(map,victim,member.userId)||mapDistance(map,actor,victim,true)>feetToScene(map,30)+.01||!segmentClear(map,actor,victim,'movement'))continue;
   const roll=rollDice('1d20+'+savingBonus(victim,'wis'));rolls.push(roll);
   if(roll.total>=(actor.saveDC??12))continue;
   victim.turned=10;if(!victim.conditions.includes('Изгнан'))victim.conditions.push('Изгнан');turned++;
  }
  detail='Изгнано существ · '+turned;break;
 }
 case 'sneak':case 'smite':case 'stun':{
  const strike=actor.lastStrike!;
  const victim=scene.tokens.find(t=>t.id===strike.target&&!t.reserve);
  if(!victim||member.role!=='gm'&&(victim.hidden||!visibleOnMap(floorMap(scene,floorOf(actor)),victim,member.userId)))throw new GameError('Цель недоступна');
  target=victim;delete actor.lastStrike;
  const level=feature.id==='sneak'?rank(actor,'rogue'):actor.level??1;
  if(feature.id==='stun'){
   const roll=rollDice('1d20+'+savingBonus(victim,'con'));rolls.push(roll);
   const dc=10+Math.floor((level-1)/4)+(actor.attributes['Мудрость']??0);
   if(roll.total<dc&&!victim.conditions.includes('Ошеломлён')){
    victim.conditions.push('Ошеломлён');victim.stunnedBy=actor.id;clearConcentration(scene,victim);detail='Ошеломлён до конца следующего хода монаха';
   }else detail='Цель устояла';
   break;
  }
  const sneak=feature.id==='sneak',kind=sneak?strike.damageType:'radiant';
  if(sneak)actor.sneakUsed=true;
  else spendSlot(actor,slot!);
  const count=sneak?Math.ceil(level/2):Math.min(5,slot!+1)+Number(['undead','fiend'].includes(victim.creatureType??''));
  const roll=rollDice(count*(strike.critical?2:1)+(sneak?'d6':'d8'));rolls.push(roll);
  amount=victim.immunities?.includes(kind)?0:victim.resistances?.includes(kind)?Math.floor(roll.total/2):roll.total;
  if(victim.vulnerabilities?.includes(kind))amount*=2;
  damageToken(victim,scene,amount);
  const save=concentrationSave(scene,victim,amount);if(save)rolls.push(save);
  detail='Дополнительный урон · '+amount;break;
 }
 case 'wind':{
  const roll=rollDice('1d10+'+rank(actor,'fighter'));
  rolls.push(roll);amount=-healToken(actor,roll.total);
  break;
 }
 case 'surge':
  fight.actions![actor.id]=false;
  fight.surged=true;
  detail='Получено дополнительное действие';
  break;
 case 'defense':
  if(!actor.conditions.includes('Уклонение'))actor.conditions.push('Уклонение');
  detail='Уклонение';
  break;
 case 'slip':
  (fight.tactics??={}).disengaged=actor.id;
  detail='Отход';
  break;
 case 'step':case 'cunning':
  if(cannotMove(actor))throw new GameError('Герой не может двигаться');
  grantDash(fight,actor);
  detail='Рывок';
  break;
 case 'hands':{
  const patient=scene.tokens.find(t=>t.id===command.target);
  const map=floorMap(scene,floorOf(actor));
  if(!patient||patient.reserve||floorOf(patient)!==floorOf(actor)||member.role!=='gm'&&(patient.hidden||patient.ownerId!==member.userId&&!visibleOnMap(map,patient,member.userId)))throw new GameError('Цель недоступна',403);
  if(Math.hypot(mapDistance(map,actor,patient,true),(actor.altitude??0)-(patient.altitude??0))>feetToScene(map,5)+.01||!segmentClear(map,actor,patient,'movement'))throw new GameError('Подойдите к цели вплотную');
  if(patient.creatureType==='undead'||patient.creatureType==='construct'||deathSaves(patient)?.status==='dead')throw new GameError('Эту цель нельзя исцелить');
  target=patient;
  spend=z.number().int().min(1).max(100).parse(command.amount);
  if(spend>target.maxHp-target.hp)throw new GameError('Укажите, сколько хитов не хватает цели');
  if(spend>resourceLeft(actor,feature)!)throw new GameError('Недостаточно запаса лечения');
  amount=-healToken(patient,spend);
  break;
 }
 case 'recovery':{
  const levels=z.array(z.number().int().min(1).max(5)).min(1).max(10).parse(command.slots);
  if(levels.reduce((n,l)=>n+l,0)>Math.ceil(rank(actor,'wizard')/2))throw new GameError('Превышена сумма уровней');
  for(const level of levels){
   const now=actor.spellSlots?.[level]??0;
   if(now>=(actor.maxSpellSlots?.[level]??0))throw new GameError('Ячейка уже восстановлена');
   actor.spellSlots={...actor.spellSlots,[level]:now+1};
  }
  detail='Восстановлены ячейки уровней '+levels.join(', ');
  actor.recoveryWait=24;
  break;
 }
 case 'create-slot':
  spend=slotCosts[slot!];
  actor.maxSpellSlots??={...actor.spellSlots};
  actor.spellSlots={...actor.spellSlots,[slot!]:(actor.spellSlots?.[slot!]??0)+1};
  detail='Новая ячейка · '+slot+' ур.';
  break;
 case 'convert-slot':case 'awareness':
  actor.maxSpellSlots??={...actor.spellSlots};
  spendSlot(actor,slot!);
  if(feature.id==='convert-slot'){
   spend=-Math.min(slot!,actor.expended?.[key]?.spent??0);
   detail='Восстановлено единиц чародейства · '+(-spend);
  }else detail='Чувство присутствия · '+slot+' мин.';
  break;
 case 'eldritch':{
  const used=Object.entries(actor.maxSpellSlots??{}).filter(([level,max])=>Number(level)<=5&&max>(actor.spellSlots?.[level]??0));
  if(!used.length)throw new GameError('Нет потраченных ячеек договора');
  for(const [level,max] of used)actor.spellSlots={...actor.spellSlots,[level]:max};
  detail='Восстановлены ячейки договора';
  break;
 }
 }
 if(feature.max!==undefined){
  const spent=(actor.expended?.[key]?.spent??0)+spend;
  if(spent>feature.max)throw new GameError('Запас исчерпан');
  actor.expended??={};
  if(spent)actor.expended[key]={spent,recharge:feature.short?'rest':undefined};
  else delete actor.expended[key];
 }
 if(fight.active&&feature.cost)fight[feature.cost]={...fight[feature.cost],[actor.id]:true};
 fight.effects=[...(fight.effects??[]).slice(-19),{
  id:crypto.randomUUID(),actorId:actor.id,targetIds:[target.id],name:feature.name,kind:'feature',floorId:floorOf(actor),
  from:{x:actor.x,y:actor.y},to:{x:target.x,y:target.y},radius:0,color:amount?'#91e4b3':'#e9b881',
  visual:{...featureVisual(feature.id),fromZ:actor.altitude,toZ:target.altitude},
  createdAt:Date.now(),results:[{id:target.id,hit:true,amount,rolls,detail}],
 }];
}
