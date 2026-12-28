import type {Command,Member,Scene,Token,WorldState} from './types';
import type {BattleAction,BattlePoint} from './combat-types';
import {spendSlot} from './class-levels';
import {feetToScene} from './area';
import {floorMap,floorOf} from './floors';
import {spatialClear,spatialDistance,type SpatialPoint} from './floor-geometry';
import {activeCombatToken,mapDistance,movementCost} from './movement';
import {blinded,cannotMove,incapacitated,invisible,poisoned} from './vitality';
import {segmentClear,visibleOnMap} from './vision';
import {weaponStats} from './equipment';
import {GameError} from './errors';
import {rollDice} from './dice';
import {hasTimedEffect} from './timed-effects';

type Reaction=NonNullable<WorldState['interrupt']>;
type Cast=NonNullable<Reaction['cast']>;
type Travel=NonNullable<Reaction['travel']>;
type Resolve=(action:BattleAction,command:Omit<Command,'type'>)=>void;
type ResolveTravel=(state:WorldState,target:Token,path:SpatialPoint[])=>SpatialPoint[]|undefined;
const location=(s:WorldState)=>s.scenes.find(scene=>scene.id===s.activeScene)!;
const side=(t:Token)=>t.faction??(t.portrait==='enemy'?'hostile':'party');
export function enemies(a:Token,b:Token){return side(a)!=='neutral'&&side(b)!=='neutral'&&side(a)!==side(b);}
export function canReact(s:WorldState,a:Token){
 return !a.reserve&&!incapacitated(a)&&!hasTimedEffect(a,'shocked')&&!s.combat.reactions?.[a.id]&&!s.combat.tactics?.surprised?.includes(a.id)&&s.combat.order.includes(a.id);
}
function observes(s:WorldState,a:Token,b:Token){
 if(blinded(a)||invisible(b)&&!hasTimedEffect(b,'faerie-fire')||s.combat.tactics?.hidden?.[b.id]!==undefined)return false;
 const scene=location(s),map=floorMap(scene,floorOf(b));
 if(a.ownerId&&(b.hidden||!visibleOnMap(map,b,a.ownerId)))return false;
 return spatialClear(scene,a,b,'vision');
}
function counterSlots(s:WorldState,reactor:Token,caster:Token){
 if(reactor.rage||reactor.wildShape||!enemies(reactor,caster)||!reactor.abilities?.includes('counterspell')||!canReact(s,reactor)
  ||s.combat.spellTurn?.[reactor.id]==='bonus'||!observes(s,reactor,caster))return [];
 const scene=location(s),map=floorMap(scene,floorOf(reactor));
 const d=floorOf(reactor)!==floorOf(caster)||reactor.altitude||caster.altitude?spatialDistance(scene,reactor,caster):mapDistance(map,reactor,caster,true);
 if(d>feetToScene(map,60)+.01||!spatialClear(scene,reactor,caster,'movement'))return [];
 return Object.keys(reactor.spellSlots??{}).filter(k=>/^[3-9]$/.test(k)&&reactor.spellSlots![k]>0).map(Number);
}
function offer(s:WorldState,cast:Cast){
 const top=cast.stack.at(-1)!;
 const all=location(s).tokens,caster=all.find(t=>t.id===top.id)!;
 for(const id of s.combat.order){
  const a=all.find(t=>t.id===id);
  if(!a||top.passed.includes(id))continue;
  const slots=counterSlots(s,a,caster);
  if(slots.length){
   s.interrupt={kind:'counter',label:'Контрзаклинание',id:crypto.randomUUID(),actorId:id,targetId:top.id,slots,cast};
   return true;
  }
 }
 return false;
}
export function intercept(s:WorldState,actor:Token,action:BattleAction,targetIds:string[],point:Cast['point'],knockout:boolean,options:Pick<Cast,'prepareText'|'adjudication'|'dispelZoneId'|'spellChoice'|'guardians'>={}){
 if(s.combatRules?.counterspell===false)return false;
 return offer(s,{action,targetIds,point,knockout,...options,stack:[{id:actor.id,level:action.level,passed:[]}]});
}
function resolveCounters(s:WorldState,cast:Cast,resume:Resolve){
 const scene=location(s);
 while(!offer(s,cast)){
  if(cast.stack.length===1){
   const n=s.combat.effects?.at(-1)?.id;
   resume(cast.action,{actorId:cast.stack[0].id,targetIds:cast.targetIds,point:cast.point,knockout:cast.knockout,castPrivateTo:cast.privateTo,
    prepareText:cast.prepareText,adjudication:cast.adjudication,dispelZoneId:cast.dispelZoneId,spellChoice:cast.spellChoice,guardians:cast.guardians});
   const last=s.shieldPrompt?.pending?.effect??s.resistancePrompt?.effect??s.combat.effects?.at(-1);
   if(last&&last.id!==n)last.privateTo=cast.privateTo;
   return;
  }
  const counter=cast.stack.pop()!,previous=cast.stack.at(-1)!;
  const a=scene.tokens.find(t=>t.id===counter.id)!,b=scene.tokens.find(t=>t.id===previous.id)!;
  const key=a.classId==='wizard'?'Интеллект':['cleric','druid','ranger'].includes(a.classId??'')?'Мудрость':'Харизма';
  const mod=a.attributes[key]??(a.spellAttackBonus??2)-2-Math.floor(((a.level??1)-1)/4);
  const bonus=a.classId==='bard'&&(a.level??1)>=2?Math.floor((2+Math.floor(((a.level??1)-1)/4))/2):0;
  const roll=counter.level<previous.level?rollDice((poisoned(a)?'2d20kl1':'1d20')+'+'+(mod+bonus)):undefined;
  const stopped=!roll||roll.total>=10+previous.level;
  s.combat.effects=[...(s.combat.effects??[]).slice(-19),{id:crypto.randomUUID(),name:'Контрзаклинание',kind:'counter',privateTo:cast.privateTo,
   actorId:a.id,targetIds:[b.id],from:{x:a.x,y:a.y},to:{x:b.x,y:b.y},floorId:floorOf(a),radius:0,color:'#95b9fc',
   visual:{style:'unravel',tone:'ice',fromZ:a.altitude,toZ:b.altitude},createdAt:Date.now(),
   results:[{id:b.id,amount:0,hit:stopped,rolls:roll?[roll]:[],detail:(stopped?'Магия прервана':'Магия устояла')+(roll?' · Сл '+(10+previous.level):'')}]}];
  if(stopped)cast.stack.pop();
  if(!cast.stack.length)return;
 }
}

function strike(scene:Scene,t:Token):BattleAction{
 const gear=weaponStats(t),n=t.naturalAttack,reach=feetToScene(scene,5);
 const base={description:'',id:'opportunity',name:'Провоцированная атака',kind:'attack' as const,cost:'reaction' as const,level:0,automated:true,effect:'slash',melee:true};
 if(gear?.melee)return {...base,range:feetToScene(scene,gear.normal),attackBonus:gear.attackBonus,damage:gear.damage};
 if(n)return {...base,range:n.reach,attackBonus:n.attack,damage:n.damage};
 if(!gear&&(t.attackRange??reach)<=reach*2)return {...base,range:t.attackRange??reach,attackBonus:t.attackBonus,damage:[{dice:t.damage??'1d8+2',type:'slashing'}]};
 const str=t.attributes['Сила']??0;
 return {...base,name:'Безоружный удар',range:reach,attackBonus:str+2+Math.floor(((t.level??1)-1)/4),damage:[{dice:String(Math.max(0,1+str)),type:'bludgeoning'}]};
}

export function startTravel(s:WorldState,t:Token,points:BattlePoint[],cost:number,resolveTravel:ResolveTravel){
 if(!s.combat.active||s.system.id!=='d20'||s.combatRules?.opportunity===false||activeCombatToken(s)!==t.id||s.combat.tactics?.disengaged===t.id||cannotMove(t))return false;
 const scene=location(s),map=floorMap(scene,floorOf(t));
 const stops:Travel['stops']=[];
 for(const a of scene.tokens){
  if(!enemies(t,a)||!canReact(s,a)||floorOf(a)!==floorOf(t)||blinded(a)||invisible(t)&&!hasTimedEffect(t,'faerie-fire'))continue;
  const reach=strike(map,a).range;
  const within=(p:BattlePoint)=>Math.hypot(mapDistance(map,a,p,true),(t.altitude??0)-(a.altitude??0))<=reach+.001;
  let prev:BattlePoint={x:t.x,y:t.y},inside=within(prev);
  const via:BattlePoint[]=[];
  // A segment may enter and leave a creature's reach even when both endpoints are outside.
  for(const [segment,end] of points.entries()){
   const from=prev,steps=Math.max(1,Math.ceil(Math.hypot(end.x-from.x,end.y-from.y)/(map.gridSize/4)));
   let found=false;
   for(let i=1;i<=steps;i++){
    const p={x:from.x+(end.x-from.x)*i/steps,y:from.y+(end.y-from.y)*i/steps};
    const near=within(p);
    if(inside&&!near&&observes(s,a,{...t,...prev})&&segmentClear(map,a,prev,'movement')){
     stops.push({actor:a.id,at:prev,cost:movementCost(map,t,prev,via,true,s.combatRules?.zoneTriggers===false?undefined:scene,s.combat),segment});
     found=true;break;
    }
    inside=near;prev=p;
   }
   if(found)break;
   via.push(end);
  }
 }
 if(!stops.length)return false;
 const initial=s.combat.movement?.[t.id]??0;
 for(const stop of stops)stop.cost+=initial;
 const travel={to:points.at(-1)!,stops:stops.sort((a,b)=>a.cost-b.cost),cost:initial+cost,points,segment:0};
 continueTravel(s,t,travel,resolveTravel);
 return true;
}

function continueTravel(s:WorldState,target:Token,travel:Travel,resolveTravel:ResolveTravel){
 delete s.interrupt;
 if(cannotMove(target))return;
 const stop=travel.stops[0];
 const start={...target};
 const alreadyMoved=s.combat.movement?.[target.id]??0;
 const via=travel.points?.slice(travel.segment??0,stop?.segment??travel.points.length-1)??[];
 Object.assign(target,stop?.at??travel.to);
 const stopped=resolveTravel(s,target,[start,...via.map(point=>({...start,...point})),target]);
 const scene=location(s);
 const cost=stopped?alreadyMoved+movementCost(floorMap(scene,floorOf(target)),start,target,stopped,true,s.combatRules?.zoneTriggers===false?undefined:scene,s.combat):stop?.cost??travel.cost;
 (s.combat.movement??={})[target.id]=cost;
 if(stop&&!cannotMove(target)){
  travel.segment=stop.segment;
  s.interrupt={id:crypto.randomUUID(),kind:'strike',actorId:stop.actor,targetId:target.id,label:'Провоцированная атака',slots:[],travel};
 }
}
export function afterDefense(s:WorldState,resolveTravel:ResolveTravel){
 const q=s.interrupt;
 if(q?.travel&&!s.shieldPrompt)continueTravel(s,location(s).tokens.find(t=>t.id===q.targetId)!,q.travel,resolveTravel);
}
export function answerReaction(s:WorldState,m:Member,c:Command,resume:Resolve,attack:Resolve,resolveTravel:ResolveTravel){
 const q=s.interrupt;
 if(!q||s.shieldPrompt||q.id!==c.id)throw new GameError('Эта реакция уже закрыта',409);
 const scene=location(s),a=scene.tokens.find(t=>t.id===q.actorId),b=scene.tokens.find(t=>t.id===q.targetId);
 if(!a||!b||m.role!=='gm'&&(s.paused||a.ownerId!==m.userId||q.cast?.privateTo&&q.cast.privateTo!==m.userId))throw new GameError('Ответить может владелец или мастер',403);
 if(q.cast){
  const cast=q.cast,top=cast.stack.at(-1)!;
  top.passed.push(a.id);
  if(c.slot!==null){
   if(typeof c.slot!=='number'||!counterSlots(s,a,b).includes(c.slot))throw new GameError('Недоступная ячейка');
   a.maxSpellSlots??={...a.spellSlots};
   spendSlot(a,c.slot);
   s.combat.reactions={...s.combat.reactions,[a.id]:true};
   s.combat.spellTurn={...s.combat.spellTurn,[a.id]:'other'};
   cast.stack.push({id:a.id,level:c.slot,passed:[]});
  }
  delete s.interrupt;
  resolveCounters(s,cast,resume);
 }else if(q.travel){
  if(c.accept!==true&&c.accept!==false)throw new GameError('Выберите действие');
  q.travel.stops.shift();
  if(c.accept){
   if(!canReact(s,a))throw new GameError('Реакция недоступна');
   attack(strike(floorMap(scene,floorOf(a)),a),{actorId:a.id,targetIds:[b.id]});
  }
  afterDefense(s,resolveTravel);
 }else throw new GameError('Нет ожидающего действия');
}
