import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createSeed} from '../lib/game/seed';
import {applyCommand,playerView} from '../lib/game/commands';
import {executeBattle,nextTurn,performBasicAction} from '../lib/game/battle';
import type {BattleAction} from '../lib/game/combat-types';
import {inTokenVision,lineOfSight} from '../lib/game/vision';
import {areaContains,areaCoverage,areaTemplate} from '../lib/game/area';
import {applyDeathSave,damageToken,deathSaves,healToken,isProne,putDown} from '../lib/game/vitality';
const gm={userId:'gm',role:'gm' as const,name:'GM'},player={userId:'p',role:'player' as const,name:'Player'};
function setup(){const s=createSeed();s.scenes[0].walls=[];s.scenes[0].tokens[0].ownerId='p';return s;}
const attack:BattleAction={id:'weapon',name:'Sword',description:'',cost:'action',kind:'attack',range:1.5,attackBonus:5,damage:[{dice:'1d8+3',type:'slashing'}],effect:'slash',level:0,automated:true};
test('monster recharge and daily innate magic survive turns and reset at the proper rest',()=>{
 let s=applyCommand(setup(),{type:'combat.start'},gm);
 const actor=()=>s.scenes[0].tokens[0];
 const magic:BattleAction={...attack,id:'spell:fly',level:3,innate:true,uses:1,range:0,kind:'utility',damage:[]};
 const breath:BattleAction={...magic,id:'monster:0',innate:false,level:0,recharge:5};
 const cast=(action:BattleAction)=>executeBattle(s,player,{type:'combat.act',actorId:'aelin',resolvedAction:action},()=>3);
 const round=(roll:number)=>{for(let i=0;i<s.combat.order.length;i++)nextTurn(s,()=>roll);};
 cast(magic);
 assert.equal(actor().expended?.['spell:fly'].spent,1);
 round(4);
 assert.throws(()=>cast(magic),/долгого отдыха/);
 cast(breath);
 round(4);
 assert.throws(()=>cast(breath),/перезарядилось/);
 round(5);
 cast(breath);
 s=applyCommand(s,{type:'combat.stop'},gm);
 s=applyCommand(s,{type:'hero.rest',id:'aelin',kind:'short',spend:false},gm);
 assert.equal(actor().expended?.['monster:0'],undefined);
 assert.equal(actor().expended?.['spell:fly'].spent,1);
 s=applyCommand(s,{type:'hero.rest',id:'aelin',kind:'long'},gm);
 assert.equal(actor().expended,undefined);
});

test('the champion critical threshold affects weapon attacks at levels 3 and 15',()=>{
 for(const [level,natural,critical] of [[3,19,true],[14,18,false],[15,18,true]] as const){
  const s=applyCommand(setup(),{type:'combat.start'},gm);
  const [actor,target]=s.scenes[0].tokens;
  Object.assign(actor,{classId:'fighter',subclassId:'champion',level});
  Object.assign(target,{x:actor.x+60,y:actor.y,armor:20});
  executeBattle(s,player,{type:'combat.act',actorId:actor.id,targetIds:[target.id],resolvedAction:attack},sides=>sides===20?natural:2);
  assert.equal(s.combat.effects![0].results[0].critical,critical);
 }
});

test('bonus-action spell limits other spells in either order, expiring on the next turn',()=>{
 for(const first of ['bonus','action'] as const){
  const s=applyCommand(setup(),{type:'combat.start'},gm);
  const actor=s.scenes[0].tokens[0];actor.spellSlots={'1':3};
  function cast(cost:BattleAction['cost'],level=1){
   executeBattle(s,player,{type:'combat.act',actorId:actor.id,resolvedAction:{...attack,id:'spell:test',kind:'utility',cost,range:0,damage:[],level}},()=>5);
  }
  cast(first);
  assert.throws(()=>cast(first==='bonus'?'action':'bonus'),/заговор/);
  assert.equal(actor.spellSlots['1'],2);
  if(first==='bonus'){
   assert.throws(()=>cast('reaction'),/заговор/);
   cast('action',0);
   nextTurn(s);
   cast('reaction');
   assert.equal(actor.spellSlots['1'],1);
  }
 }
});

test('a nearby seeing hostile imposes disadvantage on ranged attacks unless incapacitated',()=>{
 for(const blocked of [false,true]){
  const s=applyCommand(setup(),{type:'combat.start'},gm);
  const [actor,target,,enemy]=s.scenes[0].tokens;
  Object.assign(enemy,{x:actor.x+60,y:actor.y,faction:'hostile',hidden:false,conditions:blocked?['Недееспособен']:[]});
  Object.assign(target,{x:actor.x,y:actor.y-120});
  executeBattle(s,player,{type:'combat.act',actorId:actor.id,targetIds:[target.id],resolvedAction:{...attack,melee:false,range:45}},()=>5);
  assert.equal(s.combat.effects![0].results[0].rolls[0].formula,blocked?'1d20+5':'2d20kl1+5');
 }
});

test('area effects and direct attacks exclude reserves before the ambush',()=>{
 const s=applyCommand(applyCommand(setup(),{type:'encounter.prepare',name:'Засада',ids:['sentinel']},gm),{type:'combat.start'},gm);
 const reserve=s.scenes[0].tokens.find(t=>t.id==='sentinel')!;
 Object.assign(reserve,{x:600,y:570});
 const strike={type:'combat.act',actorId:'aelin',targetIds:['sentinel'],resolvedAction:attack};
 assert.throws(()=>executeBattle(s,gm,strike),/недоступна/);
 assert.throws(()=>executeBattle(s,gm,{...strike,actorId:'sentinel',targetIds:['aelin'],override:true}),/не найден/);
 const burst={...attack,kind:'save',range:45,radius:6,shape:'sphere',saveAbility:'dex',saveDC:14};
 executeBattle(s,player,{type:'combat.act',actorId:'aelin',point:{x:600,y:570},resolvedAction:burst},()=>3);
 assert.ok(s.combat.effects![0].targetIds.includes('aelin'));
 assert.ok(!s.combat.effects![0].targetIds.includes('sentinel'));
});

test('movement is unlimited outside combat; combat sums travelled distance over multiple drags',()=>{let s=setup();s=applyCommand(s,{type:'move',id:'aelin',x:1710,y:1110},player);assert.equal(s.scenes[0].tokens[0].x,1710);s=applyCommand(setup(),{type:'combat.start'},gm);s=applyCommand(s,{type:'move',id:'aelin',x:750,y:570},player);assert.equal(s.combat.movement!.aelin,4.5);assert.throws(()=>applyCommand(s,{type:'move',id:'aelin',x:990,y:570},player),/Недостаточно/);s=applyCommand(s,{type:'move',id:'aelin',x:930,y:570},player);assert.equal(s.combat.movement!.aelin,9);assert.throws(()=>applyCommand(s,{type:'move',id:'aelin',x:870,y:570},player),/Недостаточно/);});
test('GM bypasses distance, turn, conditions, pause and walls without spending player movement',()=>{let s=applyCommand(setup(),{type:'combat.start'},gm);s.paused=true;s.scenes[0].walls=[{id:'w',x1:800,y1:0,x2:800,y2:1200,open:false}];s.scenes[0].tokens[0].conditions=['Схвачен'];s=applyCommand(s,{type:'move',id:'aelin',x:1700,y:1100},gm);s=applyCommand(s,{type:'move',id:'mira',x:20,y:10},gm);assert.equal(s.scenes[0].tokens[0].x,1700);assert.equal(s.scenes[0].tokens[2].x,20);assert.equal(s.combat.movement?.aelin,undefined);});
test('a detour spends the whole path and cannot teleport through a wall',()=>{const s=applyCommand(setup(),{type:'combat.start'},gm);assert.throws(()=>applyCommand(s,{type:'move',id:'aelin',x:570,y:570,path:[{x:930,y:570},{x:930,y:930}]},player),/Недостаточно/);s.scenes[0].walls=[{id:'w',x1:630,y1:0,x2:630,y2:1200,open:false}];assert.throws(()=>applyCommand(s,{type:'move',id:'aelin',x:690,y:570},player),/стеной/);});
test('dash extends one turn, end turn checks ownership, and a new turn restores the speed budget',()=>{let s=applyCommand(setup(),{type:'combat.start'},gm);s=applyCommand(s,{type:'combat.dash',actorId:'aelin'},player);s=applyCommand(s,{type:'move',id:'aelin',x:1230,y:570},player);assert.equal(s.combat.movement!.aelin,16.5);assert.throws(()=>applyCommand(s,{type:'combat.dodge',actorId:'aelin'},player),/потрачено/);s=applyCommand(s,{type:'combat.end-turn',actorId:'aelin'},player);assert.throws(()=>applyCommand(s,{type:'move',id:'aelin',x:1290,y:570},player),/ход другого/);for(let i=0;i<3;i++)s=applyCommand(s,{type:'combat.next'},gm);assert.equal(s.combat.movement!.aelin,0);assert.equal(s.combat.dash!.aelin,0);});
test('attacks resolve critical damage, resources and unconsciousness; input remains unchanged on denied action',()=>{const s=applyCommand(setup(),{type:'combat.start'},gm);s.scenes[0].tokens[1].x=630;s.scenes[0].tokens[1].y=570;executeBattle(s,player,{type:'combat.act',actorId:'aelin',targetIds:['thor'],resolvedAction:attack},sides=>sides===20?20:8);assert.equal(s.scenes[0].tokens[1].hp,23);assert.ok(s.combat.actions!.aelin);assert.ok(s.combat.effects![0].results[0].critical);assert.throws(()=>executeBattle(s,player,{type:'combat.act',actorId:'aelin',targetIds:['thor'],resolvedAction:attack}),/потрачен/);});
test('a supplied nearby point cannot bypass a distant target or multiply a single target attack',()=>{const s=applyCommand(setup(),{type:'combat.start'},gm);assert.throws(()=>executeBattle(s,player,{type:'combat.act',actorId:'aelin',point:{x:570,y:570},targetIds:['sentinel'],resolvedAction:attack}),/далеко/);assert.throws(()=>executeBattle(s,player,{type:'combat.act',actorId:'aelin',targetIds:['thor','mira'],resolvedAction:attack}),/одну цель/);assert.equal(s.combat.actions?.aelin,undefined);});
test('area saving throws, shared damage roll, resistance and slots resolve together',()=>{const s=applyCommand(setup(),{type:'combat.start'},gm);const actor=s.scenes[0].tokens[0],target=s.scenes[0].tokens[1];actor.spellSlots={'3':1};target.resistances=['fire'];target.saves={dex:100};const spell:BattleAction={...attack,id:'spell:fireball',kind:'save',range:45,radius:6,shape:'sphere',level:3,damage:[{dice:'8d6',type:'fire'}],saveAbility:'dex',saveDC:14,halfOnSave:true};executeBattle(s,player,{type:'combat.act',actorId:actor.id,point:{x:690,y:630},resolvedAction:spell},sides=>sides===20?10:4);assert.equal(target.hp,34);assert.equal(actor.spellSlots['3'],0);assert.equal(s.combat.effects![0].results.find(r=>r.id==='thor')!.amount,8);});
test('healing restores health and shield uses a reaction outside its own turn',()=>{const s=applyCommand(setup(),{type:'combat.start'},gm);const actor=s.scenes[0].tokens[0];actor.hp=5;actor.spellSlots={'1':2};executeBattle(s,player,{type:'combat.act',actorId:actor.id,targetIds:[actor.id],resolvedAction:{...attack,id:'heal',kind:'heal',level:1,damage:[{dice:'1d8+3',type:'healing'}]}},()=>5);assert.equal(actor.hp,13);nextTurn(s);executeBattle(s,player,{type:'combat.act',actorId:actor.id,resolvedAction:{...attack,id:'spell:shield',range:0,kind:'utility',cost:'reaction',level:1,damage:[]}},()=>10);assert.equal(actor.shieldUntilTurn,true);assert.equal(actor.spellSlots['1'],0);});
test('automatic fog follows owned tokens, closed walls block vision, shared vision includes party',()=>{const s=setup(),scene=s.scenes[0];scene.fog=true;scene.visionMode='owned';scene.tokens[0].vision=3;assert.ok(inTokenVision(scene,{x:630,y:570},'p'));assert.ok(!inTokenVision(scene,{x:900,y:570},'p'));scene.walls=[{id:'wall',x1:600,y1:0,x2:600,y2:1200,open:false}];assert.ok(!inTokenVision(scene,{x:630,y:570},'p'));assert.ok(!lineOfSight(scene,scene.tokens[0],scene.tokens[1]));scene.walls[0].open=true;assert.ok(inTokenVision(scene,{x:630,y:570},'p'));scene.visionMode='shared';assert.ok(inTokenVision(scene,scene.tokens[2],'p'));scene.visionMode='owned';scene.tokens[3].x=1700;assert.ok(!playerView(s,'p').scenes[0].tokens.some(t=>t.id==='sentinel'));});

test('death saving throws occur at the start of the downed character turn and can only roll once',()=>{
 const s=applyCommand(setup(),{type:'combat.start'},gm),scene=s.scenes[0],hero=scene.tokens[0];
 damageToken(hero,scene,hero.hp);assert.equal(hero.hp,0);assert.equal(s.combat.deathSavePending,undefined);
 assert.throws(()=>applyCommand(s,{type:'move',id:hero.id,x:630,y:570},player),/запрещает перемещение/);
 const end={type:'combat.end-turn',actorId:hero.id},save={type:'combat.death-save',actorId:hero.id};
 performBasicAction(s,player,end);
 for(let i=0;i<3;i++)nextTurn(s);
 assert.equal(s.combat.deathSavePending,hero.id);
 assert.throws(()=>performBasicAction(s,player,end),/Сначала совершите/);
 performBasicAction(s,player,save,()=>1);
 assert.equal(deathSaves(hero)?.failures,2);
 assert.throws(()=>performBasicAction(s,player,save),/не требуется/);
 for(let i=0;i<4;i++)nextTurn(s);
 performBasicAction(s,player,save,()=>20);
 assert.equal(hero.hp,1);assert.equal(deathSaves(hero),null);assert.ok(isProne(hero));
 performBasicAction(s,player,{type:'combat.stand',actorId:hero.id});
 assert.equal(s.combat.movement?.[hero.id],4.5);assert.ok(!isProne(hero));
});

test('a melee critical at 0 HP counts as two failures for the whole hit',()=>{
 const s=applyCommand(setup(),{type:'combat.start'},gm),scene=s.scenes[0],target=scene.tokens[1];
 target.x=630;target.y=570;damageToken(target,scene,target.hp);
 executeBattle(s,player,{type:'combat.act',actorId:'aelin',targetIds:[target.id],resolvedAction:{
  ...attack,damage:[{dice:'1d4',type:'slashing'},{dice:'1d4',type:'fire'}],
 }},sides=>sides===20?15:2);
 const result=s.combat.effects?.[0].results[0];
 assert.ok(result?.critical);assert.match(result!.rolls[0].formula,/2d20kh1/);
 assert.deepEqual(deathSaves(target),{status:'dying',successes:0,failures:2});
 damageToken(target,scene,1);assert.equal(deathSaves(target)?.status,'dead');
 assert.equal(healToken(target,10),0);
});

test('first aid, stabilization, massive damage and nonlethal attacks use the 2014 health rules',()=>{
 const s=applyCommand(setup(),{type:'combat.start'},gm),scene=s.scenes[0],hero=scene.tokens[1],npc=scene.tokens[3];
 hero.x=630;hero.y=570;damageToken(hero,scene,hero.hp);
 const firstAid:BattleAction={...attack,id:'first-aid',kind:'utility',damage:[]};
 executeBattle(s,player,{type:'combat.act',actorId:'aelin',targetIds:[hero.id],resolvedAction:firstAid},sides=>sides===4?3:10);
 assert.deepEqual(deathSaves(hero),{status:'stable',successes:0,failures:0,recoveryHours:3});
 hero.tempHp=5;damageToken(hero,scene,1);
 assert.equal(deathSaves(hero)?.failures,1);assert.equal(hero.tempHp,4);
 for(let i=0;i<3;i++)applyDeathSave(hero,scene,10,10,()=>2);
 assert.deepEqual(deathSaves(hero),{status:'stable',successes:0,failures:0,recoveryHours:2});
 healToken(hero,1);assert.equal(deathSaves(hero),null);
 damageToken(hero,scene,hero.hp+hero.maxHp+4);assert.equal(deathSaves(hero)?.status,'dead');
 damageToken(npc,scene,npc.hp);assert.equal(deathSaves(npc)?.status,'dead');
 healToken(npc,10,true);npc.deathSaveMode='character';damageToken(npc,scene,10);
 assert.equal(deathSaves(npc)?.status,'dying');
 healToken(npc,1);damageToken(npc,scene,100,{knockout:true,random:()=>4});
 assert.equal(deathSaves(npc)?.recoveryHours,4);
 putDown(npc,scene,'stable',()=>1);
 assert.equal(deathSaves(npc)?.status,'stable');
});

test('area shapes use a cone width equal to its length and the spell-specific line width',()=>{
 const scene=setup().scenes[0],origin={x:600,y:600},direction={x:800,y:600};
 const cone=areaTemplate(scene,origin,direction,{shape:'cone',range:0,radius:4.5})!;
 assert.equal(cone.size,180);
 assert.ok(areaContains(cone,{x:780,y:690}));
 assert.ok(!areaContains(cone,{x:780,y:691}));
 assert.ok(!areaContains(cone,origin));
 const line=areaTemplate(scene,origin,direction,{shape:'line',range:0,radius:30,width:1.5})!;
 assert.ok(areaContains(line,{x:700,y:630}));
 assert.ok(!areaContains(line,{x:700,y:631}));
 const cube=areaTemplate(scene,origin,direction,{shape:'cube',range:0,radius:4.5})!;
 assert.ok(areaContains(cube,{x:780,y:690}));assert.ok(!areaContains(cube,origin));
 const circle=areaTemplate(scene,origin,direction,{shape:'cylinder',range:18,radius:3})!;
 assert.ok(areaContains(circle,{x:800,y:720}));
 assert.ok(!areaContains(circle,{x:800,y:721}));
});

test('fireball reaches around an exposed corner and cannot reach a sealed room',()=>{
 const scene=setup().scenes[0],origin={x:600,y:570},target={x:720,y:570};
 const spell={shape:'sphere' as const,range:45,radius:6,spreadsAroundCorners:true};
 const area=areaTemplate(scene,origin,origin,spell)!;
 scene.walls=[{id:'west',x1:660,y1:510,x2:660,y2:630,open:false}];
 assert.equal(areaCoverage(scene,{...area,spreadsAroundCorners:false})(target),false);
 assert.equal(areaCoverage(scene,area)(target),true);
 scene.walls.push({id:'north',x1:660,y1:510,x2:780,y2:510,open:false},
  {id:'east',x1:780,y1:510,x2:780,y2:630,open:false},{id:'south',x1:660,y1:630,x2:780,y2:630,open:false});
 assert.equal(areaCoverage(scene,area)(target),false);
});
