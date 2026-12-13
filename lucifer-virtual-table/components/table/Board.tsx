'use client';
import { useEffect,useRef,useState } from 'react';
import { MousePointer2,Hand,Ruler,BrickWall,MapPin,Pencil,CircleDashed,ScanEye,CloudFog,Undo2,Minus,Plus,Maximize2,Minimize2,Focus,LockKeyhole,Eye,Eraser,Trash2 } from 'lucide-react';
import type { Scene,Command,Drawing,Token,WorldState } from '../../lib/game/types';
import {snapPoint} from '../../lib/game/grid';
import type {DragUpdate,LiveToken} from '../../lib/game/live';
import type {CombatEffect} from '../../lib/game/combat-types';
import {visionSources,visionPolygon,segmentClear} from '../../lib/game/vision';
import {movementCost} from '../../lib/game/movement';
import BattleEffects,{AreaOutline} from './BattleEffects';
import MapArtwork from './MapArtwork';
import SceneLighting from './SceneLighting';
import {portraitForToken} from '../../lib/game/models';
import {areaTemplate,areaCoverage,sceneDistanceScale} from '../../lib/game/area';
import {drawingContains,drawingNames} from '../../lib/game/drawings';
import {cannotMove,isProne,vitalityLabel} from '../../lib/game/vitality';
import type {AreaAim} from './BattlePanel';
import dynamic from 'next/dynamic';
const Map3D=dynamic(()=>import('./Map3D'),{ssr:false});
type Point={x:number;y:number};
const TOOLS=[{id:'select',icon:MousePointer2,label:'Выбор токена',key:'V'},{id:'pan',icon:Hand,label:'Перемещение карты',key:'H'},{id:'ruler',icon:Ruler,label:'Измерить расстояние',key:'R'},{id:'ping',icon:MapPin,label:'Указать на карте',key:'P'},{id:'line',icon:Pencil,label:'Нарисовать линию',key:'B'},{id:'circle',icon:CircleDashed,label:'Шаблон области',key:'C'},{id:'reveal',icon:ScanEye,label:'Открыть туман',key:'O'},{id:'fog',icon:CloudFog,label:'Закрыть область',key:'F'},{id:'wall',icon:BrickWall,label:'Стена или преграда',key:'W'},{id:'erase',icon:Eraser,label:'Ластик областей и тумана',key:'E'}];
export function Portrait({token,size=42}:{token:Pick<Token,'portrait'|'portraitAsset'|'color'|'name'>;size?:number}){return <span className="portrait" style={{width:size,height:size,borderColor:token.color,backgroundColor:token.color+'25'}}><img src={portraitForToken(token)} alt={token.name} draggable={false}/></span>;}
export default function Board({scene,gm,userId,paused,selected,onSelect,onSheet,command,ping,playerPreview,remotePing,liveTokens={},onDrag,revokedDrag,combat,systemId,onError,effects=[],aiming=false,aim,areaAim,onCancelAim,onTarget}:{scene:Scene;gm:boolean;userId:string;paused:boolean;selected:string|null;onSelect:(id:string|null)=>void;onSheet:(id:string)=>void;command:(c:Command)=>Promise<boolean>;ping:(p:Point)=>void;playerPreview:boolean;remotePing?:Point & {id:string}|null;liveTokens?:Record<string,LiveToken>;onDrag?:(update:DragUpdate)=>void;revokedDrag?:{id:string;gestureId:string}|null;combat?:WorldState['combat'];systemId?:string;onError?:(message:string)=>void;effects?:CombatEffect[];aiming?:boolean;aim?:{id?:string;x:number;y:number}|null;areaAim?:AreaAim|null;onCancelAim?:()=>void;onTarget?:(point:{id?:string;x:number;y:number})=>void}){
 const [viewMode,setViewMode]=useState<'2d'|'iso'|'3d'>('2d');
 const board=useRef<HTMLDivElement>(null),[expanded,setExpanded]=useState(false),viewport=useRef<{x:number;y:number;focus:HTMLElement|null}|null>(null);
 const svg=useRef<SVGSVGElement>(null),[tool,setTool]=useState('select'),[zoom,setZoom]=useState(1),[pan,setPan]=useState({x:0,y:0}),[gesture,setGesture]=useState<{start:Point;current:Point;token?:string;pan?:Point;gestureId?:string;seq?:number;origin?:Point;moved?:boolean;path?:Point[];blocked?:boolean}|null>(null),[lastPing,setLastPing]=useState<Point|null>(null);
 // eslint-disable-next-line react-hooks/set-state-in-effect -- Synchronizes UI with a browser/WebGL or room subscription lifecycle.
 useEffect(()=>{setPan({x:0,y:0});setZoom(1);setGesture(null);},[scene.id]);
 // eslint-disable-next-line react-hooks/set-state-in-effect -- Synchronizes UI with a browser/WebGL or room subscription lifecycle.
 useEffect(()=>{if(revokedDrag)setGesture(g=>g?.gestureId===revokedDrag.gestureId?null:g);},[revokedDrag]);
 function cancelGesture(){if(gesture?.token&&gesture.gestureId)onDrag?.({id:gesture.token,sceneId:scene.id,gestureId:gesture.gestureId,seq:(gesture.seq??0)+1,x:gesture.current.x,y:gesture.current.y,phase:'end'});setGesture(null);}
 // eslint-disable-next-line react-hooks/set-state-in-effect -- Synchronizes UI with a browser/WebGL or room subscription lifecycle.
 useEffect(()=>{if(!remotePing)return;setLastPing(remotePing);const timer=setTimeout(()=>setLastPing(null),2000);return()=>clearTimeout(timer);},[remotePing]);
 useEffect(()=>{function key(e:KeyboardEvent){if((e.target as HTMLElement).matches('input,textarea,select')||document.querySelector('dialog[open]'))return;if(viewMode!=='2d'&&['KeyW','KeyA','KeyS','KeyD'].includes(e.code))return;const found=TOOLS.find(t=>t.key.toLowerCase()===e.key.toLowerCase());if(found){e.preventDefault();if(found.id==='erase')onCancelAim?.();setTool(found.id);}if(e.key==='Escape'){cancelGesture();onCancelAim?.();onSelect(null);}if(e.key==='0'){setZoom(1);setPan({x:0,y:0});}}window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);},[onSelect,gesture,onDrag,scene.id,viewMode,onCancelAim]);
 useEffect(()=>{const changed=()=>{if(!document.fullscreenElement){setExpanded(false);requestAnimationFrame(()=>{if(viewport.current){window.scrollTo(viewport.current.x,viewport.current.y);viewport.current.focus?.focus({preventScroll:true});}});}};const key=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!document.fullscreenElement)setExpanded(false);};document.addEventListener('fullscreenchange',changed);window.addEventListener('keydown',key);return()=>{document.removeEventListener('fullscreenchange',changed);window.removeEventListener('keydown',key);};},[]);
 async function toggleFullscreen(){if(expanded){if(document.fullscreenElement===board.current)await document.exitFullscreen();setExpanded(false);requestAnimationFrame(()=>{if(viewport.current){window.scrollTo(viewport.current.x,viewport.current.y);viewport.current.focus?.focus({preventScroll:true});}});return;}viewport.current={x:window.scrollX,y:window.scrollY,focus:document.activeElement as HTMLElement};setExpanded(true);try{await board.current?.requestFullscreen?.();}catch{/* Embedded browsers still get a viewport-filling scene. */}}
 async function openSheet(id:string){if(expanded)await toggleFullscreen();onSheet(id);}
 const visibleGM=gm&&!playerPreview;
 const [hover,setHover]=useState<Point|null>(null);
 const previewActor=areaAim&&scene.tokens.find(t=>t.id===areaAim.actorId);
 const template=areaAim&&previewActor?areaTemplate(scene,previewActor,(aiming?hover:null)??aim,areaAim.action):null;
 const latestAnimation=useRef('');
 useEffect(()=>{
  const effect=effects.findLast(effect=>!['death-save','first-aid'].includes(effect.kind));
  if(!effect||latestAnimation.current===effect.id||Date.now()-effect.createdAt>1200||viewMode!=='2d')return;
  latestAnimation.current=effect.id;
  if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  const figure=svg.current?.querySelector('[data-token="'+CSS.escape(effect.actorId)+'"] .token-figure');
  const dx=effect.to.x-effect.from.x,dy=effect.to.y-effect.from.y,distance=Math.hypot(dx,dy)||1;
  const motion=figure?.animate([{transform:'translate(0, 0)'},{transform:'translate('+dx/distance*16+'px, '+dy/distance*16+'px)',offset:.32},{transform:'translate(0, 0)'}],{duration:460,easing:'ease-out'});
  return()=>motion?.cancel();
 },[effects,viewMode]);
 function erase(id:string){void command({type:'drawing.delete',sceneId:scene.id,id});}

 function point(e:React.PointerEvent):Point{const matrix=svg.current?.getScreenCTM();if(!matrix)return{x:0,y:0};const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse());return{x:Math.max(0,Math.min(1800,(p.x-pan.x)/zoom)),y:Math.max(0,Math.min(1200,(p.y-pan.y)/zoom))};}
 function down(e:React.PointerEvent){if(e.button!==0)return;const p=point(e);if(aiming&&!playerPreview){const id=(e.target as Element).closest('[data-token]')?.getAttribute('data-token');onTarget?.({...p,...(id?{id}:{})});setHover(null);return;}if(tool==='erase'&&visibleGM){const drawing=scene.drawings.findLast(d=>drawingContains(d,p,14/zoom));if(drawing)erase(drawing.id);return;}const wallId=(e.target as Element).closest('[data-wall]')?.getAttribute('data-wall');if(wallId&&visibleGM){void command({type:'wall.toggle',id:wallId});return;}(e.currentTarget as SVGSVGElement).setPointerCapture(e.pointerId);if(tool==='ping'){ping(p);setLastPing(p);setTimeout(()=>setLastPing(null),2000);return;}const id=(e.target as Element).closest('[data-token]')?.getAttribute('data-token');if(id&&tool==='select'){onSelect(id);const t=scene.tokens.find(t=>t.id===id);if(t&&(visibleGM||t.ownerId===userId)&&(!paused||visibleGM)){if(!visibleGM&&cannotMove(t)){onError?.('Состояние персонажа запрещает перемещение');return;}if(!visibleGM&&combat?.active&&(combat.currentTokenId!==undefined?combat.currentTokenId:combat.order[combat.turn])!==id){onError?.('Сейчас ход другого участника');return;}const gestureId=crypto.randomUUID(),live=liveTokens[id],position=live?.visible&&live.sceneId===scene.id?{x:live.x!,y:live.y!}:{x:t.x,y:t.y};setGesture({start:p,current:position,origin:position,token:id,gestureId,seq:0,moved:false,path:[position]});onDrag?.({id,sceneId:scene.id,gestureId,seq:0,x:position.x,y:position.y,phase:'move'});}return;}if(tool==='pan'||e.shiftKey){setGesture({start:{x:e.clientX,y:e.clientY},current:p,pan:{...pan}});return;}if(tool==='select'){onSelect(null);return;}if(['line','circle','reveal','fog','wall'].includes(tool)&&!visibleGM)return;setGesture({start:p,current:p});}
 function move(e:React.PointerEvent){
  if(aiming&&!playerPreview){setHover(point(e));return;}if(!gesture)return;if(gesture.pan){const scale=svg.current!.getBoundingClientRect().width/1800;setPan({x:gesture.pan.x+(e.clientX-gesture.start.x)/scale,y:gesture.pan.y+(e.clientY-gesture.start.y)/scale});return;}
  const pointer=point(e),raw=gesture.origin?{x:Math.max(0,Math.min(1800,gesture.origin.x+pointer.x-gesture.start.x)),y:Math.max(0,Math.min(1200,gesture.origin.y+pointer.y-gesture.start.y))}:pointer;
  const p=!visibleGM&&combat?.active&&gesture.token?snapPoint(raw.x,raw.y,scene.gridSize,scene.grid):raw,seq=(gesture.seq??0)+1,path=[...(gesture.path??[])];
  if(gesture.token&&(!path.length||Math.hypot(p.x-path[path.length-1].x,p.y-path[path.length-1].y)>scene.gridSize*.4)&&path.length<190)path.push(p);
  const token=scene.tokens.find(t=>t.id===gesture.token);
  if(token&&!visibleGM){const left=Math.max(0,(token.speed??9)+(combat?.dash?.[token.id]??0)-(combat?.movement?.[token.id]??0));if(!segmentClear(scene,gesture.current,p,'movement')||combat?.active&&movementCost(scene,token,p,path,systemId==='d20')>left+.001){if(!gesture.blocked)setGesture({...gesture,blocked:true});return;}}
  setGesture({...gesture,current:p,seq,path,blocked:false,moved:gesture.moved||Math.hypot(pointer.x-gesture.start.x,pointer.y-gesture.start.y)>2});if(gesture.token&&gesture.gestureId)onDrag?.({id:gesture.token,sceneId:scene.id,gestureId:gesture.gestureId,seq,x:p.x,y:p.y,path,phase:'move'});
 }

 function up(){if(!gesture)return;const g=gesture;setGesture(null);if(g.pan)return;if(g.token){const end=()=>{if(g.gestureId)onDrag?.({id:g.token!,sceneId:scene.id,gestureId:g.gestureId,seq:(g.seq??0)+1,x:g.current.x,y:g.current.y,phase:'end'});};if(!g.moved){end();return;}const p=snapPoint(g.current.x,g.current.y,scene.gridSize,scene.grid);void command({type:'move',id:g.token,sceneId:scene.id,gestureId:g.gestureId,path:g.path,x:Math.max(25,Math.min(1775,p.x)),y:Math.max(25,Math.min(1175,p.y))}).finally(end);return;}if(tool==='wall'&&Math.hypot(g.current.x-g.start.x,g.current.y-g.start.y)>3){void command({type:'wall.add',wall:{id:crypto.randomUUID(),x1:g.start.x,y1:g.start.y,x2:g.current.x,y2:g.current.y,open:false}});return;}if(['line','circle','reveal','fog'].includes(tool)&&Math.hypot(g.current.x-g.start.x,g.current.y-g.start.y)>3)command({type:'drawing.add',drawing:{id:crypto.randomUUID(),kind:tool,x:g.start.x,y:g.start.y,x2:g.current.x,y2:g.current.y,color:'#e3a45f'}});}
 const draw=(d:Drawing,key:string)=>d.kind==='line'?<line key={key} x1={d.x} y1={d.y} x2={d.x2} y2={d.y2} stroke={d.color} strokeWidth="5" strokeLinecap="round"/>:d.kind==='circle'?<circle key={key} cx={d.x} cy={d.y} r={Math.hypot(d.x2-d.x,d.y2-d.y)} fill={d.color+'22'} stroke={d.color} strokeWidth="4" strokeDasharray="10 7"/>:null;
 const visionScene={...scene,tokens:scene.tokens.map(t=>gesture?.token===t.id?{...t,...gesture.current}:liveTokens[t.id]?.visible?{...t,x:liveTokens[t.id].x!,y:liveTokens[t.id].y!}:t)};
 const affected=template&&!playerPreview?visionScene.tokens.filter(t=>!t.hidden).filter(areaCoverage(visionScene,template)):[];
 const selectedToken=scene.tokens.find(t=>t.id===selected),left=selectedToken?Math.max(0,(selectedToken.speed??9)+(combat?.dash?.[selectedToken.id]??0)-(combat?.movement?.[selectedToken.id]??0)):0;
 const active=gesture&&!gesture.token&&!gesture.pan;
 const distance=gesture?Math.hypot(gesture.current.x-gesture.start.x,gesture.current.y-gesture.start.y)/(scene.gridSize*(scene.grid==='hex'?Math.sqrt(3):1))*scene.distance:0;
 return <div ref={board} className={`board tool-${tool} ${viewMode!=='2d'?'board-3d':''} ${expanded?'board-expanded':''}`}><svg ref={svg} viewBox="0 0 1800 1200" className="map-svg" aria-label={`Карта: ${scene.name}`} onPointerDown={down} onPointerMove={move} onPointerLeave={()=>setHover(null)} onPointerUp={up} onDoubleClick={event=>{
  if(tool!=='select'||aiming)return;
  const id=document.elementFromPoint(event.clientX,event.clientY)?.closest('[data-token]')?.getAttribute('data-token');
  if(id)void openSheet(id);
 }} onPointerCancel={cancelGesture} onWheel={e=>{if(e.ctrlKey)e.preventDefault();setZoom(z=>Math.max(.6,Math.min(2.5,z-e.deltaY*.001)));}}>
 <defs><pattern id="squares" width={scene.gridSize} height={scene.gridSize} patternUnits="userSpaceOnUse"><path d={`M ${scene.gridSize} 0 H 0 V ${scene.gridSize}`} fill="none" stroke="#f4dfad" strokeOpacity=".16" strokeWidth="1.2"/></pattern><pattern id="hexes" width={scene.gridSize*1.732} height={scene.gridSize*3} patternUnits="userSpaceOnUse"><path d={`M 0 ${scene.gridSize*.5} L ${scene.gridSize*.866} 0 L ${scene.gridSize*1.732} ${scene.gridSize*.5} V ${scene.gridSize*1.5} L ${scene.gridSize*.866} ${scene.gridSize*2} L 0 ${scene.gridSize*1.5} Z M 0 ${scene.gridSize*1.5} V ${scene.gridSize*2.5} L ${scene.gridSize*.866} ${scene.gridSize*3} L ${scene.gridSize*1.732} ${scene.gridSize*2.5} V ${scene.gridSize*1.5}`} fill="none" stroke="#f4dfad" strokeOpacity=".16"/></pattern><mask id="fog-mask"><rect width="1800" height="1200" fill={scene.fog?'white':'black'}/>{scene.fog&&(scene.visionMode??'shared')!=='manual'&&visionSources(visionScene,userId).map(t=><polygon key={'vision-'+t.id} points={visionPolygon(visionScene,t).map(p=>p.x+','+p.y).join(' ')} fill='black'/>)}{scene.drawings.filter(d=>d.kind==='fog'||d.kind==='reveal').map(d=>d.kind==='fog'?<rect key={d.id} x={Math.min(d.x,d.x2)} y={Math.min(d.y,d.y2)} width={Math.abs(d.x2-d.x)} height={Math.abs(d.y2-d.y)} fill="white"/>:<circle key={d.id} cx={d.x} cy={d.y} r={Math.hypot(d.x2-d.x,d.y2-d.y)} fill="black"/>)}</mask><filter id="token-shadow"><feDropShadow dx="0" dy="6" stdDeviation="6" floodOpacity=".65"/></filter></defs>
 <g transform={`translate(${pan.x} ${pan.y}) scale(${zoom})`}><rect width="1800" height="1200" fill="#252b29"/>{scene.map&&(!scene.mapData||scene.mapData.useSceneImage)&&<image href={scene.map} width="1800" height="1200" preserveAspectRatio={scene.mapFit==='contain'?'xMidYMid meet':'xMidYMid slice'}/>}{scene.mapData&&<MapArtwork document={scene.mapData}/>}<SceneLighting scene={scene}/> {scene.grid!=='none'&&<rect width="1800" height="1200" fill={`url(#${scene.grid==='square'?'squares':'hexes'})`} pointerEvents="none"/>}{scene.drawings.map(d=>draw(d,d.id))}
 <rect width="1800" height="1200" fill="#0c1014" opacity={visibleGM?.58:.98} mask="url(#fog-mask)" pointerEvents="none"/>
 {visibleGM&&tool==='erase'&&scene.drawings.filter(d=>d.kind==='fog'||d.kind==='reveal').map(d=>d.kind==='fog'
  ?<rect key={d.id} className="fog-eraser-outline" x={Math.min(d.x,d.x2)} y={Math.min(d.y,d.y2)} width={Math.abs(d.x2-d.x)} height={Math.abs(d.y2-d.y)}/>
  :<circle key={d.id} className="fog-eraser-outline reveal" cx={d.x} cy={d.y} r={Math.hypot(d.x2-d.x,d.y2-d.y)}/>)}
 {visibleGM&&(scene.walls??[]).map(w=><g key={w.id} data-wall={w.id} className="map-wall"><line x1={w.x1} y1={w.y1} x2={w.x2} y2={w.y2} stroke="transparent" strokeWidth="18"/><line x1={w.x1} y1={w.y1} x2={w.x2} y2={w.y2} stroke={w.open?'#93bda0':'#e3b16e'} strokeWidth="5" strokeDasharray={w.open?'12 10':undefined}/></g>)}
 {combat?.active&&selectedToken&&<g pointerEvents="none">{scene.grid==='square'&&systemId==='d20'?<rect x={selectedToken.x-left/scene.distance*scene.gridSize} y={selectedToken.y-left/scene.distance*scene.gridSize} width={left/scene.distance*scene.gridSize*2} height={left/scene.distance*scene.gridSize*2} fill="#8fbda40d" stroke="#8fbda4" strokeOpacity=".5" strokeDasharray="8 8"/>:<circle cx={selectedToken.x} cy={selectedToken.y} r={left/scene.distance*scene.gridSize} fill="#8fbda40d" stroke="#8fbda4" strokeOpacity=".5" strokeDasharray="8 8"/>}<text x={selectedToken.x} y={selectedToken.y-65} textAnchor="middle" fill={gesture?.blocked?'#ee947d':'#c3dbc7'} fontSize="16">{gesture?.blocked?'Предел движения или преграда':(visibleGM?'Бюджет игрока: ':'Осталось: ')+left.toFixed(1)+' '+scene.unit}</text></g>}
 {scene.tokens.filter(t=>visibleGM||!t.hidden).filter(t=>!liveTokens[t.id]||liveTokens[t.id].sceneId!==scene.id||liveTokens[t.id].visible).map(t=>{const dragging=gesture?.token===t.id,live=liveTokens[t.id]?.sceneId===scene.id?liveTokens[t.id]:undefined,p=dragging?gesture!.current:live&&live.visible?{x:live.x!,y:live.y!}:t;return <g key={t.id} data-token={t.id} data-live-moving={!!live&&!dragging} style={{transform:`translate(${p.x}px, ${p.y}px)`,transition:live&&!dragging?'transform 70ms linear':'none'}} transform={`translate(${p.x} ${p.y})`} className={`map-token ${selected===t.id?'selected':''} ${live&&!dragging?'live-moving':''}`} opacity={t.hidden?.45:1} role="button" tabIndex={0} aria-label={`Персонаж ${t.name}`} onKeyDown={e=>{if(e.key==='Enter')openSheet(t.id);}}>
 {selected===t.id&&<><circle r="45" className="selection-ring" fill="none" stroke={t.color} strokeWidth="2" strokeDasharray="8 5"/><path d="M -49 0 H -40 M 40 0 H 49 M 0 -49 V -40 M 0 40 V 49" stroke={t.color} strokeWidth="3"/></>}
 <g className="token-figure" opacity={t.hp<=0?.55:1}><circle r="34" fill="#171d22" stroke={t.color} strokeWidth="3.5" filter="url(#token-shadow)"/><image href={portraitForToken(t)} preserveAspectRatio="xMidYMid slice" x="-29" y="-29" width="58" height="58" clipPath="circle(29px at 29px 29px)" pointerEvents="none"/></g><path d="M -24 30 H 24" stroke="#171d22" strokeWidth="7" strokeLinecap="round"/><path d={`M -24 30 h ${48*Math.max(0,Math.min(1,t.hp/t.maxHp))}`} stroke={t.hp/t.maxHp>.3?'#7fb58b':'#de745f'} strokeWidth="5" strokeLinecap="round"/><rect x="-65" y="43" width="130" height="25" rx="6" fill="#14191dd9"/><text textAnchor="middle" y="60" fill="#eee8dc" fontSize="16" fontFamily="sans-serif">{t.name}</text>{(t.conditions.length>0||t.hp<=0)&&<text textAnchor="middle" y="-43" fill="#e7b97a" fontSize="17">{systemId==='d20'&&t.hp<=0?vitalityLabel(t):systemId==='d20'&&isProne(t)?'Лежит':t.conditions.map(()=> '◆').join(' ')}</text>}</g>;})}
 <BattleEffects effects={effects} tokens={visionScene.tokens} scale={sceneDistanceScale(scene)}/>
 {template&&!playerPreview&&<><AreaOutline area={template} color="#ffbf77" label={Number((areaAim?.action.radius??0).toFixed(2)).toLocaleString('ru-RU')+' '+scene.unit}/>
 {affected.map(t=><circle className="ability-target-ring" key={t.id} cx={t.x} cy={t.y} r="40"/>)}</>}
 {aim&&!template&&!playerPreview&&<g pointerEvents='none'><circle cx={aim.x} cy={aim.y} r='45' fill='none' stroke='#ddb885' strokeWidth='3' strokeDasharray='8 6'/><path d={'M '+(aim.x-65)+' '+aim.y+' H '+(aim.x+65)+' M '+aim.x+' '+(aim.y-65)+' V '+(aim.y+65)} stroke='#ddb885' strokeWidth='2'/></g>}
 {lastPing&&<g transform={`translate(${lastPing.x} ${lastPing.y})`}><g className="map-ping"><circle r="24" fill="none" stroke="#e8ad72" strokeWidth="5"/><circle r="7" fill="#e8ad72"/></g></g>}
 {active&&tool==='ruler'&&<g><line x1={gesture.start.x} y1={gesture.start.y} x2={gesture.current.x} y2={gesture.current.y} stroke="#f2be7a" strokeWidth="4" strokeDasharray="12 8"/><circle cx={gesture.start.x} cy={gesture.start.y} r="8" fill="#f2be7a"/><rect x={gesture.current.x-52} y={gesture.current.y-42} width="104" height="30" rx="7" fill="#161c21"/><text x={gesture.current.x} y={gesture.current.y-21} textAnchor="middle" fill="#f2be7a" fontSize="18">{distance.toFixed(1)} {scene.unit}</text></g>}
 {active&&['line','circle','wall'].includes(tool)&&draw({id:'preview',kind:tool==='wall'?'line':tool as 'line'|'circle',x:gesture.start.x,y:gesture.start.y,x2:gesture.current.x,y2:gesture.current.y,color:'#e3a45f'},'preview')}
 {active&&tool==='fog'&&<rect x={Math.min(gesture.start.x,gesture.current.x)} y={Math.min(gesture.start.y,gesture.current.y)} width={Math.abs(gesture.current.x-gesture.start.x)} height={Math.abs(gesture.current.y-gesture.start.y)} fill="#171d22aa" stroke="#d7c5a5" strokeWidth="3"/>}
 {active&&tool==='reveal'&&<circle cx={gesture.start.x} cy={gesture.start.y} r={Math.hypot(gesture.current.x-gesture.start.x,gesture.current.y-gesture.start.y)} fill="#a5c8ae22" stroke="#a5c8ae" strokeWidth="3"/>}
 </g></svg>
 {viewMode!=='2d'&&<Map3D mode={viewMode} scene={scene} gm={visibleGM} userId={userId} paused={paused} selected={selected} onSelect={onSelect} onSheet={openSheet} command={command} liveTokens={liveTokens} onDrag={onDrag} revokedDrag={revokedDrag} combat={combat} systemId={systemId} onError={onError} tool={tool} ping={ping} aiming={aiming&&!playerPreview} area={playerPreview?null:template} onHover={setHover} onTarget={onTarget}/>}
 <div className="control-group board-view-switch" role="group" aria-label="Режим отображения карты">
  {([{id: '2d', label: '2D'}, {id: 'iso', label: 'Изометрия'}, {id: '3d', label: '3D'}] as const).map(mode => (
   <button key={mode.id} aria-label={'Режим ' + mode.label} aria-pressed={viewMode === mode.id}
    onClick={() => { cancelGesture(); setViewMode(mode.id); setTool('select'); }}>
    {mode.label}
   </button>
  ))}
 </div>
 <div className="map-tools" role="group" aria-label="Инструменты карты">
  {TOOLS.filter(t => (viewMode === '2d' || ['select', 'pan', 'ping', 'erase'].includes(t.id)) && (visibleGM || ['select', 'pan', 'ruler', 'ping'].includes(t.id))).map(t => (
   <button key={t.id} aria-label={t.label} aria-pressed={tool === t.id} title={`${t.label} (${t.key})`} onClick={() => {setTool(tool===t.id&&t.id==='erase'?'select':t.id);if(t.id==='erase'){onCancelAim?.();setHover(null);}}}>
    <t.icon size={18}/>
   </button>
  ))}
  {visibleGM && viewMode === '2d' && (
   <button aria-label="Убрать последний рисунок" title="Убрать последний рисунок" onClick={() => void command({type: 'drawing.undo'})}>
    <Undo2 size={18}/>
   </button>
  )}
 </div>
 {visibleGM&&!aiming&&tool==='erase'&&<section className="drawing-eraser" aria-label="Области и туман на карте">
  <strong>Области и туман</strong>
  <p>{viewMode==='2d'?'Нажмите на область на карте или удалите её из списка.':'Выберите область для удаления.'}</p>
  {!scene.drawings.length&&<small>На сцене нет ручных отметок.</small>}
  <ul>{scene.drawings.map((drawing,index)=><li key={drawing.id}><span>{drawingNames[drawing.kind]} {index+1}</span>
   <button className="icon-button" aria-label={'Удалить '+drawingNames[drawing.kind]+' '+(index+1)} onClick={()=>erase(drawing.id)}><Trash2 size={15}/></button>
  </li>).reverse()}</ul>
 </section>}
 {playerPreview && <div className="map-label"><Eye size={15}/>Вид игрока</div>}
 <div className="control-group zoom-controls" role="group" aria-label="Масштаб и полный экран">
  {viewMode === '2d' && (
   <>
    <button aria-label="Уменьшить карту" title="Уменьшить карту" onClick={() => setZoom(z => Math.max(.6, z - .15))}><Minus size={16}/></button>
    <span>{Math.round(zoom * 100)}%</span>
    <button aria-label="Увеличить карту" title="Увеличить карту" onClick={() => setZoom(z => Math.min(2.5, z + .15))}><Plus size={16}/></button>
    <button aria-label="Сбросить масштаб" title="Сбросить масштаб (0)" onClick={() => { setZoom(1); setPan({x: 0, y: 0}); }}><Focus size={16}/></button>
   </>
  )}
  <button aria-label={expanded ? 'Выйти из полного экрана' : 'Полный экран'} title={expanded ? 'Выйти из полного экрана' : 'Полный экран'} onClick={() => void toggleFullscreen()}>
   {expanded ? <Minimize2 size={16}/> : <Maximize2 size={16}/>}
  </button>
 </div>
 {paused&&<div className="pause-banner"><LockKeyhole size={18}/> Игра приостановлена ведущим</div>}
 </div>;
}
