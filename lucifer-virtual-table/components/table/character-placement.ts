import * as T from 'three';

// The token pawn is centered at y=.12 and is .13 units tall.
export const TOKEN_MODEL_FOOT_Y = .185;

// Measure in the pawn's axes. World-aligned boxes drift when a character
// turns, and weapons, wings and capes need not be symmetric about the feet.
function poseBounds(model:T.Object3D,space:T.Object3D|null,lying=false){
 model.updateWorldMatrix(true,false);
 model.updateMatrixWorld(true);
 const inverse=space?space.matrixWorld.clone().invert():new T.Matrix4();
 const matrix=new T.Matrix4(),point=new T.Vector3();
 const full=new T.Box3(),legs=new T.Box3();
 const parts:{mesh:T.Mesh;feet:boolean}[]=[];
 model.traverseVisible(mesh=>{
  if(!(mesh instanceof T.Mesh)||!mesh.geometry.attributes.position)return;
  const materials=Array.isArray(mesh.material)?mesh.material:[mesh.material];
  if(!materials.some(m=>m.visible&&(!m.transparent||m.opacity>0)))return;
  const feet=/(?:^|[._ -])(?:leg|foot|feet|boot|shoe)(?:[._ -]|left|right|[lr]$|s?$)/i.test(mesh.name);
  parts.push({mesh,feet});
  matrix.multiplyMatrices(inverse,mesh.matrixWorld);
  for(let i=0;i<mesh.geometry.attributes.position.count;i++){
   mesh.getVertexPosition(i,point).applyMatrix4(matrix);
   full.expandByPoint(point);
   if(feet)legs.expandByPoint(point);
  }
 });
 if(full.isEmpty()||lying)return {full,support:full};
 const base=legs.isEmpty()?full:legs;
 const cutoff=base.min.y+(full.max.y-base.min.y)*.025;
 const support=new T.Box3();
 for(const {mesh,feet} of parts){
  if(!legs.isEmpty()&&!feet)continue;
  matrix.multiplyMatrices(inverse,mesh.matrixWorld);
  for(let i=0;i<mesh.geometry.attributes.position.count;i++){
   mesh.getVertexPosition(i,point).applyMatrix4(matrix);
   if(point.y<=cutoff)support.expandByPoint(point);
  }
 }
 return {full,support:support.isEmpty()?base:support};
}

/** Measure once after posing the rig. Keep the authored height of the figure. */
export function fitCharacterToToken(model:T.Object3D,targetHeight:number){
 const {full,support}=poseBounds(model,model.parent);
 if(full.isEmpty())return {scale:1,position:new T.Vector3(0,TOKEN_MODEL_FOOT_Y,0)};
 const size=full.getSize(new T.Vector3()),center=support.getCenter(new T.Vector3());
 const height=full.max.y-support.min.y;
 const scale=targetHeight/(height>1e-5?height:Math.max(size.x,size.z,1));
 return {scale,position:new T.Vector3(-center.x*scale,TOKEN_MODEL_FOOT_Y-support.min.y*scale,-center.z*scale)};
}

/** Refit a changed pose in local coordinates, including on scaled upper floors. */
export function keepCharacterOnToken(parent:T.Group,root:T.Group,model:T.Object3D,targetHeight:number,footHeight=TOKEN_MODEL_FOOT_Y,lying=false){
 const bounds=poseBounds(model,parent,lying),full=bounds.full;
 let support=bounds.support;
 if(full.isEmpty())return;

 // A few rigs change scale when their first animation starts. Do not allow
 // those transforms to turn a human-sized pawn into a giant character.
 const currentHeight=full.max.y-support.min.y;
 if(currentHeight>targetHeight*1.5){
  root.scale.multiplyScalar(targetHeight/currentHeight);
  support=poseBounds(model,parent,lying).support;
 }

 const center=support.getCenter(new T.Vector3());
 const offset=new T.Vector3(-center.x,footHeight-support.min.y,-center.z);
 if(offset.lengthSq()>1e-12){
  root.position.add(offset);
  root.updateWorldMatrix(false, true);
 }
}
