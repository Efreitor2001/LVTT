import {floorOf} from './floors';
import {gridStepPixels} from './grid';
import {spatialClear,surfacePath} from './floor-geometry';
import type {Scene,Token,WorldState} from './types';
import {cannotMove,isProne} from './vitality';
import {mapSize,type Point} from './map-space';
import {segmentClear} from './vision';
export function activeCombatToken(state:Pick<WorldState,'combat'>):string|null{return state.combat.currentTokenId!==undefined?state.combat.currentTokenId:state.combat.order[state.combat.turn]??null;}
export function mapDistance(scene:Scene,a:{x:number;y:number},b:{x:number;y:number},d20=false){
 const dx=Math.abs(a.x-b.x),dy=Math.abs(a.y-b.y);
 if(scene.grid==='hex'){
  const origin=scene.mapData?.gridOrigin??{x:0,y:0};
  const axial=(p:Point)=>{const px=p.x-origin.x-Math.sqrt(3)*scene.gridSize/2,py=p.y-origin.y-scene.gridSize,q=(Math.sqrt(3)/3*px-py/3)/scene.gridSize,r=2/3*py/scene.gridSize;let x=Math.round(q),z=Math.round(r),y=Math.round(-q-r);const ex=Math.abs(x-q),ey=Math.abs(y+q+r),ez=Math.abs(z-r);if(ex>ey&&ex>ez)x=-y-z;else if(ey>ez)y=-x-z;else z=-x-y;return {x,y,z};};
  const p=axial(a),q=axial(b);return Math.max(Math.abs(p.x-q.x),Math.abs(p.y-q.y),Math.abs(p.z-q.z))*scene.distance;
 }
 return (d20&&scene.grid==='square'?Math.max(dx,dy):Math.hypot(dx,dy))/scene.gridSize*scene.distance;
}
export function movementLeft(state:Pick<WorldState,'combat'>,token:Token):number{return cannotMove(token)||(token.exhaustion??0)>=5?0:Math.max(0,((token.speed??9)+(state.combat.dash?.[token.id]??0))*((token.exhaustion??0)>=2?.5:1)-(state.combat.movement?.[token.id]??0));}
export function movementCost(scene:Scene,token:Token,to:Point,path:Point[]|undefined,d20:boolean){
 const terrain=d20&&!token.altitude?scene.floorZones?.filter(z=>z.difficult&&z.active&&z.floorId===floorOf(token)):undefined;
 let total=0,previous:Point=token;
 for(const point of [...path??[],to]){
  const distance=mapDistance(scene,previous,point,d20);
  total+=distance*(d20&&isProne(token)?2:1);
  if(terrain?.length&&distance>0){
   const step=gridStepPixels(scene.grid,scene.gridSize),dx=point.x-previous.x,dy=point.y-previous.y;
   const length=dx*dx+dy*dy;
   const intervals=terrain.flatMap(z=>{
    const x=z.x-previous.x,y=z.y-previous.y,middle=(x*dx+y*dy)/length;
    const radius=(z.radius*step/scene.distance)**2-(x*dy-y*dx)**2/length;
    if(radius<=0)return [];
    const half=Math.sqrt(radius/length);
    return [[Math.max(0,middle-half),Math.min(1,middle+half)]];
   }).sort((a,b)=>a[0]-b[0]);
   let until=0;
   for(const [a,b] of intervals){
    total+=distance*Math.max(0,b-Math.max(a,until));
    until=Math.max(until,b);
   }
  }
  previous=point;
 }
 return total;
}

type MovementContext = {scene: Scene; location?:Scene; token?: Token; gm: boolean; userId: string; paused: boolean; combat?: WorldState['combat']; systemId?: string};

export function movementProblem({scene, location, token, gm, userId, paused, combat, systemId}: MovementContext, to: Point, path: Point[]) {
  if (!token) return {message: 'Токен не найден', status: 404};
  if (!gm && token.ownerId !== userId) return {message: 'Это чужой персонаж', status: 403};
  const {width, height} = mapSize(scene.mapData);
  if ([...path, to].some(p => p.x < 0 || p.x > width || p.y < 0 || p.y > height)) return {message: 'Точка вне карты', status: 400};
  if (gm) return null;
  if (paused) return {message: 'Ведущий приостановил игру', status: 403};
  if (cannotMove(token)) return {message: 'Состояние персонажа запрещает перемещение', status: 403};
  let from: Point = token;
  for (const point of [...path, to]) {
    const open=location&&token.altitude?spatialClear(location,{...from,altitude:token.altitude,floorId:token.floorId},{...point,altitude:token.altitude,floorId:token.floorId},'movement',false):segmentClear(scene,from,point,'movement');
    if(!token.altitude&&!surfacePath(scene,from,point))return {message:'Маршрут проходит вне размеченного пола',status:403};
    if (!open) return {message: 'Путь перекрыт стеной', status: 403};
    from = point;
  }
  if (!combat?.active) return null;
  const state = {combat};
  if (activeCombatToken(state) !== token.id) return {message: 'Сейчас ход другого участника', status: 403};
  const left = movementLeft(state, token);
  if (movementCost(scene, token, to, path, systemId === 'd20') > left + .001) {
    return {message: `Недостаточно движения. Осталось ${left.toFixed(1)} ${scene.unit}`, status: 403};
  }
  return null;
}

export function movementTurn(combat?: WorldState['combat']): string | null {
  return combat?.active ? JSON.stringify([combat.encounterId ?? null, combat.round, activeCombatToken({combat})]) : null;
}
