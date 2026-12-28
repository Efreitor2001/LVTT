import {test} from 'node:test';
import assert from 'node:assert/strict';
import {applyCommand,playerView} from '../lib/game/commands';
import {concentrationSave,executeBattle,nextTurn} from '../lib/game/battle';
import {createSeed} from '../lib/game/seed';
import {stateSchema} from '../lib/game/validation';
import {armorClass} from '../lib/game/equipment';
import {canReact} from '../lib/game/reactions';
import {movementLeft} from '../lib/game/movement';
import type {BattleAction} from '../lib/game/combat-types';
import type {Member,WorldState} from '../lib/game/types';

const gm:Member={role:'gm',userId:'gm',name:'Мастер'};
const player:Member={role:'player',userId:'player',name:'Игрок'};
const attack:BattleAction={id:'weapon',name:'Удар',kind:'attack',damage:[{dice:'1d6',type:'slashing'}],description:'',
 cost:'action',range:12,level:0,attackBonus:0,melee:true,automated:true,effect:'slash'};
const spell=(id:string,extra:Partial<BattleAction>={}):BattleAction=>({...attack,id:'spell:'+id,name:id,level:1,range:18,...extra});
const token=(state:WorldState,id:string)=>state.scenes[0].tokens.find(item=>item.id===id)!;
const effect=(state:WorldState)=>state.combat.effects!.at(-1)!;
const cast=(state:WorldState,id:string,targetIds:string[],action:BattleAction,fn:(sides:number)=>number,member=gm)=>
 executeBattle(state,member,{type:'combat.act',actorId:id,targetIds,resolvedAction:action},fn);

function room(){
 const state=createSeed();
 state.scenes[0].walls=[];
 state.scenes[0].tokens.forEach(t=>{t.y=600;t.abilities=[];t.attributes['Телосложение']=0;});
 Object.assign(token(state,'mira'),{x:600,initiative:30,ownerId:player.userId,spellSlots:{'1':3}});
 Object.assign(token(state,'thor'),{x:660,initiative:20});
 Object.assign(token(state,'sentinel'),{x:720,initiative:10});
 return applyCommand(state,{type:'combat.start'},gm);
}

test('GM adjusts a single attack through AC, damage and advantage, then undo restores the turn',()=>{
 let state=room();
 const command={type:'combat.act',actorId:'mira',resolvedAction:attack,targetIds:['sentinel'],
  adjudication:{roll:'advantage',attack:'critical',armor:80,damage:7,targetId:'sentinel',free:true}};
 assert.throws(()=>applyCommand(state,command,player),/ведущему/);
 state=applyCommand(state,command,gm);
 assert.equal(token(state,'sentinel').hp,29);
 assert.equal(state.combat.actions?.mira,undefined);
 assert.equal(effect(state).results[0].critical,true);
 assert.match(effect(state).results[0].rolls[0].formula,/2d20kh1/);
 assert.match(effect(state).results[0].detail!,/Поправка мастера/);
 state=applyCommand(state,{type:'combat.undo'},gm);
 assert.equal(token(state,'sentinel').hp,36);
 assert.throws(()=>applyCommand(state,{...command,adjudication:{damage:7,targetId:'thor'}},gm),/Цель поправки/);
});

test('a save verdict applies only to its target, retains the raw roll and can be undone',()=>{
 const state=room();
 const bane=spell('bane',{kind:'save',targetLimit:3,saveAbility:'cha',saveDC:99,damage:[],concentration:true,durationRounds:10});
 const command={type:'combat.act',actorId:'mira',targetIds:['thor','sentinel'],resolvedAction:bane,adjudication:{targetId:'thor',save:'pass'}};
 const result=applyCommand(state,command,gm);
 assert.equal(effect(result).results[0].saved,true);
 assert.equal(effect(result).results[0].rolls.length,1);
 assert.equal(token(result,'thor').timedEffects?.length,undefined);
 assert.equal(token(result,'sentinel').timedEffects?.[0].kind,'bane');
 assert.equal(token(applyCommand(result,{type:'combat.undo'},gm),'sentinel').timedEffects,undefined);
});

test('Bless covers several distinct targets up to the limit and applies to attacks and concentration saves',()=>{
 let state=room();
 const bless=spell('bless',{kind:'utility',targetLimit:2,damage:[],concentration:true,durationRounds:10});
 assert.throws(()=>applyCommand(state,{type:'combat.act',actorId:'mira',resolvedAction:bless,targetIds:['mira','thor','sentinel']},gm),/до 2 целей/);
 cast(state,'mira',['mira','thor'],bless,()=>4);
 state=stateSchema.parse(JSON.parse(JSON.stringify(state)));
 assert.equal(token(state,'mira').spellSlots?.['1'],2);
 nextTurn(state,()=>4);
 cast(state,'thor',['sentinel'],{...attack,attackBonus:9},sides=>sides===20?2:4);
 assert.equal(effect(state).results[0].hit,true);
 assert.match(effect(state).results[0].rolls[0].formula,/1d4/);
 const caster=token(state,'mira');
 assert.equal(concentrationSave(state.scenes[0],caster,8,sides=>sides===20?7:4)?.total,11);
 assert.equal(caster.concentration,'spell:bless');
 const ended=applyCommand(state,{type:'magic.end',id:'mira'},player);
 assert.deepEqual(token(ended,'thor').timedEffects,[]);
 const removed=applyCommand(state,{type:'token.delete',id:'mira'},gm);
 assert.deepEqual(token(removed,'thor').timedEffects,[]);
});

test('Guiding Bolt is stored through a Shield decision and helps only the next attack',()=>{
 let state=room();
 const defender=token(state,'sentinel');
 defender.abilities=['shield'];defender.spellSlots={'1':1};
 const guiding=spell('guiding-bolt',{damage:[{dice:'1d6',type:'radiant'}]});
 cast(state,'mira',['sentinel'],guiding,sides=>sides===20?16:3);
 assert.equal(defender.timedEffects,undefined);
 state=stateSchema.parse(JSON.parse(JSON.stringify(state)));
 state=applyCommand(state,{type:'combat.shield',id:state.shieldPrompt!.id,slot:null},gm);
 assert.equal(token(state,'sentinel').timedEffects?.[0].kind,'guided');
 token(state,'sentinel').abilities=[];
 nextTurn(state,()=>4);
 cast(state,'thor',['sentinel'],{...attack,attackBonus:20},()=>4);
 assert.match(effect(state).results[0].rolls[0].formula,/2d20kh1/);
 assert.deepEqual(token(state,'sentinel').timedEffects,[]);
});

test('short spells affect the correct turns, and a master can cancel an active effect without ending the spell',()=>{
 let state=room();
 cast(state,'mira',['thor'],spell('ray-of-frost',{level:0,attackBonus:20}),()=>4);
 assert.equal(movementLeft(state,token(state,'thor')),6);
 const removed=applyCommand(state,{type:'token.delete',id:'mira'},gm);
 assert.deepEqual(token(removed,'thor').timedEffects,[]);
 nextTurn(state,()=>4);
 state=applyCommand(state,{type:'combat.dash',actorId:'thor'},gm);
 assert.equal(movementLeft(state,token(state,'thor')),12);
 nextTurn(state,()=>4);nextTurn(state,()=>4);nextTurn(state,()=>4);
 assert.equal(token(state,'thor').timedEffects?.length,0);
 cast(state,'mira',['thor'],spell('shocking-grasp',{level:0,attackBonus:20}),()=>4);
 assert.equal(canReact(state,token(state,'thor')),false);
 nextTurn(state,()=>4);
 assert.equal(canReact(state,token(state,'thor')),true);
 cast(state,'thor',['thor'],spell('shield-of-faith',{level:0,kind:'utility',damage:[],concentration:true,durationRounds:100}),()=>4);
 assert.equal(armorClass(token(state,'thor')),16);
 state=applyCommand(state,{type:'combat.effect.remove',id:'thor',effectId:token(state,'thor').timedEffects![0].id},gm);
 assert.equal(armorClass(token(state,'thor')),14);
 assert.equal(token(state,'thor').concentration,'spell:shield-of-faith');
});

test('a source-bound condition affects actions until the GM removes it, with no disclosure of the hidden source',()=>{
 let state=room();
 const ruling=(condition:string,change?:'remove')=>({type:'ruling.apply',id:crypto.randomUUID(),decision:{title:'Решение',actor:'sentinel',
  target:'mira',condition,conditionMode:change,verdict:{outcome:'success',note:'',audience:'gm'}}});
 state=applyCommand(state,ruling('Испуганный'),gm);
 assert.throws(()=>applyCommand(state,{type:'move',id:'mira',x:630,y:600},player),/не может добровольно приблизиться/);
 state=applyCommand(state,{type:'token.update',id:'sentinel',patch:{hidden:true}},gm);
 const view=playerView(state,player.userId);
 assert.equal(token(view,'mira').statusEffects?.[0].sourceId,'hidden');
 state=applyCommand(state,ruling('frightened','remove'),gm);
 assert.deepEqual(token(state,'mira').statusEffects,[]);
 assert.doesNotThrow(()=>applyCommand(state,{type:'move',id:'mira',x:630,y:600},player));
 state=applyCommand(state,ruling('Очарован'),gm);
 assert.throws(()=>applyCommand(state,{type:'combat.act',actorId:'mira',targetIds:['sentinel'],resolvedAction:attack},gm),/Очарованный/);
 assert.doesNotThrow(()=>applyCommand(state,{type:'combat.act',actorId:'mira',targetIds:['sentinel'],resolvedAction:attack,override:true},gm));
});

test('combat automation settings are GM-only and disabling Shield does not spend a spell slot',()=>{
 let state=room();
 const config={type:'rules.combat',rules:{shield:false,counterspell:false}};
 assert.throws(()=>applyCommand(state,config,player),/ведущему/);
 state=applyCommand(state,config,gm);
 const defender=token(state,'sentinel');
 defender.abilities=['shield','counterspell'];defender.spellSlots={'1':1,'3':1};
 cast(state,'mira',['sentinel'],spell('guiding-bolt'),sides=>sides===20?16:3);
 assert.equal(state.interrupt,undefined);
 assert.equal(state.shieldPrompt,undefined);
 assert.equal(defender.spellSlots['1'],1);
});

test('legendary resistance lets the GM decide after a failed magical save, including half damage and undo',()=>{
 let state=room();
 const monster=token(state,'sentinel');
 monster.magicResistance=true;monster.legendaryResistance=3;monster.saves={dex:-30};
 const spellSave=spell('fireball',{kind:'save',saveAbility:'dex',saveDC:13,halfOnSave:true,damage:[{dice:'8',type:'fire'}]});
 state=applyCommand(state,{type:'combat.act',actorId:'mira',targetIds:['sentinel'],resolvedAction:spellSave,audience:'gm'},player);
 assert.equal(token(state,'sentinel').hp,36);
 assert.equal(token(state,'mira').spellSlots?.['1'],2);
 assert.match(state.resistancePrompt!.effect.results[0].rolls[0].formula,/2d20kh1/);
 assert.equal(playerView(state,player.userId).resistancePrompt,undefined);
 const use={type:'combat.resistance',id:state.resistancePrompt!.id,accept:true};
 assert.throws(()=>applyCommand(state,use,player),/ведущему/);
 assert.throws(()=>applyCommand(state,{type:'combat.next'},gm),/сопротивление/);
 const reloaded=stateSchema.parse(JSON.parse(JSON.stringify(state)));
 const declined=applyCommand(reloaded,{...use,accept:false},gm);
 assert.equal(token(declined,'sentinel').hp,28);
 assert.equal(token(declined,'sentinel').expended?.['legendary-resistance'],undefined);
 state=applyCommand(reloaded,use,gm);
 assert.equal(token(state,'sentinel').hp,32);
 assert.equal(token(state,'sentinel').expended?.['legendary-resistance'].spent,1);
 assert.equal(effect(state).results[0].saved,true);
 assert.equal(effect(state).privateTo,player.userId);
 assert.throws(()=>applyCommand(state,use,gm),/разрешён/);
 const undone=applyCommand(state,{type:'combat.undo'},gm);
 assert.equal(token(undone,'sentinel').hp,36);
 assert.equal(token(undone,'mira').spellSlots?.['1'],3);
});

test('the GM can reorder initiative without advancing or resetting a turn',()=>{
 let state=room();
 state.combat.actions={mira:true};
 state.combat.movement={mira:4.5};
 const change={type:'combat.initiative',id:'sentinel',value:41};
 assert.throws(()=>applyCommand(state,change,player),/ведущему/);
 state=applyCommand(state,change,gm);
 assert.deepEqual(state.combat.order.slice(0,2),['sentinel','mira']);
 assert.equal(state.combat.order[state.combat.turn],'mira');
 assert.equal(state.combat.round,1);
 assert.equal(state.combat.actions?.mira,true);
 assert.equal(state.combat.movement?.mira,4.5);
 assert.equal(token(state,'sentinel').initiative,41);
 const undone=applyCommand(state,{type:'combat.undo'},gm);
 assert.equal(undone.combat.order[undone.combat.turn],'mira');
 assert.equal(token(undone,'sentinel').initiative,10);
});

test('Dispel Magic ends tracked creature spells at the correct slot level and checks higher effects only once',()=>{
 const state=room(),target=token(state,'thor');
 token(state,'mira').spellSlots!['3']=1;
 const effectId=crypto.randomUUID();
 target.timedEffects=[{id:crypto.randomUUID(),kind:'bless',name:'Благословение',sourceId:'sentinel',concentration:true,spellId:'spell:bless',spellLevel:1},
  {id:effectId,kind:'frost',name:'Высокий эффект',sourceId:'sentinel',concentration:true,spellId:'spell:custom-high',spellLevel:6}];
 target.conditions=['Замедлен','Испуган'];
 target.statusEffects=[{id:crypto.randomUUID(),condition:'Замедлен',sourceId:'sentinel',concentration:true,rounds:4,spellId:'spell:custom-high',spellLevel:6},
  {id:crypto.randomUUID(),condition:'Испуган',sourceId:'sentinel',concentration:false,rounds:4}];
 const action=spell('dispel-magic',{kind:'utility',range:36,level:3,damage:[],checkBonus:3});
 cast(state,'mira',['thor'],action,()=>8);
 const result=effect(state).results[0];
 assert.equal(result.rolls.length,1);
 assert.equal(result.rolls[0].total,11);
 assert.deepEqual(target.timedEffects?.map(item=>item.id),[effectId]);
 assert.deepEqual(target.conditions,['Замедлен','Испуган']);
});

test('a spell-built zone can be dispelled using its actual upcast level and undo restores the zone and slot',()=>{
 const state=room(),owner=token(state,'sentinel');
 token(state,'mira').spellSlots!['5']=1;
 owner.concentration='spell:moonbeam';
 owner.spellZone={id:crypto.randomUUID(),name:'Лунный луч',floorId:'ground',x:780,y:600,radius:1.5,height:12,follow:false,spellLevel:5};
 const command={type:'combat.act',actorId:'mira',resolvedAction:spell('dispel-magic',{kind:'utility',range:36,level:5,damage:[]}),dispelZoneId:owner.spellZone.id};
 const result=applyCommand(state,command,player);
 assert.equal(token(result,'sentinel').spellZone,undefined);
 assert.equal(token(result,'sentinel').concentration,null);
 assert.equal(token(result,'mira').spellSlots?.['5'],0);
 assert.equal(effect(result).results[0].rolls.length,0);
 const undone=applyCommand(result,{type:'combat.undo'},gm);
 assert.equal(token(undone,'sentinel').spellZone?.id,owner.spellZone.id);
 assert.equal(token(undone,'mira').spellSlots?.['5'],1);
});

test('mass healing selects recipients inside the sphere instead of healing every creature in it',()=>{
 const state=room();
 token(state,'mira').spellSlots!['5']=1;
 for(const id of ['mira','thor','sentinel'])token(state,id).hp=10;
 const healing=spell('mass-cure-wounds',{kind:'heal',level:5,targetLimit:6,shape:'sphere',radius:9,damage:[{dice:'1d8',type:'healing'}]});
 const command={type:'combat.act',actorId:'mira',resolvedAction:healing,point:{x:660,y:600},targetIds:['mira','thor']};
 assert.throws(()=>applyCommand(state,{...command,targetIds:[]},player),/до 6 целей/);
 const distant=stateSchema.parse(structuredClone(state));
 token(distant,'thor').x=1350;
 assert.throws(()=>applyCommand(distant,command,player),/в области/);
 executeBattle(state,player,command,()=>5);
 assert.equal(token(state,'mira').hp,15);
 assert.equal(token(state,'thor').hp,15);
 assert.equal(token(state,'sentinel').hp,10);
});
