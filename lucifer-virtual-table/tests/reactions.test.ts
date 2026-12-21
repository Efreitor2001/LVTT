import test from 'node:test';
import assert from 'node:assert/strict';
import {applyCommand,playerView} from '../lib/game/commands';
import {createSeed} from '../lib/game/seed';
import type {Member,Command,WorldState} from '../lib/game/types';
import {stateSchema} from '../lib/game/validation';

const gm:Member={role:'gm',userId:'gm',name:'Мастер'},one:Member={role:'player',userId:'p1',name:'Следопыт'},two={...one,userId:'p2'};
function room(){
 const s=createSeed(),scene=s.scenes[0];
 scene.walls=[];
 const [a,,,b]=scene.tokens;
 Object.assign(a,{ownerId:'p1',x:570,y:570,initiative:50,abilities:['fire-bolt'],spellSlots:{3:2,5:1}});
 Object.assign(b,{ownerId:'p2',x:630,y:570,abilities:['counterspell'],spellSlots:{3:2},attackRange:1.5});
 return s;
}
const start={type:'combat.start'},undo={type:'combat.undo'};
const move={type:'move',id:'aelin',x:390,y:570};
const cast={type:'combat.act',actorId:'aelin',targetIds:['sentinel'],resolvedAction:{
 id:'spell:fire-bolt',name:'Огонь',description:'',cost:'action',kind:'utility',range:20,level:3,concentration:true,
 damage:[{dice:'1',type:'fire'}],automated:true,effect:'fire'}};
const response=(s:WorldState,params:Partial<Command>={slot:3})=>({type:'combat.react',id:s.interrupt!.id,...params});
const restored=(s:WorldState)=>stateSchema.parse(JSON.parse(JSON.stringify(s)));
test('counterspell holds damage and concentration, redacts pending actions and charges only once',()=>{
 const s=applyCommand(room(),start,gm);
 const held=restored(applyCommand(s,cast,one));
 const [a,,,b]=held.scenes[0].tokens;
 assert.equal(a.concentration,undefined);
 assert.equal(a.spellSlots![3],1);
 assert.equal(b.hp,b.maxHp);
 assert.equal(playerView(held,'p1').interrupt,undefined);
 assert.equal(playerView(held,'p2').interrupt?.cast,undefined);
 assert.ok(playerView(held,'p2').interrupt?.slots.includes(3));
 assert.throws(()=>applyCommand(held,response(held),one),/владелец/);
 assert.throws(()=>applyCommand(held,{type:'combat.next'},gm),/реакцию/);
 const done=applyCommand(held,response(held),two);
 assert.equal(done.scenes[0].tokens[3].hp,b.maxHp);
 assert.equal(done.scenes[0].tokens[3].spellSlots![3],1);
 assert.equal(done.combat.reactions!.sentinel,true);
 assert.equal(done.combat.effects![0].kind,'counter');
 assert.throws(()=>applyCommand(done,response(held),two),/закрыта/);
 assert.deepEqual(applyCommand(done,undo,gm).scenes[0].tokens,s.scenes[0].tokens);
 const passed=applyCommand(held,response(held,{slot:null}),gm);
 assert.equal(passed.scenes[0].tokens[3].hp,b.hp-1);
 assert.equal(passed.scenes[0].tokens[0].spellSlots![3],1);
 assert.equal(passed.scenes[0].tokens[0].concentration,'spell:fire-bolt');
 assert.equal(passed.combat.reactions?.sentinel,undefined);
});
test('countering a counter resolves from the top, blind and higher level casts stay private',()=>{
 const s=room();
 s.scenes[0].tokens[0].abilities!.push('counterspell');
 const held=applyCommand(applyCommand(s,start,gm),cast,one);
 const second=restored(applyCommand(held,response(held),two));
 assert.equal(second.interrupt?.actorId,'aelin');
 const resolved=applyCommand(second,response(second),one);
 assert.equal(resolved.interrupt,undefined);
 assert.equal(resolved.scenes[0].tokens[0].spellSlots![3],0);
 assert.equal(resolved.scenes[0].tokens[3].hp,35);
 s.scenes[0].tokens[0].abilities=[];
 s.scenes[0].tokens[3].attributes['Харизма']=-30;
 const high=applyCommand(applyCommand(s,start,gm),{...cast,audience:'blind',resolvedAction:{...cast.resolvedAction,level:5}},one);
 assert.equal(playerView(high,'p2').interrupt,undefined);
 assert.throws(()=>applyCommand(high,response(high),two),/владелец/);
 const result=applyCommand(high,response(high),gm);
 assert.equal(result.combat.effects![0].results[0].rolls.length,1);
 assert.equal(result.scenes[0].tokens[3].hp,35);
 assert.equal(playerView(result,'p2').combat.effects!.length,0);
});
test('opportunity attack pauses and resumes movement, GM can pass or rewind',()=>{
 const s=applyCommand(room(),start,gm),held=restored(applyCommand(s,move,one));
 assert.equal(held.scenes[0].tokens[0].x,570);
 assert.equal(held.interrupt?.kind,'strike');
 assert.equal(playerView(held,'p2').interrupt?.travel,undefined);
 const done=applyCommand(held,response(held,{accept:true}),two);
 assert.equal(done.combat.reactions?.sentinel,true);
 assert.equal(done.scenes[0].tokens[0].x,390);
 assert.equal(done.combat.movement?.aelin,4.5);
 assert.equal(done.combat.effects!.length,1);
 assert.equal(applyCommand(done,undo,gm).scenes[0].tokens[0].x,570);
 const skip=applyCommand(held,response(held,{accept:false}),gm);
 assert.equal(skip.combat.reactions?.sentinel,undefined);
 assert.equal(skip.scenes[0].tokens[0].x,390);
 assert.throws(()=>applyCommand(skip,response(held,{accept:true}),two),/закрыта/);
});
test('surprise, forced GM movement, blindness and Disengage prevent opportunity attacks',()=>{
 const s=applyCommand(room(),start,gm);
 const safe=applyCommand(s,{type:'combat.disengage',actorId:'aelin'},one);
 assert.equal(applyCommand(safe,move,one).interrupt,undefined);
 assert.equal(applyCommand(s,move,gm).interrupt,undefined);
 assert.ok(applyCommand(s,{...move,voluntary:true},gm).interrupt);
 const surprised=applyCommand(room(),{...start,surprised:['sentinel']},gm);
 assert.equal(applyCommand(surprised,move,one).interrupt,undefined);
 assert.equal(applyCommand(surprised,cast,one).interrupt,undefined);
 const actor=applyCommand(room(),{...start,surprised:['aelin']},gm);
 assert.throws(()=>applyCommand(actor,move,one),/врасплох/);
 assert.doesNotThrow(()=>applyCommand(actor,{type:'combat.end-turn',actorId:'aelin'},one));
 s.scenes[0].tokens[3].conditions=['Ослеплён'];
 assert.equal(applyCommand(s,move,one).interrupt,undefined);
});
