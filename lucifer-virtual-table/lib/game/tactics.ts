import {levelsOf,rank} from './class-levels';
import {feetToScene} from './area';
import {equipment,abilityFormula} from './equipment';
import {GameError} from './errors';
import {floorMap,floorOf} from './floors';
import {surfacePath} from './floor-geometry';
import {activeCombatToken,mapDistance} from './movement';
import {enemies,canReact} from './reactions';
import {attributeModifier} from './tokens';
import {incapacitated,prone,isProne,blinded} from './vitality';
import {segmentClear,visibleOnMap} from './vision';
import {rollDice} from './dice';
import {charmedBy,visibleFear} from './condition-sources';
import type {Scene,WorldState,Member,Token,Command,RollResult} from './types';

const sizes=['tiny','small','medium','large','huge','gargantuan'];
export function extraAttacks(actor:Token){
 return Math.max(0,...Object.entries(levelsOf(actor)).map(([id,lv])=>id==='fighter'&&lv>=11?(lv>=20?3:2):lv>=5&&['fighter','barbarian','ranger','paladin','monk'].includes(id)?1:0));
}
function check(scene:Scene,t:Token,skill:string){
 return rollDice(abilityFormula(t,skill,'1d20',visibleFear(scene,t))+'+'+attributeModifier(t,skill));
}
function release(s:WorldState,t:Token){
 delete s.combat.tactics?.grapples?.[t.id];
 t.conditions=t.conditions.filter(c=>c!=='Схвачен');
}
export function maintainGrapples(s:WorldState){
 const links=s.combat.tactics?.grapples;
 if(!links)return;
 const scene=s.scenes.find(x=>x.id===s.activeScene)!;
 for(const [held,holder] of Object.entries(links)){
  const t=scene.tokens.find(t=>t.id===held),a=scene.tokens.find(t=>t.id===holder);
  if(!t){delete links[held];continue;}
  const map=floorMap(scene,floorOf(t));
  if(!a||incapacitated(a)||floorOf(a)!==floorOf(t)||mapDistance(map,a,t,true)>feetToScene(map,5)+.01||!segmentClear(map,a,t,'movement'))release(s,t);
 }
}
export function tactic(s:WorldState,m:Member,c:Command){
 const scene=s.scenes.find(x=>x.id===s.activeScene)!,fight=s.combat,gm=m.role==='gm';
 const a=scene.tokens.find(t=>t.id===c.actorId);
 if(!fight.active||s.system.id!=='d20'||!a||a.reserve||!gm&&(a.ownerId!==m.userId||s.paused||a.hidden))throw new GameError('Действие недоступно',403);
 const map=floorMap(scene,floorOf(a)),tactics=fight.tactics??={};
 if(c.kind==='cover'){
  if(!gm)throw new GameError('Укрытие задаёт мастер',403);
  if(c.value===0)delete tactics.cover?.[a.id];
  else if(c.value===2||c.value===5)(tactics.cover??={})[a.id]=c.value;
  else throw new GameError('Неизвестное укрытие');
  return;
 }
 if(incapacitated(a))throw new GameError('Герой не может действовать');
 const trigger=c.kind==='trigger';
 if(!trigger&&activeCombatToken(s)!==a.id)throw new GameError('Дождитесь своего хода',403);
 const bonus=c.kind==='hide'&&c.bonus===true&&rank(a,'rogue')>=2;
 const cost=trigger?'reactions':bonus?'bonus':'actions';
 const attacks=['grapple','push','trip'].includes(String(c.kind));
 const extra=attacks&&(fight.attacksRemaining?.[a.id]??0)>0;
 if(!extra&&fight[cost]?.[a.id])throw new GameError('Ресурс уже потрачен',403);
 let target=a,name='',detail='',hit=true;
 const rolls:RollResult[]=[];
 if(attacks||c.kind==='help'||c.kind==='search'||c.kind==='escape'){
  const other=scene.tokens.find(t=>t.id===(c.kind==='escape'?tactics.grapples?.[a.id]:c.target));
  if(!other||other===a||other.reserve||!gm&&(other.hidden||!visibleOnMap(map,other,m.userId))||floorOf(other)!==floorOf(a))throw new GameError('Выберите доступную цель');
  if(c.kind!=='search'&&(Math.hypot(mapDistance(map,a,other,true),(a.altitude??0)-(other.altitude??0))>feetToScene(map,5)+.01||!segmentClear(map,a,other,'movement')))throw new GameError('Подойдите вплотную');
  target=other;
  if(!gm&&attacks&&charmedBy(a,other.id))throw new GameError('Манёвр недоступен против источника очарования',403);
 }
 switch(c.kind){
 case 'ready':
  if(typeof c.text!=='string'||!c.text.trim()||c.text.length>200)throw new GameError('Опишите условие и действие');
  (tactics.ready??={})[a.id]=c.text.trim();
  if(c.weapon===true)(tactics.readyWeapon??={})[a.id]=true;
  else delete tactics.readyWeapon?.[a.id];
  name='Подготовка';detail='Действие подготовлено';break;
 case 'trigger':
  if(!tactics.ready?.[a.id]||!canReact(s,a))throw new GameError('Реакция недоступна');
  if(tactics.readyWeapon?.[a.id])throw new GameError('Выберите цель подготовленной атаки');
  name='Подготовленное действие';detail=tactics.ready[a.id].slice(0,100);
  delete tactics.ready[a.id];break;
 case 'help':
  (tactics.help??={})[a.id]=target.id;
  name='Помощь';detail='Преимущество на первую атаку союзника против цели';break;
 case 'hide':{
  name='Засада';
  const roll=check(scene,a,'Скрытность');
  rolls.push(roll);
  const watchers=map.tokens.filter(t=>enemies(t,a)&&!t.reserve&&!incapacitated(t)&&!blinded(t)&&segmentClear(map,t,a,'vision'));
  hit=watchers.every(t=>roll.total>10+attributeModifier(t,'Внимательность'));
  if(hit)(tactics.hidden??={})[a.id]=roll.total;
  else delete tactics.hidden?.[a.id];
  detail=hit?'Скрыт до атаки или обнаружения':'Замечен';
  break;
 }
 case 'search':{
  name='Поиск';
  if(blinded(a)||!segmentClear(map,a,target,'vision'))throw new GameError('Цель вне поля зрения');
  const roll=check(scene,a,'Внимательность');
  rolls.push(roll);
  hit=roll.total>=(tactics.hidden?.[target.id]??Infinity);
  if(hit)delete tactics.hidden?.[target.id];
  detail=hit?'Цель обнаружена':'Ничего не найдено';break;
 }
 case 'escape':case 'push':case 'trip':case 'grapple':{
  const escape=c.kind==='escape';
  if(!escape&&sizes.indexOf(target.creatureSize??'medium')-sizes.indexOf(a.creatureSize??'medium')>1)throw new GameError('Цель слишком велика');
  if(c.kind==='grapple'){
   const held=(a.inventory??[]).filter(i=>i.equipped).map(i=>equipment(i.equipmentId));
   const hands=held.reduce((n,x)=>n+(x?.properties?.some(p=>p.index==='two-handed')?2:x?.weapon_range||x?.index==='shield'?1:0),0);
   if(hands+Object.values(tactics.grapples??{}).filter(id=>id===a.id).length>=2)throw new GameError('Для захвата нужна свободная рука');
  }
  const defend=(t:Token)=>attributeModifier(t,'Акробатика')>attributeModifier(t,'Атлетика')?'Акробатика':'Атлетика';
  const first=check(scene,a,escape?defend(a):'Атлетика'),second=check(scene,target,escape?'Атлетика':defend(target));
  rolls.push(first,second);hit=first.total>second.total;
  name=escape?'Освобождение':c.kind==='grapple'?'Захват':c.kind==='trip'?'Сбить с ног':'Толчок';
  detail=first.total+' против '+second.total+' · '+(hit?'успех':first.total===second.total?'ничья':'неудача');
  if(!hit)break;
  if(escape)release(s,a);
  else if(c.kind==='grapple'){
   (tactics.grapples??={})[target.id]=a.id;
   if(!target.conditions.includes('Схвачен'))target.conditions.push('Схвачен');
  }else if(c.kind==='trip'){
   if(!isProne(target))target.conditions.push(prone);
  }else{
   const factor=feetToScene(map,5)/mapDistance(map,a,target,true);
   const end={x:target.x+(target.x-a.x)*factor,y:target.y+(target.y-a.y)*factor};
   if(!Number.isFinite(factor)||!segmentClear(map,target,end,'movement')||!surfacePath(map,target,end)||map.tokens.some(t=>t!==target&&mapDistance(map,t,end,true)<.01))throw new GameError('Сдвинуть цель на 5 футов нельзя');
   Object.assign(target,end);
  }
  break;
 }
 default:throw new GameError('Неизвестный манёвр');
 }
 fight[cost]={...fight[cost],[a.id]:true};
 if(attacks)fight.attacksRemaining={...fight.attacksRemaining,[a.id]:extra?fight.attacksRemaining![a.id]-1:extraAttacks(a)};
 fight.effects=[...(fight.effects??[]).slice(-19),{id:crypto.randomUUID(),kind:'tactic',name,actorId:a.id,targetIds:[target.id],from:{x:a.x,y:a.y},to:{x:target.x,y:target.y},floorId:floorOf(a),
  radius:0,color:'#edbc75',visual:{...featureVisual(String(c.kind)),fromZ:a.altitude,toZ:target.altitude},
  createdAt:Date.now(),results:[{id:target.id,amount:0,hit,rolls,detail}]}];
}
import {featureVisual} from './combat-visuals';
