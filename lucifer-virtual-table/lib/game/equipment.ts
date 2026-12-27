import records from '../../data/srd2014/equipment.json';
import {russianName} from './srd-ru';
import type {InventoryItem,Token} from './types';
import {poisoned} from './vitality';
import {hasTimedEffect} from './timed-effects';

type Gear={
 index:string;name:string;weight?:number;cost?:{quantity:number;unit:string};equipment_category:{index:string};weapon_category?:string;
 armor_class?:{base:number;dex_bonus:boolean;max_bonus?:number};stealth_disadvantage?:boolean;
 properties?:{index:string}[];weapon_range?:string;range?:{normal:number;long?:number};
 damage?:{damage_dice:string;damage_type:{index:string}};
};
const all=records as Gear[];
export const equipmentList=all.map(r=>({id:r.index,name:russianName('equipment',r.name)})).sort((a,b)=>a.name.localeCompare(b.name,'ru'));
const items=new Map(all.map(row=>[row.index,row]));
export function equipment(id?:string){return id?items.get(id):undefined;}
export function slot(item:Gear){
 return item.index==='shield'?'shield':item.armor_class?'armor':item.weapon_range?'weapon':'item';
}
function worn(token:Token,kind:string){
 for(const entry of token.inventory??[]){
  const gear=entry.equipped&&equipment(entry.equipmentId);
  if(gear&&slot(gear)===kind)return gear;
 }
}
function property(gear:Gear|undefined,key:string){return !!gear?.properties?.some(p=>p.index===key);}

function light(gear?:Gear){return gear?.weapon_range==='Melee'&&property(gear,'light');}
export function offhandStats(token:Token){
 const pair=token.inventory?.filter(i=>i.equipped&&light(equipment(i.equipmentId)))??[];
 if(pair.length!==2||worn(token,'shield'))return;
 const weapon=weaponStats({...token,inventory:[pair[1]]});
 if(!weapon)return;
 return {...weapon,damage:weapon.damage.map(part=>({...part,dice:part.dice.replace(/\+\d+$/,'')}))};
}

export function equip(token:Token,entry:InventoryItem){
 const gear=equipment(entry.equipmentId);
 if(!gear||slot(gear)==='item')return;
 const kind=slot(gear);
 let paired=false;
 for(const other of token.inventory??[]){
  if(!other.equipped||other===entry)continue;
  const previous=equipment(other.equipmentId);
  if(!previous)continue;
  if(!paired&&light(previous)&&light(gear)&&!worn(token,'shield')){paired=true;continue;}
  if(kind==='shield'&&light(previous)){if(paired)other.equipped=false;paired=true;}
  if(slot(previous)===kind||kind==='shield'&&property(previous,'two-handed')||slot(previous)==='shield'&&property(gear,'two-handed'))
   other.equipped=false;
 }
}

export function armorClass(token:Token,timed=true){
 const armor=worn(token,'armor')?.armor_class;
 const shield=worn(token,'shield')?.armor_class?.base??0;
 const dex=token.attributes['Ловкость']??0;
 let base=token.armor;
 if(armor)base=armor.base+(armor.dex_bonus?Math.min(dex,armor.max_bonus??Infinity):0);
 else if(shield&&token.classId==='monk')base=10+dex;
 const protection=base+shield+(timed&&hasTimedEffect(token,'shield-of-faith')?2:0);
 return timed&&hasTimedEffect(token,'barkskin')?Math.max(protection,16):protection;
}

export function wearsMetalArmor(token:Token){
 const armor=worn(token,'armor');
 return !!armor&&['chain-shirt','scale-mail','breastplate','half-plate','ring-mail','chain-mail','splint','plate'].includes(armor.index);
}
export function abilityFormula(token:Token,attribute:string,formula:string,fear=false){
 const stealth=attribute.trim().toLowerCase()==='скрытность';
 const disadvantage=poisoned(token)||!!token.exhaustion||fear||stealth&&worn(token,'armor')?.stealth_disadvantage;
 if(token.rage&&['Сила','Атлетика'].includes(attribute)){
  if(disadvantage)return formula;
  if(/^2d20kl1/i.test(formula))return formula.replace(/^2d20kl1/i,'1d20');
  return formula.replace(/^(?:1)?d20(?=$|[+-])/i,'2d20kh1');
 }
 if(!disadvantage)return formula;
 if(/^2d20kh1(?=$|[+-])/i.test(formula))return formula.replace(/^2d20kh1/i,'1d20');
 return formula.replace(/^(?:1)?d20(?=$|[+-])/i,'2d20kl1');
}

const simple=['barbarian','bard','cleric','fighter','monk','paladin','ranger','rogue','warlock'];
const martial=['barbarian','fighter','paladin','ranger'];
const arcane=['dagger','dart','sling','quarterstaff','crossbow-light'];
const agile=['longsword','rapier','shortsword','crossbow-hand'];
const trained:Record<string,string[]>={
 wizard:arcane,sorcerer:arcane,rogue:agile,bard:agile,monk:['shortsword'],
 druid:['club','dagger','dart','javelin','mace','quarterstaff','scimitar','sickle','sling','spear'],
};
export function weaponStats(token:Token){
 const item=worn(token,'weapon');
 if(!item?.range||!item.damage&&item.index!=='net')return;
 const hero=token.classId??'';
 const proficient=(item.weapon_category==='Simple'?simple:martial).includes(hero)||trained[hero]?.includes(item.index)
  ||token.subraceId==='high-elf'&&['longsword','shortsword','shortbow','longbow'].includes(item.index)
  ||token.species==='dwarf'&&['battleaxe','handaxe','light-hammer','warhammer'].includes(item.index);
 const str=token.attributes['Сила']??0,dex=token.attributes['Ловкость']??0,melee=item.weapon_range==='Melee';
 const modifier=property(item,'finesse')?Math.max(str,dex):melee?str:dex;
 const normal=property(item,'reach')?10:item.range.normal;
 return {strength:melee&&modifier===str,finesse:property(item,'finesse'),name:russianName('equipment',item.name),melee,normal,long:item.range.long??normal,heavy:property(item,'heavy'),loading:property(item,'loading')||item.index==='net',special:item.index==='net',
  attackBonus:modifier+(proficient?2+Math.floor(((token.level??1)-1)/4):0),
  damage:item.damage?[{dice:item.damage.damage_dice+(modifier>=0?'+':'')+modifier,type:item.damage.damage_type.index}]:[{dice:'0',type:'physical'}]};
}
