import * as T from 'three';
import type {FinisherClass} from '../../lib/game/finishers';
import {finishers, traceFinisher, type Point3} from './finisher-art';

// All trails, their outer glow and the bright cores share one dynamic mesh.
// Each ribbon faces the camera, but points orbit the figure in world space.
export function createFinisher(id:FinisherClass) {
  const capacity=512*18;
  const geometry=new T.BufferGeometry();
  const positions=new T.BufferAttribute(new Float32Array(capacity*3),3).setUsage(T.DynamicDrawUsage);
  const colors=new T.BufferAttribute(new Float32Array(capacity*4),4).setUsage(T.DynamicDrawUsage);
  geometry.setAttribute('position',positions);
  geometry.setAttribute('color',colors);
  const material=new T.MeshBasicMaterial({
    vertexColors:true,transparent:true,depthWrite:false,side:T.DoubleSide,
    toneMapped:false,fog:false,forceSinglePass:true,
  });
  const mesh=new T.Mesh(geometry,material);
  mesh.frustumCulled=false;
  mesh.renderOrder=3;
  const outline=new T.Color('#0c1322');
  const tint=new T.Color(finishers[id].color),core=tint.clone().lerp(new T.Color(0xffffff),.78);
  const direction=new T.Vector3(),side=new T.Vector3(),eye=new T.Vector3();
  const start:Point3=[0,0,0],end:Point3=[0,0,0];
  let count=0;
  function vertex(p:Point3, offset:number, color:T.Color, alpha:number) {
    positions.setXYZ(count,p[0]+side.x*offset,p[1]+side.y*offset,p[2]+side.z*offset);
    colors.setXYZW(count++,color.r,color.g,color.b,alpha);
  }
  function ribbon(a:Point3,b:Point3,r:number,color:T.Color,k:number) {
    vertex(a,r,color,k);vertex(a,-r,color,k);vertex(b,r,color,k);
    vertex(b,r,color,k);vertex(a,-r,color,k);vertex(b,-r,color,k);
  }
  function stroke(a:Point3,b:Point3,width:number,alpha:number) {
    direction.set(b[0]-a[0],b[1]-a[1],b[2]-a[2]);
    side.crossVectors(eye,direction).normalize();
    // Overlap adjacent ends to avoid pinholes along tight bends.
    direction.setLength(width*.18);
    for(let i=0;i<3;i++){
      const extra=direction.getComponent(i);
      start[i]=a[i]-extra;
      end[i]=b[i]+extra;
    }
    ribbon(start,end,width*1.5,outline,alpha*.39);
    ribbon(start,end,width*.82,tint,alpha*.92);
    ribbon(start,end,width*.34,core,alpha);
  }
  function update(seconds:number,camera:T.Camera) {
    camera.getWorldDirection(eye).negate();
    mesh.rotation.y=Math.atan2(eye.x,eye.z);
    eye.set(0,eye.y,Math.hypot(eye.x,eye.z));
    count=0;
    traceFinisher(id,seconds,stroke);
    geometry.setDrawRange(0,count);
    for(const attr of [positions,colors]){
      attr.clearUpdateRanges();
      if(count)attr.addUpdateRange(0,count*attr.itemSize);
      attr.needsUpdate=true;
    }
  }
  return {mesh,update,dispose(){mesh.removeFromParent();geometry.dispose();material.dispose();}};
}
