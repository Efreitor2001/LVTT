import {test} from 'node:test';
import assert from 'node:assert/strict';
import {applyCommand,playerView} from '../lib/game/commands';
import {executeBattle,nextTurn,resolveZonePulses} from '../lib/game/battle';
import type {BattleAction} from '../lib/game/combat-types';
import type {Member,WorldState} from '../lib/game/types';
import {createSeed} from '../lib/game/seed';
import {stateSchema} from '../lib/game/validation';
import {movementCost} from '../lib/game/movement';

const gm:Member={role:'gm',userId:'gm',name:'Мастер'};
const player:Member={role:'player',userId:'user-a',name:'Игрок'};
const weapon:BattleAction={id:'weapon',name:'Удар',description:'',cost:'action',kind:'attack',range:3,
 damage:[{dice:'1d6',type:'slashing'}],effect:'slash',attackBonus:20,level:0,automated:true};
const beam:BattleAction={id:'spell:moonbeam',name:'Лунный луч',description:'',cost:'action',kind:'utility',range:36,
 radius:1.5,shape:'cylinder',damage:[],effect:'radiant',level:2,saveDC:12,concentration:true,durationRounds:10,automated:true};
const monster:BattleAction={...weapon,id:'legendary:0',legendaryCost:2};
const lairCard='6d29897e-f6e6-4801-9c25-f33c5bdc380b';
const lookup=(state:WorldState,id:string)=>state.scenes[0].tokens.find(t=>t.id===id)!;

function room(){
 const state=createSeed();
 const scene=state.scenes[0];
 scene.walls=[];scene.fog=false;scene.visionMode='shared';
 scene.tokens=scene.tokens.filter(t=>['mira','thor','sentinel'].includes(t.id));
 scene.tokens.forEach(t=>{t.abilities=[];t.y=450;});
 Object.assign(lookup(state,'mira'),{x:540,initiative:30,ownerId:player.userId,spellSlots:{'2':2}});
 Object.assign(lookup(state,'thor'),{x:720,initiative:20,saves:{con:-50}});
 Object.assign(lookup(state,'sentinel'),{x:600,initiative:10});
 return applyCommand(state,{type:'combat.start'},gm);
}

test('Moonbeam persists save DC and slot and deals no damage on cast or relocation',()=>{
 let state=room();
 const defender=lookup(state,'thor');
 state=applyCommand(state,{type:'combat.act',actorId:'mira',resolvedAction:beam,point:defender,audience:'gm'},player);
 assert.equal(lookup(state,'thor').hp,defender.hp);
 assert.equal(lookup(state,'mira').spellSlots?.['2'],1);
 assert.equal(state.scenes[0].floorZones?.length,1);
 assert.equal('pulse' in state.scenes[0].floorZones![0],false);
 assert.equal(lookup(playerView(state,'other'),'mira').spellZone?.pulse,undefined);
 const restored=stateSchema.parse(JSON.parse(JSON.stringify(state)));
 nextTurn(restored,()=>2);
 assert.equal(lookup(restored,'thor').hp,defender.hp-4);
 assert.equal(restored.combat.effects?.at(-1)?.privateTo,player.userId);
 assert.equal(playerView(restored,'other').combat.effects?.length,0);
 nextTurn(restored,()=>2);
 nextTurn(restored,()=>2);
 const relocated=applyCommand(restored,{type:'combat.moonbeam',actorId:'mira',point:{x:600,y:450}},player);
 assert.equal(relocated.scenes[0].floorZones?.[0].x,600);
 assert.equal(lookup(relocated,'sentinel').hp,lookup(restored,'sentinel').hp);
 assert.equal(relocated.combat.actions?.mira,true);
 assert.equal(lookup(relocated,'mira').spellSlots?.['2'],1);
 const ended=applyCommand(relocated,{type:'magic.end',id:'mira'},player);
 assert.equal(ended.scenes[0].floorZones?.length,0);
});

test('Moonbeam catches a path through its cylinder once per turn and undo restores the entry allowance',()=>{
 let state=room();
 state=applyCommand(state,{type:'combat.act',actorId:'mira',resolvedAction:beam,point:{x:850,y:450}},player);
 const initial=lookup(state,'thor').hp;
 const move={type:'move',id:'thor',x:960,y:450};
 state=applyCommand(state,move,gm);
 assert.ok(lookup(state,'thor').hp<initial);
 const after=lookup(state,'thor').hp;
 const again=applyCommand(state,{...move,x:720},gm);
 assert.equal(lookup(again,'thor').hp,after);
 const undone=applyCommand(state,{type:'combat.undo'},gm);
 assert.equal(lookup(undone,'thor').hp,initial);
 assert.equal(lookup(undone,'mira').spellZone?.pulse?.entered,undefined);
 const flown={...lookup(undone,'thor'),altitude:20};
 resolveZonePulses(undone,lookup(undone,'thor'),[flown,{...flown,x:960}],()=>2);
 assert.equal(lookup(undone,'thor').hp,initial);
});

test('a creature dropped by entering Moonbeam stops at the crossing and only spends distance travelled',()=>{
 let state=room();
 lookup(state,'thor').hp=1;
 state=applyCommand(state,{type:'combat.act',actorId:'mira',resolvedAction:beam,point:{x:850,y:450}},player);
 state=applyCommand(state,{type:'move',id:'thor',x:960,y:450,voluntary:true},gm);
 const fallen=lookup(state,'thor');
 assert.equal(fallen.hp,0);
 assert.ok(fallen.x>720&&fallen.x<850);
 assert.ok(state.combat.movement!.thor<6);
});

test('Spirit Guardians follows its caster, exempts designated creatures and halves speed inside the aura',()=>{
 let state=room();
 const caster=lookup(state,'mira');
 caster.x=400;caster.spellSlots={'4':1};caster.vision=20;
 const target=lookup(state,'thor');
 target.saves={wis:40};target.resistances=['necrotic'];
 const action:BattleAction={...beam,id:'spell:spirit-guardians',name:'Духовные стражи',range:0,level:4,shape:'sphere',radius:4.5,durationRounds:100};
 const command={type:'combat.act',actorId:caster.id,resolvedAction:action,guardians:{exempt:[caster.id,'sentinel'],damageType:'necrotic'}};
 assert.throws(()=>applyCommand(state,{...command,guardians:{exempt:['missing']}},player),/видит заклинатель/);
 const cast=applyCommand(state,command,player);
 assert.equal(lookup(cast,'thor').hp,target.hp);
 assert.equal(lookup(cast,'mira').spellSlots?.['4'],0);
 const affectedCaster=applyCommand(state,{...command,guardians:{exempt:['sentinel']}},player);
 assert.equal(movementCost(affectedCaster.scenes[0],lookup(affectedCaster,'mira'),{x:1000,y:450},[],true,affectedCaster.scenes[0]),30);
 const carried=applyCommand(affectedCaster,{type:'move',id:'mira',x:1000,y:450},gm);
 assert.equal(lookup(carried,'mira').hp,caster.hp);
 state=applyCommand(cast,{type:'move',id:'mira',x:600,y:450},gm);
 assert.equal(lookup(state,'thor').hp,target.hp);
 assert.equal(state.scenes[0].floorZones?.[0].x,600);
 const scene=state.scenes[0],inside=lookup(state,'thor');
 assert.equal(movementCost(scene,inside,{x:660,y:450},[],true,scene),3);
 assert.equal(movementCost(scene,lookup(state,'sentinel'),{x:660,y:450},[],true,scene),1.5);
 const saved=stateSchema.parse(JSON.parse(JSON.stringify(state)));
 nextTurn(saved,()=>2);
 assert.equal(lookup(saved,'thor').hp,target.hp-2);
 assert.equal(saved.combat.effects?.at(-1)?.results[0].saved,true);
 assert.equal(saved.combat.effects?.at(-1)?.results[0].rolls[1].formula,'4d8');
 nextTurn(saved,()=>2);
 assert.equal(lookup(saved,'sentinel').hp,lookup(state,'sentinel').hp);
});

test('Cloud of Daggers damages a crossing once per turn and can be adjusted or paused by the GM',()=>{
 let state=room();
 lookup(state,'mira').spellSlots={'3':1};
 const daggers:BattleAction={...beam,id:'spell:cloud-of-daggers',name:'Облако кинжалов',level:3,
  range:18,shape:'cube',radius:1.5,centered:true,durationRounds:10};
 const command={type:'combat.act',actorId:'mira',resolvedAction:daggers,point:{x:850,y:450}};
 state=applyCommand(state,command,player);
 const target=lookup(state,'thor'),start={...target,y:478},end={...start,x:960};
 const zone=lookup(state,'mira').spellZone!;
 assert.equal(state.scenes[0].floorZones?.[0].shape,'cube');
 const original=target.hp;
 resolveZonePulses(state,target,[start,end],()=>2);
 assert.equal(target.hp,original-12);
 assert.equal(state.combat.effects?.at(-1)?.results[0].saved,undefined);
 assert.equal(state.combat.effects?.at(-1)?.results[0].rolls[0].formula,'6d4');
 resolveZonePulses(state,target,[end,start],()=>2);
 assert.equal(target.hp,original-12);
 const patch={type:'combat.zone',id:'mira',zoneId:zone.id,patch:{damage:3,disabled:false}};
 assert.throws(()=>applyCommand(state,patch,player),/ведущему/);
 state=applyCommand(state,patch,gm);
 assert.equal(lookup(state,'mira').spellZone?.pulse?.damage,3);
 const undone=applyCommand(state,{type:'combat.undo'},gm);
 assert.equal(lookup(undone,'mira').spellZone?.pulse?.damage,undefined);
 Object.assign(lookup(state,'thor'),{x:850,y:450});
 const paused=applyCommand(state,{...patch,patch:{damage:3,disabled:true}},gm);
 nextTurn(paused,()=>2);
 assert.equal(lookup(paused,'thor').hp,original-12);
 nextTurn(state,()=>2);
 assert.equal(lookup(state,'thor').hp,original-15);
 assert.match(state.combat.effects?.at(-1)?.results[0].detail??'',/Поправка мастера/);
});

test('a readied weapon attack survives reload, spends one reaction, and cannot be replayed',()=>{
 let state=room();
 const set={type:'combat.tactic',kind:'ready',actorId:'mira',text:'Если страж шагнёт вперёд',weapon:true};
 state=applyCommand(state,set,player);
 assert.equal(state.combat.actions?.mira,true);
 assert.equal(playerView(state,'other').combat.tactics?.readyWeapon?.mira,undefined);
 state=applyCommand(state,{type:'combat.next'},gm);
 state=stateSchema.parse(JSON.parse(JSON.stringify(state)));
 const use={type:'combat.act',actorId:'mira',targetIds:['sentinel'],resolvedAction:weapon,readied:true};
 assert.throws(()=>applyCommand(state,{...use,targetIds:['absent']},player),/цель/);
 assert.throws(()=>applyCommand(state,{...use,readied:false},player),/ход/);
 executeBattle(state,player,use,()=>4);
 assert.equal(lookup(state,'sentinel').hp,32);
 assert.equal(state.combat.reactions?.mira,true);
 assert.equal(state.combat.tactics?.ready?.mira,undefined);
 assert.equal(state.combat.attacksRemaining?.mira,undefined);
 assert.throws(()=>applyCommand(state,use,player),/недоступна/);
});

test('readying a spell spends its slot on casting, holds concentration, and releases it as a reaction',()=>{
 let state=room();
 const action:BattleAction={...weapon,id:'spell:acid-arrow',name:'Кислотная стрела',level:2,damage:[{dice:'2d4',type:'acid'}]};
 const ready={type:'combat.prepare-spell',actorId:'mira',resolvedAction:action,prepareText:'Когда страж подойдёт',audience:'gm'};
 const release={type:'combat.release-spell',actorId:'mira',targetIds:['sentinel'],resolvedAction:{...action,damage:[{dice:'9000',type:'acid'}]}};
 state=applyCommand(state,ready,player);
 assert.equal(state.combat.actions?.mira,true);
 assert.equal(lookup(state,'mira').spellSlots?.['2'],1);
 assert.equal(lookup(state,'sentinel').hp,36);
 assert.equal(lookup(playerView(state,'other'),'mira').readiedSpell,undefined);
 state=applyCommand(state,{type:'combat.next'},gm);
 const saved=stateSchema.parse(JSON.parse(JSON.stringify(state)));
 executeBattle(saved,player,release,()=>3);
 assert.equal(lookup(saved,'sentinel').hp,30);
 assert.equal(lookup(saved,'mira').spellSlots?.['2'],1);
 assert.equal(lookup(saved,'mira').concentration,null);
 assert.equal(saved.combat.reactions?.mira,true);
 assert.equal(saved.combat.effects?.at(-1)?.privateTo,player.userId);
 assert.throws(()=>applyCommand(saved,release,player),/не найдено/);
 const ended=applyCommand(state,{type:'magic.end',id:'mira'},player);
 assert.equal(lookup(ended,'mira').readiedSpell,undefined);
 assert.equal(lookup(ended,'mira').spellSlots?.['2'],1);
 nextTurn(state,()=>3);
 nextTurn(state,()=>3);
 assert.equal(lookup(state,'mira').readiedSpell,undefined);
});

test('Counterspell interrupts a readied spell before release and the paid slot is retained',()=>{
 let state=room();
 const enemy=lookup(state,'sentinel');
 enemy.abilities=['counterspell'];enemy.spellSlots={'3':1};
 state=applyCommand(state,{type:'combat.prepare-spell',actorId:'mira',resolvedAction:beam,prepareText:'На подходе противника'},player);
 assert.equal(state.interrupt?.kind,'counter');
 assert.equal(lookup(state,'mira').readiedSpell,undefined);
 assert.equal(lookup(state,'mira').spellSlots?.['2'],1);
 const pass=applyCommand(state,{type:'combat.react',id:state.interrupt!.id,slot:null},gm);
 assert.equal(lookup(pass,'mira').readiedSpell?.action.id,'spell:moonbeam');
 const stopped=applyCommand(state,{type:'combat.react',id:state.interrupt!.id,slot:3},gm);
 assert.equal(lookup(stopped,'mira').readiedSpell,undefined);
 assert.equal(lookup(stopped,'mira').spellSlots?.['2'],1);
});

test('legendary options open after other turns, spend their own budget, and reset on the boss turn',()=>{
 let state=room();
 lookup(state,'sentinel').legendaryMax=3;
 const use={type:'combat.act',actorId:'sentinel',targetIds:['mira'],resolvedAction:monster};
 assert.throws(()=>applyCommand(state,use,gm),/недоступно/);
 state=applyCommand(state,{type:'combat.end-turn',actorId:'mira'},player);
 assert.equal(state.combat.legendary?.window?.after,'mira');
 assert.equal(playerView(state,player.userId).combat.legendary,undefined);
 assert.throws(()=>applyCommand(state,{type:'combat.end-turn',actorId:'mira'},player),/легендарных/);
 state=stateSchema.parse(JSON.parse(JSON.stringify(state)));
 assert.throws(()=>applyCommand(state,use,player),/чужой/);
 executeBattle(state,gm,use,()=>3);
 assert.equal(state.combat.legendary?.spent.sentinel,2);
 assert.equal(state.combat.actions?.sentinel,undefined);
 assert.equal(state.combat.reactions?.sentinel,undefined);
 assert.throws(()=>applyCommand(state,use,gm),/недоступно/);
 state=applyCommand(state,{type:'combat.next'},gm);
 state=applyCommand(state,{type:'combat.next'},gm);
 assert.equal(state.combat.legendary?.window?.after,'thor');
 assert.throws(()=>applyCommand(state,use,gm),/недоступно/);
 state=applyCommand(state,{type:'combat.next'},gm);
 assert.equal(state.combat.order[state.combat.turn],'sentinel');
 assert.equal(state.combat.legendary?.spent.sentinel,undefined);
});

test('lair acts after initiative ties, preserves the phase on reload, and cannot repeat immediately',()=>{
 let state=room();
 state.combat={active:false,round:1,turn:0,order:[]};
 state=applyCommand(state,{type:'workshop',kind:'save',card:{id:lairCard,name:'Гул колонн',type:'lair',body:'',formula:'6',damageType:'thunder',saveAbility:'con',dc:14}},gm);
 state=applyCommand(state,{type:'workshop',kind:'lair.attach',id:lairCard,target:'sentinel'},gm);
 state=applyCommand(state,{type:'combat.start'},gm);
 assert.equal(state.combat.lair,undefined);
 state=applyCommand(state,{type:'combat.next'},gm);
 assert.equal(state.combat.order[state.combat.turn],'thor');
 assert.equal(state.combat.lair,undefined);
 state=applyCommand(state,{type:'combat.next'},gm);
 assert.equal(state.combat.lair?.window,'start-turn');
 assert.equal(playerView(state,player.userId).scenes[0].lair,undefined);
 assert.equal(playerView(state,player.userId).combat.lair,undefined);
 assert.throws(()=>applyCommand(state,{type:'combat.next'},gm),/логова/);
 state=stateSchema.parse(JSON.parse(JSON.stringify(state)));
 const cast={type:'combat.lair',id:lairCard,targetIds:['thor','thor']};
 assert.throws(()=>applyCommand(state,cast,player),/ведущему/);
 const hp=lookup(state,'thor').hp;
 state=applyCommand(state,cast,gm);
 assert.equal(lookup(state,'thor').hp,hp-6);
 assert.equal(state.combat.order[state.combat.turn],'sentinel');
 assert.throws(()=>applyCommand(state,cast,gm),/нет действия/);
 for(let i=0;i<3;i++)state=applyCommand(state,{type:'combat.next'},gm);
 assert.equal(state.combat.round,2);
 assert.equal(state.combat.lair?.window,undefined);
 assert.equal(state.combat.order[state.combat.turn],'sentinel');
});

test('a monster multiattack validates the reach of every strike before spending its action',()=>{
 const state=room();
 const unit:BattleAction={...weapon,id:'monster:1',range:1.5};
 const long:BattleAction={...weapon,id:'monster:2',range:4.5};
 const sequence:BattleAction={...weapon,id:'monster:0',range:4.5,sequence:[unit,long]};
 const command={type:'combat.act',actorId:'mira',targetIds:['thor','sentinel'],resolvedAction:sequence};
 assert.throws(()=>applyCommand(state,command,gm),/досягаемости/);
 assert.equal(state.combat.actions?.mira,undefined);
 executeBattle(state,gm,{...command,targetIds:['sentinel','thor']},()=>3);
 assert.equal(state.combat.actions?.mira,true);
 assert.deepEqual(state.combat.effects?.at(-1)?.results.map(result=>result.amount),[3,3]);
});

test('failed exploration raises a private alarm, and its threshold releases a reserve exactly once',()=>{
 let state=room();
 state.combat={active:false,round:1,turn:0,order:[]};
 lookup(state,'mira').attributes['Ловкость']=-100;
 state=applyCommand(state,{type:'encounter.prepare',ids:['sentinel'],name:'Дозор'},gm);
 state=applyCommand(state,{type:'workshop',kind:'alarm.save',alarm:{name:'Тревога храма',value:0,max:2,reserve:'Дозор',startCombat:true}},gm);
 state=applyCommand(state,{type:'workshop',kind:'save',card:{id:lairCard,type:'lock',name:'Решётка',body:'',skill:'Ловкость',dc:25,alarmOnFailure:1}},gm);
 const fail={type:'workshop',kind:'use',id:lairCard,target:'mira'};
 state=applyCommand(state,fail,gm);
 assert.equal(state.scenes[0].alarm?.value,1);
 assert.equal(lookup(state,'sentinel').reserve,'Дозор');
 assert.equal(playerView(state,player.userId).scenes[0].alarm,undefined);
 state=applyCommand(state,fail,gm);
 assert.equal(state.scenes[0].alarm?.value,2);
 assert.equal(state.combat.active,true);
 assert.equal(lookup(state,'sentinel').reserve,undefined);
 assert.equal(lookup(state,'sentinel').hidden,false);
 const fight=state.combat.encounterId;
 state=applyCommand(state,fail,gm);
 assert.equal(state.combat.encounterId,fight);
 assert.equal(state.workshop?.log.filter(entry=>entry.includes('прибыло подкрепление')).length,1);
});
