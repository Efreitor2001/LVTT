import {z} from 'zod';
import {sceneLightingSchema,sourceLightingSchema} from './lighting';
import type {Wall} from './combat-types';
import {assetPathPattern} from './assets';
import {mapSize,maxMapSide,minMapSide} from './map-space';
export const MATERIALS=['stone','wood','marble','earth','grass','water','sand','lava','dark'] as const;
export const MAP_OBJECTS=['tree','bush','rock','torch','table','chair','chest','bed','barrel','crate','altar','stairs','pillar','statue','bookshelf','rug','campfire','bones'] as const;
const coord=z.number().finite().min(-maxMapSide).max(maxMapSide*2),id=z.string().min(1).max(100);
const color=z.string().regex(/^#[\da-f]{6}$/i),fraction=z.number().min(0).max(1);
const unitPoint=z.object({x:fraction,y:fraction});
const unitRect=z.object({x:fraction,y:fraction,w:fraction.min(.0001),h:fraction.min(.0001)}).refine(r=>r.x+r.w<=1.000001&&r.y+r.h<=1.000001,'Кадр выходит за границы изображения');
const erasure=z.union([
 z.object({kind:z.literal('rect'),box:unitRect}),
 z.object({kind:z.literal('stroke'),points:unitPoint.array().min(1).max(200),width:fraction.min(.0001)}),
]);
export const mapImagePath=z.string().max(300).refine(v=>v===''||/^\/maps\/[a-z-]+\.svg$/.test(v)||assetPathPattern.test(v),'Карта должна быть загружена в кампанию');
const raster=z.object({url:mapImagePath.refine(Boolean,'Укажите изображение'),crop:unitRect.optional(),erasures:erasure.array().max(120).optional()});
const fogRegion=z.object({id,kind:z.enum(['fog','reveal']),x:z.number().min(0).max(maxMapSide),y:z.number().min(0).max(maxMapSide),x2:z.number().min(0).max(maxMapSide),y2:z.number().min(0).max(maxMapSide),color});
export const mapElementSchema=z.object({id,layerId:id,groupId:id.optional(),kind:z.enum(['room','corridor','terrain','wall','door','window','object','text','image','stroke']),x:coord,y:coord,w:z.number().finite().min(1).max(maxMapSide*2),h:z.number().finite().min(1).max(maxMapSide*2),rotation:z.number().finite().min(-3600).max(3600),material:z.enum(MATERIALS),water:z.object({depth:z.number().min(0).max(1000),mode:z.enum(["wade","swim"]),pass:z.enum(["normal","difficult","blocked"])}).optional(),asset:z.enum(MAP_OBJECTS).optional(),light:sourceLightingSchema.optional(),label:z.string().max(200),color,solid:z.boolean(),open:z.boolean(),shape:z.enum(['rect','ellipse','polygon']),points:z.array(z.object({x:coord,y:coord})).max(200).optional(),raster:raster.optional(),strokeWidth:z.number().min(1).max(400).optional()});
export const mapDocumentSchema=z.object({version:z.union([z.literal(1),z.literal(2)]),background:color,useSceneImage:z.boolean(),mapFit:z.enum(['cover','contain']).optional(),width:z.number().int().min(minMapSide).max(maxMapSide).optional(),height:z.number().int().min(minMapSide).max(maxMapSide).optional(),grid:z.enum(['square','hex','none']).optional(),gridOrigin:z.object({x:coord,y:coord}).optional(),gridSize:z.number().int().min(20).max(150),distance:z.number().min(.1).max(1000).optional(),unit:z.string().trim().min(1).max(10).optional(),fog:z.boolean().optional(),lighting:sceneLightingSchema.optional(),visionMode:z.enum(['shared','owned','manual']).optional(),fogRegions:fogRegion.array().max(250).optional(),layers:z.array(z.object({id,name:z.string().min(1).max(50),visible:z.boolean(),locked:z.boolean(),opacity:fraction.optional()})).min(1).max(30),elements:z.array(mapElementSchema).max(1500)}).superRefine((doc,ctx)=>{
 if(new Set(doc.layers.map(l=>l.id)).size!==doc.layers.length||new Set(doc.elements.map(n=>n.id)).size!==doc.elements.length)ctx.addIssue({code:'custom',message:'Повторяющиеся идентификаторы карты'});
 const layers=new Set(doc.layers.map(l=>l.id));
 if(doc.elements.some(n=>!layers.has(n.layerId)))ctx.addIssue({code:'custom',message:'Слой объекта не найден'});
 if(doc.elements.some(n=>n.kind==='image'&&!n.raster||n.kind==='stroke'&&(!n.points?.length||!n.strokeWidth)))ctx.addIssue({code:'custom',message:'Неполные данные изображения или мазка'});
 if(new Set(doc.fogRegions?.map(d=>d.id)).size!==(doc.fogRegions?.length??0))ctx.addIssue({code:'custom',message:'Повторяющиеся области тумана'});
 let drawingPoints=0;
 for(const node of doc.elements){
  drawingPoints+=node.points?.length??0;
  for(const mask of node.raster?.erasures??[])if(mask.kind==='stroke')drawingPoints+=mask.points.length;
 }
 if(drawingPoints>18000)ctx.addIssue({code:'custom',message:'На карте слишком много точек рисунка'});
});
export type MapDocument=z.infer<typeof mapDocumentSchema>;
export type MapElement=z.infer<typeof mapElementSchema>;
export type MapPoint={x:number;y:number};
export type MapSnapshot={document:MapDocument;image:string};
export const mapSnapshotSchema=z.object({document:mapDocumentSchema,image:mapImagePath});
export function blankMap(gridSize=60):MapDocument{return {version:2,background:'#242c28',useSceneImage:false,gridSize,layers:[{id:'ground',name:'Ландшафт',visible:true,locked:false},{id:'rooms',name:'Комнаты и стены',visible:true,locked:false},{id:'props',name:'Объекты',visible:true,locked:false},{id:'labels',name:'Подписи',visible:true,locked:false}],elements:[]};}
export function rotatePoint(p:MapPoint,center:MapPoint,degrees:number):MapPoint{const a=degrees*Math.PI/180,c=Math.cos(a),s=Math.sin(a),dx=p.x-center.x,dy=p.y-center.y;return {x:center.x+dx*c-dy*s,y:center.y+dx*s+dy*c};}
export function elementVertices(n:MapElement):MapPoint[]{const center={x:n.x+n.w/2,y:n.y+n.h/2};let points:MapPoint[];
 if(n.shape==='polygon'&&n.points?.length)points=n.points.map(p=>({x:p.x+n.x,y:p.y+n.y}));
 else if(n.shape==='ellipse')points=Array.from({length:32},(_,i)=>({x:center.x+Math.cos(i*Math.PI/16)*n.w/2,y:center.y+Math.sin(i*Math.PI/16)*n.h/2}));
 else points=[{x:n.x,y:n.y},{x:n.x+n.w,y:n.y},{x:n.x+n.w,y:n.y+n.h},{x:n.x,y:n.y+n.h}];return points.map(p=>rotatePoint(p,center,n.rotation));
}
export function elementSegment(n:MapElement):[MapPoint,MapPoint]{const center={x:n.x+n.w/2,y:n.y+n.h/2};return [{x:n.x,y:center.y},{x:n.x+n.w,y:center.y}].map(p=>rotatePoint(p,center,n.rotation)) as [MapPoint,MapPoint];}
export function compileMapWalls(doc:MapDocument):Wall[]{
 const elements=doc.elements.filter(n=>doc.layers.some(l=>l.id===n.layerId&&l.visible));
 const base:Wall[]=[],openings=elements.filter(n=>n.kind==='door'||n.kind==='window');
 const {width,height}=mapSize(doc);
 const geometry=(a:MapPoint,b:MapPoint)=>{
  let start=0,end=1;
  for(const axis of ['x','y'] as const){
   const edge=axis==='x'?width:height,delta=b[axis]-a[axis];
   if(Math.abs(delta)<1e-9){if(a[axis]<0||a[axis]>edge)return null;continue;}
   const first=-a[axis]/delta,last=(edge-a[axis])/delta;
   start=Math.max(start,Math.min(first,last));end=Math.min(end,Math.max(first,last));
  }
  if(start>=end)return null;
  const at=(u:number,axis:'x'|'y',edge:number)=>Math.max(0,Math.min(edge,a[axis]+(b[axis]-a[axis])*u));
  return {x1:at(start,'x',width),y1:at(start,'y',height),x2:at(end,'x',width),y2:at(end,'y',height)};
 };
 const add=(id:string,a:MapPoint,b:MapPoint)=>{const points=geometry(a,b);if(points)base.push({id,...points,open:false,source:'map'});};
 for(const n of elements){if(n.kind==='wall')add(n.id,...elementSegment(n));else if((n.kind==='room'||n.kind==='corridor')&&n.solid){const p=elementVertices(n);p.forEach((a,i)=>add(n.id+'-'+i,a,p[(i+1)%p.length]));}}
 const result:Wall[]=[];
 for(const wall of base){const dx=wall.x2-wall.x1,dy=wall.y2-wall.y1,length=Math.hypot(dx,dy);if(length<1)continue;let intervals:[number,number][]=[[0,length]];
  for(const n of openings){const [a,b]=elementSegment(n),project=(p:MapPoint)=>(p.x-wall.x1)*dx/length+(p.y-wall.y1)*dy/length,dist=(p:MapPoint)=>Math.abs((p.x-wall.x1)*dy-(p.y-wall.y1)*dx)/length;
   if(dist(a)>14||dist(b)>14)continue;const lo=Math.min(project(a),project(b)),hi=Math.max(project(a),project(b));if(hi<0||lo>length)continue;
   intervals=intervals.flatMap(([s,e])=>hi<=s||lo>=e?[[s,e] as [number,number]]:[[s,Math.max(s,lo)],[Math.min(e,hi),e]].filter(([x,y])=>y-x>1) as [number,number][]);
  }
  intervals.forEach(([s,e],i)=>result.push({...wall,id:wall.id+'~'+i,x1:wall.x1+dx/length*s,y1:wall.y1+dy/length*s,x2:wall.x1+dx/length*e,y2:wall.y1+dy/length*e}));
 }
 for(const n of openings){const points=geometry(...elementSegment(n));if(points)result.push({id:n.id,...points,open:n.open,kind:n.kind as 'door'|'window',blocksVision:n.kind!=='window',blocksMovement:true,source:'map'});}
 const unique=new Map<string,Wall>();for(const w of result){const a=[w.x1,w.y1].map(Math.round).join(','),b=[w.x2,w.y2].map(Math.round).join(','),key=[a,b].sort().join('|')+'|'+(w.kind??'wall');if(w.x1!==w.x2||w.y1!==w.y2)unique.set(key,w);}return [...unique.values()];
}
