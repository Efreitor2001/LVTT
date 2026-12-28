import type {Scene,Token} from './types';
import {gridStepPixels} from './grid';
import type {Wall} from './combat-types';
import {blinded,isUnconscious} from './vitality';
import {mapDrawings,drawingContains} from './drawings';
type Point={x:number;y:number};
export function visionSources(scene:Scene,userId?:string):Token[]{return scene.tokens.filter(t=>!t.hidden&&!t.reserve&&!isUnconscious(t)&&!blinded(t)&&(t.faction??(t.portrait==='enemy'?'hostile':'party'))==='party'&&((scene.visionMode??'shared')==='shared'||t.ownerId===userId));}
export function rayWall(from:Point,direction:Point,wall:Wall):number|null{
 if(wall.open)return null;const sx=wall.x2-wall.x1,sy=wall.y2-wall.y1,den=direction.x*sy-direction.y*sx;if(Math.abs(den)<1e-9)return null;
 const dx=wall.x1-from.x,dy=wall.y1-from.y,t=(dx*sy-dy*sx)/den,u=(dx*direction.y-dy*direction.x)/den;return t>1e-6&&u>=0&&u<=1?t:null;
}
export function segmentClear(scene:Scene,from:Point,to:Point,mode:'vision'|'movement'):boolean{const dx=to.x-from.x,dy=to.y-from.y,length=Math.hypot(dx,dy);if(length<.01)return true;return !(scene.walls??[]).some(w=>{if(mode==='vision'&&w.blocksVision===false||mode==='movement'&&w.blocksMovement===false)return false;const hit=rayWall(from,{x:dx/length,y:dy/length},w);return hit!==null&&hit<(mode==='movement'?length+.01:length-.01);});}
export function lineOfSight(scene:Scene,from:Point,to:Point):boolean{return segmentClear(scene,from,to,'vision');}
export function sightDistance(scene:Scene,token:Token){
 if(!scene.darkness||!scene.night)return token.vision??9;
 return Math.max(scene.distance,token.invocations?.includes('devil')?scene.distance*24:0,token.darkvision??0,token.torch?scene.distance*8:0);
}
export function visionRadius(scene:Scene,token:Token){return sightDistance(scene,token)/scene.distance*gridStepPixels(scene.grid,scene.gridSize);}
export function inTokenVision(scene:Scene,point:Point,userId?:string):boolean{return visionSources(scene,userId).some(t=>Math.hypot(t.x-point.x,t.y-point.y)<=visionRadius(scene,t)&&lineOfSight(scene,t,point));}
export function visibleOnMap(scene:Scene,point:Point,userId?:string):boolean{
 let visible=!scene.fog||((scene.visionMode??'shared')!=='manual'&&inTokenVision(scene,point,userId));
 for(const drawing of mapDrawings(scene)){
  if((drawing.kind==='fog'||drawing.kind==='reveal')&&drawingContains(drawing,point))visible=drawing.kind==='reveal';
 }
 return visible;
}
export function visionPolygon(scene:Scene,token:Token):Point[]{
 const radius=visionRadius(scene,token),circle=Math.PI*2;
 const walls=(scene.walls??[]).filter(w=>!w.open&&w.blocksVision!==false&&
  Math.min(w.x1,w.x2)<=token.x+radius&&Math.max(w.x1,w.x2)>=token.x-radius&&
  Math.min(w.y1,w.y2)<=token.y+radius&&Math.max(w.y1,w.y2)>=token.y-radius);
 const angles=Array.from({length:96},(_,i)=>i*circle/96);
 for(const wall of walls){
  for(const p of [{x:wall.x1,y:wall.y1},{x:wall.x2,y:wall.y2}]){
   const angle=Math.atan2(p.y-token.y,p.x-token.x);
   for(const offset of [-.00001,0,.00001])angles.push((angle+offset+circle)%circle);
  }
 }
 return angles.sort((a,b)=>a-b).map(angle=>{
  const direction={x:Math.cos(angle),y:Math.sin(angle)};
  let distance=radius;
  for(const wall of walls){
   const hit=rayWall(token,direction,wall);
   if(hit!==null)distance=Math.min(distance,hit);
  }
  return {x:token.x+direction.x*distance,y:token.y+direction.y*distance};
 });
}
