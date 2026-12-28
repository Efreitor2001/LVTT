import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createSeed} from '../lib/game/seed';
import {localizeSavedLabels,russianName} from '../lib/game/srd-ru';
import {facts,summary,actionText} from '../lib/server/catalog-ru';
import {armorClass,weaponStats,abilityFormula} from '../lib/game/equipment';
import {macrosForToken} from '../lib/game/macros';
import {applyCommand} from '../lib/game/commands';
import type {Command,Member} from '../lib/game/types';

type Row=Record<string,unknown>&{name:string};
const rows=(kind:string):Row[]=>JSON.parse(readFileSync('data/srd2014/'+kind+'.json','utf8'));
const kinds=['monsters','spells','classes','subclasses','equipment','features','conditions','races','subraces','traits'];
test('all SRD names, level features, monster abilities and displayed facts are in Russian',()=>{
 let total=0;
 const moves=new Set<string>();
 function check(kind:string,value:string){
  const name=russianName(kind,value);
  assert.match(name,/[а-яё]/i,kind+' '+value);
  assert.doesNotMatch(name,/[a-z]/i,kind+' '+value);
 }
 for(const kind of kinds)for(const row of rows(kind)){
  total++;
  check(kind,row.name);
  const visible=[summary(kind,row),...facts(kind,row).flatMap(f=>[f.key,f.value])].join(' ');
  assert.doesNotMatch(visible,/undefined|NaN|[a-z]{2,}/i,kind+' '+row.name+' '+visible);
  if(kind==='monsters')for(const group of ['special_abilities','actions','reactions','legendary_actions']){
   for(const move of (row[group]??[]) as Row[]){
    check('moves',move.name);
    moves.add(move.name);
    assert.doesNotMatch(actionText(move),/undefined|NaN|[a-z]{2,}/i);
   }
  }
 }
 for(const level of rows('levels'))for(const feature of level.features as Row[])check('features',feature.name);
 assert.equal(total,1387);
 assert.equal(moves.size,340);
});

test('old SRD names upgrade without translating custom names or notes',()=>{
 const state=createSeed(),[first,second]=state.scenes[0].tokens;
 Object.assign(first,{monsterId:'aboleth',name:'Aboleth',notes:'SRD 5.1: Aboleth'});
 Object.assign(second,{monsterId:'aboleth',name:'Guardian',notes:'Aboleth'});
 localizeSavedLabels(state,new Map([['aboleth','Aboleth']]));
 assert.deepEqual([first.name,first.notes,second.name,second.notes],['Аболет','SRD 5.1 · Аболет','Guardian','Aboleth']);
});

const gm:Member={role:'gm',name:'Ведущий',userId:'gm'};
const player:Member={role:'player',name:'Игрок',userId:'p'};
test('armor, shield, two-handed weapons and stealth affect the sheet and the GM check',()=>{
 let state=applyCommand(createSeed(),{type:'hero.claim',id:'aelin',sceneId:'ruins'},player);
 const hero=()=>state.scenes[0].tokens[0];
 hero().attributes['Ловкость']=2;
 hero().classId='fighter';
 function give(equipmentId:string){
  state=applyCommand(state,{type:'item.give',id:'aelin',item:{equipmentId,quantity:1,name:'Placeholder',kind:'gear'}},gm);
  const item=hero().inventory!.at(-1)!;
  assert.match(item.name,/[а-яё]/i);
  state=applyCommand(state,{type:'item.equip',id:'aelin',itemId:item.id,equipped:true},player);
 }
 give('plate-armor');give('shield');
 assert.equal(armorClass(hero()),20);
 assert.equal(abilityFormula(hero(),'Скрытность','1d20+2'),'2d20kl1+2');
 assert.equal(abilityFormula(hero(),'Скрытность','2d20kh1'),'1d20');
 state=applyCommand(state,{type:'check.request',check:{attribute:'Скрытность',formula:'1d20',targets:[{sceneId:'ruins',tokenId:'aelin'}]}},gm);
 assert.equal(state.checks![0].participants[0].formula,'2d20kl1');
 give('longbow');
 assert.equal(armorClass(hero()),18);
 assert.equal(weaponStats(hero())?.damage[0].dice,'1d8+2');
 const macros=macrosForToken(state,hero());
 assert.equal(macros.find(m=>m.id==='attack')?.formula,'1d20+4');
 assert.equal(macros.find(m=>m.id==='damage')?.formula,'1d8+2');
});

test('warlocks recover slots on a short rest, long rests require 24 hours between benefits',()=>{
 let state=createSeed();
 const hero=()=>state.scenes[0].tokens[0];
 Object.assign(hero(),{classId:'warlock',maxSpellSlots:{'2':2},spellSlots:{'2':0}});
 const send=(command:Command)=>{state=applyCommand(state,command,gm);};
 const rest={type:'hero.rest',id:'aelin',kind:'long'};
 send({...rest,kind:'short',spend:false});
 assert.deepEqual(hero().spellSlots,{'2':2});
 assert.equal(hero().spentHitDice??0,0);
 send(rest);
 assert.throws(()=>send(rest),/24 часа/);
 send({type:'hero.time',id:'aelin',hours:16});
 send(rest);
 assert.equal(hero().hoursSinceLongRest,0);
});
