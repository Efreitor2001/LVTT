import type * as Three from 'three';
import type {NaturalRoll} from '../../lib/game/roll-display';

export const criticalGlowDuration=1500;
export const glowTone:Record<NaturalRoll,'gold'|'red'>={high:'gold',low:'red'};
const colors:Record<NaturalRoll,string>={high:'#ffbd39',low:'#ff4236'};
const sparkCount=18;
type CriticalDie={position:Three.Vector3;surface:Three.MeshPhysicalMaterial;natural:NaturalRoll};

function glowTexture(three:typeof Three,beam=false){
 const canvas=document.createElement('canvas');canvas.width=128;canvas.height=beam?256:128;
 const ctx=canvas.getContext('2d')!;
 if(beam){
  const width=ctx.createLinearGradient(0,0,128,0);
  for(const [at,alpha] of [[0,0],[.2,.04],[.38,.26],[.48,.72],[.5,1],[.52,.72],[.62,.26],[.8,.04],[1,0]])width.addColorStop(at,`rgba(255,255,255,${alpha})`);
  ctx.fillStyle=width;ctx.fillRect(0,0,128,256);
  ctx.globalCompositeOperation='destination-in';
  const height=ctx.createLinearGradient(0,0,0,256);
  for(const [at,alpha] of [[0,0],[.16,.06],[.43,.38],[.74,.86],[.88,1],[1,0]])height.addColorStop(at,`rgba(255,255,255,${alpha})`);
  ctx.fillStyle=height;ctx.fillRect(0,0,128,256);
 }else{
  const light=ctx.createRadialGradient(64,64,0,64,64,64);
  for(const [at,alpha] of [[0,1],[.15,.69],[.36,.32],[.62,.09],[1,0]])light.addColorStop(at,`rgba(255,255,255,${alpha})`);
  ctx.fillStyle=light;ctx.fillRect(0,0,128,128);
 }
 return new three.CanvasTexture(canvas);
}

export function lightCriticalDice(three:typeof Three,scene:Three.Scene,camera:Three.Camera,dice:CriticalDie[],disposables:{dispose:()=>void}[]){
 if(!dice.length)return null;
 const halo=glowTexture(three),column=glowTexture(three,true),footprint=new three.PlaneGeometry(3,3);
 disposables.push(halo,column,footprint);
 const behind=camera.getWorldDirection(new three.Vector3()).multiplyScalar(.58);
 const up=new three.Vector3(0,1,0).applyQuaternion(camera.quaternion);
 const effects=dice.map(({position,surface,natural})=>{
  const color=new three.Color(colors[natural]);
  const light={color,blending:three.AdditiveBlending,transparent:true,depthWrite:false,toneMapped:false};
  const root=new three.Group();root.position.set(position.x,0,position.z);scene.add(root);
  const floor=new three.Mesh(footprint,new three.MeshBasicMaterial({...light,map:halo}));
  floor.rotation.x=-Math.PI/2;floor.position.y=.011;root.add(floor);
  const beam=new three.Sprite(new three.SpriteMaterial({...light,map:column,depthTest:false}));
  beam.position.set(0,.24,0).addScaledVector(up,1.59).add(behind);beam.renderOrder=1;root.add(beam);
  const burst=new three.Sprite(new three.SpriteMaterial({...light,map:halo,depthTest:false}));
  burst.position.set(0,.52,0).add(behind);burst.renderOrder=1;root.add(burst);
  const positions=new three.Float32BufferAttribute(new Float32Array(sparkCount*3),3);
  const geometry=new three.BufferGeometry().setAttribute('position',positions);
  const sparks=new three.Points(geometry,new three.PointsMaterial({...light,map:halo,size:7,sizeAttenuation:false}));
  sparks.frustumCulled=false;root.add(sparks);
  disposables.push(floor.material,beam.material,burst.material,sparks.material,geometry);
  surface.emissive.copy(color);
  return {surface,floor,beam,burst,sparks,positions};
 });

 return (elapsed:number)=>{
  const progress=Math.min(1,elapsed/criticalGlowDuration),flash=Math.exp(-7*progress),spread=1-(1-progress)**2;
  for(const {surface,floor,beam,burst,sparks,positions} of effects){
   surface.emissiveIntensity=.17+.45*flash;
   floor.material.opacity=.42+.46*flash;
   beam.scale.set(1.22+.65*flash,3.67,1);beam.material.opacity=.76+.22*flash;
   burst.scale.set(2.06+1.55*spread,1.88+1.22*spread,1);burst.material.opacity=.19+.54*flash;
   sparks.visible=progress<1;sparks.material.opacity=.96*(1-progress);
   for(let i=0;i<sparkCount;i++){
    const angle=i*2.39996,reach=.22+(i%5)*.1+spread*(.28+(i%3)*.13);
    positions.setXYZ(i,Math.cos(angle)*reach,.13+(i%6)*.065+spread*(.4+(i%7)*.19),Math.sin(angle)*reach);
   }
   positions.needsUpdate=true;
  }
 };
}
