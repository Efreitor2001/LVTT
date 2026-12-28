'use client';
import {useEffect,useRef,useState,useLayoutEffect,useMemo} from 'react';
import * as T from 'three';
import {texturedMaterial,imageTexture,clearMaterialCache} from './materials3d';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {builtinScenery,usesBuiltinScenery} from './builtin-scenery3d';
import {attachCharacter} from './character3d';
import {createFinisher} from './finisher3d';
import {updateTokenBillboard} from './token-health3d';
import type {PresentedHealth} from './token-health';
import {createBattleFx3D} from './battle-fx3d';
import {buildZones,prepareCue,resultLabel,tokenStatusCues,visibleFxTokens,zoneProfile} from './battle-fx-scene';
import {fxPalette,fxWindow,impactTime,paintCue,paintStatus,paintZone,reducedFxWindow} from './battle-fx-art';
import {effectVisual} from '../../lib/game/combat-visuals';
import {finishers,finisherSeconds} from './finisher-art';
import {modelHeightForToken} from '../../lib/game/models';
import {Focus,LoaderCircle,RotateCcw,RotateCw,Layers3,Layers2} from 'lucide-react';
import type {AreaTemplate} from '../../lib/game/combat-types';
import {mapSvg,rasterizeMap} from '../../lib/client/map-image';
import type {TimeOfDay} from '../../lib/game/lighting';
import {createDaylight} from './daylight3d';
import {deathSaves,isProne} from '../../lib/game/vitality';
import {mapDrawings,drawingContains} from '../../lib/game/drawings';
import type {Scene,WorldState,Command,Token} from '../../lib/game/types';
import type {DragUpdate,LiveToken} from '../../lib/game/live';
import {clampToMap,mapSize} from '../../lib/game/map-space';
import {floorOpenings,floorSurfaces,zoneSlice} from '../../lib/game/floor-geometry';
import {floorFrame,floorMap,groundFloor} from '../../lib/game/floors';
import {movementProblem} from '../../lib/game/movement';
import {startTokenDrag,updateTokenDrag,type TokenDrag} from '../../lib/game/token-drag';
import {isWaterSurface,waterAt} from '../../lib/game/water';
import {SCALE,xyz,fogTexture,fogMaterial,makeObject,makeFloor,makeToken,makeLabel,makeAreaOverlay} from './scene3d';
type Point={x:number;y:number};
type Props={timeOfDay:TimeOfDay;heldForDice?:string;healthPresentation:ReadonlyMap<string,PresentedHealth>;mode:'iso'|'3d';scene:Scene;location:Scene;onFloor:(id:string)=>void;floorArtwork:React.RefObject<SVGSVGElement|null>;otherArtwork:React.RefObject<HTMLDivElement|null>;gm:boolean;userId:string;paused:boolean;selected:string|null;onSelect:(id:string|null)=>void;onSheet:(id:string)=>void;command:(c:Command)=>Promise<boolean>;placeToken:(g:TokenDrag)=>Promise<void>;placement:TokenDrag|null;liveTokens:Record<string,LiveToken>;onDrag?:(update:DragUpdate)=>void;revokedDrag?:{id:string;gestureId:string}|null;focusToken?:{tokenId:string};readOnly?:boolean;combat?:WorldState['combat'];systemId?:string;onError?:(message:string)=>void;tool:string;ping:(point:Point)=>void;aiming?:boolean;area?:AreaTemplate|null;onHover?:(point:Point|null)=>void;onTarget?:(point:Point&{id?:string})=>void};
function surfaceGeometry(location:Scene,map:Scene,id:string,width:number,height:number) {
 const holes=floorOpenings(location,id).filter(h=>h.x-h.radius>0&&h.y-h.radius>0&&h.x+h.radius<width&&h.y+h.radius<height);
 const surfaces=floorSurfaces(map);
 if(!holes.length&&!surfaces)return new T.PlaneGeometry(width/SCALE,height/SCALE);
 const w=width/SCALE,h=height/SCALE,toVector=(p:Point)=>new T.Vector2(p.x/SCALE-w/2,h/2-p.y/SCALE);
 const polygons=surfaces??[[{x:0,y:0},{x:width,y:0},{x:width,y:height},{x:0,y:height}]];
 const shapes=polygons.map(polygon=>{
  const contour=polygon.map(toVector),shape=new T.Shape(contour);
  for(const hole of holes){
   const center=toVector(hole);
   let inside=false,min=Infinity;
   for(let i=0,j=contour.length-1;i<contour.length;j=i++){
    const a=contour[j],b=contour[i];
    if((a.y>center.y)!==(b.y>center.y)&&center.x<(b.x-a.x)*(center.y-a.y)/(b.y-a.y)+a.x)inside=!inside;
    min=Math.min(min,new T.Line3(new T.Vector3(a.x,a.y,0),new T.Vector3(b.x,b.y,0)).closestPointToPoint(new T.Vector3(center.x,center.y,0),true,new T.Vector3()).distanceTo(new T.Vector3(center.x,center.y,0)));
   }
   if(!inside||min<hole.radius/SCALE)continue;
   const path=new T.Path();path.absarc(center.x,center.y,hole.radius/SCALE,0,Math.PI*2,true);shape.holes.push(path);
  }
  return shape;
 });
 const geometry=new T.ShapeGeometry(shapes,32),points=geometry.getAttribute('position'),uv=geometry.getAttribute('uv');
 for(let i=0;i<points.count;i++)uv.setXY(i,points.getX(i)/w+.5,points.getY(i)/h+.5);
 return geometry;
}

function modelKey(t:Token){
 return JSON.stringify([t.name,t.portrait,t.portraitAsset,t.color,t.modelId,t.modelAsset,t.modelHeight,t.creatureSize,t.classId,t.monsterId,t.faction,t.hidden]);
}
function pawnState(t:Token){
 return [t.id,modelKey(t),t.floorId,t.x,t.y,t.altitude,t.vision,t.ownerId,t.hp,t.maxHp,t.wildShape,t.conditions,t.deathSaves?.status,
  t.timedEffects,t.statusEffects,t.concentration,t.shieldUntilTurn,t.rage,t.inspirationDie,t.exhaustion];
}
function visibilityKey(scene:Scene,gm:boolean){
 if(gm)return '';
 return JSON.stringify([scene.fog,scene.visionMode,scene.rememberFog,scene.explored,scene.drawings,
  scene.fog&&scene.tokens.map(t=>[t.id,t.x,t.y,t.vision,t.ownerId,t.hidden,t.faction,t.hp,t.conditions])]);
}

// PostgreSQL snapshots and command responses can order the same object keys
// differently. Keep the WebGL scene alive when the geometry itself is unchanged.
function sortGeometryKeys(_key:string,value:unknown){
 if(!value||typeof value!=='object'||Array.isArray(value))return value;
 const record=value as Record<string,unknown>;
 return Object.fromEntries(Object.keys(record).sort().map(key=>[key,record[key]]));
}

export default function Map3D(props:Props){
 const host=useRef<HTMLDivElement>(null),latest=useRef(props);useLayoutEffect(()=>{latest.current=props;},[props]);
 const [status,setStatus]=useState('loading');
 const [layers,setLayers]=useState<'single'|'all'|'cut'>('single');
 const stacked=layers!=='single',cut=layers==='cut';
 const rotate=useRef<(angle:number)=>void>(()=>{});
 const reset=useRef<()=>void>(()=>{}),drag=useRef<TokenDrag|null>(null);
 const [modelsReady,setModelsReady]=useState(false);
 const refresh=useRef<(()=>void)|null>(null);
 const {mapData,walls}=props.scene,{floorLinks}=props.location;
 const artworkKey=useMemo(()=>JSON.stringify([mapData,walls,floorLinks],sortGeometryKeys),[mapData,walls,floorLinks]);
 const geometryKey=artworkKey+JSON.stringify([props.scene.map,props.scene.grid,props.scene.gridSize,props.scene.distance,props.scene.unit,props.scene.mapFit,props.scene.surfaceOnly,props.scene.viewFloorId,stacked&&props.location.floors?.map(floor=>[floor.id,floor.mapRevision,floor.elevation,floor.offsetX,floor.offsetY,floor.surfaceOnly]),stacked&&props.location.mapRevision]);
 // Network snapshots and parent UI updates often produce new objects for the
 // same view. Only the fields that can change the rendered board wake WebGL.
 const frameKey=JSON.stringify([props.timeOfDay,props.scene.lighting,props.scene.tokens.map(pawnState),props.scene.privateStats?.hp,props.focusToken?.tokenId,props.selected,props.systemId,props.area,
  props.placement?.current,props.placement?.id,props.liveTokens,props.revokedDrag,props.combat?.effects,props.heldForDice,props.location.floorZones,[...props.healthPresentation],
  visibilityKey(props.scene,props.gm),stacked&&props.location.tokens.map(pawnState),
  stacked&&!props.gm&&[props.location,...props.location.floors??[]].map(f=>[f.fog,f.rememberFog,f.visionMode,f.drawings,f.explored])]);
 useLayoutEffect(()=>{refresh.current?.();},[frameKey,props.focusToken]);
 useEffect(()=>{
  const {scene,location,gm,userId,mode,floorArtwork,otherArtwork}=latest.current;
  const container=host.current;if(!container)return;let disposed=false,frame=0,dirty=true;setStatus('loading');setModelsReady(false);
  let renderer:T.WebGLRenderer;
  try{
   const canvas=document.createElement('canvas');
   // Some GPUs reject the preferred attributes but supply a default WebGL2 context.
   const context=canvas.getContext('webgl2',{antialias:true,powerPreference:'high-performance'})
    ??canvas.getContext('webgl2');
   if(!context)throw new Error('WebGL2 unavailable');
   renderer=new T.WebGLRenderer({canvas,context});
  }catch{
   // eslint-disable-next-line react-hooks/set-state-in-effect -- WebGL initialization failed before its first frame.
   setStatus('error');
   return;
  }
  renderer.setPixelRatio(Math.min(devicePixelRatio,1.8));renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFShadowMap;renderer.outputColorSpace=T.SRGBColorSpace;renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.25;
  renderer.domElement.setAttribute('aria-label',mode==='iso'?'Изометрическая карта':'Трёхмерная карта');renderer.domElement.tabIndex=0;container.appendChild(renderer.domElement);
  const {width,height}=mapSize(scene.mapData),scale=Math.max(.55,width/1800,height/1200);
  const center=xyz(width/2,height/2),floorWidth=width/SCALE,floorDepth=height/SCALE;
  const world=new T.Scene();
  const waterTextures=new Set<T.Texture>();
  function addSurface(parent:T.Object3D,node:NonNullable<Scene['mapData']>['elements'][number],mask:ReturnType<typeof fogTexture>){
   const mesh=makeFloor(node,mask);
   if(isWaterSurface(node)){
    mesh.position.y=.028;
    if(mesh.material.map)waterTextures.add(mesh.material.map);
   }
   parent.add(mesh);
  }
  function waterline(map:Scene,token:Token,point:Point,scale:number){
   const water=waterAt(map,{...point,altitude:token.altitude});
   const sink=water?Math.min(water.depth/scale/SCALE,modelHeightForToken(token)*(water.mode==='swim'?.56:.25)):0;
   return .09+(token.altitude??0)/scale/SCALE-sink;
  }
  const fog=fogTexture(scene,userId,gm);
  const meshes=new Map<string,T.Group>();
  let contextLost=false;
  function invalidate(){
   if(!disposed&&!contextLost&&!frame&&!document.hidden)frame=requestAnimationFrame(render);
  }
  function pauseContext(){
   contextLost=true;
   cancelAnimationFrame(frame);
   frame=0;
  }
  function resumeContext(){
   // Three restores its buffers, but a stationary board has no ongoing render loop.
   contextLost=false;
   dirty=true;
   invalidate();
  }
  renderer.domElement.addEventListener('webglcontextlost',pauseContext);
  renderer.domElement.addEventListener('webglcontextrestored',resumeContext);
  refresh.current=()=>{dirty=true;invalidate();};
  function visibilityChanged(){
   if(document.hidden){cancelAnimationFrame(frame);frame=0;}
   else invalidate();
  }
  document.addEventListener('visibilitychange',visibilityChanged);
  const camera=mode==='iso'?new T.OrthographicCamera(-19,19,13,-13,.1,200*scale):new T.PerspectiveCamera(44,1,.1,200*scale);
  const controls=new OrbitControls(camera,renderer.domElement);controls.enableDamping=true;controls.dampingFactor=.09;controls.maxPolarAngle=Math.PI*.47;controls.minDistance=5;controls.maxDistance=75*scale;controls.minZoom=.5;controls.maxZoom=4;controls.enableRotate=true;controls.mouseButtons.LEFT=T.MOUSE.PAN;controls.mouseButtons.MIDDLE=T.MOUSE.ROTATE;controls.mouseButtons.RIGHT=T.MOUSE.PAN;controls.screenSpacePanning=false;if(mode==='iso')controls.minPolarAngle=controls.maxPolarAngle=Math.atan(Math.sqrt(2));
  controls.addEventListener('change',invalidate);
  const activeId=scene.viewFloorId??groundFloor,activeFrame=floorFrame(location,activeId);
  const floorIds=[groundFloor,...(location.floors??[]).map(floor=>floor.id)];
  const shown=stacked?floorIds.filter(id=>!cut||floorFrame(location,id).z<=activeFrame.z):[activeId];
  const focus=center.clone();
  if(stacked){
   const base=floorFrame(location,scene.viewFloorId??groundFloor);
   const altitudes=shown.map(id=>floorFrame(location,id).z);
   focus.y=((Math.max(...altitudes)+Math.min(...altitudes))/2-base.z)/base.scale/SCALE;
  }
  reset.current=()=>{camera.position.set(15*scale,20*scale,22*scale).add(focus);controls.target.copy(focus);if(camera instanceof T.OrthographicCamera){camera.zoom=stacked?.9:1.45;camera.updateProjectionMatrix();}controls.update();};reset.current();
  rotate.current=angle=>{const offset=camera.position.clone().sub(controls.target).applyAxisAngle(new T.Vector3(0,1,0),angle);camera.position.copy(controls.target).add(offset);controls.update();};
  const updateDaylight=createDaylight(world,center,scale,latest.current.timeOfDay);
  const board=new T.Mesh(new T.BoxGeometry(floorWidth+.4,.3,floorDepth+.4),new T.MeshStandardMaterial({color:'#29354c',roughness:.9}));board.position.copy(center);board.position.y=-.19;board.receiveShadow=true;if(!scene.surfaceOnly&&!floorOpenings(location,activeId).length)world.add(board);else{board.geometry.dispose();board.material.dispose();}
  clearMaterialCache();const floorMaterial=fogMaterial(new T.MeshStandardMaterial({color:scene.mapData?.background??'#425a42',roughness:.95}),fog);
  const ground=new T.Mesh(surfaceGeometry(location,scene,activeId,width,height),floorMaterial);ground.position.copy(center);ground.rotation.x=-Math.PI/2;ground.receiveShadow=true;world.add(ground);
  const art=scene.mapData?.version===2?floorArtwork.current:null;
  const resolution=Math.min(1,2400/Math.max(width,height)),floorX=Math.round(width*resolution),floorY=Math.round(height*resolution);
  const floor=art?mapSvg(art,width,height,floorX,floorY).then(async svg=>{
   return new T.CanvasTexture(await rasterizeMap(svg,floorX,floorY));
  }):scene.map&&(!scene.mapData||scene.mapData.useSceneImage)?imageTexture(scene.map,2048,{omitScenery:usesBuiltinScenery(scene),aspect:width/height,fit:scene.mapFit??'cover',background:scene.mapData?.background??'#252b29'}):null;
  floor?.then(texture=>{
   if(disposed){texture.dispose();return;}
   texture.colorSpace=T.SRGBColorSpace;
   texture.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());
   floorMaterial.map=texture;floorMaterial.color.set('#ffffff');floorMaterial.needsUpdate=true;
   renderer.domElement.dataset.mapTexture='ready';invalidate();
  }).catch(()=>{if(!disposed)latest.current.onError?.('Не удалось загрузить фон 3D-карты');});
  if(scene.mapData){const doc=scene.mapData;for(const n of doc.elements.filter(n=>doc.layers.some(l=>l.id===n.layerId&&l.visible&&l.opacity!==0))){if((!art&&['room','terrain','corridor'].includes(n.kind))||isWaterSurface(n))addSurface(world,n,fog);else if(n.kind==='object')world.add(makeObject(n,fog,scene));else if(n.kind==='text'){const label=makeLabel(n.label,n.color);label.position.copy(xyz(n.x+n.w/2,n.y+n.h/2,.3));label.scale.set(n.w/SCALE,n.h/SCALE,1);world.add(label);}}}
  function addWalls(map:Scene,parent:T.Object3D,mask:ReturnType<typeof fogTexture>) {
  for(const wall of map.walls??[]){const length=Math.hypot(wall.x2-wall.x1,wall.y2-wall.y1)/SCALE;if(length<.01)continue;const group=new T.Group();group.position.copy(xyz((wall.x1+wall.x2)/2,(wall.y1+wall.y2)/2));group.rotation.y=-Math.atan2(wall.y2-wall.y1,wall.x2-wall.x1);
   const window=wall.kind==='window',door=wall.kind==='door',height=window?.9:door?1.2:1.25;
   const material=fogMaterial(window?new T.MeshStandardMaterial({color:'#9acbd1',roughness:.15,metalness:.1,transparent:true,opacity:.55}):texturedMaterial(door?'#a48555':'#7b896f',door?'wood':'stone',[Math.max(1,length),1]),mask);
   const mesh=new T.Mesh(new T.BoxGeometry(length,height,door?.1:.16),material);mesh.position.y=height/2;mesh.castShadow=true;mesh.receiveShadow=true;if(door&&wall.open){mesh.position.x=-length/2;mesh.position.z=length/2;mesh.rotation.y=Math.PI/2;}else if(wall.open&&!door)continue;
   if(door){mesh.userData.wallId=wall.id;const knob=new T.Mesh(new T.SphereGeometry(.045,8,6),new T.MeshStandardMaterial({color:'#d7bf7d',metalness:.8}));knob.position.set(length*.3,.05,.08);mesh.add(knob);}group.add(mesh);parent.add(group);
  }
  }
  addWalls(scene,world,fog);
  if(scene.grid==='square'&&!scene.surfaceOnly){
   const positions:number[]=[],size=scene.gridSize,origin=scene.mapData?.gridOrigin??{x:0,y:0};
   const line=(a:T.Vector3,b:T.Vector3)=>positions.push(a.x,.045,a.z,b.x,.045,b.z);
   for(let x=((origin.x%size)+size)%size;x<=width;x+=size)line(xyz(x,0),xyz(x,height));
   for(let y=((origin.y%size)+size)%size;y<=height;y+=size)line(xyz(0,y),xyz(width,y));
   const geometry=new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(positions,3));
   world.add(new T.LineSegments(geometry,new T.LineBasicMaterial({color:'#b7b58e',transparent:true,opacity:.18})));
  }
  const otherFloors=new Map<string,{group:T.Group;surface:T.Mesh;mask:ReturnType<typeof fogTexture>;tokens:Map<string,T.Group>}>();
  function placeAt(id:string,x:number,y:number){
   const frame=floorFrame(location,id),base=floorFrame(location,groundFloor).scale;
   return xyz(((frame.x-activeFrame.x)*base+x*frame.scale)/activeFrame.scale,
    ((frame.y-activeFrame.y)*base+y*frame.scale)/activeFrame.scale,(frame.z-activeFrame.z)/activeFrame.scale/SCALE);
  }
  if(stacked)for(const id of shown){
   if(id===activeId)continue;
   const map=floorMap(location,id),{width:w,height:h}=mapSize(map.mapData);
   const group=new T.Group(),factor=floorFrame(location,id).scale/activeFrame.scale;
   group.position.copy(placeAt(id,0,0));group.scale.setScalar(factor);
   // Floors use the same planar origin as the active map, expressed in local units.
   group.position.x+=15*factor;group.position.z+=10*factor;
   const mask=fogTexture(map,userId,gm);
   mask.origin.set(group.position.x-15*factor,group.position.z-10*factor);
   mask.size.multiplyScalar(factor);
   const material=fogMaterial(new T.MeshStandardMaterial({color:map.mapData?.background??'#425a42',roughness:.95}),mask);
   const surface=new T.Mesh(surfaceGeometry(location,map,id,w,h),material);
   surface.position.copy(xyz(w/2,h/2));surface.rotation.x=-Math.PI/2;surface.userData.floorId=id;
   group.add(surface);addWalls(map,group,mask);
   const vector=[...(otherArtwork.current?.querySelectorAll<SVGSVGElement>('svg[data-floor-art]')??[])].find(art=>art.dataset.floorArt===id),ratio=Math.min(1,1500/Math.max(w,h)),rw=Math.round(w*ratio),rh=Math.round(h*ratio);
   const image=vector?mapSvg(vector,w,h,rw,rh).then(async svg=>new T.CanvasTexture(await rasterizeMap(svg,rw,rh)))
    : map.map&&(!map.mapData||map.mapData.useSceneImage)?imageTexture(map.map,1024,{aspect:w/h,fit:map.mapFit??'cover',background:map.mapData?.background??'#252b29'}):null;
   if(image)void image.then(texture=>{
    if(disposed){texture.dispose();return;}texture.colorSpace=T.SRGBColorSpace;material.map=texture;material.color.set('#fff');material.needsUpdate=true;invalidate();
   }).catch(()=>{});
   for(const item of map.mapData?.elements??[]){
    if(!map.mapData?.layers.some(layer=>layer.id===item.layerId&&layer.visible&&layer.opacity!==0))continue;
    if((!vector&&['room','terrain','corridor'].includes(item.kind))||isWaterSurface(item))addSurface(group,item,mask);
    if(item.kind==='object')group.add(makeObject(item,mask,map));
   }
   otherFloors.set(id,{group,surface,mask,tokens:new Map()});world.add(group);
  }
  if(stacked)for(const link of location.floorLinks??[]){
   if(!shown.includes(link.from.floorId)||!shown.includes(link.to.floorId))continue;
   const a=placeAt(link.from.floorId,link.from.x,link.from.y),b=placeAt(link.to.floorId,link.to.x,link.to.y);
   a.y+=.08;b.y+=.08;
   world.add(new T.Line(new T.BufferGeometry().setFromPoints([a,b]),new T.LineBasicMaterial({color:'#ddc185'})));
  }
  const zoneLayer=new T.Group();world.add(zoneLayer);
  let zoneKey='',zones:ReturnType<typeof buildZones>=[];
  function syncZones(at:Scene){
   const key=JSON.stringify(at.floorZones??[]);
   if(zoneKey===key)return;
   zoneKey=key;zones=buildZones(at,activeId);
   for(const mesh of zoneLayer.children.slice()){
    zoneLayer.remove(mesh);
    if(mesh instanceof T.Mesh){mesh.geometry.dispose();(mesh.material as T.Material).dispose();}
   }
   for(const zone of at.floorZones??[]){
   if(!zone.active)continue;
   const bottom=floorFrame(at,zone.floorId).z+(zone.altitude??0),top=bottom+zone.height;
   const color=fxPalette[zoneProfile(zone).tone].shade;
   for(const id of shown){
    const z=floorFrame(at,id).z;
    const ceiling=Math.min(top,...floorIds.map(other=>floorFrame(at,other).z).filter(height=>height>z));
    const from=Math.max(0,bottom-z),to=ceiling-z;
    if(from>=to)continue;
    const altitudes=to-from>.1?[from,from+(to-from)/2,to-.025]:[from];
    for(const altitude of altitudes){
     const strips=zoneSlice(at,zone,id,altitude);
     if(!strips.length)continue;
     const positions:number[]=[];
     for(const strip of strips){
      const a=placeAt(id,strip.x,strip.y),b=placeAt(id,strip.x+strip.width,strip.y+strip.height);
      const y=a.y+altitude/activeFrame.scale/SCALE+.055;
      positions.push(a.x,y,a.z,b.x,y,a.z,b.x,y,b.z,a.x,y,a.z,b.x,y,b.z,a.x,y,b.z);
     }
     const geometry=new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(positions,3));
     const material=new T.MeshBasicMaterial({color,transparent:true,opacity:altitude===from ? .28 : .085,depthWrite:false,side:T.DoubleSide});
     zoneLayer.add(new T.Mesh(geometry,material));
    }
   }
  }
  }
  const animators=new Map<T.Group,NonNullable<Awaited<ReturnType<typeof attachCharacter>>>>();
  const billboards=new WeakMap<T.Group,T.Sprite>();
  const loading=new Set<T.Group>();
  builtinScenery(scene,fog).then(g=>{
   if(!disposed){world.add(g);invalidate();}
   else g.traverse(n=>{if(n instanceof T.Mesh){n.geometry.dispose();for(const m of Array.isArray(n.material)?n.material:[n.material])m.dispose();}});
  }).catch(()=>{});
  function removePawn(group:T.Group){
   group.userData.disposed=true;
   group.removeFromParent();
   loading.delete(group);
   animators.get(group)?.dispose();
   animators.delete(group);
   group.traverse(node=>{
    if(!(node instanceof T.Mesh||node instanceof T.Sprite))return;
    if(node instanceof T.Mesh)node.geometry.dispose();
    for(const material of Array.isArray(node.material)?node.material:[node.material]){
     // Built-in rig textures are shared by the GLTF cache and other pawns.
     if(node instanceof T.Sprite||node.userData.portrait||group.userData.custom)material.map?.dispose();
     material.dispose();
    }
   });
  }
  function syncPawns(map:Scene,groups:Map<string,T.Group>,parent:T.Object3D,mask:typeof fog,systemId?:string){
   const ids=new Set(map.tokens.map(t=>t.id));
   for(const [id,group] of groups)if(!ids.has(id)){removePawn(group);groups.delete(id);}
   for(const token of map.tokens){
    const key=modelKey(token),old=groups.get(token.id);
    const visibleHealth=gm||token.ownerId===userId||token.faction!=='hostile'||!map.privateStats?.hp;
    const shown=latest.current.healthPresentation.get(token.id);
    if(old?.userData.key===key){
     updateTokenBillboard(billboards.get(old)!,token,visibleHealth,systemId==='d20',shown);
     continue;
    }
    if(old)removePawn(old);
    const group=makeToken(token,invalidate,gm);
    const billboard=group.children.find(child=>child instanceof T.Sprite) as T.Sprite;
    billboards.set(group,billboard);
    updateTokenBillboard(billboard,token,visibleHealth,systemId==='d20',shown);
    group.userData.key=key;
    group.userData.custom=!!token.modelAsset;
    if(old)group.rotation.y=old.rotation.y;
    groups.set(token.id,group);
    parent.add(group);
    loading.add(group);
    attachCharacter(group,token,mask).then(animator=>{
     if(disposed||group.userData.disposed){animator?.dispose();return;}
     if(animator)animators.set(group,animator);
    }).catch(()=>{
     if(!disposed&&!group.userData.disposed)latest.current.onError?.('Не удалось загрузить модель '+token.name);
    }).finally(()=>{
     if(disposed||!loading.delete(group))return;
     if(!loading.size)setModelsReady(true);
     invalidate();
    });
   }
  }
  const fogKeys=new Map([[fog,visibilityKey(scene,gm)]]);
  function syncFog(map:Scene,mask:typeof fog){
   const key=visibilityKey(map,gm);
   if(gm||fogKeys.get(mask)===key)return;
   fogKeys.set(mask,key);
   const updated=fogTexture(map,userId,gm);
   (mask.texture.image as HTMLCanvasElement).getContext('2d')!.drawImage(updated.texture.image,0,0);
   mask.texture.needsUpdate=true;
   updated.texture.dispose();
  }
  const selection=new T.Mesh(new T.TorusGeometry(.63,.022,6,64),new T.MeshBasicMaterial({color:'#edcc8f'}));selection.rotation.x=-Math.PI/2;selection.position.y=.13;world.add(selection);
  const ray=new T.Raycaster(),mouse=new T.Vector2(),plane=new T.Plane(new T.Vector3(0,1,0),0);
  function cast(event:PointerEvent){
   const rect=renderer.domElement.getBoundingClientRect();
   mouse.set((event.clientX-rect.left)/rect.width*2-1,-(event.clientY-rect.top)/rect.height*2+1);
   ray.setFromCamera(mouse,camera);
   const hit=new T.Vector3();
   if(!ray.ray.intersectPlane(plane,hit))return null;
   return {x:(hit.x+15)*SCALE,y:(hit.z+10)*SCALE};
  }
  function tokenAt(){for(const hit of ray.intersectObjects([...meshes.values()].filter(m=>m.visible),true)){let node:T.Object3D|null=hit.object;while(node){if(node.userData.tokenId)return String(node.userData.tokenId);node=node.parent;}}return null;}
  function context(current:Props,id:string){return {...current,token:current.scene.tokens.find(t=>t.id===id)};}
  function down(event:PointerEvent){
   if(event.button!==0||drag.current)return;
   const raw=cast(event);if(!raw)return;
   const current=latest.current,p=clampToMap(raw,current.scene.mapData),id=tokenAt();
   if(!id&&!current.aiming&&current.tool==='select'&&otherFloors.size){
    const hit=ray.intersectObjects([ground,...[...otherFloors.values()].map(f=>f.surface)])[0];
    const floorId=hit?.object.userData.floorId;
    if(typeof floorId==='string'){event.stopImmediatePropagation();current.onFloor(floorId);return;}
   }
   if(current.aiming){event.stopImmediatePropagation();controls.enabled=false;current.onTarget?.({...p,...(id?{id}:{})});current.onHover?.(null);return;}
   if(current.tool==='erase'&&current.gm){const drawing=mapDrawings(current.scene).findLast(d=>drawingContains(d,p,14));if(drawing)void current.command({type:'drawing.delete',sceneId:current.scene.id,id:drawing.id});return;}
   if(current.tool==='ping'){event.stopImmediatePropagation();controls.enabled=false;current.ping(p);return;}
   if(current.readOnly)return;
   if(id&&current.tool!=='pan'){
    event.stopImmediatePropagation();current.onSelect(id);
    const state=context(current,id),token=state.token;
    if(!token||!current.gm&&token.ownerId!==current.userId||current.placement?.id===id)return;
    const problem=movementProblem(state,token,[]);if(problem){current.onError?.(problem.message);return;}
    controls.enabled=false;renderer.domElement.setPointerCapture(event.pointerId);
    const live=current.liveTokens[id],origin=current.gm&&live?.visible&&live.sceneId===current.scene.id?{x:live.x!,y:live.y!}:{x:token.x,y:token.y};
    const g=startTokenDrag(current.scene,token,event.pointerId,raw,origin,current.combat);
    drag.current=g;current.onDrag?.({id,sceneId:g.sceneId,floorId:g.floorId,gestureId:g.gestureId,seq:0,...origin,phase:'move'});
    return;
   }
   if(current.gm){
    const door=ray.intersectObjects(world.children,true).find(h=>h.object.userData.wallId)?.object.userData.wallId;
    if(door){event.stopImmediatePropagation();void current.command({type:'wall.toggle',id:door});return;}
   }
   current.onSelect(null);
  }
  function move(event:PointerEvent){
   const current=latest.current,g=drag.current;
   if(current.aiming){const hit=cast(event);current.onHover?.(hit?clampToMap(hit,current.scene.mapData):null);return;}
   if(g?.pointerId!==event.pointerId)return;
   const hit=cast(event);if(!hit)return;
   const next=updateTokenDrag(g,hit,context(current,g.id));
   drag.current=next;invalidate();
   if(next.seq!==g.seq)current.onDrag?.({id:g.id,sceneId:g.sceneId,floorId:g.floorId,gestureId:g.gestureId,seq:next.seq,...next.current,path:next.path,phase:'move'});
  }
  function finish(event?:PointerEvent,save=false){
   const g=drag.current;
   if(g&&event&&g.pointerId!==event.pointerId)return;
   drag.current=null;controls.enabled=true;invalidate();
   if(!g)return;
   const current=latest.current,hit=save&&event?cast(event):null;
   if(hit){void current.placeToken(updateTokenDrag(g,hit,context(current,g.id)));return;}
   current.onDrag?.({id:g.id,sceneId:g.sceneId,floorId:g.floorId,gestureId:g.gestureId,seq:g.seq+1,...g.current,phase:'end'});
  }
  function up(event:PointerEvent){finish(event,true);}
  function cancel(event:PointerEvent){finish(event);}
  function dbl(event:MouseEvent){if(cast(event as PointerEvent)){const id=tokenAt();if(id)latest.current.onSheet(id);}}
  const leave=()=>latest.current.onHover?.(null);
  renderer.domElement.addEventListener('pointerleave',leave);
  renderer.domElement.addEventListener('pointerdown',down,true);renderer.domElement.addEventListener('pointermove',move);renderer.domElement.addEventListener('pointerup',up);renderer.domElement.addEventListener('pointercancel',cancel);renderer.domElement.addEventListener('lostpointercapture',cancel);renderer.domElement.addEventListener('dblclick',dbl);renderer.domElement.addEventListener('contextmenu',e=>e.preventDefault());
  const resize=()=>{const w=container.clientWidth,h=container.clientHeight;if(!w||!h)return;renderer.setSize(w,h);if(camera instanceof T.PerspectiveCamera)camera.aspect=w/h;else{camera.left=-16*scale*w/h;camera.right=16*scale*w/h;camera.top=16*scale;camera.bottom=-16*scale;}camera.updateProjectionMatrix();invalidate();};const observer=new ResizeObserver(resize);observer.observe(container);resize();
  const pressed=new Set<string>(),velocity=new T.Vector3();const typing=()=>!!document.querySelector('dialog[open]')||!!(document.activeElement as HTMLElement)?.closest('input,textarea,select,[contenteditable=true]');const keydown=(e:KeyboardEvent)=>{if(e.key==='Escape')finish();if(['KeyW','KeyA','KeyS','KeyD','ShiftLeft','ShiftRight'].includes(e.code)&&!typing()&&!e.ctrlKey&&!e.metaKey&&!e.altKey){pressed.add(e.code);invalidate();if(e.code.startsWith('Key'))e.preventDefault();}};const keyup=(e:KeyboardEvent)=>pressed.delete(e.code),blur=()=>{finish();pressed.clear();velocity.set(0,0,0);};window.addEventListener('keydown',keydown);window.addEventListener('keyup',keyup);window.addEventListener('blur',blur);
  const renderedEffects=new Set<string>(),cues=new Map<string,ReturnType<typeof prepareCue>>();
  const fx=createBattleFx3D();world.add(fx.mesh);
  const labels=new Map<string,T.Sprite>();
  const screenUp=new T.Vector3();
  let ambientTimer=0,fxTokens:Token[]=[],statuses:ReturnType<typeof tokenStatusCues>=[];
  const strikes=new Map<string, ReturnType<typeof createFinisher>>();
  const reduced=window.matchMedia('(prefers-reduced-motion: reduce)');
  reduced.addEventListener('change',invalidate);
  let preview:T.Group|null=null,previewKey='',previousArea:Props['area'];
  function disposeEffect(group:T.Group){
   world.remove(group);
   group.traverse(node=>{if(node instanceof T.Mesh||node instanceof T.Line){node.geometry.dispose();(node.material as T.Material).dispose();}});
  }
  let upperTokens:{token:Token;mesh:T.Group;to:T.Vector3}[]=[];
  function syncView(p:Props){
   syncZones(p.location);
   syncPawns(p.scene,meshes,world,fog,p.systemId);
   syncFog(p.scene,fog);
   fxTokens=visibleFxTokens(p.scene.tokens,activeId,p.gm).filter(token=>p.liveTokens[token.id]?.visible!==false);
   statuses=tokenStatusCues(fxTokens,p.scene);
   upperTokens=[];
   for(const [id,entry] of otherFloors){
    const map=floorMap(p.location,id);
    syncPawns(map,entry.tokens,entry.group,entry.mask,p.systemId);
    syncFog(map,entry.mask);
    const scale=floorFrame(p.location,id).scale;
    for(const token of map.tokens){
     const mesh=entry.tokens.get(token.id)!;
     mesh.visible=gm||!token.hidden;
     upperTokens.push({token,mesh,to:xyz(token.x,token.y,waterline(map,token,token,scale))});
    }
   }
   setModelsReady(!loading.size);
  }
  let previousFrame=0,centered:Props['focusToken'];
  function render(now:number){
   frame=0;
   if(disposed||document.hidden)return;
   const delta=previousFrame?Math.min(.05,(now-previousFrame)/1000):1/60;
   previousFrame=now;
   const p=latest.current;
   if(dirty){dirty=false;syncView(p);}
   if(p.focusToken&&centered!==p.focusToken){
    const token=p.scene.tokens.find(t=>t.id===p.focusToken?.tokenId);
    if(token){
     centered=p.focusToken;
     const target=xyz(token.x,token.y,(token.altitude??0)/activeFrame.scale/SCALE);
     camera.position.add(target.clone().sub(controls.target));
     controls.target.copy(target);controls.update();
    }
   }
   if(updateDaylight(p.timeOfDay,p.scene.lighting,now,reduced.matches))invalidate();
   if(drag.current&&p.revokedDrag?.gestureId===drag.current.gestureId){drag.current=null;controls.enabled=true;}
   const held=new Set<string>(),active=new Set<string>(),time=Date.now();
   const recent=p.combat?.effects??[];
   for(const id of renderedEffects)if(!recent.some(e=>e.id===id))renderedEffects.delete(id);
   for(const effect of recent){
    const waiting=p.heldForDice===effect.id;
    const age=Math.max(0,time-effect.createdAt);
    if(!waiting&&age>=fxWindow)continue;
    const kills=effect.results.filter(r=>{
     if(!r.finisher)return false;
     const token=p.scene.tokens.find(t=>t.id===r.id);
     return token&&(p.gm||!token.hidden)&&p.liveTokens[r.id]?.visible!==false&&deathSaves(token)?.status==='dead';
    });
    for(const result of kills){
     const id=result.finisher!;
     if(waiting||(!reduced.matches&&age<finishers[id].impact*1000))held.add(result.id);
     if(waiting||reduced.matches||age>=finisherSeconds*1000)continue;
     const target=meshes.get(result.id);
     if(!target)continue;
     const key=effect.id+':'+result.id;
     active.add(key);
     let strike=strikes.get(key);
     if(!strike){
      strike=createFinisher(id);
      strike.mesh.scale.setScalar(T.MathUtils.clamp(modelHeightForToken(p.scene.tokens.find(t=>t.id===result.id)!)/1.7,.8,2.5));
      strikes.set(key,strike);
      world.add(strike.mesh);
     }
     strike.mesh.position.copy(target.position);
     strike.update(age/1000,camera);
     invalidate();
    }
    if(waiting||renderedEffects.has(effect.id))continue;
    renderedEffects.add(effect.id);
    const actor=meshes.get(effect.actorId),dx=effect.to.x-effect.from.x,dy=effect.to.y-effect.from.y;
    const style=effectVisual(effect).style;
    if(actor&&!reduced.matches&&(['slash','claw','hammer','arrow','bolt','missiles','lance','fireball','fan','chain'].includes(style)||kills.length)){
     if(Math.hypot(dx,dy)>.01)actor.rotation.y=Math.atan2(dx,dy);
     animators.get(actor)?.attack(kills[0]?.finisher,age);
    }
   }
   for(const [key,strike] of strikes)if(!active.has(key)){strike.dispose();strikes.delete(key);}
   function animate(token:Token,mesh:T.Group,to:T.Vector3,local=false){
    const dx=to.x-mesh.position.x,dz=to.z-mesh.position.z;
    const distance=Math.hypot(dx,dz);
    const moving=distance>.001;
    if(moving){
     mesh.rotation.y=Math.atan2(dx,dz);
     // Follow a one-cell step over several frames. Never build a queue behind the cursor.
     const speed=local?8:5;
     mesh.position.lerp(to,Math.min(1,delta*Math.max(speed/distance,speed*.8)));
     invalidate();
    }else mesh.position.copy(to);
    mesh.position.y=to.y;
    const shown=p.healthPresentation.get(token.id);
    const pending=held.has(token.id)||!!shown&&shown.hp>0;
    const prone=!pending&&(p.systemId==='d20'?isProne(token):token.hp<=0);
    const dead=!pending&&p.systemId==='d20'&&deathSaves(token)?.status==='dead';
    if(animators.get(mesh)?.update(delta,moving,prone,dead))invalidate();
   }
   for(const {token,mesh,to} of upperTokens)animate(token,mesh,to);
   for(const token of p.scene.tokens){
    const mesh=meshes.get(token.id);
    if(!mesh)continue;
    const live=p.liveTokens[token.id];
    const local=drag.current?.id===token.id?drag.current.current:p.placement?.id===token.id&&p.placement.sceneId===p.scene.id?p.placement.current:null;
    const position=local??(live?.visible&&live.sceneId===p.scene.id?{x:live.x!,y:live.y!}:token);
    const to=xyz(position.x,position.y,waterline(p.scene,token,position,activeFrame.scale));
    animate(token,mesh,to,!!local);
    mesh.visible=(p.gm||!token.hidden)&&(!live||live.visible);
   }
   const selected=p.selected?meshes.get(p.selected):null;
   selection.visible=!!selected&&selected.visible;
   if(selected)selection.position.set(selected.position.x,selected.position.y+.11,selected.position.z);
   if(p.area!==previousArea){
    previousArea=p.area;const key=p.area?JSON.stringify(p.area):'';
    if(key!==previewKey){if(preview)disposeEffect(preview);preview=p.area?makeAreaOverlay(p.area,'#79efef'):null;if(preview)world.add(preview);previewKey=key;}
   }
   const quiet=reduced.matches,ageLimit=quiet?reducedFxWindow:fxWindow;
   const playing=recent.filter(effect=>effect.id!==p.heldForDice&&time-effect.createdAt<ageLimit).slice(-6);
   const cueIds=new Set(playing.map(effect=>effect.id)),labelIds=new Set<string>();
   for(const id of cues.keys())if(!cueIds.has(id))cues.delete(id);
   controls.update();
   screenUp.set(0,1,0).applyQuaternion(camera.quaternion);
   fx.begin(camera);
   for(const zone of zones)paintZone(fx.brush,zone,now/1000,quiet);
   for(const status of statuses)paintStatus(fx.brush,status,now/1000,quiet);
   for(const effect of playing){
    let cue=cues.get(effect.id);
    if(!cue){cue=prepareCue(effect,fxTokens,p.scene);cues.set(effect.id,cue);}
    const age=Math.max(0,time-effect.createdAt);
    paintCue(fx.brush,cue,age,quiet);
    const progress=(age-(quiet?50:impactTime(cue.profile.style)))/(quiet?875:1450);
    if(progress<0||progress>1)continue;
    for(const result of effect.results.slice(0,12)){
     const description=resultLabel(result,effect.kind),token=meshes.get(result.id);
     if(!description||!token?.visible)continue;
     const key=effect.id+':'+result.id;
     labelIds.add(key);
     let label=labels.get(key);
     if(!label){
      label=makeLabel(description.text,description.color);
      label.material.toneMapped=false;label.renderOrder=6;label.scale.multiplyScalar(result.critical?.9:.77);
      labels.set(key,label);world.add(label);
     }
     label.material.opacity=Math.min(1,progress*12,(1-progress)*3.2);
     const billboard=billboards.get(token)!;
     billboard.getWorldPosition(label.position);
     const clearance=billboard.scale.y*(1-billboard.center.y)+label.scale.y/2+.08;
     label.position.addScaledVector(screenUp,clearance+(quiet?0:progress*.52));
    }
   }
   for(const [id,label] of labels)if(!labelIds.has(id)){
    label.removeFromParent();label.material.map?.dispose();label.material.dispose();labels.delete(id);
   }
   fx.finish();
   const styles=playing.map(effect=>cues.get(effect.id)?.profile.style).join(' ');
   if(renderer.domElement.dataset.fxStyles!==styles)renderer.domElement.dataset.fxStyles=styles;
   if(renderer.domElement.dataset.motion!==(quiet?'reduced':'full'))renderer.domElement.dataset.motion=quiet?'reduced':'full';
   for(const texture of waterTextures)texture.offset.set(quiet?0:(now*.00007)%1,quiet?0:(now*.00004)%1);
   if(playing.length)invalidate();
   else if(!quiet&&(zones.length||statuses.length||waterTextures.size)&&!ambientTimer){
    const interval=zones.length||statuses.length?41:83;
    ambientTimer=window.setTimeout(()=>{ambientTimer=0;invalidate();},interval);
   }
   if(typing())pressed.clear();
   if(pressed.size||velocity.lengthSq()>1e-6){
    const forward=camera.getWorldDirection(new T.Vector3());
    forward.y=0;forward.normalize();
    const right=new T.Vector3().crossVectors(forward,camera.up).normalize(),desired=new T.Vector3();
    if(pressed.has('KeyW'))desired.add(forward);
    if(pressed.has('KeyS'))desired.sub(forward);
    if(pressed.has('KeyD'))desired.add(right);
    if(pressed.has('KeyA'))desired.sub(right);
    desired.normalize().multiplyScalar(pressed.has('ShiftLeft')||pressed.has('ShiftRight')?18:9);
    velocity.lerp(desired,Math.min(1,delta*12));
    const step=velocity.clone().multiplyScalar(delta);
    camera.position.add(step);controls.target.add(step);
    if(velocity.lengthSq()>1e-6)invalidate();
    else velocity.set(0,0,0);
   }
   renderer.render(world,camera);
  }
  invalidate();setStatus('ready');
  return()=>{disposed=true;refresh.current=null;cancelAnimationFrame(frame);
   renderer.domElement.removeEventListener('webglcontextlost',pauseContext);
   renderer.domElement.removeEventListener('webglcontextrestored',resumeContext);
   window.clearTimeout(ambientTimer);reduced.removeEventListener('change',invalidate);fx.dispose();
   document.removeEventListener('visibilitychange',visibilityChanged);controls.removeEventListener('change',invalidate);observer.disconnect();window.removeEventListener('keydown',keydown);window.removeEventListener('keyup',keyup);window.removeEventListener('blur',blur);if(drag.current)finish();for(const animator of animators.values())animator?.dispose();controls.dispose();renderer.domElement.removeEventListener('pointerleave',leave);if(preview)disposeEffect(preview);for(const strike of strikes.values())strike.dispose();renderer.domElement.removeEventListener('pointerdown',down,true);renderer.domElement.removeEventListener('pointermove',move);renderer.domElement.removeEventListener('pointerup',up);renderer.domElement.removeEventListener('pointercancel',cancel);renderer.domElement.removeEventListener('lostpointercapture',cancel);renderer.domElement.removeEventListener('dblclick',dbl);world.traverse(n=>{n.userData.disposed=true;if(n instanceof T.Mesh||n instanceof T.Sprite||n instanceof T.Line){if(n instanceof T.Mesh||n instanceof T.Line)n.geometry.dispose();for(const m of Array.isArray(n.material)?n.material:[n.material]){for(const value of Object.values(m))if(value instanceof T.Texture)value.dispose();m.dispose();}}});fog.texture.dispose();for(const floor of otherFloors.values())floor.mask.texture.dispose();renderer.dispose();renderer.forceContextLoss();renderer.domElement.remove();};
 },[props.mode,props.scene.id,geometryKey,props.gm,props.userId,stacked,cut]);
 return <div className="map3d" data-layers={layers} data-status={status} data-models-ready={modelsReady}><div className="map3d-canvas" ref={host}/>{status==='ready'&&!modelsReady&&<span className="map3d-model-loading">Загружаем фигуры…</span>}{status==='loading'&&<div className="map3d-loading"><LoaderCircle size={22}/>Поднимаем мир…</div>}{status==='error'&&<div className="map3d-error">Браузер не смог включить WebGL. Используйте режим 2D.</div>}<button className="map3d-reset" aria-label="Вернуть камеру 3D" onClick={()=>reset.current()}><Focus size={17}/></button><div className="map3d-angles" role="group" aria-label="Ракурс карты">
  <button className="icon-button" type="button" aria-label="Повернуть карту против часовой стрелки" onClick={()=>rotate.current(Math.PI/2)}><RotateCcw size={16}/></button>
  <button className="icon-button" type="button" aria-label="Повернуть карту по часовой стрелке" onClick={()=>rotate.current(-Math.PI/2)}><RotateCw size={16}/></button>
  {!!props.location.floors?.length&&<>
   <button className="icon-button" type="button" aria-label="Показать все этажи" title="Все этажи" aria-pressed={layers==='all'} onClick={()=>setLayers(layers==='all'?'single':'all')}><Layers3 size={16}/></button>
   <button className="icon-button" type="button" aria-label="Разрез до выбранного этажа" title="Скрыть этажи выше выбранного" aria-pressed={cut} onClick={()=>setLayers(cut?'single':'cut')}><Layers2 size={16}/></button>
  </>}
 </div><span className="map3d-hint">WASD — камера · СКМ — вращение · колесо — масштаб</span></div>;
}
