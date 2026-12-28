import * as T from 'three';
import {SCALE} from './scene3d';
import type {FxBrush,FxPoint} from './battle-fx-art';

const capacity=30_000;
const vertexShader=`
 attribute vec4 tint;
 attribute float brush;
 varying vec4 vTint;
 varying vec2 vShape;
 varying float vBrush;
 void main(){
  vTint=tint; vShape=uv; vBrush=brush;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
 }
`;
const fragmentShader=`
 varying vec4 vTint;
 varying vec2 vShape;
 varying float vBrush;
 void main(){
  float soft=1.-smoothstep(0.,1.,length(vShape*2.-1.));
  float edge=1.-smoothstep(.68,1.,abs(vShape.y*2.-1.));
  float opacity=mix(edge,soft*soft,vBrush)*vTint.a;
  if(opacity<.012)discard;
  gl_FragColor=vec4(vTint.rgb,opacity);
  #include <colorspace_fragment>
 }
`;

export function createBattleFx3D(){
 const geometry=new T.BufferGeometry();
 const attributes={
  position:new T.BufferAttribute(new Float32Array(capacity*3),3).setUsage(T.DynamicDrawUsage),
  tint:new T.BufferAttribute(new Float32Array(capacity*4),4).setUsage(T.DynamicDrawUsage),
  uv:new T.BufferAttribute(new Float32Array(capacity*2),2).setUsage(T.DynamicDrawUsage),
  brush:new T.BufferAttribute(new Float32Array(capacity),1).setUsage(T.DynamicDrawUsage),
 };
 for(const [name,attribute] of Object.entries(attributes))geometry.setAttribute(name,attribute);
 const material=new T.ShaderMaterial({vertexShader,fragmentShader,transparent:true,side:T.DoubleSide,
  depthWrite:false,depthTest:true,toneMapped:false,forceSinglePass:true});
 const mesh=new T.Mesh(geometry,material);
 mesh.frustumCulled=false;mesh.renderOrder=2;mesh.visible=false;
 const eye=new T.Vector3(),right=new T.Vector3(),up=new T.Vector3(),source=new T.Vector3(),target=new T.Vector3(),perp=new T.Vector3();
 const a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3(),d=new T.Vector3();
 const palette=new Map<string,T.Color>();
 let used=0;
 function rgb(hex:string){
  const existing=palette.get(hex);if(existing)return existing;
  const color=new T.Color(hex);palette.set(hex,color);return color;
 }
 function position(to:T.Vector3,p:FxPoint){return to.set(p[0]/SCALE-15,Math.max(.018,p[2]/SCALE),p[1]/SCALE-10);}
 function vertex(p:T.Vector3,color:T.Color,alpha:number,s:number,t:number,kind:number){
  attributes.position.setXYZ(used,p.x,p.y,p.z);attributes.tint.setXYZW(used,color.r,color.g,color.b,alpha);
  attributes.uv.setXY(used,s,t);attributes.brush.setX(used,kind);used++;
 }
 function quad(color:string,alpha:number,kind:number){
  const col=rgb(color);
  vertex(a,col,alpha,0,0,kind);vertex(b,col,alpha,0,1,kind);vertex(c,col,alpha,1,1,kind);
  vertex(a,col,alpha,0,0,kind);vertex(c,col,alpha,1,1,kind);vertex(d,col,alpha,1,0,kind);
 }
 const brush:FxBrush={
  line(from,to,width,color,alpha){
   if(used+6>capacity||alpha<.018)return;
   position(source,from);position(target,to);
   perp.subVectors(target,source).cross(eye);
   if(perp.lengthSq()<1e-8)perp.copy(right);
   perp.setLength(width/SCALE*.57);
   a.copy(source).add(perp);b.copy(source).sub(perp);c.copy(target).sub(perp);d.copy(target).add(perp);
   quad(color,alpha,0);
  },
  glow(p,radius,color,alpha){
   if(used+6>capacity||alpha<.018||radius<.5)return;
   position(source,p);
   const size=radius/SCALE;
   a.copy(source).addScaledVector(right,-size).addScaledVector(up,-size);
   b.copy(source).addScaledVector(right,-size).addScaledVector(up,size);
   c.copy(source).addScaledVector(right,size).addScaledVector(up,size);
   d.copy(source).addScaledVector(right,size).addScaledVector(up,-size);
   quad(color,alpha,1);
  },
 };
 return {
  mesh,brush,
  begin(camera:T.Camera){
   used=0;camera.getWorldDirection(eye);
   right.set(1,0,0).applyQuaternion(camera.quaternion);
   up.set(0,1,0).applyQuaternion(camera.quaternion);
  },
  finish(){
   mesh.visible=used>0;geometry.setDrawRange(0,used);
   if(!used)return;
   for(const attribute of Object.values(attributes)){
    attribute.clearUpdateRanges();attribute.addUpdateRange(0,used*attribute.itemSize);attribute.needsUpdate=true;
   }
  },
  dispose(){mesh.removeFromParent();geometry.dispose();material.dispose();},
 };
}
