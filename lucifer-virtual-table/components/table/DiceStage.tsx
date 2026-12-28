'use client';
import {useEffect,useMemo,useRef,useState} from 'react';
import {X,SkipForward,Volume2,VolumeX} from 'lucide-react';
import type {RollResult,CustomDie,RollItem,RollSelection} from '../../lib/game/types';
import type {BufferGeometry,NormalBufferAttributes,Group,MeshBasicMaterial,MeshPhysicalMaterial} from 'three';
import {naturalRoll,naturalRolls,rollSelections,rollSelectionLabels,type NaturalRoll} from '../../lib/game/roll-display';
import {NaturalRollBadges} from './RollDetails';
import {criticalGlowDuration,glowTone,lightCriticalDice} from './dice-critical-glow';
import type {useDiceAudio} from '../../hooks/use-dice-audio';

type Props={roll:RollResult;custom:CustomDie[];color:string;reduced:boolean;sound:ReturnType<typeof useDiceAudio>;criticalSounds?:NaturalRoll[];onClose:()=>void};
type Phase='preparing'|'rolling'|'landed'|'discarding'|'settled';
type DieSpec={item:RollItem;notation:string;percent?:'tens'|'units';selection?:RollSelection;natural?:NaturalRoll};
type DieMesh={group:Group;surface:MeshPhysicalMaterial;labels:MeshBasicMaterial[];discard:boolean;natural?:NaturalRoll};
const landingPause=630,discardDuration=360,maxVisibleDice=24;

function stageDice(roll:RollResult) {
 const selections=rollSelections(roll);
 const all=roll.groups.flatMap((group,i)=>group.items.filter(item=>!item.rerolled).flatMap((item):DieSpec[]=>{
  if(/d0*100$/i.test(group.notation))return [
   {item:{...item,label:String(Math.floor((item.value%100)/10)*10).padStart(2,'0')},notation:'1d10',percent:'tens'},
   {item:{...item,label:String(item.value%10)},notation:'1d10',percent:'units'},
  ];
  return [{item,notation:group.notation,selection:selections[i],natural:naturalRoll(group,item)}];
 }));
 // Keep both dice of a pair together, including when a larger formula reaches the tray limit.
 const visible=new Set([...all.filter(d=>d.selection),...all.filter(d=>!d.selection)].slice(0,maxVisibleDice));
 return {dice:all.filter(d=>visible.has(d)),limited:all.length>visible.size,modes:[...new Set(selections.filter(s=>s!==undefined))]};
}

export default function DiceStage({roll,custom,color,reduced,sound,criticalSounds,onClose}:Props){
 const host=useRef<HTMLDivElement>(null),soundedRoll=useRef<RollResult|null>(null);
 const [phase,setPhase]=useState<Phase>(reduced?'settled':'preparing'),[fallback,setFallback]=useState(false);
 const [skippedRoll,setSkippedRoll]=useState<RollResult|null>(null);
 const immediate=reduced||skippedRoll===roll,settled=phase==='settled';
 const {dice:specs,limited,modes}=useMemo(()=>stageDice(roll),[roll]);
 const naturalResults=useMemo(()=>naturalRolls(roll),[roll]),{impact,critical}=sound;
 const hasDiscard=specs.some(spec=>spec.selection&&spec.item.dropped);
 useEffect(()=>{
  function settle(){
   setPhase('settled');
   if(soundedRoll.current!==roll){soundedRoll.current=roll;critical(criticalSounds??naturalResults);}
  }
  // eslint-disable-next-line react-hooks/set-state-in-effect -- Reset the presentation when the browser renderer starts or is skipped.
  setFallback(false);
  if(immediate||!specs.length){settle();return;}
  setPhase('preparing');
  let cancelled=false,frame=0;
  const disposables:{dispose:()=>void}[]=[],cleanups:(()=>void)[]=[],timers:ReturnType<typeof setTimeout>[]=[];
  function useFallback(){
   if(cancelled)return;
   setFallback(true);
   if(!hasDiscard){settle();return;}
   setPhase('rolling');
   const rollDuration=680;
   timers.push(setTimeout(()=>setPhase('landed'),rollDuration));
   timers.push(setTimeout(()=>setPhase('discarding'),rollDuration+landingPause));
   timers.push(setTimeout(settle,rollDuration+landingPause+discardDuration));
  }
  async function init(){
   const [THREE,{d10Geometry,describeDie},{DiceThrow},{RoundedBoxGeometry}]=await Promise.all([
    import('three'),import('../../lib/game/geometry'),import('../../lib/game/dice-physics'),import('three/examples/jsm/geometries/RoundedBoxGeometry.js')
   ]);
   if(cancelled||!host.current)return;
   const target=host.current;
   const definitions=specs.map(spec=>{
    const {notation,percent}=spec;
    const match=notation.match(/d(\d+|F|\[([^\]]+)\])/i),sides=Number(match?.[1]),customDie=custom.find(d=>d.id===match?.[2]);
    const labels=percent==='tens'?Array.from({length:10},(_,i)=>String(i*10).padStart(2,'0')):percent==='units'?Array.from({length:10},(_,i)=>String(i)):customDie?customDie.faces.map(f=>f.label):/dF/i.test(notation)?['−','0','+','−','0','+']:Array.from({length:Number.isFinite(sides)&&sides<101?sides:6},(_,i)=>String(i+1));
    let geometry:BufferGeometry<NormalBufferAttributes>;
    if(sides===4)geometry=new THREE.TetrahedronGeometry(.64);
    else if(sides===8)geometry=new THREE.OctahedronGeometry(.64);
    else if(sides===10)geometry=d10Geometry();
    else if(sides===12)geometry=new THREE.DodecahedronGeometry(.64);
    else if(sides===20)geometry=new THREE.IcosahedronGeometry(.64);
    else geometry=new THREE.BoxGeometry(.78,.78,.78);
    disposables.push(geometry);
    return {...spec,labels,sides,geometry,description:describeDie(geometry)};
   });
   const aspect=target.clientWidth/Math.max(1,target.clientHeight),halfWidth=specs.length>8?6:Math.min(6,Math.max(2.8,aspect*4)),halfDepth=specs.length>8?4:3.2;
   const simulation=new DiceThrow(definitions.map(d=>({vertices:d.description.vertices,faces:d.description.faces.map(f=>f.indices)})),halfWidth,halfDepth);
   // Preparing the trajectory lets us label the eventual upper face before the
   // first visible frame. The resting die never needs a corrective rotation.
   let finished=false;
   while(!finished){
    const deadline=performance.now()+6;
    do{finished=simulation.step();}while(!finished&&performance.now()<deadline);
    if(cancelled)return;
    if(!finished)await new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));
   }
   if(cancelled)return;
   const scene=new THREE.Scene(),renderer=new THREE.WebGLRenderer({alpha:true,antialias:true,powerPreference:'high-performance'});
   renderer.setPixelRatio(Math.min(devicePixelRatio,1.75));renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;renderer.setClearColor(0,0);
   disposables.push(renderer);target.appendChild(renderer.domElement);cleanups.push(()=>renderer.domElement.remove());
   const canvas=renderer.domElement;
   canvas.dataset.diceCount=canvas.dataset.visibleDice=String(specs.length);
   const updatePhase=(next:Phase)=>{canvas.dataset.phase=next;setPhase(next);};
   const camera=new THREE.OrthographicCamera(-8,8,5,-5,.1,60);camera.position.set(0,15,7.5);camera.lookAt(0,0,0);
   const resize=()=>{
    const width=target.clientWidth,height=Math.max(1,target.clientHeight),ratio=width/height,viewHeight=Math.max(halfDepth*2+2,(halfWidth*2+1.6)/ratio);
    camera.left=-viewHeight*ratio/2;camera.right=viewHeight*ratio/2;camera.top=viewHeight/2;camera.bottom=-viewHeight/2;camera.updateProjectionMatrix();renderer.setSize(width,height);renderer.render(scene,camera);
   };
   const observer=new ResizeObserver(resize);observer.observe(target);cleanups.push(()=>observer.disconnect());resize();
   scene.add(new THREE.HemisphereLight(0xf4e4d2,0x344d51,2.4));
   const key=new THREE.DirectionalLight(0xffe3bd,4);key.position.set(-4,10,5);key.castShadow=true;key.shadow.mapSize.set(1024,1024);Object.assign(key.shadow.camera,{left:-9,right:9,top:7,bottom:-7,near:.1,far:30});key.shadow.normalBias=.025;key.shadow.radius=3;scene.add(key);cleanups.push(()=>key.shadow.dispose());
   const rim=new THREE.PointLight(0x9ab8dc,25,30);rim.position.set(5,5,-5);scene.add(rim);
   const outline=new THREE.Shape(),w=halfWidth+.35,h=halfDepth+.35,r=.45;
   outline.moveTo(-w+r,-h);outline.lineTo(w-r,-h);outline.quadraticCurveTo(w,-h,w,-h+r);outline.lineTo(w,h-r);outline.quadraticCurveTo(w,h,w-r,h);outline.lineTo(-w+r,h);outline.quadraticCurveTo(-w,h,-w,h-r);outline.lineTo(-w,-h+r);outline.quadraticCurveTo(-w,-h,-w+r,-h);
   const tableGeometry=new THREE.ShapeGeometry(outline),tableMaterial=new THREE.MeshStandardMaterial({color:0x1c3031,roughness:.96,metalness:0,transparent:true,opacity:.92});
   disposables.push(tableGeometry,tableMaterial);const table=new THREE.Mesh(tableGeometry,tableMaterial);table.rotation.x=-Math.PI/2;table.position.y=-.015;table.receiveShadow=true;scene.add(table);
   const meshes:DieMesh[]=[],last=simulation.frames[simulation.frames.length-1],q=new THREE.Quaternion();
   definitions.forEach((definition,index)=>{
    const {geometry,description,item,sides,selection,natural}=definition,group=new THREE.Group();
    q.fromArray(last.quaternions,index*4);
    let upper=0,max=-Infinity;
    description.faces.forEach((face,i)=>{const height=face.normal.clone().applyQuaternion(q).y;if(height>max){max=height;upper=i;}});
    const labels=Array.from({length:description.faces.length},(_,i)=>definition.labels[i%definition.labels.length]);
    const resultIndex=labels.indexOf(item.label);
    if(resultIndex>=0)[labels[upper],labels[resultIndex]]=[labels[resultIndex],labels[upper]];else labels[upper]=item.label;
    const surface=new THREE.MeshPhysicalMaterial({color,roughness:.32,metalness:.12,clearcoat:.55,clearcoatRoughness:.35,flatShading:description.faces.length!==6});
    if(item.dropped&&!selection)surface.color.lerp(new THREE.Color('#5c6463'),.55);
    disposables.push(surface);
    const renderGeometry=description.faces.length===6?new RoundedBoxGeometry(.78,.78,.78,3,.045):geometry;
    if(renderGeometry!==geometry)disposables.push(renderGeometry);
    const mesh=new THREE.Mesh(renderGeometry,surface);mesh.castShadow=true;mesh.receiveShadow=true;group.add(mesh);
    const labelMaterials:MeshBasicMaterial[]=[];
    description.faces.forEach((face,i)=>{
     const canvas=document.createElement('canvas');canvas.width=128;canvas.height=128;
     const ctx=canvas.getContext('2d')!;ctx.fillStyle='#fff0cf';ctx.textAlign='center';ctx.textBaseline='middle';
     const label=labels[i];ctx.font=`600 ${label.length>3?29:label.length>2?37:58}px Georgia,serif`;ctx.fillText(label,64,66,112);
     if(label==='6'||label==='9'){ctx.font='18px sans-serif';ctx.fillText('·',64,105);}
     const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;
     const labelMaterial=new THREE.MeshBasicMaterial({map:texture,transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2,toneMapped:false});
     labelMaterials.push(labelMaterial);
     const size=sides===20?.32:sides===10?.34:.43,labelGeometry=new THREE.PlaneGeometry(size,size);
     disposables.push(texture,labelMaterial,labelGeometry);
     const labelMesh=new THREE.Mesh(labelGeometry,labelMaterial);labelMesh.position.copy(face.center.clone().addScaledVector(face.normal,.006));labelMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0,0,1),face.normal);group.add(labelMesh);
    });
    meshes.push({group,surface,labels:labelMaterials,discard:!!selection&&!!item.dropped,natural});scene.add(group);
   });
   let impactIndex=0;
   const a=new THREE.Quaternion(),b=new THREE.Quaternion(),started=performance.now();
   updatePhase('rolling');
   const discarded=meshes.filter(die=>die.discard);
   function finish(){
    const critical=meshes.flatMap(({group,surface,natural})=>natural?[{position:group.position,surface,natural}]:[]);
    const glow=lightCriticalDice(THREE,scene,camera,critical,disposables);
    if(glow){
     canvas.dataset.diceGlow=[...new Set(critical.map(die=>glowTone[die.natural]))].join(' ');
     const glowStarted=performance.now();glow(0);
     function animateGlow(now:number){
      if(cancelled||!glow)return;
      const elapsed=Math.max(0,now-glowStarted);
      glow(elapsed);renderer.render(scene,camera);
      if(elapsed<criticalGlowDuration)frame=requestAnimationFrame(animateGlow);
     }
     frame=requestAnimationFrame(animateGlow);
    }
    canvas.dataset.visibleDice=String(meshes.length-discarded.length);
    renderer.render(scene,camera);
    canvas.dataset.phase='settled';settle();
   }
   function removeDiscarded(landedAt:number){
    let fadingAt:number|undefined;
    function remove(now:number){
     if(cancelled)return;
     if(now-landedAt<landingPause){frame=requestAnimationFrame(remove);return;}
     if(fadingAt===undefined){
      fadingAt=now;updatePhase('discarding');
      for(const die of discarded){die.surface.transparent=true;die.surface.depthWrite=false;die.group.traverse(node=>{node.castShadow=false;});}
     }
     const progress=Math.min(1,(now-fadingAt)/discardDuration),eased=1-(1-progress)**2;
     for(const {group,surface,labels} of discarded){
      group.scale.setScalar(1-eased*.65);
      surface.opacity=1-eased;for(const label of labels)label.opacity=surface.opacity;
      if(progress>=1)group.visible=false;
     }
     if(progress>=1){finish();return;}
     renderer.render(scene,camera);
     frame=requestAnimationFrame(remove);
    }
    updatePhase('landed');frame=requestAnimationFrame(remove);
   }
   function animate(now:number){
    if(cancelled)return;
    // The browser can timestamp the first frame before renderer setup completed.
    const elapsed = Math.max(0, Math.min(simulation.time, (now - started) / 1000));
    const cursor = elapsed / simulation.time * (simulation.frames.length - 1);
    const left = Math.floor(cursor);
    const right = Math.min(left + 1, simulation.frames.length - 1);
    const t = cursor - left;
    const first=simulation.frames[left],second=simulation.frames[right];
    meshes.forEach(({group:mesh},i)=>{
     const p=i*3,j=i*4;
     mesh.position.set(THREE.MathUtils.lerp(first.positions[p],second.positions[p],t),THREE.MathUtils.lerp(first.positions[p+1],second.positions[p+1],t),THREE.MathUtils.lerp(first.positions[p+2],second.positions[p+2],t));
     a.fromArray(first.quaternions,j);b.fromArray(second.quaternions,j);mesh.quaternion.slerpQuaternions(a,b,t);
    });
    while(impactIndex<simulation.impacts.length&&simulation.impacts[impactIndex].time<=elapsed)impact(simulation.impacts[impactIndex++].speed);
    renderer.render(scene,camera);
    if(elapsed>=simulation.time){if(discarded.length)removeDiscarded(now);else finish();return;}
    frame=requestAnimationFrame(animate);
   }
   frame=requestAnimationFrame(animate);
  }
  init().catch(useFallback);
  return()=>{cancelled=true;cancelAnimationFrame(frame);timers.forEach(clearTimeout);cleanups.reverse().forEach(cleanup=>cleanup());disposables.reverse().forEach(resource=>resource.dispose());};
 },[roll,specs,custom,color,immediate,hasDiscard,impact,critical,criticalSounds,naturalResults]);
 useEffect(()=>{if(!settled)return;const timer=setTimeout(onClose,3500);return()=>clearTimeout(timer);},[settled,onClose]);
 const staticDice=immediate||fallback;
 return <div className="dice-overlay" role="dialog" aria-modal="true" aria-label="Бросок костей" data-phase={phase} data-reduced={reduced}>
  <div className="dice-stage" ref={host}/>
  <div className="dice-top"><span>Бросок костей</span><div>
   <button aria-label="Звук костей" aria-pressed={sound.enabled} title={sound.enabled?'Выключить звук костей':'Включить звук костей'} onClick={sound.toggle}>{sound.enabled?<Volume2 size={18}/>:<VolumeX size={18}/>}</button>
   <button aria-label="Пропустить анимацию" disabled={settled} onClick={()=>setSkippedRoll(roll)}><SkipForward size={18}/></button>
   <button aria-label="Закрыть бросок" onClick={onClose}><X size={18}/></button>
  </div></div>
  {phase==='preparing'&&<div className="dice-preparing" role="status">Подбрасываем кости…</div>}
  {modes.length>0&&<div className="dice-roll-mode">{modes.map(mode=>rollSelectionLabels[mode]).join(' · ')}</div>}
  {staticDice&&specs.some(spec=>spec.selection||spec.natural)&&<div className="dice-fallback" aria-hidden="true">
   {specs.map((spec,i)=>settled&&spec.selection&&spec.item.dropped?null:<span className="dice-fallback-face" key={i}
    data-discard={!!spec.selection&&!!spec.item.dropped} data-natural={settled?spec.natural:undefined}>{spec.item.label}</span>)}
  </div>}
  <div className={`dice-outcome ${settled?'visible':''}`} aria-hidden={!settled} inert={!settled}>
   <span>{roll.formula}</span><strong>{roll.total}</strong>
   <NaturalRollBadges results={naturalResults}/>
   {Object.keys(roll.symbols).length>0&&<p>{Object.entries(roll.symbols).map(([k,v])=>`${k}: ${v}`).join(' · ')}</p>}
   {limited&&<small>На столе до 24 костей. Полный бросок в журнале.</small>}
   <button onClick={onClose}>Продолжить игру</button>
  </div>
 </div>;
}
