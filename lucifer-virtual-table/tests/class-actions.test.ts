import test from 'node:test';
import assert from 'node:assert/strict';
import {applyCommand,playerView} from '../lib/game/commands';
import {classActions,resourceLeft} from '../lib/game/class-actions';
import {createSeed} from '../lib/game/seed';
import {stateSchema} from '../lib/game/validation';
import type {WorldState,Member} from '../lib/game/types';

const gm:Member={role:'gm',userId:'master',name:'Мастер'},user:Member={role:'player',userId:'player',name:'Торин'};
const hero=(s:WorldState)=>s.scenes[0].tokens[0];
function room(classId:string,level=3){
 const state=createSeed();
 Object.assign(hero(state),{classId,level,initiative:99,hp:5,ownerId:user.userId});
 return state;
}
const use=(feature:string,extra:Record<string,unknown>={})=>({type:'combat.feature',actorId:'aelin',feature,...extra});
const start={type:'combat.start'},stop={type:'combat.stop'},dash={type:'combat.dash',actorId:'aelin'};
const short={type:'hero.rest',id:'aelin',kind:'short',spend:false},long={...short,kind:'long'};
const reload=(state:WorldState)=>stateSchema.parse(JSON.parse(JSON.stringify(state)));

test('fighter actions keep separate budgets, private dice, undo, rest and one surge per turn',()=>{
 let s=applyCommand(room('fighter',17),start,gm);
 const wind=use('wind',{audience:'blind'}),surge=use('surge');
 assert.throws(()=>applyCommand(s,wind,{...user,userId:'other'}),/недоступна/);
 assert.throws(()=>applyCommand(s,surge,user),/Завершите/);
 s=reload(applyCommand(s,wind,user));
 assert.equal(s.combat.bonus?.aelin,true);
 assert.ok(hero(s).hp>5);
 assert.equal(playerView(s,'player').combat.effects?.length,0);
 assert.equal(hero(playerView(s,'other')).expended,undefined);
 assert.equal(s.combat.effects![0].results[0].rolls[0].formula,'1d10+17');
 assert.throws(()=>applyCommand(s,wind,user),/исчерпан/);
 const undone=applyCommand(s,{type:'combat.undo'},gm);
 assert.equal(hero(undone).hp,5);
 assert.equal(hero(undone).expended,undefined);
 s=applyCommand(s,dash,user);
 s=applyCommand(s,surge,user);
 assert.equal(s.combat.actions!.aelin,false);
 assert.equal(s.combat.bonus!.aelin,true);
 s=applyCommand(s,dash,user);
 assert.throws(()=>applyCommand(s,surge,user),/этом ходу/);
 do{s=applyCommand(s,{type:'combat.next'},gm);}while(s.combat.order[s.combat.turn]!=='aelin');
 s=applyCommand(applyCommand(s,dash,user),surge,user);
 assert.equal(hero(s).expended!['class:surge'].spent,2);
 s=applyCommand(applyCommand(s,stop,gm),short,gm);
 assert.equal(resourceLeft(hero(s),classActions(hero(s))[1]),2);
});

test('paladin touch heals a nearby living creature and can never overdraft or heal across walls',()=>{
 const s=room('paladin',2),target=s.scenes[0].tokens[1];
 Object.assign(target,{hp:3,x:hero(s).x+60,y:hero(s).y});
 const heal=use('hands',{target:'thor',amount:7});
 const next=reload(applyCommand(s,heal,user));
 assert.equal(next.scenes[0].tokens[1].hp,10);
 assert.throws(()=>applyCommand(next,heal,user),/запаса/);
 assert.equal(hero(applyCommand(next,short,gm)).expended!['class:hands'].spent,7);
 assert.equal(hero(applyCommand(next,long,gm)).expended,undefined);
 target.creatureType='undead';
 assert.throws(()=>applyCommand(s,heal,user),/нельзя исцелить/);
 target.creatureType='humanoid';
 s.scenes[0].walls=[{id:'door',kind:'door',open:false,x1:600,x2:600,y1:500,y2:650}];
 assert.throws(()=>applyCommand(s,heal,gm),/вплотную/);
});

test('wizard recovery accepts multiple slots once a day only after a short rest',()=>{
 let s=room('wizard',5);
 hero(s).maxSpellSlots={1:4,2:3,3:2};
 hero(s).spellSlots={1:2,2:2,3:1};
 const recover=use('recovery',{slots:[1,2]});
 assert.throws(()=>applyCommand(s,recover,user),/отдых/);
 s=applyCommand(s,short,gm);
 assert.throws(()=>applyCommand(s,{...recover,slots:[1,3]},user),/сумма/);
 assert.throws(()=>applyCommand(s,{...recover,slots:[1,1,1]},user),/уже восстановлена/);
 s=reload(applyCommand(s,recover,user));
 assert.deepEqual(hero(s).spellSlots,{1:3,2:3,3:1});
 s=applyCommand(s,short,gm);
 assert.throws(()=>applyCommand(s,recover,user),/ещё 23/);
 s=applyCommand(s,{type:'hero.time',id:'aelin',hours:22},gm);
 s=applyCommand(s,short,gm);
 assert.equal(hero(applyCommand(s,{...recover,slots:[3]},user)).spellSlots![3],2);
});

test('rogue and monk bonus actions preserve the action, monk abilities share ki',()=>{
 let s=applyCommand(room('monk',2),start,gm);
 s=applyCommand(s,use('defense'),user);
 assert.ok(hero(s).conditions.includes('Уклонение'));
 assert.throws(()=>applyCommand(s,use('step'),user),/Бонусное/);
 s=applyCommand(s,dash,user);
 do{s=applyCommand(s,{type:'combat.next'},gm);}while(s.combat.order[s.combat.turn]!=='aelin');
 assert.ok(!hero(s).conditions.includes('Уклонение'));
 s=applyCommand(s,use('step'),user);
 assert.equal(hero(s).expended!['class:ki'].spent,2);
 assert.equal(s.combat.actions!.aelin,false);
 assert.throws(()=>applyCommand(s,use('defense'),user),/исчерпан/);
 assert.equal(hero(applyCommand(applyCommand(s,stop,gm),short,gm)).expended!['class:ki'],undefined);
 let rogue=applyCommand(room('rogue'),start,gm);
 rogue=applyCommand(applyCommand(rogue,use('cunning'),user),dash,user);
 assert.equal(rogue.combat.dash!.aelin,2*(hero(rogue).speed??9));
 assert.throws(()=>applyCommand(rogue,use('step'),user),/недоступна/);
});

test('sorcery points buy temporary slots and slot conversion respects the cap',()=>{
 let s=room('sorcerer',3);
 const buy=use('create-slot',{slot:2});
 s=reload(applyCommand(s,buy,user));
 assert.equal(hero(s).spellSlots![2],1);
 assert.throws(()=>applyCommand(s,buy,user),/исчерпан/);
 const reset=applyCommand(s,long,gm);
 assert.deepEqual(hero(reset).spellSlots,{1:3});
 s=applyCommand(s,use('convert-slot',{slot:2}),user);
 assert.equal(hero(s).expended!['class:sorcery'].spent,1);
 assert.equal(hero(s).spellSlots![2],0);
 s=applyCommand(s,use('convert-slot',{slot:1}),user);
 assert.throws(()=>applyCommand(s,use('convert-slot',{slot:1}),user),/полон/);
});

test('a wild shape takes damage before the druid, including temporary HP and safe undo',()=>{
 let s=applyCommand(room('druid'),use('shape',{form:'Волк',hp:11}),user);
 hero(s).tempHp=2;
 s=reload(applyCommand(s,{type:'token.damage',id:'aelin',amount:9},gm));
 assert.equal(hero(s).wildShape?.hp,4);
 assert.equal(hero(s).hp,5);
 s=applyCommand(s,{type:'token.damage',id:'aelin',amount:5},gm);
 assert.equal(hero(s).wildShape,undefined);
 assert.equal(hero(s).hp,4);
 const before=applyCommand(s,{type:'combat.undo'},gm);
 assert.equal(hero(before).wildShape?.hp,4);
 assert.equal(hero(before).hp,5);
 assert.throws(()=>applyCommand(room('druid'),use('shape',{form:'Волк',hp:999}),user));
});

test('a bard gives a single die to an ally, who can use it once or let the watch expire',()=>{
 let s=room('bard',5);
 const ally=s.scenes[0].tokens[1];ally.ownerId='ally';
 s=applyCommand(s,use('inspiration',{target:'thor'}),user);
 const inspired={...user,userId:'ally'};
 const consume={type:'combat.feature',feature:'spend-inspiration',actorId:'thor'};
 assert.equal(s.scenes[0].tokens[1].inspirationDie,8);
 assert.throws(()=>applyCommand(s,consume,user));
 const spent=reload(applyCommand(s,consume,inspired));
 assert.equal(spent.combat.effects!.at(-1)?.results[0].rolls[0].formula,'1d8');
 assert.throws(()=>applyCommand(spent,consume,inspired));
 const wait=applyCommand(s,{type:'workshop',kind:'march',minutes:10},gm);
 assert.equal(wait.scenes[0].tokens[1].inspirationDie,undefined);
});

test('rage clears concentration and attacks apply a single post-hit choice',()=>{
 const base=room('barbarian');hero(base).concentration='spell:detect-magic';
 const rage=applyCommand(applyCommand(base,start,gm),use('rage'),user);
 assert.equal(hero(rage).concentration,null);
 assert.equal(hero(rage).rage?.rounds,10);
 assert.throws(()=>applyCommand(rage,use('rage'),user));
 for(const [classId,feature] of [['paladin','smite'],['monk','stun'],['rogue','sneak']]){
  const s=applyCommand(room(classId,5),start,gm);
  assert.throws(()=>applyCommand(s,use(feature,{slot:1}),user));
  hero(s).lastStrike={target:'sentinel',critical:true,melee:true,sneak:true,damageType:'piercing'};
  const next=reload(applyCommand(s,use(feature,{slot:1}),user));
  assert.equal(hero(next).lastStrike,undefined);
  assert.throws(()=>applyCommand(next,use(feature,{slot:1}),user));
  if(classId==='paladin')assert.equal(hero(next).spellSlots![1],2);
  if(classId==='monk')assert.equal(hero(next).expended?.['class:ki'].spent,1);
  if(classId==='rogue')assert.equal(next.combat.effects!.at(-1)?.results[0].rolls[0].formula,'6d6');
 }
});

test('the cleric expels visible undead, taking damage ends turning, short rest restores the channel',()=>{
 const initial=room('cleric',2);
 const undead=initial.scenes[0].tokens[1];
 undead.creatureType='undead';undead.saves={wis:-50};
 Object.assign(undead,{x:hero(initial).x+55,y:hero(initial).y});
 initial.scenes[0].walls=[];
 const s=reload(applyCommand(initial,use('channel'),user));
 assert.ok(s.scenes[0].tokens[1].conditions.includes('Изгнан'));
 assert.throws(()=>applyCommand(s,use('channel'),user),/исчерпан/);
 const hit=applyCommand(s,{type:'token.damage',id:undead.id,amount:1},gm);
 assert.ok(!hit.scenes[0].tokens[1].conditions.includes('Изгнан'));
 assert.ok(applyCommand(applyCommand(hit,short,gm),use('channel'),user).scenes[0].tokens[1].turned);
});

test('ranger keeps favored enemies, transfers a mark only from a fallen target, and recovers slots',()=>{
 let s=room('ranger',3);
 s=applyCommand(s,{type:'hero.specialize',id:'aelin',favored:['Нежить']},gm);
 const t=hero(s);t.abilities=['hunters-mark'];t.mark='sentinel';t.concentration='spell:hunters-mark';
 s.scenes[0].walls=[];
 const transfer={type:'magic.mark',id:t.id,target:'thor'};
 assert.throws(()=>applyCommand(s,transfer,user));
 s=applyCommand(s,{type:'token.damage',id:'sentinel',amount:1000},gm);
 s=reload(applyCommand(s,transfer,user));
 assert.equal(hero(s).mark,'thor');
 assert.deepEqual(hero(s).favored,['Нежить']);
 assert.throws(()=>applyCommand(s,transfer,user));
 hero(s).spellSlots={1:0};hero(s).maxSpellSlots={1:3};
 const after=applyCommand(s,long,gm);
 assert.equal(hero(after).mark,undefined);
 assert.equal(hero(after).spellSlots?.[1],3);
});

test('warlock rejects invocations without prerequisites and keeps its boon after rejoining',()=>{
 const state=room('warlock',3);
 const select={type:'hero.specialize',id:'aelin',boon:'Цепь',invocations:['agonizing','chain']};
 assert.throws(()=>applyCommand(state,select,gm),/заговор/);
 hero(state).abilities=['eldritch-blast'];
 assert.throws(()=>applyCommand(state,{...select,boon:'Клинок'},gm),/Цепи/);
 assert.throws(()=>applyCommand(state,select,user));
 const next=reload(applyCommand(state,select,gm));
 assert.equal(hero(next).boon,'Цепь');
 assert.deepEqual(hero(next).invocations,['agonizing','chain']);
 assert.equal(hero(playerView(next,'spectator')).invocations,undefined);
});

test('the manual class counters, ranger sense and pact slots respect levels and recovery rules',()=>{
 for(const [id,feature,shortRefresh] of [['cleric','channel',true],['druid','shape',true],['bard','inspiration',true],['barbarian','rage',false]] as const){
  let s=applyCommand(room(id,5),start,gm);
  s=reload(applyCommand(s,use(feature),user));
  s=applyCommand(applyCommand(s,stop,gm),short,gm);
  assert.equal(!!hero(s).expended!['class:'+feature],!shortRefresh);
 }
 const ranger=applyCommand(room('ranger'),use('awareness',{slot:1}),user);
 assert.equal(hero(ranger).spellSlots![1],2);
 const warlock=room('warlock',20);
 hero(warlock).spellSlots={5:0,6:0};
 hero(warlock).maxSpellSlots={5:4,6:1};
 const restored=applyCommand(warlock,use('eldritch'),user);
 assert.deepEqual(hero(restored).spellSlots,{5:4,6:0});
});
