import {feetToScene} from './area';
import {floorFrame,floorMap,floorOf,groundFloor,type FloorZone} from './floors';
import {mapSize,type Point} from './map-space';
import {elementVertices} from './map-document';
import type {Scene} from './types';
import {segmentClear} from './vision';
import {isWaterSurface} from './water';

export type SpatialPoint = Point & {floorId?:string; altitude?:number};

export function worldPoint(scene:Scene,point:SpatialPoint,height=0) {
 const frame=floorFrame(scene,floorOf(point)),scale=floorFrame(scene,groundFloor).scale;
 return {x:frame.x*scale+point.x*frame.scale,y:frame.y*scale+point.y*frame.scale,z:frame.z+(point.altitude??0)+height};
}

export function pointOnFloor(scene:Scene,point:Point,id:string):Point {
 const frame=floorFrame(scene,id),scale=floorFrame(scene,groundFloor).scale;
 return {x:(point.x-frame.x*scale)/frame.scale,y:(point.y-frame.y*scale)/frame.scale};
}

export function floorOpenings(scene:Scene,id:string) {
 return (scene.floorLinks??[]).flatMap(link=>{
  if(!link.openRadius)return [];
  const upper=floorFrame(scene,link.from.floorId).z>floorFrame(scene,link.to.floorId).z?link.from:link.to;
  return upper.floorId===id?[{...upper,radius:link.openRadius}]:[];
 });
}

export function floorSurfaces(map:Scene) {
 if(!map.surfaceOnly)return null;
 return (map.mapData?.elements??[]).flatMap(element=>
  (element.kind==='room'||element.kind==='corridor'||element.water&&isWaterSurface(element))&&map.mapData?.layers.some(layer=>layer.id===element.layerId&&layer.visible)
   ?[elementVertices(element)]:[]);
}

function insidePolygon(point:Point,polygon:Point[]) {
 let inside=false;
 for(let i=0,j=polygon.length-1;i<polygon.length;j=i++){
  const a=polygon[i],b=polygon[j];
  if((a.y>point.y)!==(b.y>point.y)&&point.x<(b.x-a.x)*(point.y-a.y)/(b.y-a.y)+a.x)inside=!inside;
 }
 return inside;
}

export function floorHasSurface(map:Scene,point:Point,surfaces=floorSurfaces(map)) {
 const {width,height}=mapSize(map.mapData);
 return point.x>=0&&point.y>=0&&point.x<=width&&point.y<=height&&(surfaces===null||surfaces.some(p=>insidePolygon(point,p)));
}

export function surfacePath(map:Scene,from:Point,to:Point) {
 const surfaces=floorSurfaces(map);
 if(!surfaces)return true;
 const steps=Math.max(1,Math.ceil(Math.hypot(to.x-from.x,to.y-from.y)/Math.max(1,map.gridSize/8)));
 return Array.from({length:steps+1},(_,i)=>i/steps).every(t=>floorHasSurface(map,{x:from.x+(to.x-from.x)*t,y:from.y+(to.y-from.y)*t},surfaces));
}

export function floorBelow(scene:Scene,point:SpatialPoint) {
 const position=worldPoint(scene,point);
 const levels=[groundFloor,...(scene.floors??[]).map(f=>f.id)].sort((a,b)=>floorFrame(scene,b).z-floorFrame(scene,a).z);
 for(const id of levels){
  if(floorFrame(scene,id).z>position.z)continue;
  const local=pointOnFloor(scene,position,id);
  if(floorHasSurface(floorMap(scene,id),local)&&!floorOpenings(scene,id).some(h=>Math.hypot(h.x-local.x,h.y-local.y)<=h.radius))return {...local,floorId:id};
 }
 return null;
}

export function spatialDistance(scene:Scene,from:SpatialPoint,to:SpatialPoint) {
 const a=worldPoint(scene,from),b=worldPoint(scene,to);
 return Math.hypot(b.x-a.x,b.y-a.y,b.z-a.z);
}

type WorldPoint = Point & {z:number};

function obstructionCheck(scene:Scene,mode:'vision'|'movement') {
 const base=floorFrame(scene,groundFloor).scale,wallHeight=feetToScene(scene,8);
 const levels=[groundFloor,...(scene.floors??[]).map(floor=>floor.id)].map(id=>{
  const frame=floorFrame(scene,id),map=floorMap(scene,id);
  return {frame,map,surfaces:floorSurfaces(map),openings:floorOpenings(scene,id)};
 });
 return (a:WorldPoint,b:WorldPoint)=>{
  const dz=b.z-a.z;
  for(const {frame,map,surfaces,openings} of levels){
   const z=frame.z,top=z+wallHeight;
   const pointAt=(t:number)=>({
    x:(a.x+(b.x-a.x)*t-frame.x*base)/frame.scale,
    y:(a.y+(b.y-a.y)*t-frame.y*base)/frame.scale,
   });
   if(Math.abs(dz)>.0001){
    const t=(z-a.z)/dz;
    if(t>0&&t<1){
     const point=pointAt(t);
     if(floorHasSurface(map,point,surfaces)&&
        !openings.some(hole=>Math.hypot(point.x-hole.x,point.y-hole.y)<=hole.radius))return false;
    }
   }else if(a.z<z||a.z>top)continue;
   const lo=dz===0?0:Math.max(0,Math.min((z-a.z)/dz,(top-a.z)/dz));
   const hi=dz===0?1:Math.min(1,Math.max((z-a.z)/dz,(top-a.z)/dz));
   if(lo<hi&&!segmentClear(map,pointAt(lo),pointAt(hi),mode))return false;
  }
  return true;
 };
}

function gasProjection(scene:Scene,zone:FloorZone,id:string,altitude:number) {
 if(!zone.active)return null;
 const level=floorFrame(scene,id),base=worldPoint(scene,zone),z=level.z+altitude;
 if(z<base.z||z>base.z+zone.height)return null;
 const worldRadius=zone.shape==='sphere'?Math.sqrt(Math.max(0,zone.radius**2-(z-base.z-zone.radius)**2)):zone.radius;
 if(worldRadius<=0)return null;
 const map=floorMap(scene,id),center=pointOnFloor(scene,base,id),radius=worldRadius/level.scale;
 const size=mapSize(map.mapData);
 // The same fixed cells are used for the drawn footprint and for checking a token.
 const count=Math.max(16,Math.min(96,Math.ceil(20*radius/map.gridSize)));
 const step=2*radius/count,x=center.x-radius,y=center.y-radius;
 const check=obstructionCheck(scene,'movement'),source={...base,z:base.z+(zone.shape==='sphere'?zone.radius:0)+.001};
 const offset=floorFrame(scene,groundFloor).scale;
 function reaches(column:number,row:number) {
  if(column<0||column>=count||row<0||row>=count)return false;
  const sample={x:x+(column+.5)*step,y:y+(row+.5)*step};
  if(zone.shape!=='cube'&&Math.hypot(sample.x-center.x,sample.y-center.y)>radius)return false;
  return check(source,{x:level.x*offset+sample.x*level.scale,y:level.y*offset+sample.y*level.scale,z:z+.001});
 }
 return {count,step,x,y,size,reaches};
}

export type ZoneStrip={x:number;y:number;width:number;height:number};

export function zoneSlice(scene:Scene,zone:FloorZone,id:string,altitude=0):ZoneStrip[] {
 const projection=gasProjection(scene,zone,id,altitude);
 if(!projection)return [];
 const {count,step,x,y,size,reaches}=projection,rows:ZoneStrip[]=[];
 for(let row=0;row<count;row++){
  const top=Math.max(0,y+row*step),bottom=Math.min(size.height,y+(row+1)*step);
  if(top>=bottom)continue;
  let start=-1;
  for(let column=0;column<=count;column++){
   if(reaches(column,row)){
    if(start===-1)start=column;
   }else if(start!==-1){
    const left=Math.max(0,x+start*step),right=Math.min(size.width,x+column*step);
    if(left<right)rows.push({x:left,y:top,width:right-left,height:bottom-top});
    start=-1;
   }
  }
 }
 return rows;
}

export function zoneContains(scene:Scene,zone:FloorZone,point:SpatialPoint) {
 const projection=gasProjection(scene,zone,floorOf(point),point.altitude??0);
 if(!projection)return false;
 const {count,step,x,y,size,reaches}=projection;
 if(point.x<0||point.y<0||point.x>size.width||point.y>size.height||
    point.x<x||point.y<y||point.x>x+count*step||point.y>y+count*step)return false;
 return reaches(Math.min(count-1,Math.floor((point.x-x)/step)),Math.min(count-1,Math.floor((point.y-y)/step)));
}

export function spatialClear(scene:Scene,from:SpatialPoint,to:SpatialPoint,mode:'vision'|'movement',eyeLevel=true) {
 const eye=eyeLevel?feetToScene(scene,4):0;
 return obstructionCheck(scene,mode)(worldPoint(scene,from,eye),worldPoint(scene,to,eye));
}
