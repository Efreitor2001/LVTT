import test from 'node:test';
import assert from 'node:assert/strict';
import {applyCommand,playerView} from '../lib/game/commands';
import {createSeed} from '../lib/game/seed';
import {visionPolygon} from '../lib/game/vision';
import {exploredStrips} from '../lib/game/exploration';
import {floorMap} from '../lib/game/floors';
import {attributeModifier,sheetFormula} from '../lib/game/tokens';
import {rollDice} from '../lib/game/dice';
import {stateSchema} from '../lib/game/validation';
import type {Member,WorldState,Command} from '../lib/game/types';

const gm:Member={userId:'gm',name:'Ведущий',role:'gm'};
const first:Member={userId:'a',name:'Игрок А',role:'player'};
const second:Member={userId:'b',name:'Игрок Б',role:'player'};
const send=(state:WorldState,command:Command,member=gm)=>applyCommand(state,command,member);
const claim={type:'hero.claim',id:'aelin',sceneId:'ruins'};

test('only listed heroes can be claimed once, with private inventory and a reusable sheet modifier',()=>{
 let state=send(createSeed(),claim,first);
 assert.equal(state.scenes[0].tokens[0].ownerId,first.userId);
 assert.throws(()=>send(state,claim,second));
 assert.throws(()=>send(state,{...claim,id:'thor'},first));
 assert.throws(()=>send(state,{...claim,id:'sentinel'},second));
 assert.equal(playerView(state,second.userId).scenes[0].tokens[0].inventory,undefined);
 assert.throws(()=>send(state,{type:'item.give',id:'aelin',item:{name:'Эликсир',quantity:1,kind:'consumable'}},first));
 state=send(state,{type:'token.update',id:'aelin',patch:{attributes:{Ловкость:3,Скрытность:6.5}}},first);
 const token=state.scenes[0].tokens[0];
 assert.equal(attributeModifier(token,'Акробатика'),3);
 assert.equal(rollDice(sheetFormula(state.system,attributeModifier(token,'Скрытность')),[],[],()=>4).total,10.5);
});

test('consumables spend one action and undo restores only the combat state and inventory',()=>{
 let state=send(createSeed(),claim,first);
 state=send(state,{type:'token.update',id:'aelin',patch:{hp:5}});
 const item=state.scenes[0].tokens[0].inventory![0];
 const click={type:'item.use',id:'aelin',itemId:item.id};
 state=send(state,{type:'combat.start'});
 assert.throws(()=>send(state,click,second));
 state=send(state,click,first);
 const recovery=state.scenes[0].tokens[0].lastRecovery!;
 assert.equal(recovery.roll?.formula,'2d4+2');
 assert.ok(recovery.healed>=4&&recovery.healed<=10);
 assert.equal(state.scenes[0].tokens[0].hp,5+recovery.healed);
 assert.equal(state.combat.actions?.aelin,true);
 assert.equal(playerView(state,first.userId).combatUndo,undefined);
 assert.throws(()=>send(state,click,first));
 assert.throws(()=>send(state,{type:'combat.undo'},first));
 state=send(state,{type:'journal.save',note:{id:'love',title:'Письмо',body:'Тайна',public:false,recipientId:first.userId},present:true});
 assert.ok(playerView(state,first.userId).journal.find(n=>n.id==='love')?.presentation);
 assert.ok(!JSON.stringify(playerView(state,second.userId)).includes('Тайна'));
 state=send(stateSchema.parse(state),{type:'combat.undo'});
 assert.equal(state.scenes[0].tokens[0].hp,5);
 assert.equal(state.scenes[0].tokens[0].inventory?.[0].quantity,1);
 assert.equal(state.combat.actions?.aelin,undefined);
 assert.ok(state.journal.find(n=>n.id==='love'));
 assert.throws(()=>send(state,{type:'combat.undo'}));
});

test('GM rests restore health, hit dice and known slots without reviving dead heroes',()=>{
 let state=createSeed();
 const mage=state.scenes[0].tokens[2];
 mage.hp=1;mage.maxSpellSlots={'1':4,'2':3};mage.spellSlots={'1':0,'2':2};
 const short={type:'hero.rest',kind:'short',id:'mira'},long={...short,kind:'long'};
 assert.throws(()=>send(state,long,first));
 assert.throws(()=>send(send(state,{type:'combat.start'}),short));
 state=send(state,short);
 assert.equal(state.scenes[0].tokens[2].spentHitDice,1);
 assert.ok(state.scenes[0].tokens[2].hp>1);
 assert.equal(state.scenes[0].tokens[2].spellSlots?.['1'],0);
 state=send(state,long);
 const rested=state.scenes[0].tokens[2];
 assert.equal(rested.spentHitDice,0);
 assert.deepEqual(rested.spellSlots,rested.maxSpellSlots);
 assert.equal(rested.hp,rested.maxHp);
 state=send(state,{type:'token.damage',id:'mira',amount:100});
 assert.throws(()=>send(state,long));
});

test('reserved monsters stay off the field until released, keeping the current turn',()=>{
 let state=createSeed();
 const prepare={type:'encounter.prepare',name:'Засада',ids:['sentinel']};
 assert.throws(()=>send(state,prepare,first));
 state=send(state,prepare);
 assert.ok(!JSON.stringify(playerView(state,first.userId)).includes('Страж храма'));
 state=send(state,{type:'combat.start'});
 assert.ok(!state.combat.order.includes('sentinel'));
 state=send(state,{type:'combat.next'});
 const actor=state.combat.order[state.combat.turn];
 state=send(state,{type:'encounter.release',name:'Засада'});
 assert.ok(state.combat.order.includes('sentinel'));
 assert.equal(state.combat.order[state.combat.turn],actor);
 assert.equal(state.scenes[0].tokens[3].hidden,false);
 assert.equal(send(state,{type:'combat.undo'}).scenes[0].tokens[3].hidden,true);
});

test('supplies are opt-in, road events remain private until arrival and camps rest only the traveller',()=>{
 let state=send(send(createSeed(),claim,first),{type:'region.example'});
 const travel={type:'region.travel',tokenId:'aelin',from:'0,0,0',id:'1,0,0'};
 assert.ok(!JSON.stringify(playerView(state,'a')).includes('свежие следы'));
 assert.throws(()=>send(state,{type:'region.supplies',amount:1},first));
 state=send(state,{type:'region.supplies',amount:2});
 state=send(state,travel,first);
 assert.equal(state.region!.supplies,1);
 assert.ok(JSON.stringify(playerView(state,'a')).includes('свежие следы'));
 assert.throws(()=>send(state,travel,first));
 state.scenes[0].tokens[0].hp=3;
 state.scenes[0].tokens[1].hp=4;
 const camp={type:'region.camp',tokenId:'aelin',from:'1,0,0'};
 assert.throws(()=>send(state,camp,first));
 state=send(state,camp);
 assert.equal(state.scenes[0].tokens[0].hp,state.scenes[0].tokens[0].maxHp);
 assert.equal(state.scenes[0].tokens[1].hp,4);
 assert.equal(state.region!.supplies,1);
 assert.equal(state.region!.rations![0].hours,14);
 assert.equal(state.region!.split!.journeys[0].hours,10);
 state=send(state,{type:'region.supplies',amount:0});
 state.region!.cells[0].hours=15;
 const back={...travel,id:'0,0,0',from:'1,0,0'};
 assert.throws(()=>send(state,back,first),/припасов/);
 state=send(state,{type:'region.supplies',amount:null});
 assert.equal(send(state,back,first).region!.supplies,undefined);
});

test('sight sweeps the wall endpoints once, including endpoints above the observer',()=>{
 const scene=createSeed().scenes[0],token=scene.tokens[0];
 scene.walls=[{id:'w',x1:token.x+20,y1:token.y-80,x2:token.x+20,y2:token.y+90,open:false}];
 const points=visionPolygon(scene,token);
 const angles=points.map(p=>(Math.atan2(p.y-token.y,p.x-token.x)+2*Math.PI)%(2*Math.PI));
 for(let i=1;i<angles.length;i++)assert.ok(angles[i]>=angles[i-1]-.000001);
 assert.ok(points.every(p=>p.x<=token.x+20.001||p.y<token.y-80||p.y>token.y+90));
});

test('visible notes keep their coordinates private and deleting a floor detaches its markers',()=>{
 let s=send(createSeed(),{type:'floor.save',floor:{id:'attic',name:'Чердак',elevation:3,offsetX:0,offsetY:0}});
 const marker={sceneId:s.activeScene,floorId:'attic',x:30,y:40};
 const note={id:'map-note',title:'Люк',body:'За шкафом',public:true,marker};
 s=send(s,{type:'journal.save',note});
 assert.equal(playerView(s,'a').journal.at(-1)?.marker,undefined);
 assert.deepEqual(s.journal.at(-1)?.marker,marker);
 assert.throws(()=>send(s,{type:'journal.save',note:{...note,marker:{...marker,x:20000}}}));
 s=send(s,{type:'floor.delete',id:'attic'});
 assert.equal(s.journal.at(-1)?.marker,undefined);
 assert.equal(s.journal.at(-1)?.title,'Люк');
});

test('per-player exploration persists by floor, without revealing unseen enemies or another path',()=>{
 let state=createSeed();
 const root=state.scenes[0];
 root.walls=[];
 Object.assign(root.tokens[0],{ownerId:'a',vision:2,x:150,y:150});
 Object.assign(root.tokens[1],{ownerId:'b',vision:2,x:1500,y:900});
 Object.assign(root.tokens[3],{x:180,y:150});
 state=send(state,{type:'scene.update',patch:{fog:true,visionMode:'owned',rememberFog:true}});
 state=send(state,{type:'move',id:'aelin',x:850,y:650});
 state=send(state,{type:'floor.save',floor:{id:'roof',name:'Крыша',elevation:3,offsetX:0,offsetY:0}});
 const a=playerView(stateSchema.parse(JSON.parse(JSON.stringify(state))),'a').scenes[0];
 const b=playerView(state,'b').scenes[0];
 const known=(map:typeof a,uid:string)=>exploredStrips(map,uid).some(strip=>strip.x<=150&&strip.x+strip.width>150&&strip.y<=150&&strip.y+strip.height>150);
 assert.ok(known(a,'a'));
 assert.ok(!known(b,'b'));
 assert.ok(!known(floorMap(a,'roof'),'a'));
 assert.equal(a.explored?.length,1);
 assert.ok(!a.tokens.some(t=>t.id==='sentinel'));
 assert.equal(send(state,{type:'scene.update',patch:{rememberFog:false}}).scenes[0].explored,undefined);
});
