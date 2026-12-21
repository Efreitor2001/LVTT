import {test} from 'node:test';
import assert from 'node:assert/strict';
import {applyCommand,playerView} from '../lib/game/commands';
import {createSeed} from '../lib/game/seed';
import {carried,consumeAmmo} from '../lib/game/treasury';
import type {Member,WorldState} from '../lib/game/types';

const gm:Member={role:'gm',name:'Мастер',userId:'0'},player:Member={role:'player',name:'Игрок',userId:'1'};
function room(){
 const s=createSeed();
 s.scenes[0].tokens[0].ownerId=player.userId;
 return applyCommand(s,{type:'economy',kind:'create',name:'Караван',merchant:true},gm);
}
function send(s:WorldState,kind:string,data:Record<string,unknown>={},member=gm){
 return applyCommand(s,{type:'economy',kind,store:s.treasury!.stores[0].id,id:'aelin',quantity:1,...data},member);
}
test('hidden containers and unidentified properties are never sent, charges and transfer follow the item',()=>{
 let s=room();
 s=send(s,'stock',{item:{name:'Кольцо',kind:'item',weight:1,quantity:1,magic:{secret:'Летает',identified:false,bonded:false,requiresBond:true,max:2,charges:2,refresh:'long'}}});
 const itemId=s.treasury!.stores[0].items[0].id;
 assert.doesNotMatch(JSON.stringify(playerView(s,'1')),/Летает|Караван/);
 assert.throws(()=>send(s,'take',{itemId},player),/недоступно/);
 s=send(s,'open');
 assert.doesNotMatch(JSON.stringify(playerView(s,'1')),/Летает/);
 s=send(s,'take',{itemId},player);
 assert.throws(()=>send(s,'take',{itemId},player),/забрали/);
 const item={itemId:s.scenes[0].tokens[0].inventory!.at(-1)!.id};
 assert.doesNotMatch(JSON.stringify(playerView(s,'1')),/Летает/);
 assert.throws(()=>send(s,'identify',item,player));
 s=send(s,'identify',item);
 assert.match(JSON.stringify(playerView(s,'1')),/Летает/);
 assert.doesNotMatch(JSON.stringify(playerView(s,'2')),/Летает/);
 s=applyCommand(s,{type:'hero.rest',kind:'short',id:'aelin',spend:false},gm);
 s=send(s,'bond',item,player);
 assert.throws(()=>send(s,'give',{...item,target:'thor'},player));
 s=send(s,'spend',item,player);
 assert.equal(s.scenes[0].tokens[0].inventory!.at(-1)!.magic!.charges,1);
 s=applyCommand(s,{type:'hero.rest',kind:'long',id:'aelin'},gm);
 assert.equal(s.scenes[0].tokens[0].inventory!.at(-1)!.magic!.charges,2);
});
test('split keeps the remainder, trade and payment conserve money',()=>{
 let s=send(room(),'balance',{to:'party',amount:301});
 s=send(s,'divide');
 assert.equal(s.treasury!.coins,1);
 s=send(s,'stock',{item:{name:'Лекарство',price:60,kind:'consumable',potion:'healing',quantity:1}});
 s=send(s,'open');
 const itemId=s.treasury!.stores[0].items[0].id;
 assert.throws(()=>send(s,'balance',{to:'hero',amount:1000},player));
 s=send(s,'take',{itemId},player);
 assert.equal(s.scenes[0].tokens[0].purse,40);
 assert.equal(s.treasury!.stores[0].coins,60);
 s=send(s,'put',{itemId:s.scenes[0].tokens[0].inventory!.at(-1)!.id},player);
 assert.equal(s.scenes[0].tokens[0].purse,70);
 s=send(s,'pay',{target:'thor',amount:30},player);
 assert.equal(s.scenes[0].tokens[1].purse,130);
 assert.equal(playerView(s,'1').scenes[0].tokens[1].purse,undefined);
 assert.throws(()=>send(s,'pay',{target:'thor',amount:50},player));
});
test('ammo is consumed per shot, weight accounts for packs of twenty',()=>{
 const hero=room().scenes[0].tokens[0];
 hero.inventory=[{id:crypto.randomUUID(),equipmentId:'longbow',name:'Лук',quantity:1,kind:'gear',equipped:true},
  {id:crypto.randomUUID(),equipmentId:'arrow',name:'Стрелы',quantity:20,kind:'item'}];
 assert.equal(carried(hero),3);
 for(let i=0;i<20;i++)consumeAmmo(hero);
 assert.equal(carried(hero),2);
 assert.throws(()=>consumeAmmo(hero),/боеприпасов/);
});
