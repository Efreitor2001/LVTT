import {elementVertices,type MapDocument,type MapElement} from './map-document';
import type {Point} from './map-space';
import type {Scene} from './types';

type Water=NonNullable<MapElement['water']>;
type Area={water:Water;polygon:Point[];left:number;right:number;top:number;bottom:number};
const cache=new WeakMap<MapDocument,Area[]>();

export function isWaterSurface(element:MapElement){
 return element.material==='water'&&['room','corridor','terrain'].includes(element.kind);
}

function areas(scene:Scene){
 const doc=scene.mapData;
 if(!doc)return [];
 const saved=cache.get(doc);
 if(saved)return saved;
 const result=doc.layers.filter(layer=>layer.visible&&layer.opacity!==0).flatMap(layer=>
  doc.elements.flatMap(element=>{
   if(element.layerId!==layer.id||!element.water||!isWaterSurface(element))return [];
   const polygon=elementVertices(element),xs=polygon.map(p=>p.x),ys=polygon.map(p=>p.y);
   return [{water:element.water,polygon,left:Math.min(...xs),right:Math.max(...xs),top:Math.min(...ys),bottom:Math.max(...ys)}];
  }));
 cache.set(doc,result);
 return result;
}

function contains(area:Area,point:Point){
 if(point.x<area.left||point.x>area.right||point.y<area.top||point.y>area.bottom)return false;
 let inside=false;
 for(let i=0,j=area.polygon.length-1;i<area.polygon.length;j=i++){
  const a=area.polygon[j],b=area.polygon[i];
  const cross=(b.x-a.x)*(point.y-a.y)-(b.y-a.y)*(point.x-a.x);
  if(Math.abs(cross)<1e-6&&(point.x-a.x)*(point.x-b.x)+(point.y-a.y)*(point.y-b.y)<=0)return true;
  if((a.y>point.y)!==(b.y>point.y)&&point.x<(b.x-a.x)*(point.y-a.y)/(b.y-a.y)+a.x)inside=!inside;
 }
 return inside;
}

export function waterAt(scene:Scene,point:Point&{altitude?:number}){
 return point.altitude?undefined:areas(scene).findLast(area=>contains(area,point))?.water;
}

export function waterIntervals(scene:Scene,from:Point,to:Point){
 const candidates=areas(scene).filter(area=>
  area.left<=Math.max(from.x,to.x)&&area.right>=Math.min(from.x,to.x)&&
  area.top<=Math.max(from.y,to.y)&&area.bottom>=Math.min(from.y,to.y));
 if(!candidates.length)return [];
 const dx=to.x-from.x,dy=to.y-from.y,bounds=[0,1];
 for(const {polygon} of candidates){
  for(let i=0;i<polygon.length;i++){
   const a=polygon[i],b=polygon[(i+1)%polygon.length],ex=b.x-a.x,ey=b.y-a.y;
   const divisor=dx*ey-dy*ex;
   if(Math.abs(divisor)<1e-8)continue;
   const x=a.x-from.x,y=a.y-from.y,t=(x*ey-y*ex)/divisor,u=(x*dy-y*dx)/divisor;
   if(t>0&&t<1&&u>=0&&u<=1)bounds.push(t);
  }
 }
 bounds.sort((a,b)=>a-b);
 return bounds.slice(1).flatMap((end,index)=>{
  const start=bounds[index],mid=(start+end)/2;
  if(end-start<1e-8)return [];
  const water=candidates.findLast(area=>contains(area,{x:from.x+mid*dx,y:from.y+mid*dy}))?.water;
  return water?[{start,end,water}]:[];
 });
}
