import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const base=new URL(process.env.VTT_TEST_URL??'http://127.0.0.1:5173');
if(!['127.0.0.1','localhost'].includes(base.hostname))throw new Error('Use a local test server.');
const scene={unit:'м',gridSize:60,distance:1.5};
const records=kind=>JSON.parse(readFileSync(new URL('../data/srd2014/'+kind+'.json',import.meta.url),'utf8'));
const monsters=records('monsters'),spells=records('spells'),subclasses=records('subclasses');
const options=await (await fetch(new URL('/api/catalog?kind=creation',base))).json();
const issues=[];
const ru=(name,label)=>{
 if(!/[а-яё]/i.test(name)||/[a-z]/i.test(name))issues.push(label+' '+name);
};
async function post(data){
 const res=await fetch(new URL('/api/catalog',base),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...data,scene})});
 const value=await res.json();
 if(!res.ok)throw new Error((data.command?.monsterId??data.actor?.name??data.command?.classId)+' '+JSON.stringify(value).slice(0,300));
 return value;
}
let casters=0,actionsCount=0;
for(const row of monsters){
 const {token}=await post({kind:'monster-token',command:{monsterId:row.index}});
 ru(token.name,row.index);
 const {actions}=await post({kind:'actions',actor:token});
 for(const action of actions){
  ru(action.name,row.index);
  if(action.description.match(/undefined|NaN/))issues.push(row.index+' '+action.name);
 }
 const spellsOfMonster=row.special_abilities?.find(a=>a.spellcasting)?.spellcasting.spells??[];
 if(spellsOfMonster.length)casters++;
 assert.equal(actions.filter(a=>a.id.startsWith('spell:')).length,spellsOfMonster.length,row.index);
 assert.equal(actions.filter(a=>a.id.startsWith('monster:')).length,row.actions?.length??0,row.index);
 actionsCount+=row.actions?.length??0;
}
const scores={str:12,dex:14,con:13,int:15,wis:10,cha:8};
let caster;
for(const row of subclasses){
 const command={species:'human',classId:row.class.index,subclassId:row.index,level:20,scores};
 const {token}=await post({kind:'character-token',command});
 for(const feature of token.traits)ru(feature,row.index);
 await post({kind:'actions',actor:token});
 if(command.classId==='wizard')caster=token;
}
for(const section of ['classes','races','subclasses','subraces','spells'])for(const row of options[section])ru(row.name,section);
const spellIds=[...spells.map(s=>s.index),'cloud-of-daggers'].sort();
assert.deepEqual(options.spells.map(s=>s.id).sort(),spellIds);
const {actions}=await post({kind:'actions',actor:{...caster,abilities:spellIds}});
const magic=actions.filter(a=>a.id.startsWith('spell:'));
assert.deepEqual(magic.map(a=>a.id.slice(6)).sort(),spellIds);
for(const action of magic){
 ru(action.name,action.id);
 if(/undefined|NaN|[a-z]{2,}/i.test(action.description))issues.push(action.id+' '+action.description);
}
assert.deepEqual(issues,[]);
console.log('Catalog API passed', {monsters:monsters.length,monsterActions:actionsCount,casters,spells:magic.length,subclasses:subclasses.length});
