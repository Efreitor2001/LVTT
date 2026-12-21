import assert from 'node:assert/strict';
import test from 'node:test';
import {applyCommand,playerView} from '../lib/game/commands';
import {createSeed,SYSTEMS} from '../lib/game/seed';
import type {Member} from '../lib/game/types';

const gm:Member={role:'gm',userId:'gm',name:'Ведущий'};
const first:Member={role:'player',userId:'first',name:'Первый игрок'};
const second:Member={role:'player',userId:'second',name:'Второй игрок'};

function roomWithPlayers(){
 let state=createSeed();
 state=applyCommand(state,{type:'token.update',id:'aelin',patch:{ownerId:first.userId,attributes:{Мудрость:2,Выдержка:3.5}}},gm);
 return applyCommand(state,{type:'token.update',id:'thor',patch:{ownerId:second.userId,attributes:{Выдержка:-2}}},gm);
}

test('a named check uses each hero modifier and keeps a private DC with the GM',()=>{
 const request={type:'check.request',check:{
  id:crypto.randomUUID(),attribute:'выдержка',formula:'1d20',difficulty:{value:15,comparison:'gte',public:false},
  targets:[{sceneId:'ruins',tokenId:'aelin'},{sceneId:'ruins',tokenId:'thor',modifier:-4}],
 }};
 let state=roomWithPlayers();
 assert.throws(()=>applyCommand(state,request,first),/только ведущему/iu);
 state=applyCommand(state,request,gm);
 state=applyCommand(state,request,gm);
 assert.equal(state.checks!.length,1);
 const card=state.checks![0],[a,b]=card.participants;
 assert.deepEqual([a.modifier,b.modifier],[3.5,-4]);
 assert.equal(card.difficulty!.value,15);
 assert.equal(playerView(state,first.userId).checks![0].difficulty,undefined);
 assert.deepEqual(playerView(state,first.userId).checks![0].participants.map(target=>target.id),[a.id]);
 assert.deepEqual(playerView(state,second.userId).checks![0].participants.map(target=>target.id),[b.id]);
 assert.equal(playerView(state,'spectator').checks!.length,0);

 const action={type:'check.roll',id:card.id,participantId:a.id};
 assert.throws(()=>applyCommand(state,action,second),/другому участнику/iu);
 state=applyCommand(state,action,first);
 const result=state.checks![0].participants[0].result!;
 assert.equal(result.total,result.roll.total+3.5);
 assert.deepEqual(applyCommand(state,action,first).checks![0].participants[0].result,result);
 state=applyCommand(state,{type:'check.roll',id:card.id,participantId:b.id},second);
 const secondResult=state.checks![0].participants[1].result!;
 assert.equal(secondResult.total,secondResult.roll.total-4);
 assert.equal(state.scenes[0].tokens[1].attributes['Выдержка'],-2);
});

test('a request keeps its custom dice after a profile switch and can be closed',()=>{
 let state=roomWithPlayers();
 state=applyCommand(state,{type:'system',system:SYSTEMS.find(system=>system.id==='custom')},gm);
 state=applyCommand(state,{type:'check.request',check:{
  attribute:'Внимательность',formula:'1d[oracle]',difficulty:{value:4,comparison:'lte',public:true},
  targets:[{sceneId:'ruins',tokenId:'aelin'},{sceneId:'ruins',tokenId:'thor'}],
 }},gm);
 const {id,participants:[a,b]}=state.checks![0];
 assert.equal(a.modifier,2);
 assert.equal(playerView(state,first.userId).checks![0].difficulty?.value,4);
 assert.equal(playerView(state,first.userId).checks![0].dice,undefined);
 state=applyCommand(state,{type:'system',system:SYSTEMS[0]},gm);
 state=applyCommand(state,{type:'check.roll',id,participantId:a.id},first);
 assert.equal(state.checks![0].participants[0].result!.roll.groups[0].notation,'1d[oracle]');
 state=applyCommand(state,{type:'check.close',id},gm);
 assert.throws(()=>applyCommand(state,{type:'check.roll',id,participantId:b.id},second),/закрыл проверку/iu);
});
