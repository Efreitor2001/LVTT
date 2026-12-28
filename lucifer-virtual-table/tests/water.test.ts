import test from 'node:test';
import assert from 'node:assert/strict';
import {createSeed} from '../lib/game/seed';
import {blankMap,mapDocumentSchema} from '../lib/game/map-document';
import {movementCost,movementProblem} from '../lib/game/movement';
import {waterAt,waterIntervals} from '../lib/game/water';

function setup(pass:'normal'|'difficult'|'blocked'='normal'){
 const scene=createSeed().scenes[0];
 scene.grid='none';scene.distance=1;scene.gridSize=60;scene.walls=[];
 const token=scene.tokens[0];
 Object.assign(token,{x:60,y:180,ownerId:'player',speed:4});
 const doc=blankMap();
 doc.elements.push({id:'water',layerId:doc.layers[0].id,kind:'terrain',x:120,y:120,w:180,h:120,
  rotation:0,material:'water',shape:'rect',label:'',color:'#375d61',solid:false,open:false,
  water:{depth:2,mode:'swim',pass}});
 scene.mapData=mapDocumentSchema.parse(doc);
 const combat={active:true,round:1,turn:0,order:[token.id]};
 return {scene,token,combat,context:{scene,token,gm:false,userId:'player',paused:false,combat,systemId:'d20'}};
}

test('5e charges only the submerged part of a crossing and uses a dedicated swim speed',()=>{
 const {scene,token,combat,context}=setup();
 const shore={x:300,y:180};
 assert.equal(movementCost(scene,token,shore,[],true),7);
 assert.match(movementProblem(context,shore,[])!.message,/Недостаточно/);
 token.swimSpeed=6;
 assert.equal(movementCost(scene,token,shore,[],true,undefined,combat),4);
 assert.equal(movementProblem(context,shore,[]),null);
 token.speed=1;
 assert.match(movementProblem(context,{x:360,y:180},[])!.message,/Недостаточно/);
 assert.equal(movementProblem(context,{x:240,y:180},[]),null);
});

test('rough water charges extra and a blocked crossing can be overflown',()=>{
 const rough=setup('difficult');
 assert.equal(movementCost(rough.scene,rough.token,{x:300,y:180},[],true),10);
 const {context,token}=setup('blocked');
 assert.match(movementProblem({...context,combat:undefined},{x:360,y:180},[])!.message,/Водная преграда/);
 token.altitude=2;
 assert.equal(movementProblem({...context,combat:undefined},{x:360,y:180},[]),null);
});

test('water uses visible, rotated map geometry and old surfaces are decorative',()=>{
 const {scene}=setup();
 const doc=structuredClone(scene.mapData!);
 doc.elements[0].rotation=90;
 scene.mapData=doc;
 assert.equal(waterAt(scene,{x:210,y:110})?.depth,2);
 assert.equal(waterAt(scene,{x:130,y:180}),undefined);
 assert.equal(waterIntervals(scene,{x:100,y:180},{x:400,y:180}).length,1);
 scene.mapData={...doc,elements:doc.elements.map(e=>({...e,water:undefined}))};
 assert.equal(waterAt(scene,{x:210,y:110}),undefined);
});
