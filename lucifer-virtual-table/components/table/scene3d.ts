import {texturedMaterial,imageTexture} from './materials3d';
import * as T from 'three';
import {portraitForToken} from '../../lib/game/models';
import {lightRadius,sourceLighting} from '../../lib/game/lighting';
import type {AreaTemplate} from '../../lib/game/combat-types';
import type {Scene,Token} from '../../lib/game/types';
import type {MapElement} from '../../lib/game/map-document';
import {elementVertices} from '../../lib/game/map-document';
import {exploredStrips} from '../../lib/game/exploration';
import {visionPolygon,visionSources} from '../../lib/game/vision';
import {mapDrawings} from '../../lib/game/drawings';
import {mapSize} from '../../lib/game/map-space';
import {makeTokenBillboard} from './token-health3d';
export const SCALE=60;
export const xyz=(x:number,y:number,height=0)=>new T.Vector3(x/SCALE-15,height,y/SCALE-10);
const colors:Record<string,string>={stone:'#747d6c',wood:'#8c6b46',marble:'#b5b69d',earth:'#6d5941',grass:'#667b4f',water:'#477d86',sand:'#b5a779',lava:'#d2783e',dark:'#35483d'};
export type FogContext={texture:T.CanvasTexture;enabled:boolean;origin:T.Vector2;size:T.Vector2};
export function fogTexture(scene:Scene,userId:string,gm:boolean):FogContext{
 const {width,height}=mapSize(scene.mapData),scale=Math.min(.5,1200/Math.max(width,height)),canvas=document.createElement('canvas');
 canvas.width=Math.ceil(width*scale);canvas.height=Math.ceil(height*scale);
 const ctx=canvas.getContext('2d')!;ctx.scale(canvas.width/width,canvas.height/height);
 ctx.fillStyle=scene.fog&&!gm?'black':'white';ctx.fillRect(0,0,width,height);
 if(!gm&&scene.rememberFog){
  ctx.fillStyle='#767676';
  for(const strip of exploredStrips(scene,userId))ctx.fillRect(strip.x,strip.y,strip.width,strip.height);
 }
 if(scene.fog&&!gm&&(scene.visionMode??'shared')!=='manual'){ctx.fillStyle='white';for(const token of visionSources(scene,userId)){const p=visionPolygon(scene,token);ctx.beginPath();p.forEach((v,i)=>i?ctx.lineTo(v.x,v.y):ctx.moveTo(v.x,v.y));ctx.closePath();ctx.fill();}}
 if(!gm)for(const d of mapDrawings(scene)){if(d.kind==='fog'){ctx.fillStyle='black';ctx.fillRect(Math.min(d.x,d.x2),Math.min(d.y,d.y2),Math.abs(d.x2-d.x),Math.abs(d.y2-d.y));}else if(d.kind==='reveal'){ctx.fillStyle='white';ctx.beginPath();ctx.arc(d.x,d.y,Math.hypot(d.x2-d.x,d.y2-d.y),0,Math.PI*2);ctx.fill();}}
 const texture=new T.CanvasTexture(canvas);texture.minFilter=T.LinearFilter;return {texture,enabled:!gm,origin:new T.Vector2(-15,-10),size:new T.Vector2(width/SCALE,height/SCALE)};
}
export function fogMaterial(material:T.MeshStandardMaterial,fog:FogContext){if(!fog.enabled)return material;material.onBeforeCompile=shader=>{shader.uniforms.lvtFog={value:fog.texture};shader.uniforms.lvtFogSize={value:fog.size};shader.uniforms.lvtFogOrigin={value:fog.origin};shader.vertexShader='varying vec3 lvtWorld;\n'+shader.vertexShader;shader.vertexShader=shader.vertexShader.replace('#include <worldpos_vertex>','#include <worldpos_vertex>\nlvtWorld=(modelMatrix*vec4(transformed,1.0)).xyz;');shader.fragmentShader='uniform sampler2D lvtFog;\nuniform vec2 lvtFogSize;uniform vec2 lvtFogOrigin;\nvarying vec3 lvtWorld;\n'+shader.fragmentShader;shader.fragmentShader=shader.fragmentShader.replace('#include <dithering_fragment>','vec2 lvtUv=vec2((lvtWorld.x-lvtFogOrigin.x)/lvtFogSize.x,1.0-(lvtWorld.z-lvtFogOrigin.y)/lvtFogSize.y);float lvtVisibility=texture2D(lvtFog,lvtUv).r;gl_FragColor.rgb=mix(vec3(0.025,0.045,0.035),gl_FragColor.rgb,smoothstep(0.25,0.75,lvtVisibility));\n#include <dithering_fragment>');};return material;}
function material(color:string,fog:FogContext){const wood=['#80613d','#594732','#8c6b46','#a48555','#a18453','#b49a68'].includes(color),leaf=['#6b844b','#789357'].includes(color),cloth=['#78968d','#d1d1ae','#95675d','#865b59'].includes(color);return fogMaterial(texturedMaterial(color,leaf?'leaf':wood?'wood':cloth?'cloth':'stone'),fog);}
function box(group:T.Group,w:number,h:number,d:number,color:string,fog:FogContext,x=0,y=h/2,z=0){const mesh=new T.Mesh(new T.BoxGeometry(w,h,d),material(color,fog));mesh.position.set(x,y,z);mesh.castShadow=true;mesh.receiveShadow=true;group.add(mesh);return mesh;}
function cylinder(group:T.Group,r:number,h:number,color:string,fog:FogContext,x=0,y=h/2,z=0,r2=r){const mesh=new T.Mesh(new T.CylinderGeometry(r2,r,h,12),material(color,fog));mesh.position.set(x,y,z);mesh.castShadow=true;mesh.receiveShadow=true;group.add(mesh);return mesh;}
export function makeObject(n:MapElement,fog:FogContext,scene:Scene){const g=new T.Group();g.position.copy(xyz(n.x+n.w/2,n.y+n.h/2,.08));g.rotation.y=-n.rotation*Math.PI/180;g.scale.set(n.w/80,Math.min(n.w,n.h)/80,n.h/80);const brown='#80613d',light='#b49a68',stone='#929b83';
 switch(n.asset){
 case 'tree':case 'bush':{const tree=n.asset==='tree';cylinder(g,.12,tree?1.3:.18,brown,fog);const geo=new T.IcosahedronGeometry(tree?.8:.55,1);for(const [x,y,z,r] of (tree?[[0,1.65,0,1],[-.35,1.3,.2,.65],[.25,1.3,-.2,.7]]:[[0,.35,0,1],[-.3,.2,.2,.7],[.25,.25,-.2,.7]])){const mesh=new T.Mesh(geo,material(tree?'#6b844b':'#789357',fog));mesh.position.set(x,y,z);mesh.scale.setScalar(r);mesh.castShadow=true;g.add(mesh);}break;}
 case 'rock':{const m=new T.Mesh(new T.DodecahedronGeometry(.55,0),material('#808d7a',fog));m.scale.set(1,.7,.9);m.position.y=.25;m.castShadow=true;g.add(m);break;}
 case 'table':box(g,1.15,.1,.8,brown,fog,0,.65);for(const x of [-.45,.45])for(const z of [-.27,.27])box(g,.09,.6,.09,'#594732',fog,x,.3,z);cylinder(g,.12,.035,light,fog,.2,.73,0);break;
 case 'chair':box(g,.65,.1,.65,brown,fog,0,.4);box(g,.65,.6,.1,brown,fog,0,.7,-.28);for(const x of [-.25,.25])for(const z of [-.25,.25])box(g,.07,.4,.07,brown,fog,x,.2,z);break;
 case 'barrel':cylinder(g,.4,.8,brown,fog);cylinder(g,.425,.06,'#9d9a7f',fog,0,.15);cylinder(g,.425,.06,'#9d9a7f',fog,0,.65);break;
 case 'pillar':cylinder(g,.47,.14,stone,fog);cylinder(g,.31,1.8,'#b0b39a',fog,0,1);cylinder(g,.48,.16,stone,fog,0,1.94);break;
 case 'statue':box(g,.8,.15,.8,stone,fog);cylinder(g,.23,1,'#aeb29a',fog,0,.65,0,.15);{const head=new T.Mesh(new T.IcosahedronGeometry(.2,1),material('#c5c5ab',fog));head.position.y=1.35;g.add(head);}break;
 case 'stairs':for(let i=0;i<7;i++)box(g,1,(i+1)*.1,.15,stone,fog,0,(i+1)*.05,.45-i*.15);break;
 case 'torch':case 'campfire':{
  const torch=n.asset==='torch',light=sourceLighting(n)!;
  cylinder(g,torch?.06:.2,torch?1.1:.12,brown,fog);
  const flame=new T.Mesh(new T.ConeGeometry(.17,.46,7),new T.MeshStandardMaterial({color:light.color,emissive:light.color,emissiveIntensity:light.intensity*2}));
  flame.position.y=torch?1.3:.32;g.add(flame);
  const bright=lightRadius(scene,light.brightFeet)/SCALE,range=lightRadius(scene,light.brightFeet+light.dimFeet)/SCALE;
  if(light.intensity&&range){const point=new T.PointLight(light.color,Math.max(4,bright*bright*.75)*light.intensity,range,2);point.position.y=torch?1.45:.5;g.add(point);}
  else flame.visible=false;
  break;
 }
 case 'bed':box(g,.8,.25,1.2,brown,fog);box(g,.7,.12,1.07,'#78968d',fog,0,.32);box(g,.62,.1,.25,'#d1d1ae',fog,0,.42,-.37);box(g,.8,.65,.07,brown,fog,0,.32,-.58);break;
 case 'altar':box(g,1.2,.7,.72,'#798b72',fog);box(g,1.4,.14,.86,'#b0b18f',fog,0,.78);cylinder(g,.1,.2,light,fog,-.45,.93);cylinder(g,.1,.2,light,fog,.45,.93);break;
 case 'bookshelf':box(g,1.2,1.4,.4,brown,fog);for(let r=0;r<3;r++)for(let i=0;i<8;i++)box(g,.1,.28,.12,['#8d6552','#9ea37b','#617b76','#a99770'][i%4],fog,-.49+i*.14,.2+r*.4,.24);break;
 case 'rug':box(g,1.2,.025,.9,'#95675d',fog);box(g,.9,.03,.65,'#b4a06e',fog);box(g,.8,.035,.55,'#865b59',fog);break;
 case 'chest':box(g,.95,.55,.65,brown,fog);box(g,.99,.16,.69,'#a18453',fog,0,.58);box(g,.12,.19,.04,light,fog,0,.45,.35);break;
 case 'bones':for(let i=0;i<3;i++){const b=box(g,.7,.07,.07,'#c6c4a1',fog,0,.08,i*.15-.15);b.rotation.y=i-.5;}cylinder(g,.2,.18,'#c6c4a1',fog,.2,.15);break;
 default:box(g,.85,.7,.85,brown,fog);for(const y of [.06,.64])box(g,.9,.05,.9,light,fog,0,y);break;
 }return g;}
export function makeFloor(n:MapElement,fog:FogContext){const points=elementVertices(n),contour=points.map(p=>new T.Vector2(p.x/SCALE-15,p.y/SCALE-10)),triangles=T.ShapeUtils.triangulateShape(contour,[]),positions:number[]=[];for(const tri of triangles)for(const index of tri){const p=contour[index];positions.push(p.x,.02,p.y);}const geometry=new T.BufferGeometry();geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));geometry.computeVertexNormals();geometry.setAttribute('uv',new T.Float32BufferAttribute(positions.flatMap((_,i)=>i%3===0?[positions[i]/2,positions[i+2]/2]:[]),2));const m=fogMaterial(texturedMaterial(colors[n.material]??colors.stone,n.material),fog);m.side=T.DoubleSide;if(n.material==='water'){m.metalness=.35;m.roughness=.25;}if(n.material==='lava'){m.emissive.set('#ae4822');m.emissiveIntensity=.4;}const mesh=new T.Mesh(geometry,m);mesh.receiveShadow=true;return mesh;}
export function makeLabel(text:string,color='#fff0d8'){
 const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d')!;
 const name=text.slice(0,32),font='600 44px "Segoe UI", sans-serif';
 ctx.font=font;
 canvas.width=Math.min(512,Math.ceil(ctx.measureText(name).width)+48);
 canvas.height=96;
 ctx.fillStyle='#101828ed';ctx.beginPath();ctx.roundRect(4,5,canvas.width-8,86,16);ctx.fill();
 ctx.font=font;ctx.fillStyle=color;ctx.textAlign='center';ctx.textBaseline='middle';
 ctx.fillText(name,canvas.width/2,48,canvas.width-40);
 const texture=new T.CanvasTexture(canvas);texture.colorSpace=T.SRGBColorSpace;
 const sprite=new T.Sprite(new T.SpriteMaterial({map:texture,transparent:true,depthTest:false,depthWrite:false}));
 sprite.scale.set(canvas.width/196,96/196,1);
 return sprite;
}
export function makeToken(token:Token,redraw:()=>void,gm:boolean){const g=new T.Group();g.userData.tokenId=token.id;const ring=new T.Mesh(new T.CylinderGeometry(.48,.52,.12,40),new T.MeshStandardMaterial({color:token.color,metalness:.5,roughness:.35,transparent:token.hidden,opacity:token.hidden?.4:1}));ring.castShadow=true;g.add(ring);const pawn=new T.Mesh(new T.CylinderGeometry(.37,.4,.13,40),new T.MeshStandardMaterial({color:'#273c32',roughness:.7}));pawn.position.y=.12;g.add(pawn);imageTexture(portraitForToken(token),256,{aspect:1,fit:'cover'}).then(texture=>{if(g.userData.disposed||g.userData.modelId){texture.dispose();return;}texture.colorSpace=T.SRGBColorSpace;const face=new T.Mesh(new T.CircleGeometry(.37,40),new T.MeshStandardMaterial({map:texture,roughness:.8,side:T.DoubleSide}));face.rotation.x=-Math.PI/2;face.position.y=.195;face.userData.portrait=true;g.add(face);redraw();}).catch(()=>{});g.add(makeTokenBillboard(token.name));g.position.copy(xyz(token.x,token.y,.09));g.visible=gm||!token.hidden;g.traverse(n=>{n.userData.tokenId=token.id;});return g;}

export function makeAreaOverlay(area:AreaTemplate,color:string,opacity=.24){
 const points=area.points??Array.from({length:64},(_,i)=>{const angle=i*Math.PI/32;return {x:area.origin.x+Math.cos(angle)*area.size,y:area.origin.y+Math.sin(angle)*area.size};});
 const vertices=points.map(p=>new T.Vector2(p.x/SCALE-15,p.y/SCALE-10));
 const surface=new T.ShapeGeometry(new T.Shape(vertices));
 surface.rotateX(Math.PI/2);
 const mesh=new T.Mesh(surface,new T.MeshBasicMaterial({color,opacity,transparent:true,side:T.DoubleSide,depthWrite:false,toneMapped:false}));
 mesh.position.y=.13;
 const edgePositions:number[]=[];
 for(const [index,start] of vertices.entries()){
  const end=vertices[(index+1)%vertices.length];
  const offset=new T.Vector2(start.y-end.y,end.x-start.x).normalize().multiplyScalar(.033);
  const a=start.clone().add(offset),b=end.clone().add(offset),c=end.clone().sub(offset),d=start.clone().sub(offset);
  for(const p of [a,b,c,a,c,d])edgePositions.push(p.x,.155,p.y);
 }
 const edge=new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(edgePositions,3));
 const border=new T.Mesh(edge,new T.MeshBasicMaterial({color,side:T.DoubleSide,toneMapped:false,depthWrite:false}));
 const group=new T.Group();group.add(mesh,border);return group;
}
