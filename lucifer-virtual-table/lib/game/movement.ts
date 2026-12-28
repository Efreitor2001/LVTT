import {floorMap,floorOf} from './floors';
import {gridStepPixels} from './grid';
import {spatialClear,spatialDistance,surfacePath,type SpatialPoint} from './floor-geometry';
import {conditionSources} from './condition-sources';
import type {Scene,Token,WorldState} from './types';
import {cannotMove,deathSaves,isProne} from './vitality';
import {mapSize,type Point} from './map-space';
import {segmentClear} from './vision';
import {slowInterval,slowingZones} from './spell-zones';
import {waterAt,waterIntervals} from './water';
export function activeCombatToken(state:Pick<WorldState,'combat'>):string|null{return state.combat.currentTokenId!==undefined?state.combat.currentTokenId:state.combat.order[state.combat.turn]??null;}
export function nextCombatToken(state:Pick<WorldState,'combat'|'system'>,scene:Scene):string|null{
 const combat=state.combat;
 if(!combat.active)return null;
 if(combat.nextTokenId!==undefined)return combat.nextTokenId;
 const {order,turn}=combat;
 for(let offset=1;offset<order.length;offset++){
  const token=scene.tokens.find(t=>t.id===order[(turn+offset)%order.length]);
  if(token&&(state.system.id!=='d20'||deathSaves(token)?.status!=='dead'))return token.id;
 }
 return null;
}
export function mapDistance(scene:Scene,a:{x:number;y:number},b:{x:number;y:number},d20=false){
 const dx=Math.abs(a.x-b.x),dy=Math.abs(a.y-b.y);
 if(scene.grid==='hex'){
  const origin=scene.mapData?.gridOrigin??{x:0,y:0};
  const axial=(p:Point)=>{const px=p.x-origin.x-Math.sqrt(3)*scene.gridSize/2,py=p.y-origin.y-scene.gridSize,q=(Math.sqrt(3)/3*px-py/3)/scene.gridSize,r=2/3*py/scene.gridSize;let x=Math.round(q),z=Math.round(r),y=Math.round(-q-r);const ex=Math.abs(x-q),ey=Math.abs(y+q+r),ez=Math.abs(z-r);if(ex>ey&&ex>ez)x=-y-z;else if(ey>ez)y=-x-z;else z=-x-y;return {x,y,z};};
  const p=axial(a),q=axial(b);return Math.max(Math.abs(p.x-q.x),Math.abs(p.y-q.y),Math.abs(p.z-q.z))*scene.distance;
 }
 return (d20&&scene.grid==='square'?Math.max(dx,dy):Math.hypot(dx,dy))/scene.gridSize*scene.distance;
}
function adjustedSpeed(token:Token,speed:number){
 const penalty=Math.max(0,...(token.timedEffects??[]).map(effect=>effect.speedPenalty??0));
 return cannotMove(token)||(token.exhaustion??0)>=5?0:Math.max(0,speed-penalty)*((token.exhaustion??0)>=2?.5:1);
}
export function walkingSpeed(token:Token){
 return adjustedSpeed(token,token.speed??9);
}
function dashMultiplier(combat:WorldState['combat'],token:Token){
 return 1+(combat.dashUses?.[token.id]??Math.round((combat.dash?.[token.id]??0)/((token.speed??9)||1)));
}
export function movementAllowance(combat:WorldState['combat'],token:Token){
 return walkingSpeed(token)*dashMultiplier(combat,token);
}
export function movementLeft(state:Pick<WorldState,'combat'>,token:Token,scene?:Scene):number{
 const swimming=scene&&waterAt(scene,token)?.mode==='swim';
 const walk=movementAllowance(state.combat,token);
 const swim=swimming?adjustedSpeed(token,token.swimSpeed??0)*dashMultiplier(state.combat,token):0;
 return Math.max(0,Math.max(walk,swim)-(state.combat.movement?.[token.id]??0));
}
export function grantDash(combat:WorldState['combat'],token:Token){
 const used=combat.dashUses?.[token.id]??Math.round((combat.dash?.[token.id]??0)/((token.speed??9)||1));
 (combat.dashUses??={})[token.id]=used+1;
 (combat.dash??={})[token.id]=(combat.dash?.[token.id]??0)+(cannotMove(token)?0:token.speed??9);
}

export function approachesFear(scene:Scene,token:Token,path:SpatialPoint[]){
 const sources=conditionSources(scene,token,'frightened');
 if(!sources.length)return false;
 const gap=(point:SpatialPoint,source:Token)=>floorOf(point)===floorOf(source)&&!point.altitude&&!source.altitude?
  mapDistance(floorMap(scene,floorOf(point)),point,source,true):spatialDistance(scene,point,source);
 return sources.some(source=>path.some((point,index)=>gap(point,source)+.001<gap(path[index-1]??token,source)));
}
function mergedIntervals(ranges:[number,number][]){
 const union:[number,number][]=[];
 for(const [start,end] of ranges.sort((a,b)=>a[0]-b[0])){
  if(end<=start)continue;
  const last=union.at(-1);
  if(last&&start<=last[1])last[1]=Math.max(last[1],end);
  else union.push([start,end]);
 }
 return union;
}
const totalFraction=(ranges:[number,number][])=>ranges.reduce((sum,[start,end])=>sum+end-start,0);

function movementPlan(scene:Scene,token:Token,to:Point,path:Point[]|undefined,d20:boolean,spellScene?:Scene,combat?:WorldState['combat']){
 const terrain=d20&&!token.altitude?scene.floorZones?.filter(z=>z.difficult&&z.active&&z.floorId===floorOf(token)):undefined;
 const auras=d20&&spellScene?slowingZones(spellScene,token):[];
 const base=d20&&isProne(token)?2:1;
 const position=(point:Point)=>({...point,floorId:token.floorId,altitude:token.altitude});
 const spent=combat?.movement?.[token.id]??0;
 const walk=combat?movementAllowance(combat,token):Infinity;
 const swim=adjustedSpeed(token,token.swimSpeed??0)*(combat?dashMultiplier(combat,token):1);
 let total=0,previous:Point=token,allowed=true;
 for(const point of [...path??[],to]){
  const distance=mapDistance(scene,previous,point,d20);
  let difficult:[number,number][]=[];
  if(terrain?.length&&distance>0){
   const step=gridStepPixels(scene.grid,scene.gridSize),dx=point.x-previous.x,dy=point.y-previous.y;
   const length=dx*dx+dy*dy;
   difficult=mergedIntervals(terrain.flatMap((z):[number,number][]=>{
    const x=z.x-previous.x,y=z.y-previous.y,middle=(x*dx+y*dy)/length;
    const radius=(z.radius*step/scene.distance)**2-(x*dy-y*dx)**2/length;
    if(radius<=0)return [];
    const half=Math.sqrt(radius/length);
    return [[Math.max(0,middle-half),Math.min(1,middle+half)]];
   }));
  }
  const slowed=spellScene&&auras.length&&distance>0?mergedIntervals(auras.flatMap(({zone,followsTarget})=>{
   const interval:[number,number]|undefined=followsTarget?[0,1]:slowInterval(spellScene,zone,position(previous),position(point));
   return interval?[interval]:[];
  })):[];
  const water=d20&&!token.altitude&&distance>0?waterIntervals(scene,previous,point):[];
  if(!water.length){
   const stacked=slowed.reduce((sum,[a,b])=>sum+difficult.reduce((fraction,[c,d])=>fraction+Math.max(0,Math.min(b,d)-Math.max(a,c)),0),0);
   total+=distance*(base+totalFraction(difficult)+base*totalFraction(slowed)+stacked);
   if(distance>0&&spent+total>walk+.001)allowed=false;
  }else{
   const edges=[...new Set([0,1,...difficult.flat(),...slowed.flat(),...water.flatMap(w=>[w.start,w.end])])].sort((a,b)=>a-b);
   for(let i=1;i<edges.length;i++){
    const start=edges[i-1],end=edges[i],mid=(start+end)/2;
    const here=water.find(w=>mid>=w.start&&mid<=w.end)?.water;
    const rough=here?.pass==='difficult'||difficult.some(([a,b])=>mid>=a&&mid<=b);
    const slow=slowed.some(([a,b])=>mid>=a&&mid<=b)?2:1;
    const span=distance*(end-start);
    const swimming=here?.mode==='swim';
    if(here?.pass==='blocked')allowed=false;
    const rate=(base+Number(rough))*slow;
    if(swimming&&swim>0){
     const available=combat?Math.max(0,(swim-spent-total)/rate):span;
     const swum=Math.min(span,available);
     total+=swum*rate;
     const waded=span-swum;
     total+=waded*(rate+slow);
     if(waded>.00001&&spent+total>walk+.001)allowed=false;
    }else{
     total+=span*(rate+(swimming?slow:0));
     if(spent+total>walk+.001)allowed=false;
    }
   }
  }
  previous=point;
 }
 return {cost:total,allowed};
}

export function movementCost(scene:Scene,token:Token,to:Point,path:Point[]|undefined,d20:boolean,spellScene?:Scene,combat?:WorldState['combat']){
 return movementPlan(scene,token,to,path,d20,spellScene,combat).cost;
}

type MovementContext = {scene: Scene; location?:Scene; token?: Token; gm: boolean; userId: string; paused: boolean; combat?: WorldState['combat']; systemId?: string;zoneTriggers?:boolean};

export function movementProblem({scene, location, token, gm, userId, paused, combat, systemId,zoneTriggers}: MovementContext, to: Point, path: Point[]) {
  if (!token) return {message: 'Токен не найден', status: 404};
  if (!gm && token.ownerId !== userId) return {message: 'Это чужой персонаж', status: 403};
  const {width, height} = mapSize(scene.mapData);
  if ([...path, to].some(p => p.x < 0 || p.x > width || p.y < 0 || p.y > height)) return {message: 'Точка вне карты', status: 400};
  if (gm) return null;
  if (paused) return {message: 'Ведущий приостановил игру', status: 403};
  if (cannotMove(token)) return {message: 'Состояние персонажа запрещает перемещение', status: 403};
  if(systemId==='d20'&&approachesFear(location??scene,token,[...path,to].map(point=>({...point,floorId:token.floorId,altitude:token.altitude}))))
    return {message:'Испуганный персонаж не может добровольно приблизиться к источнику страха',status:403};
  let from: Point = token;
  for (const point of [...path, to]) {
    const open=location&&token.altitude?spatialClear(location,{...from,altitude:token.altitude,floorId:token.floorId},{...point,altitude:token.altitude,floorId:token.floorId},'movement',false):segmentClear(scene,from,point,'movement');
    if(!token.altitude&&!surfacePath(scene,from,point))return {message:'Маршрут проходит вне размеченного пола',status:403};
    if (!open) return {message: 'Путь перекрыт стеной', status: 403};
    if(!token.altitude&&waterIntervals(scene,from,point).some(w=>w.water.pass==='blocked'))return {message:'Водная преграда закрыта для прохода',status:403};
    from = point;
  }
  if (!combat?.active) return null;
  const state = {combat};
  if (activeCombatToken(state) !== token.id) return {message: 'Сейчас ход другого участника', status: 403};
  const left = movementLeft(state, token, systemId==='d20'?scene:undefined);
  if (!movementPlan(scene, token, to, path, systemId === 'd20',zoneTriggers===false?undefined:location,combat).allowed) {
    return {message: `Недостаточно движения. Осталось ${left.toFixed(1)} ${scene.unit}`, status: 403};
  }
  return null;
}

export function movementTurn(combat?: WorldState['combat']): string | null {
  return combat?.active ? JSON.stringify([combat.encounterId ?? null, combat.round, activeCombatToken({combat})]) : null;
}
