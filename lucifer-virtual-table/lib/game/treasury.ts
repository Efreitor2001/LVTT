import {z} from 'zod';
import {equipment,slot} from './equipment';
import {GameError} from './errors';
import {inventoryItemSchema} from './validation';
import type {Token,WorldState,Member,Command,InventoryItem} from './types';
import {russianName} from './srd-ru';
import {potions} from './rest';

export const denominations:Record<string,number>={gp:100,pp:1000,ep:50,sp:10,cp:1};
export function money(sum:number){
 return [Math.floor(sum/100)?Math.floor(sum/100)+' зм':'',Math.floor(sum%100/10)?Math.floor(sum%100/10)+' см':'',sum%10?sum%10+' мм':''].filter(Boolean).join(' ')||'0 мм';
}
const bundles:Record<string,number>={arrow:20,'crossbow-bolt':20,'blowgun-needle':50,'sling-bullet':20};
export function carried(t:Token){
 return (t.inventory??[]).reduce((n,i)=>n+i.quantity*(i.weight??((equipment(i.equipmentId)?.weight??0)/(bundles[i.equipmentId??'']??1))),0);
}
export function consumeAmmo(t:Token){
 const weapon=t.inventory?.find(i=>i.equipped&&equipment(i.equipmentId)?.properties?.some(p=>p.index==='ammunition'))?.equipmentId;
 if(!weapon)return;
 const key=weapon.includes('crossbow')?'crossbow-bolt':weapon==='sling'?'sling-bullet':weapon==='blowgun'?'blowgun-needle':'arrow';
 const ammo=t.inventory?.find(i=>i.equipmentId===key);
 if(!ammo)throw new GameError('Нет боеприпасов для этого оружия');
 if(!--ammo.quantity)t.inventory=t.inventory!.filter(i=>i!==ammo);
}
function transfer(source:InventoryItem[],destination:InventoryItem[],item:InventoryItem,count:number){
 if(source===destination||item.quantity<count||item.equipped||item.magic?.bonded)throw new GameError('Снимите предмет и проверьте количество',409);
 const next={...item,id:crypto.randomUUID(),quantity:count};
 if(destination.length>=100)throw new GameError('Нет свободных мест');
 destination.push(next);
 item.quantity-=count;
 if(!item.quantity)source.splice(source.indexOf(item),1);
}
export function itemView(i:InventoryItem){
 if(i.magic&&!i.magic.identified)delete i.magic.secret;
}
export function applyEconomy(s:WorldState,m:Member,c:Command){
 const gm=m.role==='gm',treasury=s.treasury??={stores:[],coins:0,ammunition:false};
 const store=treasury.stores.find(v=>v.id===c.store);
 const qty=()=>z.number().int().min(1).max(9999).parse(c.quantity);
 const copper=()=>z.number().int().min(1).max(100000000).parse(c.amount);
 const scene=s.scenes.find(x=>x.id===s.activeScene)!;
 const t=scene.tokens.find(x=>x.id===c.id),recipient=scene.tokens.find(x=>x.id===c.target&&!x.reserve&&(gm||!x.hidden&&x.faction==='party'));
 if(s.combat.active&&!gm)throw new GameError('Распределение имущества доступно между боями');
 if(gm){
  if(c.kind==='ammo'){treasury.ammunition=z.boolean().parse(c.enabled);return;}
  if(c.kind==='create'){
   treasury.stores.push({id:crypto.randomUUID(),name:z.string().trim().min(1).max(100).parse(c.name),merchant:c.merchant===true,open:false,coins:0,items:[]});return;
  }
  if(c.kind==='open'&&store){store.open=!store.open;return;}
  if(c.kind==='balance'){
   const amount=z.number().int().min(0).max(1000000000).parse(c.amount);
   if(c.to==='party')treasury.coins=amount;
   else if(c.to==='store'&&store)store.coins=amount;
   else if(c.to==='hero'&&t)t.purse=amount;
   else throw new GameError('Выберите кошелёк');
   return;
  }
  if(c.kind==='divide'){
   const party=scene.tokens.filter(x=>x.faction==='party'&&!x.hidden&&!x.reserve);
   if(!party.length||treasury.coins<party.length)throw new GameError('Для раздела нужно хотя бы по одной монете на героя');
   const share=Math.floor(treasury.coins/party.length);
   for(const p of party)p.purse=(p.purse??0)+share;
   treasury.coins-=party.length*share;return;
  }
  if(c.kind==='stock'&&store){
   const item=inventoryItemSchema.omit({id:true,equipped:true}).parse(c.item);
   const gear=equipment(item.equipmentId);
   if(gear){
    item.name=russianName('equipment',gear.name);
    item.kind=slot(gear)==='item'?'item':'gear';
    if(gear.cost)item.price??=Math.max(1,Math.round(gear.cost.quantity*(denominations[gear.cost.unit]??1)/(bundles[gear.index]??1)));
   }
   if(item.potion){item.name=potions[item.potion].name;item.kind='consumable';}
   if(item.magic&&(item.quantity!==1||item.magic.bonded||item.magic.charges>item.magic.max))throw new GameError('Добавляйте магические предметы по одному');
   store.items.push({...item,id:crypto.randomUUID()});return;
  }
 }
 if(!t||t.reserve||!gm&&(t.ownerId!==m.userId||t.hidden||s.paused))throw new GameError('Нет доступа к кошельку',403);
 const bag=t.inventory??=[];
 const purse=t.purse??0;
 if(c.kind==='deposit'||c.kind==='pay'){
  const n=copper();
  if(n>purse)throw new GameError('Недостаточно монет');
  if(c.kind==='deposit')treasury.coins+=n;
  else if(recipient&&recipient!==t)recipient.purse=(recipient.purse??0)+n;
  else throw new GameError('Выберите другого героя');
  t.purse=purse-n;return;
 }
 if(c.kind==='withdraw'&&gm){
  const n=copper();if(n>treasury.coins)throw new GameError('Недостаточно в казне');
  treasury.coins-=n;t.purse=purse+n;return;
 }
 const item=bag.find(x=>x.id===c.itemId);
 if(item&&c.kind==='give'&&recipient){
  transfer(bag,recipient.inventory??=[],item,qty());return;
 }
 if(item?.magic){
  const magic=item.magic;
  if(gm&&c.kind==='identify'){magic.identified=true;return;}
  if(c.kind==='bond'&&magic.identified&&magic.requiresBond){
   if(!magic.bonded&&!gm&&!t.shortRest)throw new GameError('Сначала завершите короткий отдых');
   if(!magic.bonded&&bag.filter(x=>x.magic?.bonded).length>=3)throw new GameError('Уже настроены три предмета');
   magic.bonded=!magic.bonded;delete t.shortRest;return;
  }
  if(c.kind==='spend'&&magic.identified&&(!magic.requiresBond||magic.bonded)&&magic.charges>0){
   magic.charges--;return;
  }
 }
 if(!store||!store.open&&!gm)throw new GameError('Хранилище недоступно',403);
 const count=qty();
 if(c.kind==='take'){
  const loot=store.items.find(i=>i.id===c.itemId);
  if(!loot||count>loot.quantity)throw new GameError('Предмет уже забрали',409);
  const price=store.merchant?(loot.price??0)*count:0;
  if(purse<price)throw new GameError('Недостаточно монет');
  transfer(store.items,bag,loot,count);t.purse=purse-price;store.coins+=price;return;
 }
 if(c.kind==='put'&&item){
  const price=store.merchant?Math.floor((item.price??0)/2)*count:0;
  if(store.merchant&&!price)throw new GameError('Продавец не покупает этот предмет');
  if(price>store.coins)throw new GameError('У торговца не хватает монет');
  transfer(bag,store.items,item,count);store.coins-=price;t.purse=purse+price;return;
 }
 if(c.kind==='collect'&&!store.merchant&&store.coins>0){
  treasury.coins+=store.coins;store.coins=0;return;
 }
 throw new GameError('Операция недоступна',403);
}
