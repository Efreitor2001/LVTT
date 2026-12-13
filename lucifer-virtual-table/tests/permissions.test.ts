import {test} from 'node:test';
import assert from 'node:assert/strict';
import {applyCommand,playerView,GameError} from '../lib/game/commands';
import {createSeed} from '../lib/game/seed';
import {stateSchema,systemSchema} from '../lib/game/validation';
const gm={userId:'gm',name:'GM',role:'gm' as const},player={userId:'p',name:'P',role:'player' as const};
test('seed is a valid persistent campaign',()=>assert.ok(stateSchema.safeParse(createSeed()).success));
test('commands do not mutate their input',()=>{const s=createSeed();const next=applyCommand(s,{type:'move',id:'aelin',x:100,y:100},gm);assert.equal(s.scenes[0].tokens[0].x,570);assert.equal(next.scenes[0].tokens[0].x,100);});
test('player cannot change another token or grant ownership',()=>{const s=createSeed();assert.throws(()=>applyCommand(s,{type:'move',id:'aelin',x:100,y:100},player),GameError);s.scenes[0].tokens[0].ownerId='p';assert.throws(()=>applyCommand(s,{type:'token.update',id:'aelin',patch:{ownerId:'p2'}},player));});
test('owner may move, change health and conditions',()=>{const s=createSeed();s.scenes[0].tokens[0].ownerId='p';const n=applyCommand(s,{type:'token.update',id:'aelin',patch:{hp:10,conditions:['Устал']}},player);assert.equal(n.scenes[0].tokens[0].hp,10);assert.equal(applyCommand(n,{type:'move',id:'aelin',x:100,y:200},player).scenes[0].tokens[0].y,200);});
test('pause blocks player movement',()=>{const s=createSeed();s.paused=true;s.scenes[0].tokens[0].ownerId='p';assert.throws(()=>applyCommand(s,{type:'move',id:'aelin',x:1,y:1},player),/приостановил/);});
test('all campaign administration is GM-only',()=>{for(const type of ['scene.activate','scene.update','scene.add','scene.delete','token.add','token.delete','drawing.add','drawing.clear','drawing.undo','combat.start','combat.next','combat.stop','journal.save','journal.delete','system','import','pause','ambience','macro.save','macro.delete'])assert.throws(()=>applyCommand(createSeed(),{type},player),/ведущему/,type);});
test('player snapshot excludes GM-only notes, hidden tokens and inactive scenes',()=>{const s=createSeed();s.scenes[0].tokens[3].hidden=true;s.scenes[0].tokens[0].notes='secret password';const view=playerView(s,'p');assert.equal(view.journal.length,1);assert.equal(view.scenes.length,1);assert.equal(view.scenes[0].tokens.length,3);assert.ok(!JSON.stringify(view).includes('secret password'));assert.ok(!JSON.stringify(view).includes('Элдор'));});
test('fog removes unrevealed non-owned tokens server-side',()=>{const s=createSeed();s.scenes[0].fog=true;s.scenes[0].visionMode='manual';s.scenes[0].tokens[0].ownerId='p';assert.equal(playerView(s,'p').scenes[0].tokens.length,1);s.scenes[0].drawings.push({id:'reveal',kind:'reveal',x:750,y:330,x2:800,y2:330,color:'#ffffff'});assert.equal(playerView(s,'p').scenes[0].tokens.length,2);});
test('the GM can delete an older mark without undoing later marks',()=>{
 const state=createSeed(),scene=state.scenes[0];
 scene.drawings.push({id:'fog',kind:'fog',x:720,y:300,x2:800,y2:370,color:'#ffffff'},
  {id:'circle',kind:'circle',x:750,y:330,x2:800,y2:330,color:'#ffffff'});
 const remove={type:'drawing.delete',sceneId:scene.id,id:'fog'};
 assert.equal(playerView(state,'p').scenes[0].tokens.length,3);
 assert.throws(()=>applyCommand(state,remove,player),/ведущему/);
 assert.throws(()=>applyCommand(state,{...remove,sceneId:'forest'},gm),/сменилась/);
 const next=applyCommand(state,remove,gm);
 assert.deepEqual(next.scenes[0].drawings.map(d=>d.id),['circle']);
 assert.equal(playerView(next,'p').scenes[0].tokens.length,4);
});
test('combat advances through rounds deterministically',()=>{let s=applyCommand(createSeed(),{type:'combat.start'},gm);assert.equal(s.combat.order[0],'aelin');for(let i=0;i<4;i++)s=applyCommand(s,{type:'combat.next'},gm);assert.equal(s.combat.round,2);assert.equal(s.combat.turn,0);});
test('invalid commands and out-of-bounds movement fail atomically',()=>{assert.throws(()=>applyCommand(createSeed(),{type:'eval'},gm));assert.throws(()=>applyCommand(createSeed(),{type:'move',id:'aelin',x:-1,y:5},gm));assert.throws(()=>applyCommand(createSeed(),{type:'scene.delete',id:'ruins'},player));});
test('duplicate identifiers and unsafe custom dice are rejected',()=>{const s=createSeed();s.scenes[0].tokens.push({...s.scenes[0].tokens[0]});assert.ok(!stateSchema.safeParse(s).success);assert.ok(!systemSchema.safeParse({...createSeed().system,dice:[{id:'unsafe]',name:'die',faces:[]}]}).success);});
