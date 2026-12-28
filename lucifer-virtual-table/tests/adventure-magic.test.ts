import {test} from 'node:test';
import assert from 'node:assert/strict';
import {applyCommand,playerView} from '../lib/game/commands';
import {executeBattle} from '../lib/game/battle';
import {createSeed} from '../lib/game/seed';
import type {BattleAction} from '../lib/game/combat-types';
import type {Member} from '../lib/game/types';
import {stateSchema} from '../lib/game/validation';

const gm:Member={role:'gm',userId:'gm',name:'Мастер'},wizard:Member={role:'player',userId:'w',name:'Мира'};
const shot:BattleAction={id:'spell:magic-missile',name:'Волшебная стрела',level:1,
 cost:'action',kind:'utility',range:36,damage:[{type:'force',dice:'1d4+1'}],effect:'force',description:'',automated:true};
const missile={...shot,sequence:[shot,shot,shot]};
function room(){
 const state=createSeed();
 state.scenes[0].walls=[];
 const mage=state.scenes[0].tokens[2];
 mage.ownerId='w';
 mage.abilities!.push('detect-magic');
 return state;
}

test('a ritual spends no slot outside combat, manual damage tests concentration and undo restores it',()=>{
 let s=room();
 const mage=s.scenes[0].tokens[2];
 const detect:BattleAction={...shot,id:'spell:detect-magic',damage:[],range:0,concentration:true,ritual:true,automated:false};
 const cast={type:'combat.act',actorId:'mira',resolvedAction:detect,ritual:true};
 s=applyCommand(s,cast,wizard);
 assert.equal(s.scenes[0].tokens[2].spellSlots!['1'],mage.spellSlots!['1']);
 assert.equal(s.scenes[0].tokens[2].concentration,detect.id);
 assert.equal(s.combat.active,false);
 s.scenes[0].tokens[2].saves={con:-100};
 const hurt=applyCommand(s,{type:'token.damage',id:'mira',amount:2},gm);
 assert.equal(hurt.scenes[0].tokens[2].concentration,null);
 assert.equal(hurt.combat.effects!.at(-1)!.results[0].rolls.length,1);
 const undo=applyCommand(hurt,{type:'combat.undo'},gm);
 assert.equal(undo.scenes[0].tokens[2].concentration,detect.id);
 assert.throws(()=>applyCommand(undo,{...cast,resolvedAction:missile},wizard),/бой/);
 assert.throws(()=>applyCommand(undo,{...cast,resolvedAction:{...detect,ritual:false}},wizard),/Ритуал/);
});

test('auras follow their caster, summoned creatures and zones expire together, and undo restores them',()=>{
 let s=room();
 const action:BattleAction={...shot,id:'spell:spirit-guardians',range:0,damage:[],concentration:true,durationRounds:100,automated:false};
 s=applyCommand(s,{type:'combat.act',actorId:'mira',resolvedAction:action},wizard);
 const zone=s.scenes[0].floorZones!.find(z=>z.temporary)!;
 assert.equal(zone.source,'mira');
 s=applyCommand(s,{type:'magic.bind',id:'mira',target:'sentinel'},gm);
 const moved=applyCommand(s,{type:'move',id:'mira',x:600,y:540},gm);
 const mage=moved.scenes[0].tokens.find(t=>t.id==='mira')!;
 assert.equal(moved.scenes[0].floorZones?.find(z=>z.id===zone.id)?.x,mage.x);
 mage.saves={con:-100};
 const hurt=applyCommand(moved,{type:'token.damage',id:'mira',amount:1},gm);
 assert.ok(!hurt.scenes[0].tokens.some(t=>t.id==='sentinel'));
 assert.equal(hurt.scenes[0].floorZones!.length,0);
 const undo=applyCommand(hurt,{type:'combat.undo'},gm);
 assert.equal(undo.scenes[0].floorZones!.length,1);
 assert.ok(undo.scenes[0].tokens.some(t=>t.id==='sentinel'));
 const expired=applyCommand(undo,{type:'workshop',kind:'march',minutes:10},gm);
 assert.equal(expired.scenes[0].floorZones!.length,0);
 assert.ok(!expired.scenes[0].tokens.some(t=>t.id==='sentinel'));
});

test('quickened spell spends two points and the bonus action only once',()=>{
 const s=room();
 const caster=s.scenes[0].tokens[2];
 caster.classId='sorcerer';caster.level=5;caster.initiative=99;
 const battle=applyCommand(s,{type:'combat.start'},gm);
 const cast={type:'combat.act',actorId:'mira',targetIds:['thor'],resolvedAction:shot,metamagic:'quick'};
 const paid=applyCommand(battle,cast,wizard);
 assert.equal(paid.combat.bonus?.mira,true);
 assert.equal(paid.scenes[0].tokens[2].expended?.['class:sorcery'].spent,2);
 assert.throws(()=>applyCommand(paid,cast,wizard));
 assert.equal(paid.scenes[0].tokens[2].expended?.['class:sorcery'].spent,2);
});

test('a ritual clock can be acknowledged only once and its effect begins after casting',()=>{
 let s=room();
 const detect:BattleAction={...shot,id:'spell:detect-magic',damage:[],range:0,concentration:true,ritual:true,automated:false,durationRounds:100};
 s=applyCommand(s,{type:'combat.act',actorId:'mira',resolvedAction:detect,ritual:true},wizard);
 const castId=s.combat.effects!.at(-1)!.id;
 const step={type:'workshop',kind:'march',castId};
 s=applyCommand(s,step,gm);
 assert.equal(s.workshop?.minutes,10);
 assert.equal(s.scenes[0].tokens[2].magicDuration,100);
 assert.throws(()=>applyCommand(s,step,gm));
});

test('a single spell slot and damage roll pay for all darts, every target must be valid',()=>{
 const s=applyCommand(room(),{type:'combat.start'},gm);
 const cast={type:'combat.act',override:true,actorId:'mira',targetIds:['thor','aelin','thor'],resolvedAction:missile};
 const mage=s.scenes[0].tokens[2],slots=mage.spellSlots!['1'];
 const next=applyCommand(s,cast,gm);
 const hits=next.combat.effects!.at(-1)!.results;
 assert.equal(hits[0].amount,2*hits[1].amount);
 assert.equal(next.scenes[0].tokens[2].spellSlots!['1'],slots-1);
 assert.throws(()=>applyCommand(s,{...cast,targetIds:[]},gm),/цель/);
 assert.throws(()=>applyCommand(s,{...cast,targetIds:['thor','aelin']},gm),/снаряды/);
 s.scenes[0].tokens[0].reserve='hidden';
 assert.throws(()=>applyCommand(s,cast,gm),/недоступна/);
});

test('Shield intercepts a hit before damage, stays private and survives reconnect exactly once',()=>{
 const s=applyCommand(room(),{type:'combat.start'},gm);
 const target=s.scenes[0].tokens[2],initial=target.hp;
 const attack:BattleAction={...shot,id:'weapon',kind:'attack',level:0,attackBonus:5};
 executeBattle(s,gm,{type:'combat.act',actorId:'aelin',targetIds:['mira'],resolvedAction:attack},sides=>sides===20?11:3);
 assert.equal(s.shieldPrompt!.targetId,'mira');
 assert.equal(target.hp,initial);
 assert.equal(playerView(s,'w').shieldPrompt!.pending,undefined);
 assert.equal(playerView(s,'other').shieldPrompt,undefined);
 assert.throws(()=>applyCommand(s,{type:'combat.next'},gm),/реакцию/);
 const restored=stateSchema.parse(JSON.parse(JSON.stringify(s)));
 const answer={type:'combat.shield',id:s.shieldPrompt!.id,slot:1};
 assert.throws(()=>applyCommand(restored,answer,{...wizard,userId:'other'}),/владелец/);
 const shielded=applyCommand(restored,answer,wizard);
 assert.equal(shielded.scenes[0].tokens[2].hp,initial);
 assert.equal(shielded.scenes[0].tokens[2].spellSlots!['1'],3);
 assert.equal(shielded.combat.reactions!.mira,true);
 assert.equal(shielded.combat.effects!.at(-1)!.results[0].hit,false);
 assert.throws(()=>applyCommand(shielded,answer,wizard),/разрешена/);
 const declined=applyCommand(restored,{...answer,slot:null},gm);
 assert.equal(declined.scenes[0].tokens[2].hp,initial-4);
 assert.equal(declined.scenes[0].tokens[2].spellSlots!['1'],4);
});

test('Shield stops every magic missile and undo restores both casters',()=>{
 let s=applyCommand(room(),{type:'combat.start'},gm);
 const original=structuredClone(s);
 s=applyCommand(s,{type:'combat.act',actorId:'aelin',targetIds:['mira'],resolvedAction:missile},gm);
 assert.equal(s.shieldPrompt!.pending!.hits.length,3);
 s=applyCommand(s,{type:'combat.shield',id:s.shieldPrompt!.id,slot:1},wizard);
 assert.equal(s.combat.effects![0].results[0].amount,0);
 s=applyCommand(s,{type:'combat.undo'},gm);
 assert.deepEqual(s.scenes[0].tokens,original.scenes[0].tokens);
 assert.equal(s.shieldPrompt,undefined);
});
