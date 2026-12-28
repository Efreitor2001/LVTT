import test from 'node:test';
import assert from 'node:assert/strict';
import {applyCommand,playerView} from '../lib/game/commands';
import {checkRecipients,contestOutcome,groupOutcome} from '../lib/game/checks';
import {publicRoomEvent} from '../lib/game/live';
import {createSeed} from '../lib/game/seed';
import type {Member} from '../lib/game/types';

const gm:Member={role:'gm',userId:'master',name:'Мастер'};
const hero:Member={role:'player',userId:'one',name:'Плут'};
const other:Member={role:'player',userId:'two',name:'Бард'};
function room(){
 const state=createSeed();
 const [actor,target]=state.scenes[0].tokens;
 actor.ownerId=hero.userId;target.ownerId=other.userId;
 actor.spellSlots={'1':2};
 return state;
}
const request=(mode:string)=>({type:'check.request',check:{
 mode,attribute:'Скрытность',formula:'1d20',group:true,difficulty:{value:12,public:false,comparison:'gte'},
 targets:[{sceneId:'ruins',tokenId:'aelin',modifier:12},{sceneId:'ruins',tokenId:'thor',modifier:-10}],
}});

test('opposed checks use separate abilities, preserve ties and hide the other participant',()=>{
 const initial=room();
 initial.scenes[0].tokens[0].attributes['Атлетика']=5;
 initial.scenes[0].tokens[1].attributes['Акробатика']=5;
 const s=applyCommand(initial,{type:'check.request',check:{attribute:'Атлетика',formula:'1d20',contest:true,mode:'secret',passive:true,targets:[
  {sceneId:'ruins',tokenId:'aelin'},{sceneId:'ruins',tokenId:'thor',attribute:'Акробатика'}]}},gm);
 assert.equal(contestOutcome(s.checks![0])?.winner,null);
 assert.equal(s.checks![0].participants[1].attribute,'Акробатика');
 assert.equal(playerView(s,hero.userId).checks?.length,0);
});

test('blind receipts survive reconnect without leaking dice, group outcome or a private verdict',()=>{
 let state=applyCommand(room(),request('blind'),gm);
 const {id,participants:[a,b]}=state.checks![0];
 const roll={type:'check.roll',id,participantId:a.id};
 state=applyCommand(state,roll,hero);
 const actual=state.checks![0].participants[0].result;
 assert.deepEqual(applyCommand(state,roll,hero).checks![0].participants[0].result,actual);
 const receipt=playerView(state,'one').checks![0].participants[0];
 assert.equal(receipt.submitted,true);
 assert.equal(receipt.result,undefined);
 assert.equal(playerView(state,'two').checks![0].participants.length,1);
 state=applyCommand(state,{...roll,participantId:b.id},other);
 assert.deepEqual(groupOutcome(state.checks![0]),{passed:1,success:true});
 const decision={...roll,type:'check.verdict',verdict:{outcome:'failure',note:'Секрет',audience:'gm'}};
 assert.throws(()=>applyCommand(state,decision,hero),/ведущему/);
 state=applyCommand(state,decision,gm);
 assert.equal(groupOutcome(state.checks![0])?.success,false);
 assert.equal(JSON.stringify(playerView(state,'one')).includes('Секрет'),false);
 state=applyCommand(state,{...decision,verdict:null},gm);
 state=applyCommand(state,{...roll,type:'check.reveal',to:'one'},gm);
 assert.deepEqual(playerView(state,'one').checks![0].participants[0].result,actual);
 assert.equal(playerView(state,'two').checks![0].participants[0].result,undefined);
});

test('GM rolls behind the screen without a participant card or private room notifications',()=>{
 let state=applyCommand(room(),request('secret'),gm);
 const {id,participants:[a]}=state.checks![0];
 assert.ok(a.result);
 assert.deepEqual(playerView(state,'one').checks,[]);
 assert.deepEqual(playerView(state,'two').checks,[]);
 const signal={type:'invalidate' as const,worldId:'campaign',version:15,players:['one']};
 assert.equal(publicRoomEvent(signal,other),null);
 assert.deepEqual(publicRoomEvent(signal,hero),{type:'invalidate',version:15});
 assert.deepEqual(publicRoomEvent({...signal,players:[]},gm),{type:'invalidate',version:15});
 state=applyCommand(state,{type:'check.reveal',id,participantId:a.id,to:'all'},gm);
 assert.deepEqual(playerView(state,'two').checks![0].participants[0].result,a.result);
 assert.equal(playerView(state,'two').checks![0].participants.length,1);
});

test('passive checks never roll or notify the players, advantage and disadvantage cancel per hero',()=>{
 const s=room();
 const data=request('secret').check;
 s.scenes[0].tokens[1].conditions.push('Отравлен');
 const passive={...data,passive:true,targets:data.targets.map(t=>({...t,circumstance:'advantage'}))};
 const next=applyCommand(s,{type:'check.request',check:passive},gm);
 const check=next.checks![0];
 assert.deepEqual(check.participants.map(p=>p.result!.roll.groups),[[],[]]);
 assert.deepEqual(check.participants.map(p=>p.result!.total),[27,0]);
 assert.deepEqual(checkRecipients(check),[]);
 assert.deepEqual(playerView(next,hero.userId).checks,[]);
 const reveal=applyCommand(next,{type:'check.reveal',id:check.id,participantId:check.participants[0].id,to:hero.userId},gm);
 assert.deepEqual(checkRecipients(check,reveal.checks![0]),[hero.userId]);
 assert.equal(playerView(reveal,hero.userId).checks![0].participants[0].result!.total,27);
 assert.deepEqual(playerView(reveal,other.userId).checks,[]);
});

test('the GM can correct an individual modifier or change the skill after rolling without rerolling',()=>{
 const s=room(),data=request('personal').check;
 const next=applyCommand(s,{type:'check.request',check:{...data,targets:[{...data.targets[0],circumstance:'disadvantage'}]}},gm);
 const {id,participants:[a]}=next.checks![0];
 assert.deepEqual(checkRecipients(next.checks![0]),['one']);
 const roll=applyCommand(next,{type:'check.roll',id,participantId:a.id},hero);
 const original=roll.checks![0].participants[0].result!.roll;
 assert.equal(original.formula,'2d20kl1');
 const adjust={type:'check.adjust',id,participantId:a.id,attribute:data.attribute,difficulty:data.difficulty,modifier:3};
 assert.throws(()=>applyCommand(roll,adjust,hero),/ведущему/);
 const fixed=applyCommand(roll,adjust,gm);
 assert.equal(fixed.checks![0].participants[0].result!.total,original.total+3);
 const updated=applyCommand(fixed,{...adjust,attribute:'Сила',modifier:undefined},gm);
 const result=updated.checks![0].participants[0].result!;
 assert.deepEqual(result.roll,original);
 assert.equal(result.total,original.total+(s.scenes[0].tokens[0].attributes['Сила']??0));
});

test('one GM ruling spends and restores the item, slots, action, condition and position together',()=>{
 let state=applyCommand(room(),{type:'combat.start'},gm);
 const id=crypto.randomUUID(),proposal={type:'ruling.propose',actor:'aelin',id,title:'Перерезать трос'};
 assert.throws(()=>applyCommand(state,proposal,other),/героя/);
 state=applyCommand(state,proposal,hero);
 const original=structuredClone(state);
 const decision={title:proposal.title,actor:'aelin',target:'thor',condition:'Ошеломлён',health:-2,
  move:{x:123,y:456},item:state.scenes[0].tokens[0].inventory![0].id,slot:1,resource:'actions',
  verdict:{outcome:'cost',audience:'owner',note:'Звон цепей'}};
 const command={type:'ruling.apply',id,decision};
 assert.throws(()=>applyCommand(state,command,hero),/ведущему/);
 state=applyCommand(state,command,gm);
 assert.throws(()=>applyCommand(state,command,gm),/применено/);
 assert.equal(state.scenes[0].tokens[0].inventory!.length,1);
 assert.equal(state.scenes[0].tokens[0].spellSlots!['1'],1);
 assert.equal(state.scenes[0].tokens[1].x,123);
 assert.equal(state.combat.actions!.aelin,true);
 assert.doesNotMatch(JSON.stringify(playerView(state,'two')),/трос|Звон цепей/);
 assert.equal(playerView(state,'one').rulings![0].decision!.verdict.note,'Звон цепей');
 const next=applyCommand(state,{type:'combat.next'},gm);
 assert.throws(()=>applyCommand(next,{type:'ruling.undo',id},gm),/изменился/);
 state=applyCommand(state,{type:'ruling.undo',id},gm);
 assert.deepEqual(state.scenes[0].tokens,original.scenes[0].tokens);
 assert.deepEqual(state.combat,original.combat);
 assert.equal(state.rulings![0].decision,undefined);
});

test('hidden combat roll disappears from the other battle logs until disclosed',()=>{
 let state=applyCommand(room(),{type:'combat.start'},gm);
 const id=state.scenes[0].tokens[0].id;
 state=applyCommand(state,{type:'combat.act',actorId:id,override:true,audience:'gm',targetIds:[id],
  resolvedAction:{name:'Проверка силы',kind:'heal',id:'spell:cure-wounds',level:1,cost:'action',range:0,damage:[{dice:'1d8',type:'healing'}],automated:true,effect:'healing'}},gm);
 const effect=state.combat.effects!.at(-1)!;
 assert.ok(effect.results[0].rolls.length);
 assert.deepEqual(playerView(state,'one').combat.effects,[]);
 state=applyCommand(state,{type:'combat.reveal',id:effect.id,to:'one'},gm);
 assert.equal(playerView(state,'one').combat.effects![0].id,effect.id);
 assert.deepEqual(playerView(state,'two').combat.effects,[]);
});
