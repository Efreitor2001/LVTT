import {z} from 'zod';
import {GameError} from './errors';
import {floorMap,floorOf,hasFloor} from './floors';
import {floorHasSurface,surfacePath} from './floor-geometry';
import {activeCombatToken,movementCost,movementProblem} from './movement';
import {clampToMap} from './map-space';
import {removeCombatant} from './battle';
import {cannotMove,deathSaves} from './vitality';
import {segmentClear} from './vision';
import {elapseSpell} from './magic-effects';
import {elapsedTime,rest} from './rest';
import {regionExample} from './region-example';
import type {Command,Member,Scene,Token,WorldState} from './types';

const id=z.string().trim().min(1).max(100);
const rosterEntry=z.object({id,floorId:id,x:z.number(),y:z.number(),from:id.optional()});
const axis=z.number().int().min(-20).max(20);
export const regionCellSchema=z.object({
 q:axis,r:axis,tier:axis,name:id,terrain:z.enum(['plain','forest','water','mountain','tunnel']),
 hours:z.number().min(.25).max(168),hidden:z.boolean(),event:z.string().trim().max(1500).optional(),
 entrance:z.object({sceneId:id,floorId:id,x:z.number().min(0).max(24000),y:z.number().min(0).max(24000)}).optional(),
});
export const regionSchema=z.object({
 rations:z.array(z.object({id,hours:z.number().min(0).max(24)})).max(200).optional(),
 cells:regionCellSchema.array().max(400),supplies:z.number().int().min(0).max(9999).optional(),
 links:z.object({from:id,to:id,hours:z.number().min(.25).max(168)}).array().max(400),
 current:id.optional(),visited:id.array().max(400),hours:z.number().min(0).max(10_000_000),
 inside:z.object({sceneId:id,from:id,originSceneId:id.optional(),roster:rosterEntry.array().max(200).optional()}).optional(),
 split:z.object({originSceneId:id,journeys:z.object({id,current:id,hours:z.number().min(0).max(10_000_000)}).array().max(200)}).optional(),
});
type RegionData=z.infer<typeof regionSchema>;
export type RegionCharacter={id:string;name:string;current?:string;hours:number;inside:boolean;exits:string[]};
export type Region=RegionData & {characters?:RegionCharacter[];entrances?:string[];separate?:boolean};
export type RegionCell=z.infer<typeof regionCellSchema>;
export function cellId(cell: Pick<RegionCell,'q'|'r'|'tier'>) {return [cell.q,cell.r,cell.tier].join(',');}
export function edgeHours(region:Region,a:RegionCell,b:RegionCell) {
 const from=cellId(a),to=cellId(b);
 const link=region.links.find(l=>l.from===from&&l.to===to||l.from===to&&l.to===from);
 if(link)return link.hours;
 if(a.tier!==b.tier)return null;
 const dq=b.q-a.q,dr=b.r-a.r;
 return Math.max(Math.abs(dq),Math.abs(dr),Math.abs(dq+dr))===1?b.hours:null;
}

export function route(region:Region,to:string,current=region.current) {
 const start=current,known=region.cells.filter(c=>!c.hidden||region.visited.includes(cellId(c)));
 if(!start||!known.some(c=>cellId(c)===start)||!known.some(c=>cellId(c)===to))return null;
 const available=new Set(known.map(cellId)),costs=new Map([[start,0]]),previous=new Map<string,string>();
 while(available.size){
  const next=[...available].reduce<string|null>((best,key)=>best===null||(costs.get(key)??Infinity)<(costs.get(best)??Infinity)?key:best,null);
  if(!next||!costs.has(next))return null;
  if(next===to){
   const steps=[to];while(steps[0]!==start)steps.unshift(previous.get(steps[0])!);
   return {steps,hours:costs.get(to)!};
  }
  available.delete(next);
  const from=known.find(c=>cellId(c)===next)!;
  for(const cell of known){
   const key=cellId(cell);if(!available.has(key))continue;
   const edge=edgeHours(region,from,cell);if(edge===null)continue;
   const cost=costs.get(next)!+edge;
   if(cost<(costs.get(key)??Infinity)){costs.set(key,cost);previous.set(key,next);}
  }
 }
 return null;
}

type RegionalEntrance=NonNullable<RegionCell['entrance']>;

function isParty(token:Token) {
 return token.faction==='party'||token.faction===undefined&&!!token.ownerId;
}

function homeScene(state:WorldState,region:Region) {
 return state.scenes.find(scene=>scene.id===(region.split?.originSceneId??region.inside?.originSceneId??state.activeScene));
}

function findCell(region:Region,key:unknown) {
 return region.cells.find(cell=>cellId(cell)===key);
}

function knownCell(region:Region,cell:RegionCell) {
 return !cell.hidden||region.visited.includes(cellId(cell));
}

function markVisited(region:Region,key:string) {
 if(!region.visited.includes(key))region.visited.push(key);
}

function exitInReach(map:Scene,token:Token,entrance:RegionalEntrance,group=false) {
 return !token.altitude&&floorOf(token)===entrance.floorId&&
  Math.hypot(token.x-entrance.x,token.y-entrance.y)<=map.gridSize*(group?2:1)&&
  floorHasSurface(map,entrance)&&surfacePath(map,token,entrance)&&segmentClear(map,token,entrance,'movement');
}

function exitCells(region:Region,location:Scene,tokens:Token[],group=false) {
 if(!tokens.length)return [];
 return region.cells.filter(cell=>{
  const entrance=cell.entrance;
  if(!entrance||entrance.sceneId!==location.id)return false;
  const map=floorMap(location,entrance.floorId);
  return tokens.every(token=>exitInReach(map,token,entrance,group));
 });
}

export function regionCharacters(state:WorldState,userId?:string):RegionCharacter[] {
 const region=state.region;
 if(!region)return [];
 const origin=homeScene(state,region),inside=region.inside;
 const location=inside&&state.scenes.find(scene=>scene.id===inside.sceneId);
 const residents=location?.tokens.filter(token=>inside?.roster?.some(entry=>entry.id===token.id))??[];
 const candidates=new Map([...(origin?.tokens.filter(isParty)??[]),...residents].map(token=>[token.id,token]));
 return [...candidates.values()].filter(token=>userId===undefined||token.ownerId===userId&&!token.hidden).map(token=>{
  const entry=inside?.roster?.find(entry=>entry.id===token.id);
  const journey=region.split?.journeys.find(journey=>journey.id===token.id);
  return {id:token.id,name:token.name,current:journey?.current??entry?.from??region.current,hours:journey?.hours??region.hours,
   inside:!!entry,exits:entry&&location?exitCells(region,location,[token]).map(cellId):[]};
 });
}

export function groupRegionExits(state:WorldState) {
 const region=state.region,inside=region?.inside;
 const location=inside&&state.scenes.find(scene=>scene.id===inside.sceneId);
 if(!region||!location)return [];
 const tokens=location.tokens.filter(token=>inside?.roster?.some(entry=>entry.id===token.id));
 return exitCells(region,location,tokens,true).map(cellId);
}

export function isIndividualRegionAction(command:Command) {
 return typeof command.tokenId==='string'&&['region.travel','region.enter','region.leave'].includes(command.type);
}

function arrivalPositions(location:Scene,entrance:RegionalEntrance,tokens:Token[]) {
 const map=floorMap(location,entrance.floorId);
 if(!hasFloor(location,entrance.floorId)||!floorHasSurface(map,entrance))
  throw new GameError('Вход должен находиться на проходимой поверхности');
 const occupied=map.tokens.filter(token=>!token.reserve&&!tokens.includes(token)).map(({x,y})=>({x,y}));
 const candidates=[entrance,...[1,2,3,4].flatMap(ring=>Array.from({length:ring*8},(_,index)=>{
  const angle=index/(ring*8)*2*Math.PI,distance=map.gridSize*1.55*ring;
  return {x:entrance.x+Math.cos(angle)*distance,y:entrance.y+Math.sin(angle)*distance};
 }))].filter(point=>floorHasSurface(map,point)&&surfacePath(map,entrance,point)&&segmentClear(map,entrance,point,'movement'));
 return tokens.map(()=>{
  const position=candidates.find(point=>occupied.every(other=>Math.hypot(other.x-point.x,other.y-point.y)>=map.gridSize*1.15));
  if(!position)throw new GameError('У входа недостаточно места на проходимой поверхности');
  occupied.push(position);
  return {x:position.x,y:position.y,floorId:entrance.floorId};
 });
}

export function registerArrivalInCombat(state:WorldState,location:Scene,arrivals:Token[]) {
 if(!state.combat.active||!arrivals.length)return;
 const current=activeCombatToken(state);
 const order=state.combat.order;
 const newcomers=arrivals.filter(token=>!order.includes(token.id)&&(state.system.id!=='d20'||deathSaves(token)?.status!=='dead'));
 if(!newcomers.length)return;
 const initiative=new Map(location.tokens.map(token=>[token.id,token.initiative]));
 state.combat.order=[...order,...newcomers.map(token=>token.id)].sort((a,b)=>(initiative.get(b)??0)-(initiative.get(a)??0));
 const turn=current?state.combat.order.indexOf(current):-1;
 if(turn>=0)state.combat.turn=turn;
}

function regionalActions(state:WorldState,region:Region,command:Command,member:Member) {
 const home=homeScene(state,region);
 if(!home)throw new GameError('Исходная сцена партии не найдена');
 const origin=home,inside=region.inside,gm=member.role==='gm';
 const location=inside&&state.scenes.find(scene=>scene.id===inside.sceneId);
 const tokenId=typeof command.tokenId==='string'?command.tokenId:undefined;
 const rosterEntry=inside?.roster?.find(entry=>entry.id===tokenId);
 const actor=tokenId?(rosterEntry?location:origin)?.tokens.find(token=>token.id===tokenId):undefined;
 if(tokenId&&!actor)throw new GameError('Персонаж экспедиции не найден',404);
 if(!gm&&(!actor||actor.ownerId!==member.userId||actor.hidden))throw new GameError('Это чужой персонаж',403);
 if(state.paused&&!gm)throw new GameError('Ведущий приостановил игру',403);
 if(!actor&&region.split)throw new GameError('Выберите отдельного персонажа');
 if(actor&&!rosterEntry&&!isParty(actor))throw new GameError('Персонаж не участвует в экспедиции');
 if(actor&&!gm&&cannotMove(actor))throw new GameError('Состояние персонажа запрещает перемещение',403);
 const journey=actor&&region.split?.journeys.find(entry=>entry.id===actor.id);
 const current=journey?.current??rosterEntry?.from??region.current;
 const hours=journey?.hours??region.hours;
 if(command.from!==undefined&&command.from!==current)throw new GameError('Положение в регионе уже изменилось',409);
 function setPosition(key:string,elapsed=hours) {
  if(actor){
   const split=region.split??={originSceneId:origin.id,journeys:[]};
   if(journey)Object.assign(journey,{current:key,hours:elapsed});
   else split.journeys.push({id:actor.id,current:key,hours:elapsed});
  }else{region.current=key;region.hours=elapsed;}
  markVisited(region,key);
 }

 function spendRations(travellers:Token[],duration:number){
  if(region.supplies===undefined)return;
  // A ration covers a day for one traveller, including split journeys and camps.
  const rations=region.rations??=[];
  for(const token of travellers){
   const previous=rations.find(entry=>entry.id===token.id);
   const remaining=(previous?.hours??0)-duration;
   const cost=Math.max(0,Math.ceil(-remaining/24));
   if(cost>region.supplies)throw new GameError('Не хватает припасов. Ведущий может пополнить запас или отключить учёт для перехода без еды.');
   region.supplies-=cost;
   const hours=remaining+cost*24;
   if(previous)previous.hours=hours;
   else rations.push({id:token.id,hours});
  }
 }

 if(command.type==='region.camp'){
  if(!current||!findCell(region,current)||inside||state.combat.active)
   throw new GameError('Стоянка доступна на карте региона вне боя, когда все вышли из локации');
  const campers=(actor?[actor]:origin.tokens.filter(isParty)).filter(token=>token.hp>0&&!token.reserve);
  if(!campers.length)throw new GameError('Нет персонажей для отдыха');
  spendRations(campers,8);
  for(const hero of campers)rest(state,origin,hero,'long');
  setPosition(current,hours+8);
  return;
 }

 if(command.type==='region.start'||command.type==='region.travel'){
  const target=findCell(region,command.id);
  if(!target||(!gm&&!knownCell(region,target))||(actor?rosterEntry:inside))throw new GameError('Маршрут недоступен');
  if(command.type==='region.start'){setPosition(cellId(target));return;}
  const source=findCell(region,current),elapsed=source?edgeHours(region,source,target):null;
  if(elapsed===null)throw new GameError('Между гексами нет прямого пути');
  const travellers=actor?[actor]:origin.tokens.filter(isParty);
  spendRations(travellers,elapsed);
  for(const hero of travellers){elapsedTime(hero,elapsed);elapseSpell(origin,hero,elapsed*600);}
  setPosition(cellId(target),hours+elapsed);
  return;
 }

 if(command.type==='region.enter'){
  const cell=findCell(region,current),entrance=cell?.entrance;
  const target=state.scenes.find(scene=>scene.id===entrance?.sceneId);
  if(!cell||!entrance||!target||(actor?rosterEntry:inside)||!gm&&!knownCell(region,cell))
   throw new GameError('Вход в локацию недоступен');
  if(inside&&inside.sceneId!==target.id||state.combat.active&&state.activeScene!==target.id)
   throw new GameError('Сейчас открыта другая локация');
  const travelers=actor?[actor]:origin.tokens.filter(isParty);
  if(!travelers.length)throw new GameError('В сцене нет персонажей партии');
  if(origin!==target&&travelers.some(token=>target.tokens.some(other=>other.id===token.id)))
   throw new GameError('В локации уже есть персонаж с таким идентификатором');
  const positions=arrivalPositions(target,entrance,travelers),from=cellId(cell);
  const entries=travelers.map(token=>({id:token.id,x:token.x,y:token.y,floorId:floorOf(token),from}));
  const visits=inside??{sceneId:target.id,originSceneId:origin.id,from,roster:[]};
  visits.roster=[...(visits.roster??[]),...entries];
  region.inside=visits;
  if(origin!==target){
   origin.tokens=origin.tokens.filter(token=>!travelers.includes(token));
   target.tokens.push(...travelers);
  }
  travelers.forEach((token,index)=>Object.assign(token,positions[index],{altitude:undefined}));
  if(state.activeScene!==target.id){
   state.activeScene=target.id;
   state.combat={active:false,round:1,turn:0,order:[]};
  }
  registerArrivalInCombat(state,target,travelers);
  setPosition(from);
  return;
 }

 const cell=findCell(region,command.id??rosterEntry?.from??inside?.from),entrance=cell?.entrance;
 if(!inside||!location||!cell||entrance?.sceneId!==inside.sceneId||actor&&!rosterEntry)
  throw new GameError('Выход из локации недоступен');
 const entries=actor?[rosterEntry!]:inside.roster??[];
 const departures=location.tokens.filter(token=>entries.some(entry=>entry.id===token.id));
 const map=floorMap(location,entrance.floorId);
 if(!departures.length||!departures.every(token=>exitInReach(map,token,entrance,!actor)))
  throw new GameError(actor?'Подойдите к выбранному выходу на его этаже':'Соберите партию у выбранного выхода на его этаже');
 if(actor&&!gm&&state.combat.active){
  const problem=movementProblem({scene:map,location,token:actor,gm,userId:member.userId,paused:state.paused,combat:state.combat,systemId:state.system.id,zoneTriggers:state.combatRules?.zoneTriggers},entrance,[]);
  if(problem)throw new GameError(problem.message,problem.status);
  const cost=movementCost(map,actor,entrance,[],state.system.id==='d20',state.combatRules?.zoneTriggers===false?undefined:location);
  state.combat.movement={...state.combat.movement,[actor.id]:(state.combat.movement?.[actor.id]??0)+cost};
 }
 if(origin!==location&&departures.some(token=>origin.tokens.some(other=>other.id===token.id)))
  throw new GameError('В исходной сцене уже есть персонаж с таким идентификатором');
 for(const token of departures){
  const entry=entries.find(entry=>entry.id===token.id)!;
  const homeMap=floorMap(origin,entry.floorId);
  const position={...clampToMap(entry,homeMap.mapData),floorId:homeMap.viewFloorId};
  Object.assign(token,position,{altitude:undefined});
 }
 if(origin!==location){
  location.tokens=location.tokens.filter(token=>!departures.includes(token));
  origin.tokens.push(...departures);
 }
 inside.roster=inside.roster?.filter(entry=>!entries.includes(entry)&&location.tokens.some(token=>token.id===entry.id));
 if(inside.roster?.length){
  for(const token of departures)removeCombatant(state,token.id);
 }else{
  delete region.inside;
  state.activeScene=origin.id;
  state.combat={active:false,round:1,turn:0,order:[]};
 }
 setPosition(cellId(cell));
}

export function regionCommand(state:WorldState,command:Command,member:Member) {
 const gm=member.role==='gm';
 if(!gm&&!isIndividualRegionAction(command))throw new GameError('Путешествием всей партии управляет ведущий',403);
 const region=state.region??={cells:[],links:[],visited:[],hours:0};
 if(command.type==='region.example'){
  if(region.cells.length)throw new GameError('В этой кампании уже есть карта региона');
  const example=regionExample();state.scenes.push(example.scene);state.region=example.region;
 }else if(command.type==='region.supplies'){
  if(command.amount===null)delete region.rations;
  region.supplies=command.amount===null?undefined:regionSchema.shape.supplies.unwrap().parse(command.amount);
 }else if(command.type==='region.cell'){
  const cell=regionCellSchema.parse(command.cell),key=cellId(cell),entrance=cell.entrance;
  if(entrance){
   const scene=state.scenes.find(s=>s.id===entrance.sceneId);
   if(!scene||!hasFloor(scene,entrance.floorId)||!floorHasSurface(floorMap(scene,entrance.floorId),entrance))
    throw new GameError('Вход должен вести на проходимую поверхность этажа');
  }
  region.cells=[...region.cells.filter(c=>cellId(c)!==key),cell];
  if(!region.current){region.current=key;markVisited(region,key);}
 }else if(command.type==='region.link'){
  const link=regionSchema.shape.links.element.parse(command.link);
  if(link.from===link.to||!findCell(region,link.from)||!findCell(region,link.to))throw new GameError('Выберите два существующих гекса');
  region.links=[...region.links.filter(l=>!(l.from===link.from&&l.to===link.to||l.from===link.to&&l.to===link.from)),link];
 }else{
  regionalActions(state,region,command,member);
 }
}

export function visibleRegion(state:WorldState,userId:string):Region|undefined {
 const region=state.region;
 if(!region)return undefined;
 const characters=regionCharacters(state,userId),discovered=new Set(characters.flatMap(token=>token.exits));
 const cells=region.cells.filter(c=>knownCell(region,c)||discovered.has(cellId(c)));
 const ids=new Set(cells.map(cellId));
 return {...region,rations:region.rations?.filter(entry=>characters.some(c=>c.id===entry.id)),split:undefined,separate:!!region.split,characters,entrances:cells.filter(c=>c.entrance).map(cellId),
  inside:region.inside?{sceneId:region.inside.sceneId,from:region.inside.from}:undefined,
  cells:cells.map(c=>({...c,entrance:undefined,event:region.visited.includes(cellId(c))?c.event:undefined})),links:region.links.filter(l=>ids.has(l.from)&&ids.has(l.to))};
}
