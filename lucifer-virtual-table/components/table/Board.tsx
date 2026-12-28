'use client';
import { useCallback,useLayoutEffect,useEffect,useId,useMemo,useRef,useState } from 'react';
import { MousePointer2,Hand,Ruler,BrickWall,MapPin,Pencil,CircleDashed,ScanEye,CloudFog,Undo2,Minus,Plus,Maximize2,Minimize2,Focus,LockKeyhole,Eraser,Trash2 } from 'lucide-react';
import type { Scene,Command,Drawing,Token,WorldState } from '../../lib/game/types';
import {clampToMap,mapMagnification,mapSize,zoomPan} from '../../lib/game/map-space';
import {floorMap,groundFloor} from '../../lib/game/floors';
import {floorOpenings,zoneSlice} from '../../lib/game/floor-geometry';
import {finalTokenMove,startTokenDrag,updateTokenDrag,type TokenDrag} from '../../lib/game/token-drag';
import type {DragUpdate,LiveToken} from '../../lib/game/live';
import type {CombatEffect} from '../../lib/game/combat-types';
import {effectVisual} from '../../lib/game/combat-visuals';
import {mapDistance,movementLeft,movementProblem} from '../../lib/game/movement';
import {finishers} from './finisher-art';
import {TokenHealthRing} from './TokenHealthRing';
import {waterAt} from '../../lib/game/water';
import {useCombatHealth} from './use-combat-health';
import BattleEffects,{AreaOutline,BattleFinishers} from './BattleEffects';
import {visibleFxTokens,zoneProfile} from './battle-fx-scene';
import {fxPalette} from './battle-fx-art';
import {BoardArtwork,FogArtwork,GridArtwork,WaterArtwork,waterOutlines} from './BoardLayers';
import SceneLighting from './SceneLighting';
import {TimeOfDayControl,type Daylight} from './TimeOfDayControl';
import {portraitForToken} from '../../lib/game/models';
import {areaTemplate,areaCoverage} from '../../lib/game/area';
import {mapDrawings,drawingContains,drawingNames} from '../../lib/game/drawings';
import {vitalityLabel} from '../../lib/game/vitality';
import type {AreaAim} from './BattlePanel';
import dynamic from 'next/dynamic';
import Image from 'next/image';
import {useIsMobile} from '../../hooks/use-mobile';
const Map3D=dynamic(()=>import('./Map3D'),{ssr:false});
type Point={x:number;y:number};
const NAVIGATION=[{id:'select',icon:MousePointer2,label:'Выбор токена',key:'V'},{id:'pan',icon:Hand,label:'Перемещение карты',key:'H'},{id:'ruler',icon:Ruler,label:'Измерить расстояние',key:'R'},{id:'ping',icon:MapPin,label:'Указать на карте',key:'P'}];
const DRAWING=[{id:'line',icon:Pencil,label:'Нарисовать линию',key:'B'},{id:'circle',icon:CircleDashed,label:'Шаблон области',key:'C'},{id:'reveal',icon:ScanEye,label:'Открыть туман',key:'O'},{id:'fog',icon:CloudFog,label:'Закрыть область',key:'F'},{id:'wall',icon:BrickWall,label:'Стена или преграда',key:'W'},{id:'erase',icon:Eraser,label:'Ластик областей и тумана',key:'E'}];
const TOOLS=[...NAVIGATION,...DRAWING];
export function Portrait({token,size=42}:{token:Pick<Token,'portrait'|'portraitAsset'|'color'|'name'>;size?:number}){return <span className="portrait" style={{width:size,height:size,borderColor:token.color,backgroundColor:token.color+'25'}}><Image unoptimized width={size} height={size} src={portraitForToken(token)} alt={token.name} draggable={false}/></span>;}
export default function Board({worldId,scene,location,daylight,floorControls,markers,onMarker,overlay,fullscreenTools,onFloor,gm,userId,paused,selected,onSelect,onSheet,command,ping,playerPreview,remotePing,liveTokens={},onDrag,revokedDrag,focusToken,combat,systemId,onError,heldForDice,effects=[],aiming=false,aim,areaAim,onCancelAim,onTarget}:{worldId:string;scene:Scene;location:Scene;daylight:Daylight;floorControls:React.ReactNode;markers:{id:string;title:string;x:number;y:number}[];onMarker:(id:string)=>void;overlay?:React.ReactNode;fullscreenTools?:React.ReactNode;onFloor:(id:string)=>void;gm:boolean;userId:string;paused:boolean;selected:string|null;onSelect:(id:string|null)=>void;onSheet:(id:string)=>void;command:(c:Command)=>Promise<boolean>;ping:(p:Point)=>void;playerPreview:boolean;remotePing?:Point & {id:string}|null;liveTokens?:Record<string,LiveToken>;onDrag?:(update:DragUpdate)=>void;revokedDrag?:{id:string;gestureId:string}|null;focusToken?:{tokenId:string};combat?:WorldState['combat'];systemId?:string;onError?:(message:string)=>void;heldForDice?:string;effects?:CombatEffect[];aiming?:boolean;aim?:{id?:string;x:number;y:number}|null;areaAim?:AreaAim|null;onCancelAim?:()=>void;onTarget?:(point:{id?:string;x:number;y:number})=>void}){
 const [viewMode,setViewMode]=useState<'2d'|'iso'|'3d'>('2d');
 const viewKey=`lvt-view:${userId}:${worldId}`;
 useEffect(()=>{
  let saved:string|null=null;
  try{saved=localStorage.getItem(viewKey);}catch{/* Storage may be disabled. */}
  // eslint-disable-next-line react-hooks/set-state-in-effect -- Read this player's local preference after hydration or a campaign change.
  setViewMode(saved==='iso'||saved==='3d'?saved:'2d');
 },[viewKey]);
 const board=useRef<HTMLDivElement>(null),[expanded,setExpanded]=useState(false),viewport=useRef<{x:number;y:number;focus:HTMLElement|null}|null>(null);
 const svg=useRef<SVGSVGElement>(null),fxAnchor=useRef<SVGGElement>(null),artAnchor=useRef<SVGGElement>(null);
 const waterAnchor=useRef<SVGGElement>(null),waterHighlight=useRef<SVGGElement>(null);
 const [tool,setTool]=useState('select'),[zoom,setZoom]=useState(1),[lastPing,setLastPing]=useState<Point|null>(null);
 const camera=useRef({x:0,y:0,zoom:1});
 const inverseScreen=useRef<DOMMatrix|null>(null);
 const touches=useRef(new Map<number,Point>());
 const pinch=useRef<{ids:[number,number];span:number;world:Point;zoom:number}|null>(null);
 const multiTouch=useRef(false);
 type Press={target:Element;clientX:number;clientY:number;pointerId:number;shiftKey:boolean;pointerType:string};
 const touchPress=useRef<Press|null>(null);
 const dragElement=useRef<SVGGElement|null>(null),centered=useRef<typeof focusToken>(undefined);
 const liveFog=scene.fog&&scene.visionMode!=='manual';
 const setCamera=useCallback((view:{x:number;y:number;zoom:number})=>{
  camera.current=view;
  const transform=`translate(${view.x} ${view.y}) scale(${view.zoom})`;
  for(const layer of [fxAnchor,artAnchor,waterAnchor,waterHighlight])layer.current?.setAttribute('transform',transform);
 },[]);
 const [gesture,setGesture]=useState<{pointerId:number;start:Point;current:Point;pan?:Point}|null>(null);
 const tokenDrag=useRef<TokenDrag|null>(null),[tokenPreview,setTokenPreview]=useState<TokenDrag|null>(null),[placement,setPlacement]=useState<TokenDrag|null>(null);
 const {width,height}=mapSize(scene.mapData);
 const isMobile=useIsMobile(800);
 const frameWidth=isMobile?Math.min(width,height*.82):width;
 const viewBox=`${(width-frameWidth)/2} 0 ${frameWidth} ${height}`;
 const waterShapes=useMemo(()=>waterOutlines(scene.mapData),[scene.mapData]);
 useLayoutEffect(()=>{
  setCamera(camera.current);
 },[viewMode,waterShapes.length,setCamera]);
 const gasFootprints=useMemo(()=>{
  if(viewMode!=='2d')return [];
  const floorId=scene.viewFloorId??groundFloor;
  return (location.floorZones??[]).flatMap(zone=>{
   const strips=zoneSlice(location,zone,floorId);
   if(!strips.length)return [];
   const path=strips.map(({x,y,width,height})=>`M ${x} ${y} h ${width} v ${height} h ${-width} Z`).join(' ');
   const palette=fxPalette[zoneProfile(zone).tone];
   return [{id:zone.id,name:zone.name,path,color:palette.shade}];
  });
 },[location,scene.viewFloorId,viewMode]);
 const artId=useId(),floorArtwork=useRef<SVGSVGElement>(null),otherArtwork=useRef<HTMLDivElement>(null),drawings=mapDrawings(scene);
 function previewToken(next:TokenDrag|null){
  if(!next&&dragElement.current&&tokenDrag.current){
   const {x,y}=tokenDrag.current.origin;
   dragElement.current.style.transform=`translate(${x}px, ${y}px)`;
  }
  tokenDrag.current=next;
  if(!next)dragElement.current=null;
  setTokenPreview(next);
 }
 function paintDrag(next:TokenDrag){
  const tracked=tokenDrag.current;
  tokenDrag.current=next;
  if(!liveFog&&dragElement.current)dragElement.current.style.transform=`translate(${next.current.x}px, ${next.current.y}px)`;
  const waterMode=(p:Point)=>waterAt(scene,{...p,altitude:scene.tokens.find(t=>t.id===next.id)?.altitude})?.mode;
  if(liveFog||tracked?.error!==next.error||waterMode(next.current)!==waterMode(tracked?.current??next.origin))setTokenPreview(next);
 }
 const finishDrag=useCallback((g:TokenDrag)=>onDrag?.({id:g.id,sceneId:g.sceneId,floorId:g.floorId,gestureId:g.gestureId,seq:g.seq+1,...g.current,phase:'end'}),[onDrag]);
 async function placeToken(g:TokenDrag){
  const move=finalTokenMove(g);
  if(!move){
   if(g.error)onError?.(g.error);
   finishDrag(g);return;
  }
  setPlacement(g);
  try{await command(move);}finally{
   finishDrag(g);
   setPlacement(previous=>previous?.gestureId===g.gestureId?null:previous);
  }
 }
 useEffect(()=>{
  setCamera({x:0,y:0,zoom:1});
  // eslint-disable-next-line react-hooks/set-state-in-effect -- Reset the displayed zoom on a scene or floor change.
  setZoom(1);setGesture(null);
  touches.current.clear();pinch.current=null;multiTouch.current=false;touchPress.current=null;
  if(tokenDrag.current)finishDrag(tokenDrag.current);
  previewToken(null);
 },[worldId,scene.id,scene.viewFloorId,finishDrag,setCamera]);
 useEffect(()=>{
  if(!focusToken||centered.current===focusToken||viewMode!=='2d')return;
  const token=scene.tokens.find(t=>t.id===focusToken.tokenId);
  if(!token)return;
  centered.current=focusToken;
  const next=Math.max(camera.current.zoom,1.25);
  setCamera({x:width/2-token.x*next,y:height/2-token.y*next,zoom:next});
  setZoom(next);
 },[focusToken,viewMode,width,height,scene.tokens,setCamera]);
 useEffect(()=>{if(revokedDrag&&tokenDrag.current?.gestureId===revokedDrag.gestureId)previewToken(null);},[revokedDrag]);
 const cancelGesture=useCallback((pointerId?:number)=>{
  const g=tokenDrag.current;
  if(g&&(pointerId===undefined||g.pointerId===pointerId)){finishDrag(g);previewToken(null);}
  if(gesture&&(pointerId===undefined||gesture.pointerId===pointerId))setGesture(null);
 },[finishDrag,gesture]);
 // eslint-disable-next-line react-hooks/set-state-in-effect -- Synchronizes UI with a browser/WebGL or room subscription lifecycle.
 useEffect(()=>{if(!remotePing)return;setLastPing(remotePing);const timer=setTimeout(()=>setLastPing(null),2000);return()=>clearTimeout(timer);},[remotePing]);
 useEffect(()=>{function key(e:KeyboardEvent){if((e.target as HTMLElement).matches('input,textarea,select')||document.querySelector('dialog[open]'))return;if(viewMode!=='2d'&&['KeyW','KeyA','KeyS','KeyD'].includes(e.code))return;const found=TOOLS.find(t=>t.key.toLowerCase()===e.key.toLowerCase());if(found){e.preventDefault();if(found.id==='erase')onCancelAim?.();setTool(found.id);}if(e.key==='Escape'){cancelGesture();onCancelAim?.();onSelect(null);}if(e.key==='0'){setCamera({x:0,y:0,zoom:1});setZoom(1);}}window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);},[onSelect,cancelGesture,viewMode,onCancelAim,setCamera]);
 useEffect(()=>{const changed=()=>{if(!document.fullscreenElement){setExpanded(false);requestAnimationFrame(()=>{if(viewport.current){window.scrollTo(viewport.current.x,viewport.current.y);viewport.current.focus?.focus({preventScroll:true});}});}};const key=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!e.defaultPrevented&&!document.fullscreenElement&&!document.querySelector('dialog[open]'))setExpanded(false);};document.addEventListener('fullscreenchange',changed);window.addEventListener('keydown',key);return()=>{document.removeEventListener('fullscreenchange',changed);window.removeEventListener('keydown',key);};},[]);
 async function toggleFullscreen(){if(expanded){if(document.fullscreenElement===board.current)await document.exitFullscreen();setExpanded(false);requestAnimationFrame(()=>{if(viewport.current){window.scrollTo(viewport.current.x,viewport.current.y);viewport.current.focus?.focus({preventScroll:true});}});return;}viewport.current={x:window.scrollX,y:window.scrollY,focus:document.activeElement as HTMLElement};setExpanded(true);if(matchMedia('(max-width: 800px)').matches)return;try{await board.current?.requestFullscreen?.();}catch{/* Embedded browsers still get a viewport-filling scene. */}}
 async function showNote(id:string){if(expanded)await toggleFullscreen();onMarker(id);}
 async function openSheet(id:string){if(playerPreview)return;if(expanded)await toggleFullscreen();onSheet(id);}
 const visibleGM=gm&&!playerPreview;
 const presentation=useCombatHealth(JSON.stringify([worldId,scene.id,scene.viewFloorId??groundFloor,visibleGM,playerPreview]),
  scene.tokens,combat?.effects??effects,heldForDice,systemId==='d20');
 const [hover,setHover]=useState<Point|null>(null);
 const previewActor=areaAim&&scene.tokens.find(t=>t.id===areaAim.actorId);
 const template=areaAim&&previewActor?areaTemplate(scene,previewActor,(aiming?hover:null)??aim,areaAim.action):null;
 const lastAction=effects.findLast(e=>['slash','claw','hammer','arrow'].includes(effectVisual(e).style));
 const fxTokens=visibleFxTokens(scene.tokens,scene.viewFloorId??groundFloor,visibleGM)
  .filter(token=>liveTokens[token.id]?.visible!==false);
 const strike=lastAction?.results.find(r=>r.finisher)?.finisher;
 const actorId=lastAction?.actorId,actionId=lastAction?.id,createdAt=lastAction?.createdAt;
 const dx=lastAction?lastAction.to.x-lastAction.from.x:0,dy=lastAction?lastAction.to.y-lastAction.from.y:0;
 useEffect(()=>{
  if(!actorId||!createdAt||viewMode!=='2d'||matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  const elapsed=Date.now()-createdAt;
  const style=strike&&finishers[strike],duration=style?style.impact*1000+350:460;
  if(elapsed>=duration)return;
  const figure=svg.current?.querySelector('[data-token="'+CSS.escape(actorId)+'"] .token-figure');
  const distance=Math.hypot(dx,dy)||1;
  const shift=style?.melee?32:16;
  const motion=figure?.animate([
   {transform:'translate(0, 0)'},
   {transform:'translate('+dx/distance*shift+'px, '+dy/distance*shift+'px)',offset:style?style.impact*1000/duration:.32},
   {transform:'translate(0, 0)'}
  ],{duration,delay:-Math.max(0,elapsed),easing:'ease-out'});
  return()=>motion?.cancel();
 },[actionId,actorId,createdAt,dx,dy,strike,viewMode]);
 function erase(id:string){void command({type:'drawing.delete',sceneId:scene.id,id});}

 function screenPoint(client:Point){
  const inverse=inverseScreen.current??svg.current?.getScreenCTM()?.inverse();
  return inverse?new DOMPoint(client.x,client.y).matrixTransform(inverse):{x:0,y:0};
 }
 const limitZoom=(value:number)=>Math.min(2.5*mapMagnification(scene.mapData),Math.max(Math.min(.6,frameWidth/width),value));
 function changeZoom(next:number,client?:Point){
  const view=camera.current,scale=limitZoom(next);
  const anchor=client?screenPoint(client):{x:width/2,y:height/2};
  setCamera({...zoomPan(view,view.zoom,scale,anchor),zoom:scale});
  setZoom(scale);
 }
 function point(e:Pick<Press,'clientX'|'clientY'>):Point{
  const p=screenPoint({x:e.clientX,y:e.clientY}),view=camera.current;
  return {x:(p.x-view.x)/view.zoom,y:(p.y-view.y)/view.zoom};
 }
 function movementContext(id:string){return {scene,location,token:scene.tokens.find(t=>t.id===id),gm:visibleGM,userId,paused,combat,systemId};}
 function down(e:React.PointerEvent){
  if(e.button!==0)return;
  if(!touches.current.size)inverseScreen.current=svg.current?.getScreenCTM()?.inverse()??null;
  const press={target:e.target as Element,clientX:e.clientX,clientY:e.clientY,pointerId:e.pointerId,shiftKey:e.shiftKey,pointerType:e.pointerType};
  e.currentTarget.setPointerCapture(e.pointerId);
  if(e.pointerType!=='touch'){begin(press);return;}
  touches.current.set(e.pointerId,{x:e.clientX,y:e.clientY});
  if(touches.current.size===1&&!multiTouch.current){touchPress.current=press;return;}
  if(touches.current.size!==2||multiTouch.current)return;
  multiTouch.current=true;touchPress.current=null;
  cancelGesture();
  const [[first,a],[second,b]]=[...touches.current];
  const middle=screenPoint({x:(a.x+b.x)/2,y:(a.y+b.y)/2}),view=camera.current;
  pinch.current={ids:[first,second],span:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y)),
   world:{x:(middle.x-view.x)/view.zoom,y:(middle.y-view.y)/view.zoom},zoom:view.zoom};
 }
 function endTouch(pointerId:number){
  if(!touches.current.delete(pointerId))return false;
  if(pinch.current?.ids.includes(pointerId)){pinch.current=null;setZoom(camera.current.zoom);}
  const consumed=multiTouch.current;
  if(!touches.current.size)multiTouch.current=false;
  return consumed;
 }
 function begin(e:Press,tap=false){
  if(tokenDrag.current||gesture)return;
  const raw=point(e),p=clampToMap(raw,scene.mapData);
  if(aiming&&!playerPreview){
   const id=(e.target as Element).closest('[data-token]')?.getAttribute('data-token');
   onTarget?.({...p,...(id?{id}:{})});setHover(null);return;
  }
  if(tool==='erase'&&visibleGM){const drawing=drawings.findLast(d=>drawingContains(d,p,14/zoom));if(drawing)erase(drawing.id);return;}
  const wallId=(e.target as Element).closest('[data-wall]')?.getAttribute('data-wall');
  if(wallId&&visibleGM){void command({type:'wall.toggle',id:wallId});return;}
  if(tool==='ping'&&!playerPreview){ping(p);setLastPing(p);setTimeout(()=>setLastPing(null),2000);return;}
  const id=(e.target as Element).closest('[data-token]')?.getAttribute('data-token');
  if(id&&tool==='select'){
   onSelect(id);
   const context=movementContext(id);
   const token=context.token;
   if(tap||playerPreview||!token||(!visibleGM&&token.ownerId!==userId)||placement?.id===id)return;
   const problem=movementProblem(context,token,[]);
   if(problem){onError?.(problem.message);return;}
   const live=liveTokens[id],origin=visibleGM&&live?.visible&&live.sceneId===scene.id?{x:live.x!,y:live.y!}:{x:token.x,y:token.y};
   const g=startTokenDrag(scene,token,e.pointerId,raw,origin,combat);
   dragElement.current=e.target.closest<SVGGElement>('[data-token]');
   previewToken(g);
   onDrag?.({id,sceneId:scene.id,floorId:g.floorId,gestureId:g.gestureId,seq:0,...origin,phase:'move'});
   return;
  }
  if(!tap&&(tool==='pan'||e.shiftKey||tool==='select'&&e.pointerType==='touch')){setGesture({pointerId:e.pointerId,start:{x:e.clientX,y:e.clientY},current:p,pan:{...camera.current}});return;}
  if(tool==='select'){onSelect(null);return;}
  if(tap||['line','circle','reveal','fog','wall'].includes(tool)&&!visibleGM)return;
  setGesture({pointerId:e.pointerId,start:p,current:p});
 }
 function move(e:React.PointerEvent){
  if(touches.current.has(e.pointerId)){
   touches.current.set(e.pointerId,{x:e.clientX,y:e.clientY});
   const tracking=pinch.current;
   if(tracking){
    const [a,b]=tracking.ids.map(id=>touches.current.get(id)!);
    const at=screenPoint({x:(a.x+b.x)/2,y:(a.y+b.y)/2});
    const scale=limitZoom(tracking.zoom*Math.hypot(a.x-b.x,a.y-b.y)/tracking.span);
    setCamera({x:at.x-tracking.world.x*scale,y:at.y-tracking.world.y*scale,zoom:scale});
    return;
   }
   if(multiTouch.current)return;
   const press=touchPress.current;
   if(press?.pointerId===e.pointerId){
    if(Math.hypot(press.clientX-e.clientX,press.clientY-e.clientY)<6)return;
    touchPress.current=null;
    if(aiming||['ping','erase'].includes(tool)||press.target.closest('[data-wall]'))return;
    begin(press);
   }
  }
  if(aiming&&!playerPreview){setHover(clampToMap(point(e),scene.mapData));return;}
  const g=tokenDrag.current;
  if(g?.pointerId===e.pointerId){
   const next=updateTokenDrag(g,point(e),movementContext(g.id));
   if(next.seq!==g.seq||next.error!==g.error)paintDrag(next);
   if(next.seq!==g.seq)onDrag?.({id:g.id,sceneId:g.sceneId,floorId:g.floorId,gestureId:g.gestureId,seq:next.seq,...next.current,path:next.path,phase:'move'});
   return;
  }
  if(gesture?.pointerId!==e.pointerId)return;
  if(gesture.pan){
   const scale=inverseScreen.current?.a??svg.current?.getScreenCTM()?.inverse().a??1;
   setCamera({x:gesture.pan.x+(e.clientX-gesture.start.x)*scale,y:gesture.pan.y+(e.clientY-gesture.start.y)*scale,zoom:camera.current.zoom});return;
  }
  setGesture({...gesture,current:clampToMap(point(e),scene.mapData)});
 }
 function up(e:React.PointerEvent){
  if(touches.current.size<=1)inverseScreen.current=null;
  if(endTouch(e.pointerId))return;
  const press=touchPress.current;
  if(press?.pointerId===e.pointerId){
   touchPress.current=null;begin(press,true);return;
  }
  const g=tokenDrag.current;
  if(g?.pointerId===e.pointerId){
   previewToken(null);
   void placeToken(updateTokenDrag(g,point(e),movementContext(g.id)));
   return;
  }
  if(gesture?.pointerId!==e.pointerId)return;
  setGesture(null);
  if(gesture.pan)return;
  const end=clampToMap(point(e),scene.mapData),start=gesture.start;
  if(Math.hypot(end.x-start.x,end.y-start.y)<=3)return;
  if(tool==='wall'){void command({type:'wall.add',wall:{id:crypto.randomUUID(),x1:start.x,y1:start.y,x2:end.x,y2:end.y,open:false}});return;}
  if(['line','circle','reveal','fog'].includes(tool))void command({type:'drawing.add',drawing:{id:crypto.randomUUID(),kind:tool,x:start.x,y:start.y,x2:end.x,y2:end.y,color:'#e3a45f'}});
 }
 function cancelPointer(id:number){
  if(touches.current.size<=1)inverseScreen.current=null;
  endTouch(id);
  if(touchPress.current?.pointerId===id)touchPress.current=null;
  cancelGesture(id);
 }
 const draw=(d:Drawing,key:string)=>d.kind==='line'?<line key={key} x1={d.x} y1={d.y} x2={d.x2} y2={d.y2} stroke={d.color} strokeWidth="5" strokeLinecap="round"/>:d.kind==='circle'?<circle key={key} cx={d.x} cy={d.y} r={Math.hypot(d.x2-d.x,d.y2-d.y)} fill={d.color+'22'} stroke={d.color} strokeWidth="4" strokeDasharray="10 7"/>:null;
 function localPosition(id:string){
  const movement=tokenPreview??placement;
  return movement?.id===id&&movement.sceneId===scene.id?movement.current:null;
 }
 const visionScene=useMemo(()=>({...scene,tokens:scene.tokens.map(t=>{
  const live=liveTokens[t.id],movement=tokenPreview??placement;
  const local=movement?.id===t.id&&movement.sceneId===scene.id?movement.current:null;
  return local?{...t,...local}:live?.visible&&live.sceneId===scene.id?{...t,x:live.x!,y:live.y!}:t;
 })}),[scene,liveTokens,tokenPreview,placement]);
 const affected=template&&!playerPreview?visionScene.tokens.filter(t=>!t.hidden).filter(areaCoverage(visionScene,template)):[];
 const selectedToken=scene.tokens.find(t=>t.id===selected),left=selectedToken&&combat?movementLeft({combat},selectedToken,systemId==='d20'?scene:undefined):0;
 const active=gesture&&!gesture.pan;
 const distance=gesture?mapDistance(scene,gesture.start,gesture.current,systemId==='d20'):0;
 const navigation=viewMode==='2d' ? NAVIGATION : TOOLS.filter(t=>['select','pan','ping'].includes(t.id)||(visibleGM&&t.id==='erase'));
 function toolButton(t: (typeof TOOLS)[number]) {
  return <button key={t.id} aria-label={t.label} aria-pressed={tool===t.id} title={t.label+' ('+t.key+')'}
   onClick={()=>{
    setTool(tool===t.id&&t.id==='erase'?'select':t.id);
    if(t.id==='erase'){onCancelAim?.();setHover(null);}
   }}>
   <t.icon size={18}/>
  </button>;
 }
 return <div ref={board} data-time={daylight.timeOfDay} className={`board tool-${tool} ${viewMode!=='2d'?'board-3d':''} ${expanded?'board-expanded':''}`}>{viewMode==='2d'&&<>
 <svg viewBox={viewBox} className="board-art-layer" aria-hidden="true">
  <g ref={artAnchor}><BoardArtwork scene={scene} prefix={artId}/></g>
 </svg>
 {waterShapes.length>0&&<>
  <svg viewBox={viewBox} className="board-water-layer" aria-hidden="true">
   <g ref={waterAnchor}><WaterArtwork outlines={waterShapes} id={artId+'-ripples'} width={width} height={height}/></g>
  </svg>
  <svg viewBox={viewBox} className="board-water-layer water-highlight" aria-hidden="true">
   <g ref={waterHighlight}><WaterArtwork outlines={waterShapes} id={artId+'-water-highlight'} width={width} height={height} offset={14}/></g>
  </svg>
 </>}
 </>}<svg ref={svg} viewBox={viewBox} className="map-svg" aria-label={`Карта: ${scene.name}`} onPointerDown={down} onPointerMove={move} onPointerLeave={()=>setHover(null)} onPointerUp={up} onDoubleClick={event=>{
  if(tool!=='select'||aiming)return;
  const id=document.elementFromPoint(event.clientX,event.clientY)?.closest('[data-token]')?.getAttribute('data-token');
  if(id)void openSheet(id);
 }} onPointerCancel={e=>cancelPointer(e.pointerId)} onLostPointerCapture={e=>cancelPointer(e.pointerId)} onWheel={e=>{if(e.ctrlKey)e.preventDefault();changeZoom(camera.current.zoom*Math.exp(-e.deltaY*.002),{x:e.clientX,y:e.clientY});}}>
 <defs><filter id="token-shadow"><feDropShadow dx="0" dy="6" stdDeviation="6" floodOpacity=".65"/></filter></defs>
 <g ref={fxAnchor} transform="translate(0 0) scale(1)"><SceneLighting scene={scene} prefix={artId} timeOfDay={daylight.timeOfDay}/>
 <GridArtwork scene={scene} id={artId+'-grid'}/>{drawings.map(d=>draw(d,d.id))}
 <FogArtwork scene={visionScene} userId={userId} id={artId+'-fog'} gm={visibleGM}/>
 {visibleGM&&tool==='erase'&&drawings.filter(d=>d.kind==='fog'||d.kind==='reveal').map(d=>d.kind==='fog'
  ?<rect key={d.id} className="fog-eraser-outline" x={Math.min(d.x,d.x2)} y={Math.min(d.y,d.y2)} width={Math.abs(d.x2-d.x)} height={Math.abs(d.y2-d.y)}/>
  :<circle key={d.id} className="fog-eraser-outline reveal" cx={d.x} cy={d.y} r={Math.hypot(d.x2-d.x,d.y2-d.y)}/>)}
 {visibleGM&&(scene.walls??[]).map(w=><g key={w.id} data-wall={w.id} className="map-wall"><line x1={w.x1} y1={w.y1} x2={w.x2} y2={w.y2} stroke="transparent" strokeWidth="18"/><line x1={w.x1} y1={w.y1} x2={w.x2} y2={w.y2} stroke={w.open?'#93bda0':'#e3b16e'} strokeWidth="5" strokeDasharray={w.open?'12 10':undefined}/></g>)}
 {combat?.active&&selectedToken&&<g pointerEvents="none">{scene.grid==='square'&&systemId==='d20'?<rect x={selectedToken.x-left/scene.distance*scene.gridSize} y={selectedToken.y-left/scene.distance*scene.gridSize} width={left/scene.distance*scene.gridSize*2} height={left/scene.distance*scene.gridSize*2} fill="#8fbda40d" stroke="#8fbda4" strokeOpacity=".5" strokeDasharray="8 8"/>:<circle cx={selectedToken.x} cy={selectedToken.y} r={left/scene.distance*scene.gridSize} fill="#8fbda40d" stroke="#8fbda4" strokeOpacity=".5" strokeDasharray="8 8"/>}<text x={selectedToken.x} y={selectedToken.y-65} textAnchor="middle" fill={tokenPreview?.error?'#ee947d':'#c3dbc7'} fontSize="16">{tokenPreview?.error?'Предел движения или преграда':(visibleGM?'Бюджет игрока: ':'Осталось: ')+left.toFixed(1)+' '+scene.unit}</text></g>}
 {floorOpenings(location,scene.viewFloorId??groundFloor).map(hole=><circle key={hole.x+':'+hole.y} cx={hole.x} cy={hole.y} r={hole.radius} fill="#101d19" stroke="#a99a76" strokeWidth="2" pointerEvents="none"/>)}
 {gasFootprints.map(zone=><path key={zone.id} data-zone={zone.id} d={zone.path} fill={zone.color} fillOpacity=".3" pointerEvents="none"><title>{zone.name}</title></path>)}
 {scene.tokens.filter(t=>visibleGM||!t.hidden).filter(t=>!liveTokens[t.id]||liveTokens[t.id].sceneId!==scene.id||liveTokens[t.id].visible).map(t=>{const local=localPosition(t.id),dragging=!!local,live=liveTokens[t.id]?.sceneId===scene.id?liveTokens[t.id]:undefined,p=local??(live?.visible?{x:live.x!,y:live.y!}:t);const swimming=waterAt(scene,{...p,altitude:t.altitude})?.mode==='swim';return <g key={t.id} data-token={t.id} data-swimming={swimming||undefined} data-live-moving={!!live&&!dragging} style={{transform:`translate(${p.x}px, ${p.y}px)`,transition:live&&!dragging?'transform 70ms linear':'none'}} transform={`translate(${p.x} ${p.y})`} className={`map-token ${selected===t.id?'selected':''} ${live&&!dragging?'live-moving':''}`} opacity={t.hidden?.45:1} role="button" tabIndex={0} aria-label={`Персонаж ${t.name}${t.altitude?' на высоте '+t.altitude+' '+scene.unit:''}`} onKeyDown={e=>{if(e.key==='Enter')openSheet(t.id);}}>
 {selected===t.id&&<><circle r="45" className="selection-ring" fill="none" stroke={t.color} strokeWidth="2" strokeDasharray="8 5"/><path d="M -49 0 H -40 M 40 0 H 49 M 0 -49 V -40 M 0 40 V 49" stroke={t.color} strokeWidth="3"/></>}
 <g className="token-figure" opacity={(presentation.get(t.id)?.hp??t.hp)<=0 ? .55 : 1}><circle r="34" fill="#171d22" stroke={t.color} strokeWidth="3.5" filter="url(#token-shadow)"/><image href={portraitForToken(t)} preserveAspectRatio="xMidYMid slice" x="-29" y="-29" width="58" height="58" clipPath="circle(29px at 29px 29px)" pointerEvents="none"/></g>
 {swimming&&<g pointerEvents="none" transform="translate(31 -31)"><title>Плывёт</title><circle r="13" fill="#173c48" stroke="#83d6e0"/><path d="M -8 -3 q 2 -2 4 0 t 4 0 t 4 0 t 4 0 M -8 3 q 2 -2 4 0 t 4 0 t 4 0 t 4 0" fill="none" stroke="#a9ecf3" strokeWidth="1.6"/></g>}
 <TokenHealthRing token={t} health={presentation.get(t.id)} visible={visibleGM||t.ownerId===userId||t.faction!=='hostile'||!scene.privateStats?.hp} d20={systemId==='d20'}/>
 <rect x="-65" y="46" width="130" height="25" rx="6" fill="#14191dd9"/><text textAnchor="middle" y="63" fill="#eee8dc" fontSize="16" fontFamily="sans-serif">{t.name}</text>{systemId==='d20'&&(presentation.get(t.id)?.hp??t.hp)<=0&&<text textAnchor="middle" y="-50" fill="#e7b97a" fontSize="17">{presentation.has(t.id)?'0 ОЗ':vitalityLabel(t)}</text>}</g>;})}
 {viewMode==='2d'&&<BattleFinishers effects={effects} tokens={fxTokens}/>}
 {template&&!playerPreview&&<><AreaOutline area={template} color="#ffbf77" label={Number((areaAim?.action.radius??0).toFixed(2)).toLocaleString('ru-RU')+' '+scene.unit}/>
 {affected.map(t=><circle className="ability-target-ring" key={t.id} cx={t.x} cy={t.y} r="40"/>)}</>}
 {aim&&!template&&!playerPreview&&<g pointerEvents='none'><circle cx={aim.x} cy={aim.y} r='45' fill='none' stroke='#ddb885' strokeWidth='3' strokeDasharray='8 6'/><path d={'M '+(aim.x-65)+' '+aim.y+' H '+(aim.x+65)+' M '+aim.x+' '+(aim.y-65)+' V '+(aim.y+65)} stroke='#ddb885' strokeWidth='2'/></g>}
 {visibleGM&&viewMode==='2d'&&tool==='select'&&!aiming&&markers.map(marker=>
  <g key={marker.id} role="button" aria-label={'Метка ведущего · '+marker.title} tabIndex={0}
   style={{cursor:'pointer'}} transform={`translate(${marker.x} ${marker.y})`}
   onPointerDown={e=>e.stopPropagation()} onPointerUp={e=>e.stopPropagation()}
   onClick={()=>void showNote(marker.id)} onKeyDown={e=>{
    if(e.key==='Enter'||e.key===' '){e.preventDefault();void showNote(marker.id);}
   }}>
   <title>{marker.title}</title>
   <path d="M0 0 Q-23 -19 -23 -31 A23 23 0 0 1 23 -31 Q23 -19 0 0Z" fill="#e8b478" stroke="#28251c" strokeWidth="3"/>
   <LockKeyhole x={-13} y={-45} width={26} height={26} color="#28251c"/>
  </g>)}
 {lastPing&&<g transform={`translate(${lastPing.x} ${lastPing.y})`}><g className="map-ping"><circle r="24" fill="none" stroke="#e8ad72" strokeWidth="5"/><circle r="7" fill="#e8ad72"/></g></g>}
 {active&&tool==='ruler'&&<g><line x1={gesture.start.x} y1={gesture.start.y} x2={gesture.current.x} y2={gesture.current.y} stroke="#f2be7a" strokeWidth="4" strokeDasharray="12 8"/><circle cx={gesture.start.x} cy={gesture.start.y} r="8" fill="#f2be7a"/><rect x={gesture.current.x-52} y={gesture.current.y-42} width="104" height="30" rx="7" fill="#161c21"/><text x={gesture.current.x} y={gesture.current.y-21} textAnchor="middle" fill="#f2be7a" fontSize="18">{distance.toFixed(1)} {scene.unit}</text></g>}
 {active&&['line','circle','wall'].includes(tool)&&draw({id:'preview',kind:tool==='wall'?'line':tool as 'line'|'circle',x:gesture.start.x,y:gesture.start.y,x2:gesture.current.x,y2:gesture.current.y,color:'#e3a45f'},'preview')}
 {active&&tool==='fog'&&<rect x={Math.min(gesture.start.x,gesture.current.x)} y={Math.min(gesture.start.y,gesture.current.y)} width={Math.abs(gesture.current.x-gesture.start.x)} height={Math.abs(gesture.current.y-gesture.start.y)} fill="#171d22aa" stroke="#d7c5a5" strokeWidth="3"/>}
 {active&&tool==='reveal'&&<circle cx={gesture.start.x} cy={gesture.start.y} r={Math.hypot(gesture.current.x-gesture.start.x,gesture.current.y-gesture.start.y)} fill="#a5c8ae22" stroke="#a5c8ae" strokeWidth="3"/>}
 </g></svg>
 {viewMode==='2d'&&<BattleEffects effects={effects} tokens={fxTokens} scene={scene} location={location} anchor={fxAnchor}/>}
 {viewMode!=='2d'&&scene.mapData?.version===2&&<svg ref={floorArtwork} style={{display:'none'}} aria-hidden="true"><BoardArtwork scene={scene} prefix={artId+'-floor'} floorOnly/>{(scene.grid==='hex'||scene.surfaceOnly&&scene.grid==='square')&&<GridArtwork scene={scene} id={artId+'-3d-grid'}/>}</svg>}
 {viewMode!=='2d'&&!!location.floors?.length&&<div ref={otherArtwork} hidden>{[groundFloor,...location.floors.map(f=>f.id)].filter(id=>id!==scene.viewFloorId).map(id=>{
  const map=floorMap(location,id);
  if(map.mapData?.version!==2)return null;
  const prefix=artId+'-floor-'+id;
  return <svg key={id} data-floor-art={id} aria-hidden="true">
   <BoardArtwork scene={map} prefix={prefix} floorOnly/>{map.grid!=='none'&&<GridArtwork scene={map} id={prefix+'-grid'}/>}
  </svg>;
 })}</div>}
 {viewMode!=='2d'&&<Map3D timeOfDay={daylight.timeOfDay} heldForDice={heldForDice} healthPresentation={presentation} mode={viewMode} scene={scene} location={location} onFloor={onFloor} focusToken={focusToken} floorArtwork={floorArtwork} otherArtwork={otherArtwork} gm={visibleGM} userId={userId} paused={paused} selected={selected} onSelect={onSelect} onSheet={openSheet} command={command} placeToken={placeToken} placement={placement} liveTokens={liveTokens} onDrag={onDrag} revokedDrag={revokedDrag} combat={combat} systemId={systemId} onError={onError} tool={tool} ping={playerPreview?()=>{}:ping} readOnly={playerPreview} aiming={aiming&&!playerPreview} area={playerPreview?null:template} onHover={setHover} onTarget={onTarget}/>}
 {floorControls}
 <div className="board-display">
 <TimeOfDayControl {...daylight}/>
 <div className="control-group board-view-switch" role="group" aria-label="Режим отображения карты">
  {([{id: '2d', label: '2D'}, {id: 'iso', label: 'Изометрия'}, {id: '3d', label: '3D'}] as const).map(mode => (
   <button key={mode.id} type="button" aria-label={'Режим ' + mode.label} aria-pressed={viewMode === mode.id}
    title={mode.label+' · только для вас'}
    onClick={() => {
     cancelGesture();
     setViewMode(mode.id);
     setTool('select');
     try{localStorage.setItem(viewKey,mode.id);}catch{/* Keep the choice in this tab. */}
    }}>
    {mode.label}
   </button>
  ))}
 </div>
 </div>
 <div className="map-tools" role="group" aria-label="Инструменты карты">{navigation.map(toolButton)}</div>
 {visibleGM&&viewMode==='2d'&&<div className="drawing-tools" role="group" aria-label="Рисование и туман">
  {DRAWING.map(toolButton)}
  <button aria-label="Убрать последний рисунок" title="Убрать последний рисунок" onClick={()=>void command({type:'drawing.undo'})}>
   <Undo2 size={18}/>
  </button>
 </div>}
 {visibleGM&&!aiming&&tool==='erase'&&<section className="drawing-eraser" aria-label="Области и туман на карте">
  <strong>Области и туман</strong>
  <p>{viewMode==='2d'?'Нажмите на область на карте или удалите её из списка.':'Выберите область для удаления.'}</p>
  {!drawings.length&&<small>На сцене нет ручных отметок.</small>}
  <ul>{drawings.map((drawing,index)=><li key={drawing.id}><span>{drawingNames[drawing.kind]} {index+1}</span>
   <button className="icon-button" aria-label={'Удалить '+drawingNames[drawing.kind]+' '+(index+1)} onClick={()=>erase(drawing.id)}><Trash2 size={15}/></button>
  </li>).reverse()}</ul>
 </section>}
 <div className="control-group zoom-controls" role="group" aria-label="Масштаб и полный экран">
  {viewMode === '2d' && (
   <>
    <button aria-label="Уменьшить карту" title="Уменьшить карту" onClick={() => changeZoom(zoom/1.3)}><Minus size={16}/></button>
    <span>{Math.round(zoom * 100)}%</span>
    <button aria-label="Увеличить карту" title="Увеличить карту" onClick={() => changeZoom(zoom*1.3)}><Plus size={16}/></button>
    <button aria-label="Сбросить масштаб" title="Сбросить масштаб (0)" onClick={() => { setZoom(1); setCamera({x:0,y:0,zoom:1}); }}><Focus size={16}/></button>
   </>
  )}
  {expanded&&fullscreenTools}
  <button aria-label={expanded ? 'Выйти из полного экрана' : 'Полный экран'} title={expanded ? 'Выйти из полного экрана' : 'Полный экран'} onClick={() => void toggleFullscreen()}>
   {expanded ? <Minimize2 size={16}/> : <Maximize2 size={16}/>}
  </button>
 </div>
 {paused&&<div className="pause-banner"><LockKeyhole size={18}/> Игра приостановлена ведущим</div>}
 {overlay}
 </div>;
}
