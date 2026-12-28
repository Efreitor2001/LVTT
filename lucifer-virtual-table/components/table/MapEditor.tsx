'use client';
import {useEffect,useMemo,useRef,useState} from 'react';
import {AppWindow,BrickWall,CloudFog,Crop,DoorOpen,Eraser,Eye,Focus,Hand,Hexagon,Magnet,MousePointer2,Paintbrush,Plus,Redo2,Route,Ruler,Save,ScanEye,Scissors,Square,Trees,Type,Undo2,Upload,ZoomIn,ZoomOut} from 'lucide-react';
import type {Command,Scene} from '../../lib/game/types';
import {blankMap,compileMapWalls,elementVertices,mapSnapshotSchema,type MapDocument,type MapElement,type MapPoint,type MapSnapshot} from '../../lib/game/map-document';
import {clampToMap,mapMagnification,mapSize,snapToScene,zoomPan} from '../../lib/game/map-space';
import {cropRaster,fullCrop,rasterPoint,rasterSelection,rasterSelectionPolygon} from '../../lib/game/raster-map';
import {fitSceneTokens,sceneWithMap,snapshotSceneMap} from '../../lib/game/scene-map';
import {drawingContains} from '../../lib/game/drawings';
import {visibleOnMap} from '../../lib/game/vision';
import {imageDimensions,mapSvg,rasterizeMap} from '../../lib/client/map-image';
import {useMapDraft} from '../../hooks/use-map-draft';
import {BoardArtwork,FogArtwork,GridArtwork} from './BoardLayers';
import {ElementArtwork} from './MapArtwork';
import MapEditorInspector,{type ToolSettings} from './MapEditorInspector';
import MapEditorDocuments,{downloadMap} from './MapEditorDocuments';
import {extendStroke,transformMapElement} from './map-editor-geometry';
import Modal from './Modal';
import SceneLighting from './SceneLighting';

const toolGroups=[
 [['select','Выбрать',MousePointer2,'V'],['pan','Двигать холст',Hand,'H'],['calibrate','Калибровка сетки',Ruler,'G']],
 [['room','Комната',Square,'R'],['corridor','Коридор',Route,'C'],['terrain','Ландшафт',Paintbrush,'B'],['polygon','Многоугольник',Hexagon,'P'],['wall','Стена',BrickWall,'W'],['door','Дверь',DoorOpen,'D'],['window','Окно',AppWindow,'O'],['object','Объекты',Trees,'A'],['text','Подпись',Type,'T']],
 [['brush','Кисть',Paintbrush,'K'],['crop','Кадрировать',Crop,''],['extract','Вырезать на новый слой',Scissors,''],['mask','Ластик изображения',Eraser,'E']],
 [['fog','Скрыть область',CloudFog,'F'],['reveal','Открыть область',ScanEye,'Q'],['fog-erase','Ластик тумана',Eraser,'']],
] as const;
type Tool=(typeof toolGroups)[number][number][0];
type Gesture={
 pointerId:number;mode:'draw'|'move'|'resize'|'rotate'|'pan'|'marquee'|'crop'|'extract'|'brush'|'mask'|'fog'|'reveal';
 start:MapPoint;current:MapPoint;ids:string[];points?:MapPoint[];pan?:MapPoint;
};
const id=()=>crypto.randomUUID();
const outline='#f1c986';
const pointList=(points:MapPoint[])=>points.map(p=>p.x+','+p.y).join(' ');
const initialSettings:ToolSettings={material:'stone',asset:'tree',shape:'rect',solid:true,size:90,color:'#a88354',cells:3};
const toolList=toolGroups.flat();

function makeElement(kind:MapElement['kind'],layerId:string,a:MapPoint,b:MapPoint,settings:ToolSettings,elementId=id()):MapElement {
 const line=['wall','door','window','corridor'].includes(kind),length=Math.max(10,Math.hypot(b.x-a.x,b.y-a.y));
 const thickness=kind==='corridor'?settings.size:kind==='wall'?14:18;
 return {id:elementId,layerId,kind,x:line?(a.x+b.x-length)/2:Math.min(a.x,b.x),y:line?(a.y+b.y-thickness)/2:Math.min(a.y,b.y),
  w:line?length:Math.max(2,Math.abs(b.x-a.x)),h:line?thickness:Math.max(2,Math.abs(b.y-a.y)),
  rotation:line?Math.atan2(b.y-a.y,b.x-a.x)*180/Math.PI:0,material:settings.material,
  asset:kind==='object'?settings.asset:undefined,label:kind==='text'?'Подпись':'',color:settings.color,
  solid:(kind==='room'||kind==='corridor')&&settings.solid,open:false,shape:kind==='room'||kind==='terrain'?settings.shape:'rect'};
}

function transformDocument(doc:MapDocument,current:Gesture):MapDocument {
 const {mode,start,current:position,ids}=current;
 if(mode!=='move'&&mode!=='resize'&&mode!=='rotate')return doc;
 return {...doc,elements:doc.elements.map(node=>ids.includes(node.id)?transformMapElement(node,{mode,start,current:position}):node)};
}

export default function MapEditor({scene,worldId,scope,draftKey,command,upload,onClose,notify,notice}:{
 scene:Scene;worldId:string;scope:string;draftKey:string;notice:string;command:(command:Command)=>Promise<boolean>;
 upload:(file:File)=>Promise<string|null>;onClose:()=>void;notify:(text:string)=>void;
}){
 const revision=scene.mapRevision??0;
 const history=useMapDraft(draftKey,()=>snapshotSceneMap(scene),revision,notify);
 const {document:doc,image}=history.draft,{width,height}=mapSize(doc);
 const pngScale=Math.min(2,8192/Math.max(width,height),Math.sqrt(24_000_000/(width*height)));
 const [tool,setTool]=useState<Tool>('select'),[settings,setSettings]=useState(initialSettings),[layerId,setLayer]=useState('rooms');
 const [selected,setSelected]=useState<string[]>([]),[polygon,setPolygon]=useState<MapPoint[]>([]),[calibration,setCalibration]=useState<MapPoint|null>(null);
 const [pan,setPan]=useState({x:0,y:0}),[zoom,setZoom]=useState(1),[snap,setSnap]=useState(true),[gridVisible,setGrid]=useState(true);
 const [preview,setPreview]=useState(false),[previewOwner,setPreviewOwner]=useState(''),[busy,setBusy]=useState(false);
 const [gesture,setGesture]=useState<Gesture|null>(null);
 const svg=useRef<SVGSVGElement>(null),imageInput=useRef<HTMLInputElement>(null),gestureRef=useRef<Gesture|null>(null),clipboard=useRef<MapElement[]>([]);
 const sizeSection=useRef<HTMLDetailsElement>(null);
 const layer=doc.layers.find(l=>l.id===layerId)??doc.layers[0],active=doc.elements.find(n=>n.id===selected[0]);
 const shown=gesture?transformDocument(doc,gesture):doc;
 const walls=useMemo(()=>compileMapWalls(doc),[doc]);
 const map=sceneWithMap(scene,shown,image,walls);
 const previewScene=preview?{...map,tokens:map.tokens.map(token=>({...token}))}:map;
 if(preview)fitSceneTokens(previewScene);
 const owners=Array.from(new Map(scene.tokens.flatMap(t=>t.ownerId?[[t.ownerId,t.name] as const]:[])));
 const viewer=previewOwner||owners[0]?.[0]||'preview';
 const visibleTokens=preview?previewScene.tokens.filter(t=>!t.hidden&&(t.ownerId===viewer||visibleOnMap(previewScene,t,viewer))):[];

 function updateGesture(next:Gesture|null){gestureRef.current=next;setGesture(next);}
 function commit(document:MapDocument,nextImage=image){history.commit({document:{...document,version:2},image:nextImage});}
 function patchDoc(patch:Partial<MapDocument>){
  if(patch.width!==undefined||patch.height!==undefined){setPan({x:0,y:0});setZoom(1);}
  commit({...doc,...patch});
 }
 function editable(layerId:string){return doc.layers.some(l=>l.id===layerId&&l.visible&&!l.locked);}
 function patchNodes(patch:Partial<MapElement>){
  patchDoc({elements:doc.elements.map(n=>selected.includes(n.id)&&editable(n.layerId)?{...n,...patch}:n)});
 }
 function resetSelection(){setSelected([]);setPolygon([]);setCalibration(null);updateGesture(null);}
 function replace(snapshot:MapSnapshot){
  commit(snapshot.document,snapshot.image);resetSelection();setTool('select');setPan({x:0,y:0});setZoom(1);setPreview(false);
 }
 function chooseTool(next:Tool){
  setPreview(false);setTool(next);setPolygon([]);setCalibration(null);
  const target=next==='terrain'||next==='polygon'||next==='brush'?'ground':next==='object'?'props':next==='text'?'labels':['room','corridor','wall','door','window'].includes(next)?'rooms':null;
  if(target&&editable(target))setLayer(target);
 }
 function addElement(node:MapElement){
  if(doc.elements.length>=1500){notify('В карте уже 1500 объектов');return;}
  patchDoc({elements:[...doc.elements,node]});setSelected([node.id]);
 }
 function updateLayer(id:string,patch:Partial<MapDocument['layers'][number]>){patchDoc({layers:doc.layers.map(l=>l.id===id?{...l,...patch}:l)});}
 function addLayer(){
  const next={id:id(),name:'Новый слой',visible:true,locked:false};
  patchDoc({layers:[...doc.layers,next]});setLayer(next.id);
 }
 function moveLayer(direction:number){
  const from=doc.layers.indexOf(layer),to=from+direction;
  if(to<0||to>=doc.layers.length)return;
  const layers=[...doc.layers];[layers[from],layers[to]]=[layers[to],layers[from]];patchDoc({layers});
 }
 function deleteLayer(){
  if(doc.layers.length<=1||layer.locked)return;
  const layers=doc.layers.filter(l=>l.id!==layer.id);
  patchDoc({layers,elements:doc.elements.filter(n=>n.layerId!==layer.id)});
  setLayer(layers[0].id);setSelected([]);
 }
 function remove(){
  patchDoc({elements:doc.elements.filter(n=>!selected.includes(n.id)||!editable(n.layerId))});setSelected([]);
 }
 function duplicate(paste=false){
  const original=paste?clipboard.current:doc.elements.filter(n=>selected.includes(n.id)&&editable(n.layerId));
  if(!original.length||doc.elements.length+original.length>1500)return;
  const fallback=doc.layers.find(l=>editable(l.id));
  if(!fallback){notify('Выберите видимый незаблокированный слой');return;}
  const groups=new Map<string,string>(),copies=original.map(n=>{
   if(n.groupId&&!groups.has(n.groupId))groups.set(n.groupId,id());
   return {...structuredClone(n),id:id(),groupId:n.groupId?groups.get(n.groupId):undefined,
    x:n.x+doc.gridSize,y:n.y+doc.gridSize,layerId:editable(n.layerId)?n.layerId:fallback.id};
  });
  patchDoc({elements:[...doc.elements,...copies]});setSelected(copies.map(n=>n.id));
 }
 function undo(){history.undo();resetSelection();}
 function redo(){history.redo();resetSelection();}
 function finishPolygon(){
  const distinct=polygon.filter((p,i)=>i===0||Math.hypot(p.x-polygon[i-1].x,p.y-polygon[i-1].y)>2);
  if(distinct.length>=3&&editable(layer.id)){
   const a={x:Math.min(...distinct.map(p=>p.x)),y:Math.min(...distinct.map(p=>p.y))},b={x:Math.max(...distinct.map(p=>p.x)),y:Math.max(...distinct.map(p=>p.y))};
   const n=makeElement('terrain',layer.id,a,b,settings);
   addElement({...n,shape:'polygon',points:distinct.map(p=>({x:p.x-a.x,y:p.y-a.y}))});
  }
  setPolygon([]);
 }
 useEffect(()=>{
  const key=(event:KeyboardEvent)=>{
   if((event.target as Element).closest('input,textarea,select,button')||busy)return;
   const ctrl=event.ctrlKey||event.metaKey,letter=event.key.toLowerCase();
   if(ctrl&&['z','y','d','c','v'].includes(letter)){
    event.preventDefault();
    if(letter==='z'){if(event.shiftKey)redo();else undo();}
    if(letter==='y')redo();
    if(letter==='d')duplicate();
    if(letter==='c')clipboard.current=doc.elements.filter(n=>selected.includes(n.id));
    if(letter==='v')duplicate(true);
   }else if(event.key==='Delete'&&selected.length){event.preventDefault();remove();}
   else if(event.key==='Escape'&&(gestureRef.current||selected.length||polygon.length||calibration)){event.preventDefault();resetSelection();}
   else if(event.key==='Enter'&&tool==='polygon'){event.preventDefault();finishPolygon();}
   else if(!ctrl&&!event.altKey){const match=toolList.find(x=>x[3]&&x[3].toLowerCase()===letter);if(match){event.preventDefault();chooseTool(match[0]);}}
  };
  window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);
 });

 function point(event:React.PointerEvent,raw=false):MapPoint {
  const matrix=svg.current?.getScreenCTM();if(!matrix)return{x:0,y:0};
  const p=new DOMPoint(event.clientX,event.clientY).matrixTransform(matrix.inverse());
  const position=clampToMap({x:(p.x-pan.x)/zoom,y:(p.y-pan.y)/zoom},doc);
  if(raw||!snap||event.altKey||map.grid==='none')return position;
  if(map.grid==='hex')return snapToScene(position,map);
  const size=doc.gridSize,origin=doc.gridOrigin??{x:0,y:0};
  return clampToMap({x:Math.round((position.x-origin.x)/size)*size+origin.x,y:Math.round((position.y-origin.y)/size)*size+origin.y},doc);
 }
 function calibrate(p:MapPoint){
  if(!calibration){setCalibration(p);return;}
  const hex=map.grid==='hex',distance=Math.hypot(p.x-calibration.x,p.y-calibration.y);
  const gridSize=Math.round(distance/(settings.cells*(hex?Math.sqrt(3):1)));
  if(gridSize<20||gridSize>150){notify('Размер клетки должен быть от 20 до 150. Измените длину отрезка или число клеток.');return;}
  patchDoc({gridSize,grid:map.grid==='none'?'square':map.grid,
   gridOrigin:{x:calibration.x-(hex?Math.sqrt(3)*gridSize/2:0),y:calibration.y-(hex?gridSize:0)}});
  setCalibration(null);setTool('select');setGrid(true);
 }
 function placeOpening(p:MapPoint,kind:'door'|'window'){
  let closest:{distance:number;center:MapPoint;direction:MapPoint;length:number}|null=null;
  for(const wall of compileMapWalls(doc)){
   if(wall.kind==='door'||wall.kind==='window')continue;
   const length=Math.hypot(wall.x2-wall.x1,wall.y2-wall.y1);if(length<10)continue;
   const direction={x:(wall.x2-wall.x1)/length,y:(wall.y2-wall.y1)/length},half=Math.min(length,settings.size)/2;
   const along=Math.max(half,Math.min(length-half,(p.x-wall.x1)*direction.x+(p.y-wall.y1)*direction.y));
   const center={x:wall.x1+along*direction.x,y:wall.y1+along*direction.y},distance=Math.hypot(center.x-p.x,center.y-p.y);
   if(!closest||distance<closest.distance)closest={center,direction,distance,length:half};
  }
  if(!closest||closest.distance>Math.max(doc.gridSize,settings.size)){notify('Поставьте проём рядом со стеной');return;}
  const {center,direction,length}=closest;
  addElement(makeElement(kind,layer.id,{x:center.x-direction.x*length,y:center.y-direction.y*length},{x:center.x+direction.x*length,y:center.y+direction.y*length},settings));
 }
 function down(event:React.PointerEvent<SVGSVGElement>){
  if(busy||gestureRef.current||event.button!==0&&event.button!==1)return;
  event.preventDefault();event.currentTarget.focus();
  const target=event.target as Element;
  const hit=doc.elements.find(n=>n.id===target.closest('[data-map-element]')?.getAttribute('data-map-element'));
  const handle=target.getAttribute('data-handle');
  const raw=['calibrate','crop','extract','mask','brush'].includes(tool);
  const p=point(event,raw);
  function start(mode:Gesture['mode'],ids:string[]=[],extra:Partial<Gesture>={}){
   event.currentTarget.setPointerCapture(event.pointerId);
   updateGesture({pointerId:event.pointerId,mode,start:p,current:p,ids,...extra});
  }
  if(tool==='pan'||event.button===1){start('pan',[],{start:{x:event.clientX,y:event.clientY},pan});return;}
  if(preview)return;
  if(tool==='calibrate'){calibrate(p);return;}
  if(tool==='fog-erase'){
   const erased=doc.fogRegions?.findLast(d=>drawingContains(d,p,12/zoom));
   if(erased)patchDoc({fogRegions:doc.fogRegions!.filter(d=>d.id!==erased.id)});
   return;
  }
  if(tool==='fog'||tool==='reveal'){start(tool);return;}
  if(tool==='crop'||tool==='extract'||tool==='mask'){
   const raster=(active?.raster?active:hit?.raster?hit:undefined);
   if(!raster||!editable(raster.layerId)){notify('Выберите видимый незаблокированный слой изображения');return;}
   setSelected([raster.id]);
   start(tool,[raster.id],tool==='mask'?{points:[p]}:{});
   return;
  }
  if(tool==='select'){
   if(handle&&active&&editable(active.layerId)){start(handle==='rotate'?'rotate':'resize',[active.id]);return;}
   if(!hit){if(!event.shiftKey)setSelected([]);start('marquee',event.shiftKey?selected:[]);return;}
   if(!editable(hit.layerId))return;
   const group=hit.groupId?doc.elements.filter(n=>n.groupId===hit.groupId&&editable(n.layerId)).map(n=>n.id):[hit.id];
   const ids=event.shiftKey?(group.every(value=>selected.includes(value))?selected.filter(value=>!group.includes(value)):[...new Set([...selected,...group])]):selected.includes(hit.id)?selected:group;
   setSelected(ids);setLayer(hit.layerId);start('move',ids);
   return;
  }
  if(!editable(layer.id)){notify('Выберите видимый незаблокированный слой');return;}
  if(tool==='polygon'){if(polygon.length<200)setPolygon([...polygon,p]);return;}
  if(tool==='brush'){start('brush',[],{points:[p]});return;}
  if(tool==='door'||tool==='window'){placeOpening(p,tool);return;}
  if(tool==='object'||tool==='text'){addElement(makeElement(tool,layer.id,p,{x:p.x+settings.size,y:p.y+(tool==='text'?30:settings.size)},settings));return;}
  start('draw');
 }
 function sample(g:Gesture,event:React.PointerEvent):Gesture{
  const raw=['crop','extract','mask','brush'].includes(g.mode),current=point(event,raw);
  return {...g,current,points:g.points?extendStroke(g.points,current):undefined};
 }
 function move(event:React.PointerEvent){
  const g=gestureRef.current;if(g?.pointerId!==event.pointerId)return;
  if(g.pan){
   const scale=svg.current?.getScreenCTM()?.a??1;
   setPan({x:g.pan.x+(event.clientX-g.start.x)/scale,y:g.pan.y+(event.clientY-g.start.y)/scale});return;
  }
  updateGesture(sample(g,event));
 }
 function applyRaster(g:Gesture){
  const node=doc.elements.find(n=>n.id===g.ids[0]);if(!node?.raster||!editable(node.layerId))return;
  const erasures=node.raster.erasures??[];
  if(g.mode==='mask'){
   if(erasures.length>=120){notify('На слое уже 120 участков маски');return;}
   const crop=node.raster.crop??fullCrop,width=Math.min(1,settings.size*(crop.w/node.w+crop.h/node.h)/2);
   const stroke={kind:'stroke' as const,points:g.points!.map(p=>rasterPoint(node,p)),width:Math.max(.0001,width)};
   patchDoc({elements:doc.elements.map(n=>n.id===node.id?{...n,raster:{...node.raster!,erasures:[...erasures,stroke]}}:n)});
   return;
  }
  const box=rasterSelection(node,g.start,g.current);if(!box)return;
  const piece=cropRaster(node,box);
  if(piece.w<2||piece.h<2)return;
  if(g.mode==='crop'){patchDoc({elements:doc.elements.map(n=>n.id===node.id?piece:n)});return;}
  if(doc.layers.length>=30||doc.elements.length>=1500||erasures.length>=120){notify('Освободите слой или сократите число участков маски');return;}
  const nextLayer={id:id(),name:'Фрагмент изображения',visible:true,locked:false};
  const layers=[...doc.layers];layers.splice(layers.findIndex(l=>l.id===node.layerId)+1,0,nextLayer);
  const masked={...node,raster:{...node.raster,erasures:[...erasures,{kind:'rect' as const,box}]}};
  const next={...piece,id:id(),layerId:nextLayer.id,groupId:undefined};
  patchDoc({layers,elements:[...doc.elements.map(n=>n.id===node.id?masked:n),next]});
  setLayer(nextLayer.id);setSelected([next.id]);setTool('select');
 }
 function up(event:React.PointerEvent){
  const pending=gestureRef.current;if(pending?.pointerId!==event.pointerId)return;
  updateGesture(null);
  if(pending.mode==='pan')return;
  const g=sample(pending,event),{start,current,mode}=g;
  if(mode==='mask'||mode==='crop'||mode==='extract'){applyRaster(g);return;}
  if(mode==='brush'){
   const points=g.points!,a={x:Math.min(...points.map(p=>p.x)),y:Math.min(...points.map(p=>p.y))},b={x:Math.max(...points.map(p=>p.x)),y:Math.max(...points.map(p=>p.y))};
   addElement({...makeElement('stroke',layer.id,a,b,settings),strokeWidth:settings.size,points:points.map(p=>({x:p.x-a.x,y:p.y-a.y}))});return;
  }
  if(Math.hypot(current.x-start.x,current.y-start.y)<3)return;
  if(mode==='rotate'||mode==='resize'||mode==='move'){commit(transformDocument(doc,g));return;}
  if(mode==='marquee'){
   const left=Math.min(start.x,current.x),right=Math.max(start.x,current.x),top=Math.min(start.y,current.y),bottom=Math.max(start.y,current.y);
   const selectedNodes=doc.elements.filter(n=>editable(n.layerId)&&elementVertices(n).every(p=>p.x>=left&&p.x<=right&&p.y>=top&&p.y<=bottom));
   const groups=new Set(selectedNodes.flatMap(n=>n.groupId?[n.groupId]:[]));
   setSelected([...new Set([...g.ids,...selectedNodes.map(n=>n.id),...doc.elements.filter(n=>n.groupId&&groups.has(n.groupId)&&editable(n.layerId)).map(n=>n.id)])]);
  }
  if(mode==='fog'||mode==='reveal'){
   if((doc.fogRegions?.length??0)>=250){notify('На карте уже 250 областей тумана');return;}
   patchDoc({fogRegions:[...(doc.fogRegions??[]),{id:id(),kind:mode,x:start.x,y:start.y,x2:current.x,y2:current.y,color:outline}]});
  }
  if(mode==='draw')addElement(makeElement(tool as MapElement['kind'],layer.id,start,current,settings));
 }
 function cancel(event:React.PointerEvent){
  if(gestureRef.current?.pointerId===event.pointerId)updateGesture(null);
 }
 function changeZoom(next:number,client?:MapPoint){
  const scale=Math.min(4*mapMagnification(doc),Math.max(.35,next)),matrix=svg.current?.getScreenCTM();
  const anchor=client&&matrix?new DOMPoint(client.x,client.y).matrixTransform(matrix.inverse()):{x:width/2,y:height/2};
  setPan(position=>zoomPan(position,zoom,scale,anchor));setZoom(scale);
 }
 function openSize(){
  const section=sizeSection.current;if(!section)return;
  section.open=true;
  section.scrollIntoView({block:'nearest',inline:'nearest'});
  section.querySelector('input')?.focus({preventScroll:true});
 }

 async function importImage(file?:File){
  if(busy||!file&&!image)return;
  if(doc.layers.length>=30||doc.elements.length>=1500){notify('Освободите слой для изображения');return;}
  setBusy(true);
  try{
   let url=image,dimensions:{width:number;height:number};
   if(file){
    const temporary=URL.createObjectURL(file);
    try{dimensions=await imageDimensions(temporary);}finally{URL.revokeObjectURL(temporary);}
    const uploaded=await upload(file);if(!uploaded)return;
    url=uploaded;
   }else dimensions=await imageDimensions(url);
   const fit=file?'contain':doc.mapFit??scene.mapFit??'cover';
   const scale=fit==='cover'?Math.max(width/dimensions.width,height/dimensions.height):Math.min(width/dimensions.width,height/dimensions.height);
   const w=dimensions.width*scale,h=dimensions.height*scale;
   const visibleWidth=Math.min(w,width),visibleHeight=Math.min(h,height);
   const x=(width-visibleWidth)/2,y=(height-visibleHeight)/2;
   const imageLayer={id:id(),name:file?file.name.slice(0,50):'Фоновое изображение',visible:true,locked:false};
   const node=makeElement('image',imageLayer.id,{x,y},{x:x+visibleWidth,y:y+visibleHeight},settings);
   node.raster={url,crop:fit==='cover'?{x:(w-visibleWidth)/2/w,y:(h-visibleHeight)/2/h,w:visibleWidth/w,h:visibleHeight/h}:undefined};
   commit({...doc,useSceneImage:file?doc.useSceneImage:false,layers:[imageLayer,...doc.layers],elements:[...doc.elements,node]},file?image:'');
   setLayer(imageLayer.id);setSelected([node.id]);setPreview(false);setTool('select');
  }catch{notify('Не удалось открыть изображение. Выберите PNG, JPEG или WebP.');}
  finally{setBusy(false);}
 }
 async function save(){
  if(busy||revision!==history.base)return;
  setBusy(true);
  try{
   const snapshot=mapSnapshotSchema.parse({document:{...doc,version:2},image});
   if(await command({type:'map.save',sceneId:scene.id,mapRevision:history.base,map:snapshot.document,mapImage:snapshot.image})){
    history.markSaved(snapshot,history.base+1);notify('Карта опубликована на столе');
   }
  }catch(error){notify(error instanceof Error?error.message:'Не удалось опубликовать карту');}
  finally{setBusy(false);}
 }
 async function exportImage(png:boolean){
  if(!svg.current)return;
  try{
   if(!png){downloadMap(await mapSvg(svg.current,width,height),'lucifer-map.svg');return;}
   const exportWidth=Math.round(width*pngScale),exportHeight=Math.round(height*pngScale);
   const blob=await mapSvg(svg.current,width,height,exportWidth,exportHeight);
   const canvas=await rasterizeMap(blob,exportWidth,exportHeight);
   const output=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/png'));
   if(!output)throw new Error('Не удалось создать PNG');
   downloadMap(output,'lucifer-map-'+exportWidth+'.png');
  }catch(error){notify(error instanceof Error?error.message:'Не удалось экспортировать изображение');}
 }
 function newMap(){
  const fresh={...blankMap(doc.gridSize),...mapSize(doc),grid:map.grid,distance:map.distance,unit:map.unit,fog:false,visionMode:'shared' as const};
  history.discardRecovery();replace({document:fresh,image:''});
 }

 const oldMap=history.base!==revision;
 const draftNode=gesture?.mode==='draw'?makeElement(tool as MapElement['kind'],layer.id,gesture.start,gesture.current,settings,'preview'):null;
 const cropNode=(gesture?.mode==='crop'||gesture?.mode==='extract')?doc.elements.find(n=>n.id===gesture.ids[0]):undefined;
 const cropBox=cropNode&&gesture?rasterSelection(cropNode,gesture.start,gesture.current):null;
 const showRect=gesture&&(gesture.mode==='marquee'||gesture.mode==='fog');
 return <Modal title="Редактор карт" subtitle={scene.name} actions={
    <div className="editor-history">
     <button type="button" aria-label="Отменить изменение карты" title="Ctrl+Z" disabled={busy||!history.canUndo} onClick={undo}><Undo2 size={16}/></button>
     <button type="button" aria-label="Повторить изменение карты" title="Ctrl+Shift+Z" disabled={busy||!history.canRedo} onClick={redo}><Redo2 size={16}/></button>
     <span role="status" className={history.dirty?'editor-unsaved':''}>{history.dirty?'Черновик':'Сохранено'}</span>
    </div>
  } onClose={()=>{if(!busy&&history.flush())onClose();}} full>
  <div className="map-editor" aria-busy={busy}>
   <div className="editor-top">
    <div className="editor-top-actions">
     <button title="Создать карту" aria-label="Создать карту" className="secondary" type="button" disabled={busy} onClick={newMap}><Plus size={17}/><span>Создать карту</span></button>
     <button title="Загрузить изображение" aria-label="Загрузить изображение" className="secondary" type="button" disabled={busy} onClick={()=>imageInput.current?.click()}><Upload size={17}/><span>Загрузить изображение</span></button>
     <MapEditorDocuments worldId={worldId} sceneId={scene.id} floorId={scene.viewFloorId} title={scene.name} scope={scope} revision={revision} snapshot={history.draft}
      upload={upload} replace={replace} notify={notify} exportImage={exportImage} pngDouble={pngScale===2}/>
     <button title="Глазами игрока" aria-label="Глазами игрока" className={'secondary'+(preview?' active':'')} type="button" aria-pressed={preview} onClick={()=>{updateGesture(null);setPreview(!preview);}}><Eye size={17}/><span>Глазами игрока</span></button>
     <button className="primary ts-button" type="button" onClick={()=>void save()} disabled={busy||oldMap||!!history.recovery}><Save size={16}/>{busy?'Подождите…':'Опубликовать'}</button>
    </div>
   </div>
   {history.recovery&&<div className="editor-recovery">{history.recovery.revision===revision?'Найден локальный черновик.':'Найден черновик от предыдущей версии.'}<button type="button" onClick={()=>{resetSelection();history.restoreRecovery();}}>Восстановить</button><button type="button" onClick={history.discardRecovery}>Отклонить</button></div>}
   {oldMap&&<div className="editor-recovery">Карта на столе изменилась.<button type="button" onClick={()=>{resetSelection();history.reload(snapshotSceneMap(scene),revision);}}>Открыть карту со стола</button></div>}
   {notice&&<div className="editor-message" role="status">{notice}</div>}
   {preview&&<div className="editor-preview-banner">Предпросмотр для игрока
    {owners.length>1&&<label>От лица<select value={viewer} onChange={e=>setPreviewOwner(e.target.value)}>{owners.map(([owner,name])=><option value={owner} key={owner}>{name}</option>)}</select></label>}
   </div>}
   <div className="editor-workspace">
    <nav className="editor-tools" aria-label="Инструменты редактора карт">{toolGroups.map((group,index)=><div className="editor-tool-group" key={index}>{group.map(([value,label,Icon,key])=><button type="button" key={value} className={tool===value&&!preview?'active':''} aria-pressed={tool===value&&!preview} aria-label={label} title={label+(key?' ('+key+')':'')} onClick={()=>chooseTool(value)}><Icon size={17}/><span>{label}</span>{key&&<kbd>{key}</kbd>}</button>)}</div>)}</nav>
    <div className="editor-canvas-wrap">
     {scene.referenceImage&&<details className="editor-reference"><summary>Рисунок локации</summary>
      {/* eslint-disable-next-line @next/next/no-img-element -- editor reference may be a private campaign asset. */}
      <img src={scene.referenceImage} alt="Рисунок локации для разметки этажей"/>
     </details>}
     <svg ref={svg} viewBox={'0 0 '+width+' '+height} className={'editor-canvas editor-tool-'+tool} tabIndex={0} aria-label="Холст редактора карт"
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={cancel} onLostPointerCapture={cancel}
      onDoubleClick={()=>{if(tool==='polygon'&&!preview)finishPolygon();}} onWheel={e=>{if(e.ctrlKey)changeZoom(zoom*Math.exp(-e.deltaY*.002),{x:e.clientX,y:e.clientY});}}>
      <rect width={width} height={height} fill="#101b18" data-editor-only="true"/>
      <g data-editor-viewport="true" transform={'translate('+pan.x+' '+pan.y+') scale('+zoom+')'}>
       <BoardArtwork scene={map} prefix="editor-map"/>
       <g data-editor-only="true" pointerEvents="none">
        <SceneLighting scene={map} prefix="editor"/>
        {gridVisible&&<GridArtwork scene={map} id="editor-grid"/>}
        <FogArtwork scene={previewScene} userId={viewer} id="editor-fog" gm={!preview}/>
        {visibleTokens.map(t=><g key={t.id} transform={'translate('+t.x+' '+t.y+')'} aria-label={t.name}>
         <circle r={Math.min(27,doc.gridSize*.4)} fill={t.color} stroke="#f2ebd7" strokeWidth="2"/>
         <text y={doc.gridSize*.65} fill="#fff3d0" textAnchor="middle" fontSize="16">{t.name}</text>
        </g>)}
        {!preview&&<>
         {draftNode&&<g opacity=".75"><ElementArtwork node={draftNode} prefix="editor-map"/></g>}
         {polygon.length>0&&<><polyline points={pointList(polygon)} fill="#8ca96b44" stroke={outline} strokeWidth="4"/>{polygon.map((p,i)=><circle key={i} cx={p.x} cy={p.y} r="6" fill={outline}/>)}</>}
         {calibration&&<circle cx={calibration.x} cy={calibration.y} r="8" stroke={outline} strokeWidth="3" fill="none"/>}
         {showRect&&<rect x={Math.min(gesture.start.x,gesture.current.x)} y={Math.min(gesture.start.y,gesture.current.y)} width={Math.abs(gesture.start.x-gesture.current.x)} height={Math.abs(gesture.start.y-gesture.current.y)} fill="#b8cd9022" stroke={outline} strokeWidth="2"/>}
         {gesture?.mode==='reveal'&&<circle cx={gesture.start.x} cy={gesture.start.y} r={Math.hypot(gesture.current.x-gesture.start.x,gesture.current.y-gesture.start.y)} fill="#b8cd9022" stroke={outline} strokeWidth="2"/>}
         {cropNode&&cropBox&&<polygon points={pointList(rasterSelectionPolygon(cropNode,cropBox))} fill="#b8cd9022" stroke={outline} strokeWidth="3"/>}
         {gesture?.points&&(gesture.mode==='brush'||gesture.mode==='mask')&&<polyline points={pointList(gesture.points)} fill="none" stroke={gesture.mode==='brush'?settings.color:outline} strokeWidth={settings.size} strokeLinecap="round" strokeLinejoin="round" opacity=".75"/>}
        </>}
       </g>
       {!preview&&<g data-editor-only="true">{shown.elements.filter(n=>selected.includes(n.id)).map(n=><g key={n.id} transform={'translate('+n.x+' '+n.y+') rotate('+n.rotation+' '+n.w/2+' '+n.h/2+')'}>
        <rect x="-4" y="-4" width={n.w+8} height={n.h+8} stroke={outline} strokeWidth="3" fill="none" strokeDasharray="9 5" pointerEvents="none"/>
        {selected.length===1&&tool==='select'&&editable(n.layerId)&&<><rect data-handle="resize" x={n.w-8} y={n.h-8} width="16" height="16" fill={outline}/><circle data-handle="rotate" cx={n.w/2} cy="-24" r="9" fill={outline}/></>}
       </g>)}</g>}
      </g>
     </svg>
     <div className="editor-canvas-controls">
      <button type="button" aria-label="Уменьшить холст" onClick={()=>changeZoom(zoom/1.3)}><ZoomOut size={16}/></button><span>{Math.round(zoom*100)}%</span>
      <button type="button" aria-label="Увеличить холст" onClick={()=>changeZoom(zoom*1.3)}><ZoomIn size={16}/></button>
      <button type="button" aria-label="Показать весь холст" onClick={()=>{setZoom(1);setPan({x:0,y:0});}}><Focus size={16}/></button>
      <button type="button" aria-label="Привязка к сетке" aria-pressed={snap} className={snap?'active':''} onClick={()=>setSnap(!snap)}><Magnet size={16}/></button>
      <button type="button" aria-label="Показывать сетку" aria-pressed={gridVisible} className={gridVisible?'active':''} onClick={()=>setGrid(!gridVisible)}><Square size={15}/></button>
     </div>
     <button type="button" className="editor-canvas-caption editor-map-size" onClick={openSize} aria-label="Изменить размер карты" title="Размер и масштаб карты">{width} × {height} · {map.grid==='none'?'без сетки':map.gridSize+' на клетку'}</button>
    </div>
    <MapEditorInspector doc={doc} layer={layer} active={active} selection={selected} tool={tool} title={toolList.find(([key])=>key===tool)![1]} settings={settings}
     background={!!image} sizeSection={sizeSection} chooseLayer={setLayer} newLayer={addLayer} moveLayer={moveLayer} deleteLayer={deleteLayer} updateLayer={updateLayer} patchDoc={patchDoc} patchNode={patchNodes}
     updateSettings={patch=>setSettings(s=>({...s,...patch}))} duplicate={()=>duplicate()} remove={remove} group={enabled=>patchNodes({groupId:enabled?id():undefined})}
     promote={()=>void importImage()} objectPreview={asset=>({...makeElement('object',layer.id,{x:0,y:0},{x:80,y:80},settings,asset),asset})}/>
   </div>
   <input ref={imageInput} hidden type="file" aria-label="Файл изображения карты" accept="image/png,image/jpeg,image/webp"
    onChange={e=>{const file=e.currentTarget.files?.[0];e.currentTarget.value='';if(file)void importImage(file);}}/>
  </div>
 </Modal>;
}
