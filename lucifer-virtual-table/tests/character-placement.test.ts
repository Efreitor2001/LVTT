import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {fitCharacterToToken,keepCharacterOnToken,TOKEN_MODEL_FOOT_Y} from '../components/table/character-placement';

const near=(actual:number,expected:number)=>assert.ok(Math.abs(actual-expected)<1e-5,`expected ${actual} near ${expected}`);

test('a weapon, cape and hidden geometry cannot displace the feet on a turned, scaled pawn',()=>{
 const rig=new T.Group();
 const feet=new T.Mesh(new T.BoxGeometry(1,.3,1));
 feet.name='Hero_LegLeft';
 feet.position.set(8,.15,-4);
 const body=new T.Mesh(new T.BoxGeometry(1,3,1));
 body.position.set(8,1.5,-4);
 const sword=new T.Mesh(new T.BoxGeometry(6,.2,.3));
 sword.position.set(11,1.5,-4);
 const cape=new T.Mesh(new T.BoxGeometry(.3,1.5,4));
 cape.position.set(8,1,-6);
 const hidden=new T.Mesh(new T.BoxGeometry(50,80,40));
 hidden.visible=false;
 rig.add(feet,body,sword,cape,hidden);
 const {scale,position}=fitCharacterToToken(rig,1.8);
 near(scale,.6);
 const board=new T.Group(),pawn=new T.Group(),root=new T.Group();
 board.scale.setScalar(.35);
 board.position.set(-12,8,2);
 board.add(pawn);pawn.add(root);root.add(rig);
 root.scale.setScalar(scale);root.position.copy(position);
 for(const angle of [0,Math.PI/4,Math.PI/2,Math.PI,Math.PI*1.5]){
  pawn.rotation.y=angle;pawn.position.set(angle,4,-2);
  keepCharacterOnToken(pawn,root,rig,1.8);
  const sole=pawn.worldToLocal(feet.localToWorld(new T.Vector3(0,-.15,0)));
  near(sole.x,0);near(sole.y,TOKEN_MODEL_FOOT_Y);near(sole.z,0);
 }
});

test('a single imported mesh uses the support below a wide asymmetric silhouette',()=>{
 const geometry=new T.BufferGeometry();
 geometry.setAttribute('position',new T.Float32BufferAttribute([
  4,3,6, 6,3,6, 4,3,8, 6,3,8, -4,5,2, 5,7,7, 6,6,8,
 ],3));
 const {scale,position}=fitCharacterToToken(new T.Mesh(geometry),2);
 near(scale,.5);near(position.x,-2.5);near(position.z,-3.5);near(position.y,TOKEN_MODEL_FOOT_Y-1.5);
});

test('fits an off-center character to the pawn, preserving its intended height',()=>{
 const rig=new T.Group();
 const mesh=new T.Mesh(new T.BoxGeometry(2,4,2));
 mesh.position.set(3,5,-2);
 rig.add(mesh);
 const placement=fitCharacterToToken(rig,1.65);
 const root=new T.Group();
 root.scale.setScalar(placement.scale);
 root.position.copy(placement.position);
 root.add(rig);
 const box=new T.Box3().setFromObject(root,true),center=box.getCenter(new T.Vector3());
 near(box.max.y-box.min.y,1.65);
 near(box.min.y,TOKEN_MODEL_FOOT_Y);
 near(center.x,0);
 near(center.z,0);
});

test('uses the posed dimensions instead of an imported model original scale',()=>{
 const rig=new T.Group();
 const mesh=new T.Mesh(new T.BoxGeometry(1,1,1));
 mesh.position.y=.5;
 rig.add(mesh);
 rig.scale.setScalar(8); // An imported clip can set this on its first frame.
 const {scale,position}=fitCharacterToToken(rig,1.65);
 near(scale,1.65/8);
 const root=new T.Group();
 root.position.copy(position);
 root.scale.setScalar(scale);
 root.add(rig);
 const bounds=new T.Box3().setFromObject(root,true);
 near(bounds.min.y,TOKEN_MODEL_FOOT_Y);
 near(bounds.max.y-bounds.min.y,1.65);
});

test('restores a model shifted off its pawn by root-motion animation',()=>{
 const world=new T.Group(),parent=new T.Group(),root=new T.Group(),rig=new T.Group();
 const body=new T.Mesh(new T.BoxGeometry(1,2,1));
 body.position.y=1;
 rig.add(body);root.add(rig);parent.add(root);world.add(parent);
 const placement=fitCharacterToToken(rig,1.65);
 root.position.copy(placement.position);
 root.scale.setScalar(placement.scale);
 rig.position.set(2,2,-1);
 keepCharacterOnToken(parent,root,rig,1.65);
 const box=new T.Box3().setFromObject(rig,true),center=box.getCenter(new T.Vector3());
 near(box.min.y,TOKEN_MODEL_FOOT_Y);
 near(center.x,0);
 near(center.z,0);
});

test('shrinks an oversized animated character back to the intended height',()=>{
 const world=new T.Group(),parent=new T.Group(),root=new T.Group(),rig=new T.Group();
 const body=new T.Mesh(new T.BoxGeometry(1,2,1));body.position.y=1;rig.add(body);
 root.add(rig);parent.add(root);world.add(parent);
 const placement=fitCharacterToToken(rig,1.65);
 root.position.copy(placement.position);
 root.scale.setScalar(placement.scale);
 rig.scale.setScalar(10);
 keepCharacterOnToken(parent,root,rig,1.65);
 const bounds=new T.Box3().setFromObject(rig,true);
 near(bounds.max.y-bounds.min.y,1.65);
 near(bounds.min.y,TOKEN_MODEL_FOOT_Y);
});
