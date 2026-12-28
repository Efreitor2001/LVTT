import {spatialClear,worldPoint,type SpatialPoint} from './floor-geometry';
import {floorOf} from './floors';
import type {Scene,Token} from './types';

type Zone=NonNullable<Token['spellZone']>;
export type GuardianChoices={exempt?:string[];damageType?:'radiant'|'necrotic'};

type PulseRule={
 save?:'con'|'wis';damage:'radiant'|'slashing';dice:(slot:number)=>string;slows?:true;
};
const pulses:Partial<Record<string,PulseRule>>={
 'spell:moonbeam':{save:'con',damage:'radiant',dice:slot=>slot+'d10'},
 'spell:spirit-guardians':{save:'wis',damage:'radiant',dice:slot=>slot+'d8',slows:true},
 'spell:cloud-of-daggers':{damage:'slashing',dice:slot=>2*slot+'d4'},
};
export function pulseRule(id:string|null|undefined){
 return id&&Object.hasOwn(pulses,id)?pulses[id]:undefined;
}

export function positionedZone(zone:Zone,caster:Token):Zone{
 if(!zone.follow)return zone;
 return {...zone,x:caster.x,y:caster.y,floorId:floorOf(caster),altitude:(caster.altitude??0)-(zone.shape==='sphere'?zone.radius:0)};
}

// Returns the part of a segment that intersects the zone in world coordinates.
export function zoneInterval(scene:Scene,zone:Zone,from:SpatialPoint,to:SpatialPoint):[number,number]|undefined{
 const origin=worldPoint(scene,zone,zone.shape==='sphere'?zone.radius:0);
 const a=worldPoint(scene,from),b=worldPoint(scene,to);
 const x=a.x-origin.x,y=a.y-origin.y,z=a.z-origin.z,dx=b.x-a.x,dy=b.y-a.y,dz=b.z-a.z;
 let start=0,end=1;
 function clip(value:number,delta:number,low:number,high:number){
  if(!delta)return value>=low&&value<=high;
  const enter=(low-value)/delta,exit=(high-value)/delta;
  start=Math.max(start,Math.min(enter,exit));
  end=Math.min(end,Math.max(enter,exit));
  return start<=end;
 }
 if(zone.shape==='cube'){
  if(!clip(x,dx,-zone.radius,zone.radius)||!clip(y,dy,-zone.radius,zone.radius)||!clip(z,dz,0,zone.height))return;
 }else{
  const sphere=zone.shape==='sphere';
  if(!sphere&&!clip(z,dz,0,zone.height))return;
  const lengthSquared=dx*dx+dy*dy+(sphere?dz*dz:0);
  const offset=x*x+y*y+(sphere?z*z:0)-zone.radius**2;
  if(lengthSquared){
   const projection=x*dx+y*dy+(sphere?z*dz:0);
   const discriminant=projection**2-lengthSquared*offset;
   if(discriminant<0)return;
   const depth=Math.sqrt(discriminant);
   start=Math.max(start,(-projection-depth)/lengthSquared);
   end=Math.min(end,(-projection+depth)/lengthSquared);
  }else if(offset>1e-7)return;
 }
 if(start<=end)return [start,end];
}

function sample(from:SpatialPoint,to:SpatialPoint,t:number):SpatialPoint{
 return {x:from.x+(to.x-from.x)*t,y:from.y+(to.y-from.y)*t,floorId:floorOf(from),
  altitude:(from.altitude??0)+((to.altitude??0)-(from.altitude??0))*t};
}
function openToZone(scene:Scene,zone:Zone,point:SpatialPoint){
 const source=zone.shape==='sphere'?{...zone,altitude:(zone.altitude??0)+zone.radius}:zone;
 return spatialClear(scene,source,point,'movement',false);
}

export function zonePassage(scene:Scene,zone:Zone,path:SpatialPoint[]){
 const inside=(point:SpatialPoint)=>!!zoneInterval(scene,zone,point,point)&&openToZone(scene,zone,point);
 if(path.length===1)return inside(path[0])?{point:path[0],distance:0,segment:0}:undefined;
 for(const [i,to] of path.slice(1).entries()){
  const from=path[i];
  if(inside(from))continue;
  if(floorOf(from)!==floorOf(to)){
   if(inside(to))return {point:to,distance:i+1,segment:i};
   continue;
  }
  const interval=zoneInterval(scene,zone,from,to);
  if(!interval)continue;
  const [enter,exit]=interval;
  for(const distance of [enter,(enter+exit)/2,exit]){
   const point=sample(from,to,distance);
   if(openToZone(scene,zone,point))return {point,distance:i+distance,segment:i};
  }
 }
}

export function slowingZones(scene:Scene,target:Token){
 return scene.tokens.flatMap(caster=>{
  const zone=caster.spellZone,pulse=zone?.pulse;
  if(!zone||!pulse||pulse.disabled||caster.reserve||!pulseRule(caster.concentration)?.slows||pulse.exempt?.includes(target.id))return [];
  return [{zone:positionedZone(zone,caster),followsTarget:zone.follow&&caster.id===target.id}];
 });
}

export function slowInterval(scene:Scene,zone:Zone,from:SpatialPoint,to:SpatialPoint){
 const interval=zoneInterval(scene,zone,from,to);
 return interval&&openToZone(scene,zone,sample(from,to,(interval[0]+interval[1])/2))?interval:undefined;
}
