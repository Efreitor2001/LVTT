'use client';
import {useEffect,useRef,useState,useLayoutEffect} from 'react';
import * as T from 'three';
import {texturedMaterial,imageTexture,clearMaterialCache} from './materials3d';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {builtinScenery} from './builtin-scenery3d';
import {attachCharacter} from './character3d';
import {Focus,LoaderCircle} from 'lucide-react';
import type {AreaTemplate} from '../../lib/game/combat-types';
import {defaultSceneLighting} from '../../lib/game/lighting';
import {cannotMove,deathSaves,isProne} from '../../lib/game/vitality';
import {drawingContains} from '../../lib/game/drawings';
import type {Scene,WorldState,Command} from '../../lib/game/types';
import type {DragUpdate,LiveToken} from '../../lib/game/live';
import {snapPoint} from '../../lib/game/grid';
import {segmentClear} from '../../lib/game/vision';
import {movementCost} from '../../lib/game/movement';
import {SCALE,xyz,fogTexture,fogMaterial,makeObject,makeFloor,makeToken,makeLabel,makeAreaOverlay} from './scene3d';
type Point={x:number;y:number};
type Props={mode:'iso'|'3d';scene:Scene;gm:boolean;userId:string;paused:boolean;selected:string|null;onSelect:(id:string|null)=>void;onSheet:(id:string)=>void;command:(c:Command)=>Promise<boolean>;liveTokens:Record<string,LiveToken>;onDrag?:(update:DragUpdate)=>void;revokedDrag?:{id:string;gestureId:string}|null;combat?:WorldState['combat'];systemId?:string;onError?:(message:string)=>void;tool:string;ping:(point:Point)=>void;aiming?:boolean;area?:AreaTemplate|null;onHover?:(point:Point|null)=>void;onTarget?:(point:Point&{id?:string})=>void};
type Drag={id:string;gestureId:string;seq:number;start:Point;origin:Point;current:Point;path:Point[];moved:boolean;blocked:boolean};
export default function Map3D(props:Props){
 const host=useRef<HTMLDivElement>(null),latest=useRef(props);useLayoutEffect(()=>{latest.current=props;},[props]);
 const [status,setStatus]=useState('loading'),[error,setError]=useState('');
 const reset=useRef<()=>void>(()=>{}),drag=useRef<Drag|null>(null);
 const [modelsReady,setModelsReady]=useState(false);
 const meshes=useRef(new Map<string,T.Group>()),worldRef=useRef<T.Scene|null>(null),fogRef=useRef<ReturnType<typeof fogTexture>|null>(null);
 const geometryKey=JSON.stringify([props.scene.mapData,props.scene.map,props.scene.walls,props.scene.grid,props.scene.gridSize,props.scene.distance,props.scene.unit,props.scene.lighting,props.scene.mapFit]);
 useEffect(()=>{
  const container=host.current;if(!container)return;let disposed=false,frame=0;setStatus('loading');setModelsReady(false);setError('');
  let renderer:T.WebGLRenderer;
 // eslint-disable-next-line react-hooks/set-state-in-effect -- Synchronizes UI with a browser/WebGL or room subscription lifecycle.
  try{renderer=new T.WebGLRenderer({antialias:true,alpha:false,powerPreference:'high-performance'});}catch{setError('Браузер не смог включить WebGL. Используйте режим 2D.');setStatus('error');return;}
  renderer.setPixelRatio(Math.min(devicePixelRatio,1.8));renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFShadowMap;renderer.outputColorSpace=T.SRGBColorSpace;renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.25;
  renderer.domElement.setAttribute('aria-label',props.mode==='iso'?'Изометрическая карта':'Трёхмерная карта');renderer.domElement.tabIndex=0;container.appendChild(renderer.domElement);
  const world=new T.Scene();world.background=new T.Color('#14231c');world.fog=new T.Fog('#14231c',65,120);worldRef.current=world;
  const fog=fogTexture(props.scene,props.userId,props.gm);fogRef.current=fog;
  const camera=props.mode==='iso'?new T.OrthographicCamera(-19,19,13,-13,.1,200):new T.PerspectiveCamera(44,1,.1,200);
  const controls=new OrbitControls(camera,renderer.domElement);controls.enableDamping=true;controls.dampingFactor=.09;controls.maxPolarAngle=Math.PI*.47;controls.minDistance=5;controls.maxDistance=75;controls.minZoom=.5;controls.maxZoom=4;controls.enableRotate=true;controls.mouseButtons.LEFT=T.MOUSE.PAN;controls.mouseButtons.MIDDLE=T.MOUSE.ROTATE;controls.mouseButtons.RIGHT=T.MOUSE.PAN;controls.screenSpacePanning=false;if(props.mode==='iso')controls.minPolarAngle=controls.maxPolarAngle=Math.atan(Math.sqrt(2));
  reset.current=()=>{camera.position.set(15,20,22);controls.target.set(0,0,0);if(camera instanceof T.OrthographicCamera){camera.zoom=1.45;camera.updateProjectionMatrix();}controls.update();};reset.current();
  const lighting=props.scene.lighting??defaultSceneLighting;
  const tint=new T.Color(lighting.color);
  world.add(new T.HemisphereLight(new T.Color('#dfedcf').multiply(tint),new T.Color('#334c3b').multiply(tint),2.7*lighting.intensity));const sun=new T.DirectionalLight(new T.Color('#ffe6b5').multiply(tint),3*lighting.intensity);sun.position.set(-12,30,8);sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);sun.shadow.camera.left=-23;sun.shadow.camera.right=23;sun.shadow.camera.top=23;sun.shadow.camera.bottom=-23;sun.shadow.bias=-.0003;sun.shadow.normalBias=.03;world.add(sun);
  const board=new T.Mesh(new T.BoxGeometry(30.4,.3,20.4),new T.MeshStandardMaterial({color:'#273e30',roughness:.9}));board.position.y=-.19;board.receiveShadow=true;world.add(board);
  clearMaterialCache();const loader=new T.TextureLoader(),floorMaterial=fogMaterial(new T.MeshStandardMaterial({color:props.scene.mapData?.background??'#425a42',roughness:.95}),fog);
  const ground=new T.Mesh(new T.PlaneGeometry(30,20),floorMaterial);ground.rotation.x=-Math.PI/2;ground.receiveShadow=true;world.add(ground);
  if(props.scene.map&&(!props.scene.mapData||props.scene.mapData.useSceneImage))imageTexture(props.scene.map,2048,{aspect:1.5,fit:props.scene.mapFit??'cover',background:props.scene.mapData?.background??'#252b29'}).then(texture=>{if(disposed){texture.dispose();return;}texture.colorSpace=T.SRGBColorSpace;texture.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());floorMaterial.map=texture;floorMaterial.color.set('#ffffff');floorMaterial.needsUpdate=true;}).catch(()=>latest.current.onError?.('Не удалось загрузить фон 3D-карты'));
  if(props.scene.mapData){const doc=props.scene.mapData;for(const n of doc.elements.filter(n=>doc.layers.some(l=>l.id===n.layerId&&l.visible))){if(['room','terrain','corridor'].includes(n.kind))world.add(makeFloor(n,fog));else if(n.kind==='object')world.add(makeObject(n,fog,props.scene));else if(n.kind==='text'){const label=makeLabel(n.label,n.color);label.position.copy(xyz(n.x+n.w/2,n.y+n.h/2,.3));label.scale.set(n.w/SCALE,n.h/SCALE,1);world.add(label);}}}
  for(const wall of props.scene.walls??[]){const length=Math.hypot(wall.x2-wall.x1,wall.y2-wall.y1)/SCALE;if(length<.01)continue;const group=new T.Group();group.position.copy(xyz((wall.x1+wall.x2)/2,(wall.y1+wall.y2)/2));group.rotation.y=-Math.atan2(wall.y2-wall.y1,wall.x2-wall.x1);
   const window=wall.kind==='window',door=wall.kind==='door',height=window?.9:door?1.2:1.25;
   const material=fogMaterial(window?new T.MeshStandardMaterial({color:'#9acbd1',roughness:.15,metalness:.1,transparent:true,opacity:.55}):texturedMaterial(door?'#a48555':'#7b896f',door?'wood':'stone',[Math.max(1,length),1]),fog);
   const mesh=new T.Mesh(new T.BoxGeometry(length,height,door?.1:.16),material);mesh.position.y=height/2;mesh.castShadow=true;mesh.receiveShadow=true;if(door&&wall.open){mesh.position.x=-length/2;mesh.position.z=length/2;mesh.rotation.y=Math.PI/2;}else if(wall.open&&!door)continue;
   if(door){mesh.userData.wallId=wall.id;const knob=new T.Mesh(new T.SphereGeometry(.045,8,6),new T.MeshStandardMaterial({color:'#d7bf7d',metalness:.8}));knob.position.set(length*.3,.05,.08);mesh.add(knob);}group.add(mesh);world.add(group);
  }
  const grid=new T.GridHelper(30,30/(props.scene.gridSize/SCALE),'#b7b58e','#8f9d78');grid.position.y=.045;const gridMaterial=grid.material as T.Material;gridMaterial.transparent=true;gridMaterial.opacity=.12;grid.scale.z=2/3;if(props.scene.grid==='square')world.add(grid);
  const animators=new Map<string,Awaited<ReturnType<typeof attachCharacter>>>(),modelLoads:Promise<unknown>[]=[];builtinScenery(props.scene,fog).then(g=>{if(!disposed)world.add(g);else g.traverse(n=>{if(n instanceof T.Mesh){n.geometry.dispose();for(const m of Array.isArray(n.material)?n.material:[n.material])m.dispose();}});}).catch(()=>{});meshes.current=new Map();for(const token of props.scene.tokens){const g=makeToken(token,loader,props.gm);meshes.current.set(token.id,g);world.add(g);modelLoads.push(attachCharacter(g,token,fog).then(a=>{if(disposed){a?.dispose();return;}animators.set(token.id,a);}).catch(()=>latest.current.onError?.('Не удалось загрузить модель '+token.name)));}Promise.all(modelLoads).then(()=>{if(!disposed)setModelsReady(true);});
  const selection=new T.Mesh(new T.TorusGeometry(.63,.022,6,64),new T.MeshBasicMaterial({color:'#edcc8f'}));selection.rotation.x=-Math.PI/2;selection.position.y=.13;world.add(selection);
  const ray=new T.Raycaster(),mouse=new T.Vector2(),plane=new T.Plane(new T.Vector3(0,1,0),0);
  function cast(event:PointerEvent){const rect=renderer.domElement.getBoundingClientRect();mouse.set((event.clientX-rect.left)/rect.width*2-1,-(event.clientY-rect.top)/rect.height*2+1);ray.setFromCamera(mouse,camera);const hit=new T.Vector3();if(!ray.ray.intersectPlane(plane,hit))return null;return {x:Math.max(0,Math.min(1800,(hit.x+15)*SCALE)),y:Math.max(0,Math.min(1200,(hit.z+10)*SCALE))};}
  function tokenAt(){for(const hit of ray.intersectObjects([...meshes.current.values()],true)){let node:T.Object3D|null=hit.object;while(node){if(node.userData.tokenId)return String(node.userData.tokenId);node=node.parent;}}return null;}
  function down(event:PointerEvent){if(event.button!==0)return;const p=cast(event);if(!p)return;const current=latest.current,id=tokenAt();if(current.aiming){event.stopImmediatePropagation();controls.enabled=false;current.onTarget?.({...p,...(id?{id}:{})});current.onHover?.(null);return;}if(current.tool==='erase'&&current.gm){const drawing=current.scene.drawings.findLast(d=>drawingContains(d,p,14));if(drawing)void current.command({type:'drawing.delete',sceneId:current.scene.id,id:drawing.id});return;}if(current.tool==='ping'){event.stopImmediatePropagation();controls.enabled=false;current.ping(p);return;}if(id&&current.tool!=='pan'){event.stopImmediatePropagation();current.onSelect(id);const token=current.scene.tokens.find(t=>t.id===id)!;if(!current.gm&&token.ownerId!==current.userId)return;if(!current.gm&&cannotMove(token)){current.onError?.('Состояние персонажа запрещает перемещение');return;}if(!current.gm&&current.paused){current.onError?.('Игра приостановлена');return;}const turn=current.combat?.currentTokenId!==undefined?current.combat.currentTokenId:current.combat?.order[current.combat.turn];if(!current.gm&&current.combat?.active&&turn!==id){current.onError?.('Сейчас ход другого участника');return;}controls.enabled=false;renderer.domElement.setPointerCapture(event.pointerId);const live=current.liveTokens[id],origin=live?.visible?{x:live.x!,y:live.y!}:{x:token.x,y:token.y};drag.current={id,gestureId:crypto.randomUUID(),seq:0,start:p,origin,current:origin,path:[origin],moved:false,blocked:false};current.onDrag?.({id,sceneId:current.scene.id,gestureId:drag.current.gestureId,seq:0,...origin,phase:'move'});return;}
   if(current.gm){const door=ray.intersectObjects(world.children,true).find(h=>h.object.userData.wallId)?.object.userData.wallId;if(door){event.stopImmediatePropagation();void current.command({type:'wall.toggle',id:door});return;}}current.onSelect(null);
  }
  function move(event:PointerEvent){const current=latest.current;if(current.aiming){current.onHover?.(cast(event));return;}const g=drag.current;if(!g)return;const p=cast(event);if(!p)return;let to={x:g.origin.x+p.x-g.start.x,y:g.origin.y+p.y-g.start.y};to.x=Math.max(25,Math.min(1775,to.x));to.y=Math.max(25,Math.min(1175,to.y));if(!current.gm&&current.combat?.active)to=snapPoint(to.x,to.y,current.scene.gridSize,current.scene.grid);const token=current.scene.tokens.find(t=>t.id===g.id);if(!token)return;const path=[...g.path];if(Math.hypot(to.x-path.at(-1)!.x,to.y-path.at(-1)!.y)>current.scene.gridSize*.4&&path.length<190)path.push(to);if(!current.gm){const left=Math.max(0,(token.speed??9)+(current.combat?.dash?.[token.id]??0)-(current.combat?.movement?.[token.id]??0));if(!segmentClear(current.scene,g.current,to,'movement')||current.combat?.active&&movementCost(current.scene,token,to,path,current.systemId==='d20')>left+.001){if(!g.blocked)current.onError?.('Предел движения или преграда');g.blocked=true;return;}}g.current=to;g.path=path;g.seq++;g.moved||=Math.hypot(p.x-g.start.x,p.y-g.start.y)>3;g.blocked=false;current.onDrag?.({id:g.id,sceneId:current.scene.id,gestureId:g.gestureId,seq:g.seq,...to,path,phase:'move'});}
  function end(cancel=false){const g=drag.current;drag.current=null;controls.enabled=true;if(!g)return;const current=latest.current,finish=()=>current.onDrag?.({id:g.id,sceneId:current.scene.id,gestureId:g.gestureId,seq:g.seq+1,...g.current,phase:'end'});if(cancel||!g.moved){finish();return;}const p=snapPoint(g.current.x,g.current.y,current.scene.gridSize,current.scene.grid);void current.command({type:'move',id:g.id,sceneId:current.scene.id,gestureId:g.gestureId,...p,path:g.path}).finally(finish);}
  function up(){end();}function cancel(){end(true);}function dbl(event:MouseEvent){const p=cast(event as PointerEvent);if(p){const id=tokenAt();if(id)latest.current.onSheet(id);}}
  const leave=()=>latest.current.onHover?.(null);
  renderer.domElement.addEventListener('pointerleave',leave);
  renderer.domElement.addEventListener('pointerdown',down,true);renderer.domElement.addEventListener('pointermove',move);renderer.domElement.addEventListener('pointerup',up);renderer.domElement.addEventListener('pointercancel',cancel);renderer.domElement.addEventListener('dblclick',dbl);renderer.domElement.addEventListener('contextmenu',e=>e.preventDefault());
  const resize=()=>{const w=container.clientWidth,h=container.clientHeight;if(!w||!h)return;renderer.setSize(w,h);if(camera instanceof T.PerspectiveCamera)camera.aspect=w/h;else{camera.left=-16*w/h;camera.right=16*w/h;camera.top=16;camera.bottom=-16;}camera.updateProjectionMatrix();};const observer=new ResizeObserver(resize);observer.observe(container);resize();
  const pressed=new Set<string>(),velocity=new T.Vector3();const typing=()=>!!document.querySelector('dialog[open]')||!!(document.activeElement as HTMLElement)?.closest('input,textarea,select,[contenteditable=true]');const keydown=(e:KeyboardEvent)=>{if(['KeyW','KeyA','KeyS','KeyD','ShiftLeft','ShiftRight'].includes(e.code)&&!typing()&&!e.ctrlKey&&!e.metaKey&&!e.altKey){pressed.add(e.code);if(e.code.startsWith('Key'))e.preventDefault();}};const keyup=(e:KeyboardEvent)=>pressed.delete(e.code),blur=()=>{pressed.clear();velocity.set(0,0,0);};window.addEventListener('keydown',keydown);window.addEventListener('keyup',keyup);window.addEventListener('blur',blur);
  const renderedEffects=new Set<string>(),effects:T.Group[]=[];
  let preview:T.Group|null=null,previewKey='',previousArea:Props['area'];
  function disposeEffect(group:T.Group){
   world.remove(group);
   group.traverse(node=>{if(node instanceof T.Mesh||node instanceof T.Line){node.geometry.dispose();(node.material as T.Material).dispose();}});
  }
  let previousFrame=performance.now();function render(){if(disposed)return;const now=performance.now(),delta=(now-previousFrame)/1000;previousFrame=now;frame=requestAnimationFrame(render);const p=latest.current;if(drag.current&&p.revokedDrag?.gestureId===drag.current.gestureId){drag.current=null;controls.enabled=true;}
   for(const token of p.scene.tokens){const mesh=meshes.current.get(token.id);if(!mesh)continue;const live=p.liveTokens[token.id],local=drag.current?.id===token.id?drag.current.current:null,position=local??(live?.visible?{x:live.x!,y:live.y!}:token);const to=xyz(position.x,position.y,.09);const moving=mesh.position.distanceToSquared(to)>.0005;mesh.position.lerp(to,local?1:.45);if(moving){const direction=to.clone().sub(mesh.position);if(direction.lengthSq()>.00001)mesh.rotation.y=Math.atan2(direction.x,direction.z);}animators.get(token.id)?.update(delta,moving,p.systemId==='d20'?isProne(token):token.hp<=0,p.systemId==='d20'&&deathSaves(token)?.status==='dead');mesh.visible=(p.gm||!token.hidden)&&(!live||live.visible);}
   const selected=p.selected?meshes.current.get(p.selected):null;selection.visible=!!selected&&selected.visible;if(selected)selection.position.set(selected.position.x,.2,selected.position.z);
   if(p.area!==previousArea){
    previousArea=p.area;const key=p.area?JSON.stringify(p.area):'';
    if(key!==previewKey){if(preview)disposeEffect(preview);preview=p.area?makeAreaOverlay(p.area,'#79efef'):null;if(preview)world.add(preview);previewKey=key;}
   }
   for(const effect of p.combat?.effects??[]){
    if(renderedEffects.has(effect.id)||Date.now()-effect.createdAt>2600||['death-save','first-aid'].includes(effect.kind))continue;
    renderedEffects.add(effect.id);
    const actor=meshes.current.get(effect.actorId),dx=effect.to.x-effect.from.x,dy=effect.to.y-effect.from.y;
    if(actor&&Math.hypot(dx,dy)>.01)actor.rotation.y=Math.atan2(dx,dy);
    animators.get(effect.actorId)?.attack();
    const g=new T.Group();g.userData.createdAt=effect.createdAt;g.userData.from=xyz(effect.from.x,effect.from.y,.5);g.userData.to=xyz(effect.to.x,effect.to.y,.4);
    const beam=new T.Mesh(new T.SphereGeometry(.14,12,8),new T.MeshBasicMaterial({color:effect.color}));g.add(beam);
    if(effect.area)g.add(makeAreaOverlay(effect.area,effect.color));
    else{
     const ring=new T.Mesh(new T.TorusGeometry(1,.025,6,48),new T.MeshBasicMaterial({color:effect.color,transparent:true}));
     ring.rotation.x=-Math.PI/2;ring.visible=false;g.add(ring);g.userData.radius=Math.max(.6,effect.radius/SCALE*p.scene.gridSize/p.scene.distance);
    }
    world.add(g);effects.push(g);
   }
   for(let i=effects.length-1;i>=0;i--){
    const g=effects[i],t=(Date.now()-g.userData.createdAt)/2600;
    if(t>=1){disposeEffect(g);effects.splice(i,1);continue;}
    g.children[0].position.lerpVectors(g.userData.from,g.userData.to,Math.min(1,t*4));
    if(t>.22&&g.userData.radius){
     const ring=g.children[1] as T.Mesh;ring.visible=true;ring.position.copy(g.userData.to);
     ring.scale.setScalar((.3+t)*g.userData.radius);(ring.material as T.MeshBasicMaterial).opacity=1-t;
    }
   }
   if(typing())pressed.clear();const forward=new T.Vector3();camera.getWorldDirection(forward);forward.y=0;forward.normalize();const right=new T.Vector3().crossVectors(forward,new T.Vector3(0,1,0)).normalize(),desired=new T.Vector3();if(pressed.has('KeyW'))desired.add(forward);if(pressed.has('KeyS'))desired.sub(forward);if(pressed.has('KeyD'))desired.add(right);if(pressed.has('KeyA'))desired.sub(right);desired.normalize().multiplyScalar(pressed.has('ShiftLeft')||pressed.has('ShiftRight')?18:9);velocity.lerp(desired,Math.min(1,delta*12));const step=velocity.clone().multiplyScalar(Math.min(.05,delta));camera.position.add(step);controls.target.add(step);controls.update();renderer.render(world,camera);
  }render();setStatus('ready');
  return()=>{disposed=true;cancelAnimationFrame(frame);observer.disconnect();window.removeEventListener('keydown',keydown);window.removeEventListener('keyup',keyup);window.removeEventListener('blur',blur);if(drag.current)end(true);for(const animator of animators.values())animator?.dispose();controls.dispose();renderer.domElement.removeEventListener('pointerleave',leave);if(preview)disposeEffect(preview);for(const effect of effects)disposeEffect(effect);renderer.domElement.removeEventListener('pointerdown',down,true);renderer.domElement.removeEventListener('pointermove',move);renderer.domElement.removeEventListener('pointerup',up);renderer.domElement.removeEventListener('pointercancel',cancel);renderer.domElement.removeEventListener('dblclick',dbl);world.traverse(n=>{n.userData.disposed=true;if(n instanceof T.Mesh||n instanceof T.Sprite){if(n instanceof T.Mesh)n.geometry.dispose();for(const m of Array.isArray(n.material)?n.material:[n.material]){for(const value of Object.values(m))if(value instanceof T.Texture)value.dispose();m.dispose();}}});fog.texture.dispose();renderer.dispose();renderer.domElement.remove();worldRef.current=null;fogRef.current=null;};
 },[props.mode,props.scene.id,geometryKey,props.gm,props.userId,props.scene.tokens.map(t=>JSON.stringify([t.id,t.name,t.portrait,t.portraitAsset,t.color,t.modelId,t.modelAsset,t.modelHeight,t.creatureSize,t.classId,t.monsterId])).join('|')]);
 useEffect(()=>{const fog=fogRef.current;if(!fog)return;const updated=fogTexture(props.scene,props.userId,props.gm);const original=fog.texture.image as HTMLCanvasElement;original.getContext('2d')!.drawImage(updated.texture.image,0,0);fog.texture.needsUpdate=true;updated.texture.dispose();},[props.scene.tokens,props.scene.fog,props.scene.drawings,props.scene.visionMode,props.userId,props.gm]);
 return <div className="map3d" data-status={status} data-models-ready={modelsReady}><div className="map3d-canvas" ref={host}/>{status==='ready'&&!modelsReady&&<span className="map3d-model-loading">Загружаем фигуры…</span>}{status==='loading'&&<div className="map3d-loading"><LoaderCircle size={22}/>Поднимаем мир…</div>}{error&&<div className="map3d-error">{error}</div>}<button className="map3d-reset" aria-label="Вернуть камеру 3D" onClick={()=>reset.current()}><Focus size={17}/></button><span className="map3d-hint">WASD — камера · СКМ — вращение · колесо — масштаб</span></div>;
}
