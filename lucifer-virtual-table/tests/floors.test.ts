import assert from 'node:assert/strict';
import test from 'node:test';
import {applyCommand,playerView} from '../lib/game/commands';
import {floorHasSurface,pointOnFloor,spatialClear,spatialDistance,surfacePath,worldPoint,zoneContains,zoneSlice} from '../lib/game/floor-geometry';
import {floorMap} from '../lib/game/floors';
import {gridStepPixels} from '../lib/game/grid';
import {blankMap} from '../lib/game/map-document';
import {cellId} from '../lib/game/region';
import {createSeed} from '../lib/game/seed';
import type {Command, WorldState} from '../lib/game/types';

const gm={role:'gm',name:'Ведущий',userId:'gm'} as const;
const player={role:'player',name:'Игрок',userId:'player'} as const;
const active=(state:WorldState)=>state.scenes.find(s=>s.id===state.activeScene)!;
const command=(state:WorldState,command:Command)=>applyCommand(state,command,gm);

test('floor maps and fog are independent, while a transition preserves combat and spends movement',()=>{
 let state=createSeed();
 active(state).tokens[0].ownerId=player.userId;
 state=command(state,{type:'floor.save',floor:{id:'lower',name:'Подвал',elevation:-4,offsetX:0,offsetY:0}});
 state=command(state,{type:'map.save',floorId:'lower',map:{...blankMap(),width:900,height:600,fog:true,visionMode:'manual'}});
 state=command(state,{type:'floor.link',link:{id:'stair',name:'Лестница',from:{floorId:'ground',x:570,y:570},to:{floorId:'lower',x:300,y:300},cost:3,oneWay:false}});
 state=command(state,{type:'combat.start'});
 assert.throws(()=>applyCommand(state,{type:'floor.travel',id:'thor',linkId:'stair'},player),/чужой/);
 const encounter=state.combat.encounterId;
 state=applyCommand(state,{type:'floor.travel',id:'aelin',linkId:'stair'},player);
 assert.equal(state.combat.encounterId,encounter);
 assert.equal(state.combat.movement?.aelin,3);
 assert.equal(floorMap(active(state),'lower').tokens[0].id,'aelin');
 assert.equal(floorMap(active(state),'lower').fog,true);
 assert.equal(floorMap(active(state),'ground').fog,false);
 assert.throws(()=>applyCommand(state,{type:'move',floorId:'ground',id:'aelin',x:500,y:500},player),/Этаж/);
});

test('the region moves the party into the selected entrance and restores it on return',()=>{
 let state=command(createSeed(),{type:'region.example'});
 assert.equal(playerView(state,player.userId).region?.cells.length,3);
 state=command(state,{type:'region.travel',id:'1,0,0'});
 assert.equal(state.region?.hours,2);
 state=command(state,{type:'region.enter'});
 assert.equal(active(state).name,'Башня над цистерной');
 assert.equal(active(state).tokens.length,3);
 assert.throws(()=>command(state,{type:'region.leave',id:'2,-1,-1'}),/у выбранного выхода/);
 state=command(state,{type:'region.leave',id:'1,0,0'});
 assert.equal(state.region?.current,'1,0,0');
 assert.equal(active(state).id,'ruins');
 assert.equal(active(state).tokens.length,4);
 assert.equal(playerView(state,player.userId).region?.cells.length,3);
});

test('individual entrances and physically reached exits keep separate journeys and one encounter',()=>{
 const second={...player,userId:'second'};
 let state=command(createSeed(),{type:'region.example'});
 state=command(state,{type:'token.update',id:'aelin',patch:{ownerId:player.userId}});
 state=command(state,{type:'token.update',id:'thor',patch:{ownerId:second.userId}});
 const drain=state.region!.cells.find(cell=>cellId(cell)==='2,-1,-1')!;
 state=command(state,{type:'region.cell',cell:{...drain,hidden:false}});
 const travel={type:'region.travel',from:'0,0,0',id:'1,0,0'};
 assert.throws(()=>applyCommand(state,{...travel,tokenId:'thor'},player),/чужой/);
 state=applyCommand(state,{...travel,tokenId:'aelin'},player);
 state=applyCommand(state,{type:'region.enter',tokenId:'aelin',from:'1,0,0'},player);
 assert.equal(active(state).tokens.length,1);
 state=command(state,{type:'combat.start'});
 const encounter=state.combat.encounterId;
 state=applyCommand(state,{...travel,tokenId:'thor'},second);
 state=applyCommand(state,{type:'region.travel',tokenId:'thor',from:'1,0,0',id:'2,-1,-1'},second);
 state=applyCommand(state,{type:'region.enter',tokenId:'thor',from:'2,-1,-1'},second);
 assert.deepEqual(active(state).tokens.map(token=>[token.id,token.floorId]),[['aelin','ground'],['thor','lower']]);
 assert.equal(state.combat.encounterId,encounter);
 assert.deepEqual(state.combat.order,['aelin','thor']);
 assert.throws(()=>applyCommand(state,{type:'region.leave',tokenId:'aelin',id:'2,-1,-1'},player),/Подойдите/);
 assert.deepEqual(playerView(state,player.userId).region?.characters?.[0].exits,['1,0,0']);
 state=applyCommand(state,{type:'region.leave',tokenId:'aelin',from:'1,0,0',id:'1,0,0'},player);
 assert.equal(state.combat.encounterId,encounter);
 assert.deepEqual(state.combat.order,['thor']);
 assert.deepEqual(active(state).tokens.map(token=>token.id),['thor']);
 state=applyCommand(state,{type:'region.leave',tokenId:'thor',from:'2,-1,-1',id:'2,-1,-1'},second);
 assert.equal(active(state).id,'ruins');
 assert.deepEqual(state.region?.split?.journeys.map(({id,current,hours})=>[id,current,hours]),[
  ['aelin','1,0,0',2],['thor','2,-1,-1',4],
 ]);
});

test('arrival spreads the group only over reachable floor surfaces',()=>{
 let state=command(createSeed(),{type:'region.example'});
 const hill=state.region!.cells.find(cell=>cellId(cell)==='1,0,0')!;
 state=command(state,{type:'region.cell',cell:{...hill,entrance:{...hill.entrance,floorId:'upper',x:210,y:330}}});
 state=command(state,{type:'region.travel',id:'1,0,0'});
 state=command(state,{type:'region.enter'});
 const floor=floorMap(active(state),'upper');
 assert.equal(floor.tokens.length,3);
 for(const token of floor.tokens)assert.equal(surfacePath(floor,{x:210,y:330},token),true);
 assert.equal(floorHasSurface(floor,{x:276,y:396}),false);
 assert.equal(new Set(floor.tokens.map(token=>[token.x,token.y].join(','))).size,3);
});

test('a floor blocks inter-floor sight except at a shaft',()=>{
 const state=command(createSeed(),{type:'region.example'});
 const scene=state.scenes.at(-1)!;
 assert.equal(spatialClear(scene,{floorId:'lower',x:450,y:360},{x:450,y:360},'vision'),true);
 assert.equal(spatialClear(scene,{floorId:'lower',x:520,y:360},{x:520,y:360},'vision'),false);
});

test('a marked bridge supports walking and a gas zone reaches through the shaft',()=>{
 const state=command(createSeed(),{type:'region.example'});
 const scene=state.scenes.at(-1)!;
 const map=floorMap(scene,'ground');
 assert.equal(surfacePath(map,{x:300,y:360},{x:700,y:360}),true);
 assert.equal(surfacePath(map,{x:300,y:225},{x:700,y:225}),false);
 const zone={...scene.floorZones![0],active:true};
 assert.equal(zoneContains(scene,zone,{x:450,y:360}),true);
 assert.equal(zoneContains(scene,zone,{x:600,y:360}),false);
 const strips=zoneSlice(scene,zone,'ground');
 function drawn(x:number,y:number){
  return strips.some(part=>x>=part.x&&x<part.x+part.width&&y>=part.y&&y<part.y+part.height);
 }
 assert.equal(drawn(450,360),true);
 assert.equal(drawn(540,360),false);
 for(let x=300.3;x<600;x+=4)assert.equal(drawn(x,360),zoneContains(scene,zone,{x,y:360}));
 scene.floors!.find(floor=>floor.id==='lower')!.elevation=-15;
 const tallZone={...zone,height:18};
 assert.equal(zoneContains(scene,tallZone,{x:450,y:360}),true);
 assert.equal(zoneContains(scene,tallZone,{x:540,y:360}),false);
});

test('hex spatial distance uses the center-to-center step and round-trips floor offsets',()=>{
 const scene={...active(createSeed()),grid:'hex' as const};
 const step=gridStepPixels(scene.grid,scene.gridSize);
 const from={x:step/2,y:scene.gridSize};
 const to={x:step*1.5,y:scene.gridSize,altitude:.1};
 assert.ok(Math.abs(spatialDistance(scene,from,to)-Math.hypot(scene.distance,.1))<1e-8);
 const state=command(createSeed(),{type:'region.example'});
 const tower=state.scenes.at(-1)!;
 tower.floors![0].offsetX=120;tower.floors![0].offsetY=-60;tower.floors![0].grid='hex';
 const point={x:280,y:380,floorId:'upper'};
 const local=pointOnFloor(tower,worldPoint(tower,point),point.floorId);
 assert.ok(Math.hypot(local.x-point.x,local.y-point.y)<1e-8);
});
