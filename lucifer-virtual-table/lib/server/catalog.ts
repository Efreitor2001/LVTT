import {offhandStats,equipment,slot} from '../game/equipment';
import {checkScores,thresholds,updateSkills,startingAttack} from '../game/progression';
import {originSchema} from '../game/validation';
import 'server-only';
import {abilityLabels,russianName,skillsById,localizeSavedLabels,damageLabel} from '../game/srd-ru';
import {weaponStats} from '../game/equipment';
import {summary,facts,actionText} from './catalog-ru';
import monstersJson from '../../data/srd2014/monsters.json';
import {invoked,rank} from '../game/class-levels';
import spellsJson from '../../data/srd2014/spells.json';
import racesJson from '../../data/srd2014/races.json';
import subracesJson from '../../data/srd2014/subraces.json';
import classesJson from '../../data/srd2014/classes.json';
import subclassesJson from '../../data/srd2014/subclasses.json';
import traitsJson from '../../data/srd2014/traits.json';
import featuresJson from '../../data/srd2014/features.json';
import conditionsJson from '../../data/srd2014/conditions.json';
import equipmentJson from '../../data/srd2014/equipment.json';
import levelsJson from '../../data/srd2014/levels.json';
import type {AreaShape,BattleAction} from '../game/combat-types';
import {spellEffects} from '../game/timed-effects';
import {pulseRule} from '../game/spell-zones';
import type {Command,Scene,Token,WorldState} from '../game/types';
import {GameError} from '../game/errors';
import {feetToScene as feet} from '../game/area';
export {feetToScene as feet} from '../game/area';
type Row={index:string;name:string;desc?:string|string[];[key:string]:unknown};
type Damage={damage_type?:{index:string};damage_dice?:string;damage_at_slot_level?:Record<string,string>;damage_at_character_level?:Record<string,string>};
type Spell=Row & {level:number;range:string;casting_time:string;damage?:Damage[];heal_at_slot_level?:Record<string,string>;attack_type?:string;concentration?:boolean;duration:string;dc?:{dc_type:{index:string};dc_success:string};area_of_effect?:{type:string;size:number};school:{index:string}};
type Usage={type:string;times?:number;min_value?:number};
type MonsterMagic={level?:number;ability:{index:string};dc?:number;modifier?:number;slots?:Record<string,number>;
 spells:{name:string;url:string;usage?:Usage;notes?:string}[]};
function usageRules(usage?:Usage):Pick<BattleAction,'uses'|'recharge'>{
 if(usage?.type==='per day')return {uses:usage.times};
 if(usage?.type==='recharge on roll')return {uses:1,recharge:usage.min_value};
 if(usage?.type==='recharge after rest')return {uses:1,recharge:'rest'};
 return {};
}
type MonsterAction={name:string;desc:string;attack_bonus?:number;damage?:Damage[];dc?:{dc_type:{index:string};dc_value:number;success_type:string};usage?:Usage;
 multiattack_type?:string;actions?:{action_name?:string;count?:number|string;type?:string}[]};
type Monster=Row & {armor_class:{value:number}[];hit_points:number;speed:Record<string,string>;challenge_rating:number;actions:MonsterAction[];legendary_actions?:MonsterAction[];senses?:Record<string,string>;proficiencies?:{value:number;proficiency:{index:string}}[];damage_resistances:string[];damage_immunities:string[];damage_vulnerabilities:string[]};
const daggers:Spell={
 index:'cloud-of-daggers',name:'Cloud of Daggers',level:2,range:'60 feet',casting_time:'1 action',
 school:{index:'conjuration'},components:['V','S','M'],classes:[
  {index:'bard',name:'Bard'},{index:'sorcerer',name:'Sorcerer'},{index:'warlock',name:'Warlock'},{index:'wizard',name:'Wizard'},
 ],
 concentration:true,duration:'Up to 1 minute',area_of_effect:{type:'cube',size:5},
 damage:[{damage_type:{index:'slashing'},damage_at_slot_level:{'2':'4d4'}}],
 desc:'The spell creates a stationary hazard. Creatures take slashing damage on their first entry each turn or when they start a turn in it. Each slot level above 2 adds two dice.',
 source:'Player’s Handbook · 2014',
};
const datasets:Record<string,Row[]>={monsters:monstersJson as unknown as Row[],spells:[...spellsJson as unknown as Row[],daggers],races:racesJson as unknown as Row[],subraces:subracesJson as unknown as Row[],classes:classesJson as unknown as Row[],subclasses:subclassesJson as unknown as Row[],traits:traitsJson as unknown as Row[],features:featuresJson as unknown as Row[],conditions:conditionsJson as unknown as Row[],equipment:equipmentJson as unknown as Row[]};
const monsterMagic=new Map(datasets.monsters.flatMap(m=>{
 const magic=(m.special_abilities as {spellcasting?:MonsterMagic}[]|undefined)?.find(a=>a.spellcasting)?.spellcasting;
 return magic?[[m.index,magic] as const]:[];
}));
const spellId=(spell:{url:string})=>spell.url.split('/').at(-1)!;
const monsterNames=new Map(datasets.monsters.map(m=>[m.index,m.name]));
const legendaryMonsters=new Set((datasets.monsters as Monster[]).filter(m=>m.legendary_actions?.length).map(m=>m.index));
const monsterResistances=new Map(datasets.monsters.map(m=>{
 const abilities=(m.special_abilities??[]) as {name:string;usage?:Usage}[];
 const legendary=abilities.find(a=>a.name==='Legendary Resistance')?.usage?.times;
 return [m.index,{legendaryResistance:legendary,magicResistance:abilities.some(a=>a.name==='Magic Resistance')||undefined}] as const;
}));
export function translateDefaults(state:WorldState){
 localizeSavedLabels(state,monsterNames);
 for(const scene of state.scenes)for(const token of scene.tokens)if(token.monsterId){
  if(legendaryMonsters.has(token.monsterId))token.legendaryMax??=3;
  const standard=monsterResistances.get(token.monsterId);
  if(standard?.legendaryResistance!==undefined)token.legendaryResistance??=standard.legendaryResistance;
  if(standard?.magicResistance)token.magicResistance??=true;
 }
}
function searchKey(value:string){return value.toLowerCase().replaceAll('ё','е').replace(/[-–—]/g,' ');}
export const catalogCounts=Object.fromEntries(Object.entries(datasets).map(([key,rows])=>[key,rows.length]));
function text(value:unknown):string[]{return Array.isArray(value)?value.map(String):typeof value==='string'?[value]:[];}
export function catalogPage(kind:string,query='',offset=0,limit=50){
 if(!Object.hasOwn(datasets,kind))throw new GameError('Каталог не найден',404);
 const q=searchKey(query.trim());
 const filtered=datasets[kind].map(row=>({
  id:row.index,name:russianName(kind,row.name),originalName:row.name,summary:summary(kind,row),
 })).filter(r=>searchKey(r.name+' '+r.originalName+' '+r.summary).includes(q))
  .sort((a,b)=>Number(searchKey(b.name)===q)-Number(searchKey(a.name)===q)||a.name.localeCompare(b.name,'ru'));
 return {count:filtered.length,counts:catalogCounts,items:filtered.slice(offset,offset+limit)};
}
export function catalogEntry(kind:string,id:string){
 const row=Object.hasOwn(datasets,kind)&&datasets[kind].find(r=>r.index===id);
 if(!row)throw new GameError('Запись не найдена',404);
 const original=[...text(row.desc),...text(row.age),...text(row.size_description),...text(row.language_desc),...text(row.higher_level)];
 const sections=[['special_abilities','Особенности'],['actions','Действия'],['reactions','Реакции'],['legendary_actions','Легендарные действия'],['traits','Расовые черты'],['racial_traits','Черты подрасы']]
  .flatMap(([key,title])=>{
   const rows=row[key] as Row[]|undefined;
   return rows?.length?[{title,entries:rows.map(item=>({
    name:russianName(key.endsWith('traits')?'traits':'moves',item.name),
    summary:actionText(item),original:text(item.desc),
   }))}]:[];
  });
 return {id:row.index,name:russianName(kind,row.name),originalName:row.name,original,sections,
  facts:facts(kind,row),source:typeof row.source==='string'?row.source:'SRD 5.1 · 2014 · CC BY 4.0'};
}
function formula(table:Record<string,string>|undefined,level:number){if(!table)return undefined;const key=Object.keys(table).map(Number).filter(n=>n<=level).sort((a,b)=>b-a)[0];return key===undefined?undefined:table[String(key)];}
const areaShapes: AreaShape[] = ['sphere','cylinder','cone','line','cube'];
function spellArea(spell:Spell,scene:Scene,level:number,description:string):Pick<BattleAction,'shape'|'radius'|'radiusPerSlot'|'width'|'centered'|'spreadsAroundCorners'>{
 const metadata=spell.area_of_effect;
 if(!metadata||spell.attack_type||['disintegrate','arcane-eye','telekinesis','guardian-of-faith','fire-shield'].includes(spell.index))return {};
 const shape=areaShapes.find(value=>value===metadata.type);
 if(!shape)return {};
 const radiusMatch=description.match(/(\d+)[- ]foot[- ]radius/i);
 const widthMatch=description.match(/(\d+)(?:-foot-wide| feet wide| foot wide)/i);
 const size=spell.index==='fog-cloud'?20*level:(shape==='sphere'||shape==='cylinder')&&radiusMatch?Number(radiusMatch[1]):metadata.size;
 const centered=['grease','web','prismatic-wall','cloud-of-daggers'].includes(spell.index);
 return {shape,radius:feet(scene,size),radiusPerSlot:spell.index==='fog-cloud'?feet(scene,20):undefined,width:widthMatch?feet(scene,Number(widthMatch[1])):undefined,centered,spreadsAroundCorners:/spread(?:s)? around corners/i.test(description)};
}
export function spellAction(id:string,actor:Token,scene:Scene,slot?:number):BattleAction{
 const s=(datasets.spells as Spell[]).find(s=>s.index===id);if(!s)throw new GameError('Заклинание не найдено',404);
 const level=slot??s.level;if(!Number.isInteger(level)||level<s.level||level>9||s.level===0&&level!==0)throw new GameError('Неверный уровень ячейки');
 const magic=monsterMagic.get(actor.monsterId??'');
 const known=magic?.spells.find(spell=>spellId(spell)===id);
 const innate=!!known?.usage;
 if(innate&&level!==s.level)throw new GameError('Врождённое заклинание применяется на базовом уровне');
 const casterLevel=magic?.level??actor.level??1;
 const spellClass=Object.entries(actor.classSpells??{}).find(([,spells])=>spells.includes(id))?.[0]??(rank(actor,'wizard')&&actor.spellbook?.includes(id)?'wizard':actor.classId);
 const modifier=magic?(actor.attributes[abilityLabels[magic.ability.index]]??0):spellClass==='wizard'?actor.attributes['Интеллект']??0:['cleric','druid','ranger','monk'].includes(spellClass??'')?actor.attributes['Мудрость']??0:['bard','sorcerer','paladin','warlock'].includes(spellClass??'')?actor.attributes['Харизма']??0:Math.max(actor.attributes['Интеллект']??0,actor.attributes['Мудрость']??0,actor.attributes['Харизма']??0);
 const resolveModifier=(dice?:string)=>dice?.replaceAll('MOD',String(modifier)).replace(/\+\s*-/g,'-');
 const damage=(s.damage??[]).flatMap(d=>{
  const dice=resolveModifier(formula(d.damage_at_slot_level,level)??formula(d.damage_at_character_level,casterLevel));
  return dice?[{dice,type:d.damage_type?.index??'effect'}]:[];
 });
 const heal=resolveModifier(formula(s.heal_at_slot_level,level));
 if(heal)damage.push({dice:heal+(actor.subclassId==='life'&&id!=='false-life'&&level>0?'+'+(level+2):''),type:'healing'});
 const conditions:Record<string,string>={'hold-person':'Парализован','hold-monster':'Парализован','blindness-deafness':'Ослеплён'};
 const beams=id==='eldritch-blast'?casterLevel>=17?4:casterLevel>=11?3:casterLevel>=5?2:1:id==='scorching-ray'?level+1:1;
 const kind=heal?'heal':s.attack_type||id==='scorching-ray'?'attack':s.dc?'save':'utility';
 const effect=heal?'healing':s.school.index==='abjuration'?'shield':damage[0]?.type??(s.concentration?'arcane':'utility');
 const description=text(s.desc).join('\n\n'),rangeFeet=/sight|unlimited/i.test(s.range)?100_000:/mile/i.test(s.range)?Number.parseFloat(s.range)*5280:Number.parseFloat(s.range)||(/touch/i.test(s.range)?5:0);
 const manual=['mass-cure-wounds','mass-heal','mass-healing-word','aid','prayer-of-healing','regenerate','fire-storm','meteor-swarm','disintegrate','dimension-door','prismatic-spray','harm','chain-lightning','vampiric-touch','acid-arrow','flame-blade','spiritual-weapon','arcane-sword','arcane-hand','wall-of-fire','wall-of-ice','wall-of-thorns','moonbeam','spirit-guardians'].includes(id)||damage.some(part=>/\bOR\b/i.test(part.dice));
 const duration=/([0-9]+) (round|minute|hour|day)/i.exec(s.duration);
 const durationRounds=duration?Number(duration[1])*({round:1,minute:10,hour:600,day:14400}[duration[2].toLowerCase()]??1):undefined;
 const castingTime=/(\d+) (minute|hour)/i.exec(s.casting_time);
 const castMinutes=castingTime?Number(castingTime[1])*(castingTime[2]==='hour'?60:1):undefined;
 const pulse=pulseRule('spell:'+id);
 const damageDescription=pulse?pulse.dice(level)+' при первом входе за ход или в начале хода внутри области':
  damage.map(d=>d.dice.replaceAll(' OR ',' или ')+' ('+(d.type==='effect'?'бросок эффекта':id==='false-life'?'временные хиты':damageLabel(d.type))+')').join(', ');
 const action:BattleAction={castMinutes,verbal:(s.components as string[]).includes('V'),touch:s.range==='Touch',durationRounds,longCast:/minute|hour/i.test(s.casting_time),ritual:s.ritual===true&&!innate&&['bard','cleric','druid','wizard'].includes(spellClass??''),id:'spell:'+id,name:russianName('spells',s.name),description:summary('spells',s)+' · '+facts('spells',s).filter(f=>['Время накладывания','Компоненты','Длительность','Спасбросок','Концентрация'].includes(f.key)).map(f=>f.key+' — '+f.value).join(' · ')+(damageDescription?' · '+damageDescription:''),originalDescription:description,cost:s.casting_time.includes('reaction')?'reaction':s.casting_time.includes('bonus')?'bonus':'action',kind,range:feet(scene,rangeFeet),...spellArea(s,scene,level,description),melee:s.attack_type==='melee',attackBonus:actor.spellAttackBonus??2+Math.floor(((actor.level??1)-1)/4)+modifier,saveAbility:s.dc?.dc_type.index,saveDC:actor.saveDC??12,halfOnSave:s.dc?.dc_success==='half',damage,condition:conditions[id],effect,level,concentration:s.concentration,automated:!manual&&!!(heal||kind==='attack'||s.duration==='Instantaneous'&&damage.length||conditions[id]||id==='shield')};
 if(actor.levels){
  action.attackBonus=modifier+2+Math.floor(((actor.level??1)-1)/4);
  action.saveDC=8+action.attackBonus;
 }
 if(pulse)Object.assign(action,{kind:'utility',damage:[],automated:true});
 if(id==='dispel-magic')Object.assign(action,{kind:'utility',damage:[],automated:true,checkBonus:modifier});
 if(Object.hasOwn(spellEffects,action.id))action.automated=true;
 if(id==='bless'||id==='bane')Object.assign(action,{targetLimit:level+2,targetsPerSlot:1});
 if(['hold-person','hold-monster','blindness-deafness'].includes(id))Object.assign(action,{targetLimit:level-s.level+1,targetsPerSlot:1});
 if(['mass-cure-wounds','mass-healing-word','prayer-of-healing'].includes(id)&&heal)Object.assign(action,{targetLimit:6,automated:true});
 if(innate){
  Object.assign(action,{innate:true,...usageRules(known?.usage)});
  if(known?.notes?.toLowerCase()==='self only')action.range=0;
 }
 if(id==='magic-missile'){
  action.damage=[{dice:'1d4+1',type:'force'}];
  action.description+=' · Число дротиков — '+(level+2)+'. Распределите между целями. Общий бросок 1d4+1.';
  action.sequence=Array.from({length:level+2},()=>({...action}));
 }
 if(rank(actor,'warlock')>=2){
  if(id==='eldritch-blast'){
   if(actor.invocations?.includes('agonizing')&&action.damage[0]){
    const mod=actor.attributes['Харизма']??0;action.damage[0].dice+=(mod>=0?'+':'')+mod;
   }
   if(actor.invocations?.includes('spear'))action.range=feet(scene,300);
  }
  if(actor.invocations?.some(key=>invoked[key]===id)&&level===s.level){
   action.innate=true;action.description+=' · Воззвание без расхода ячейки.';
   if(['mage-armor','false-life'].includes(id))action.range=0;
  }
 }
 if(beams>1)action.sequence=Array.from({length:beams},()=>({...action}));return action;
}
function monsterAction(monster:Monster,index:number,actor:Token,scene:Scene):BattleAction{
 const a=monster.actions[index];if(!a)throw new GameError('Действие не найдено');
 const reach=a.desc.match(/(?:reach|range)\s+(\d+)/i),radius=a.desc.match(/(\d+)[- ]foot[- ](cone|radius|line)/i),width=a.desc.match(/(\d+)(?:-foot-wide| feet wide)/i);
 const direct=a.desc.split(/\.(?:\s|$)/).find(part=>/\bHit:/i.test(part))??a.desc;
 const damage=(a.damage??[]).filter((d,i)=>d.damage_dice&&(i===0||a.attack_bonus===undefined||direct.replaceAll(' ','').includes(d.damage_dice.replaceAll(' ',''))&&!/saving throw/i.test(direct)));
 const shape=radius?.[2]==='cone'?'cone':radius?.[2]==='line'?'line':'sphere';
 return {id:'monster:'+index,...usageRules(a.usage),name:russianName('moves',a.name),description:actionText(a)||'Условия действия разрешает ведущий.',originalDescription:a.desc,cost:'action',kind:a.attack_bonus!==undefined?'attack':a.dc?'save':'utility',range:feet(scene,radius?0:reach?Number(reach[1]):5),radius:radius?feet(scene,Number(radius[1])):0,shape,width:width?feet(scene,Number(width[1])):undefined,melee:/melee (?:weapon|spell) attack/i.test(a.desc),attackBonus:a.attack_bonus??actor.attackBonus??4,saveDC:a.dc?.dc_value??12,saveAbility:a.dc?.dc_type.index,halfOnSave:a.dc?.success_type==='half'||/half as much damage/i.test(a.desc),damage:damage.map(d=>({dice:d.damage_dice!,type:d.damage_type?.index??'physical'})),effect:a.damage?.[0]?.damage_type?.index??'slash',level:0,automated:!!(a.damage?.some(d=>d.damage_dice)||a.attack_bonus!==undefined)};
}
function legendaryActions(monster:Monster,native:BattleAction[]):BattleAction[]{
 const sourceName:Record<string,string>={'Tail Swipe':'Tail','Tail Attack':'Tail','Claw Attack':'Claw'};
 return (monster.legendary_actions??[]).map((action,index)=>{
  const cost=Number(/\(Costs (\d+) Actions?\)/i.exec(action.name)?.[1]??1);
  const label=action.name.replace(/\s*\(Costs \d+ Actions?\)/i,'');
  const nativeIndex=monster.actions.findIndex(a=>a.name===(sourceName[label]??label));
  const attack=native[nativeIndex];
  const base:BattleAction=attack?.kind==='attack'?attack:{id:'',name:'',description:'',kind:'utility',cost:'action',range:0,damage:[],effect:'utility',level:0,automated:false};
  // The dictionary includes the action cost, which the combat panel displays separately.
  const translated=russianName('moves',action.name);
  const name=translated===action.name?russianName('moves',label):translated.replace(/\s*\(\d+ действи[еяй]\)$/u,'');
  return {...base,id:'legendary:'+index,name,description:actionText(action)||'Условия действия разрешает ведущий.',
   originalDescription:action.desc,legendaryCost:cost};
 });
}

function expandMultiattack(monster:Monster,native:BattleAction[]){
 return native.map((action,index)=>{
  const record=monster.actions[index];
  if(record.multiattack_type!=='actions'||!record.actions?.length)return action;
  const sequence:BattleAction[]=[];
  for(const step of record.actions){
   if(step.type==='ability'&&record.desc.includes('can use its '+step.action_name))continue;
   const strike=native[monster.actions.findIndex(a=>a.name===step.action_name)],count=Number(step.count);
   if(strike?.kind!=='attack'||!strike.automated||strike.radius||!Number.isInteger(count)||count<1||sequence.length+count>10)return action;
   for(let i=0;i<count;i++)sequence.push(strike);
  }
  if(sequence.length<2)return action;
  return {...action,kind:'attack' as const,range:Math.max(...sequence.map(a=>a.range)),automated:true,sequence};
 });
}

function customPowerAction(power:NonNullable<Token['customPowers']>[number],actor:Token,scene:Scene,slot?:number):BattleAction{
 const magic=power.spellLevel!==undefined,level=magic?slot??power.spellLevel!:0;
 if(magic&&(!Number.isInteger(level)||level<power.spellLevel!||level>9||power.spellLevel===0&&level!==0))throw new GameError('Неверный уровень ячейки');
 const type=power.kind==='heal'?'healing':power.damageType;
 return {id:(magic?'spell:custom-':'custom:')+power.id,name:power.name,description:power.description,cost:power.cost,kind:power.kind,
  range:feet(scene,power.range),targetLimit:!power.shape&&power.range>0?1:undefined,
  radius:power.shape&&power.size?feet(scene,power.size):undefined,shape:power.shape,
  attackBonus:power.attackBonus??(magic?actor.spellAttackBonus:actor.attackBonus)??4,melee:power.melee,
  damage:power.formula?[{dice:power.formula,type}]:[],saveAbility:power.ability,saveDC:power.dc,
  condition:power.condition,durationRounds:power.rounds,repeatSave:power.repeatSave??false,halfOnSave:power.halfOnSave,
  concentration:power.concentration,verbal:power.verbal,level,uses:power.uses,recharge:power.recharge==='short'?'rest':undefined,
  effect:type,automated:!!(power.formula||power.condition||power.kind==='attack'||power.kind==='save')};
}

export function actorActions(actor:Token,scene:Scene){
 const range=actor.attackRange??feet(scene,5);
 const weapon:BattleAction={id:'weapon',name:'Атака оружием',description:'Бросок атаки против защиты цели. При критическом попадании кости урона удваиваются.',cost:'action',kind:'attack',range,melee:range<=feet(scene,5)||actor.classId!=='ranger'&&range<=feet(scene,10),attackBonus:actor.attackBonus??4,damage:[{dice:actor.damage??'1d8+2',type:'slashing'}],effect:'slash',level:0,automated:true};
 const gear=weaponStats(actor);
 if(gear)Object.assign(weapon,{name:gear.name,attackBonus:gear.attackBonus,melee:gear.melee,range:feet(scene,gear.long),
  normalRange:feet(scene,gear.normal),loading:gear.loading,heavy:gear.heavy,damage:gear.damage,
  automated:!gear.special,
  description:gear.special?'Сеть не наносит урона. При попадании ведущий отмечает состояние «Опутанный» для подходящей цели. За действие возможна только одна атака.':'Атака '+(gear.attackBonus>=0?'+':'')+gear.attackBonus+' · урон '+gear.damage[0].dice+' ('+damageLabel(gear.damage[0].type)+')'+
   (gear.long>gear.normal?' · дистанция '+gear.normal+'/'+gear.long+' фт. На дальней дистанции атака совершается с помехой.':'')});
 const firstAid:BattleAction={id:'first-aid',name:'Первая помощь',description:'Проверка Мудрости (Медицина), Сл 10. При успехе умирающее существо стабилизируется с 0 хитов.',cost:'action',kind:'utility',range:feet(scene,5),damage:[],effect:'first-aid',level:0,automated:true};
 const monster=(datasets.monsters as Monster[]).find(m=>m.index===actor.monsterId);
 const native=(monster?.actions??[]).map((_,i)=>monsterAction(monster!,i,actor,scene));
 const monsterMoves=monster?[...expandMultiattack(monster,native),...legendaryActions(monster,native)]:[weapon];
 const second=offhandStats(actor);
 const offhand:BattleAction[] = second?[{...weapon,id:'offhand',name:'Вторая рука · '+second.name,cost:'bonus',
  attackBonus:second.attackBonus,damage:second.damage,range:feet(scene,second.normal),description:'После атаки лёгким оружием. Положительный модификатор к урону не прибавляется.'}]:[];
 const unarmed:BattleAction[]=[];
 if(rank(actor,'monk')&&actor.flurry){
  const level=rank(actor,'monk'),mod=Math.max(actor.attributes['Ловкость']??0,actor.attributes['Сила']??0);
  const die=level>=17?10:level>=11?8:level>=5?6:4;
  unarmed.push({...weapon,id:'flurry',name:'Безоружный удар · '+actor.flurry,melee:true,range:feet(scene,5),
   description:'Шквал ударов. Урон 1d'+die+' с модификатором.',normalRange:undefined,heavy:false,loading:false,
   attackBonus:2+Math.floor(((actor.level??1)-1)/4)+mod,damage:[{dice:'1d'+die+(mod>=0?'+':'')+mod,type:'bludgeoning'}],automated:true});
 }
 const rituals=rank(actor,'wizard')?(actor.spellbook??[]).filter(id=>!actor.abilities?.includes(id)&&datasets.spells.some(s=>s.index===id&&s.ritual))
  .map(id=>({...spellAction(id,actor,scene),ritualOnly:true})):[];
 return [...monsterMoves,...offhand,...unarmed,firstAid,...(actor.customPowers??[]).map(power=>customPowerAction(power,actor,scene)),
  ...[...new Set([...(actor.abilities??[]),...(actor.invocations??[]).flatMap(key=>invoked[key]?[invoked[key]]:[])])].map(id=>spellAction(id,actor,scene)),...rituals];
}

export function catalogAction(actor:Token,scene:Scene,id:string,slot?:number){
 if(id.startsWith('custom:')||id.startsWith('spell:custom-')){
  const power=actor.customPowers?.find(p=>(p.spellLevel===undefined?'custom:':'spell:custom-')+p.id===id);
  if(!power)throw new GameError('Способность больше не доступна персонажу',403);
  return customPowerAction(power,actor,scene,slot);
 }
 if(id.startsWith('spell:'))return spellAction(id.slice(6),actor,scene,slot);
 const action=actorActions(actor,scene).find(item=>item.id===id);
 if(!action)throw new GameError('Действие недоступно',403);
 return action;
}
export function resolveAction(state:WorldState,command:Command,gm:boolean):BattleAction{
 const scene=state.scenes.find(s=>s.id===state.activeScene)!,actor=scene.tokens.find(t=>t.id===command.actorId);if(!actor)throw new GameError('Персонаж не найден',404);
 const id=String(command.actionId);
 const slot=typeof command.slotLevel==='number'?command.slotLevel:undefined;
 if(id.startsWith('legendary:')&&!gm)throw new GameError('Легендарными действиями управляет ведущий',403);
 if(id.startsWith('spell:')&&!id.startsWith('spell:custom-')){const spell=id.slice(6);if(!gm&&!actor.abilities?.includes(spell)&&!(rank(actor,'warlock')>=2&&actor.invocations?.some(key=>invoked[key]===spell)&&(datasets.spells as Spell[]).some(s=>s.index===spell&&(command.slotLevel===undefined||command.slotLevel===s.level)))&&!(command.ritual===true&&rank(actor,'wizard')>0&&actor.spellbook?.includes(spell)))throw new GameError('Персонаж не знает это заклинание',403);}
 return catalogAction(actor,scene,id,slot);
}
export function monsterToken(id:string,scene:Scene):Token{
 const m=(datasets.monsters as Monster[]).find(m=>m.index===id);if(!m)throw new GameError('Монстр не найден',404);
 const attributes=Object.fromEntries([['Сила','strength'],['Ловкость','dexterity'],['Телосложение','constitution'],['Интеллект','intelligence'],['Мудрость','wisdom'],['Харизма','charisma']].map(([ru,en])=>[ru,Math.floor((Number(m[en])-10)/2)]));
 for(const p of m.proficiencies??[]){
  const skill=skillsById[p.proficiency.index.slice(6)];
  if(p.proficiency.index.startsWith('skill-')&&skill)attributes[skill]=p.value;
 }
 const saves=Object.fromEntries((m.proficiencies??[]).filter(p=>p.proficiency.index.startsWith('saving-throw-')).map(p=>[p.proficiency.index.slice(13),p.value]));
 const magic=monsterMagic.get(id);
 const magicBonus=magic?(magic.modifier??Number(m.proficiency_bonus)+attributes[abilityLabels[magic.ability.index]]):undefined;
 const index=m.actions?.findIndex(a=>a.attack_bonus!==undefined&&/melee (weapon|spell) attack/i.test(a.desc))??-1;
 const strike=index>=0?monsterAction(m,index,{attackBonus:0} as Token,scene):undefined;
 const naturalAttack=strike?{name:strike.name,reach:strike.range,attack:strike.attackBonus??0,damage:strike.damage}:undefined;
 return {...monsterResistances.get(id),legendaryMax:legendaryMonsters.has(id)?3:undefined,reward:typeof m.xp==='number'?m.xp:undefined,naturalAttack,id:crypto.randomUUID(),name:russianName('monsters',m.name),creatureType:String(m.type),conditionImmunities:(m.condition_immunities as {index:string}[]).map(c=>c.index),canFly:!!m.speed.fly,x:1050,y:570,color:'#c97658',portrait:'enemy',hp:m.hit_points,maxHp:m.hit_points,armor:m.armor_class?.[0]?.value??10,initiative:attributes['Ловкость']??0,hidden:false,ownerId:null,attributes,conditions:[],notes:'SRD 5.1 · '+russianName('monsters',m.name),speed:feet(scene,Number.parseFloat(m.speed.walk??'0')),swimSpeed:m.speed.swim?feet(scene,Number.parseFloat(m.speed.swim)):undefined,vision:feet(scene,Number.parseFloat(m.senses?.darkvision??'30')),faction:'hostile',creatureSize:String(m.size).toLowerCase() as Token['creatureSize'],monsterId:id,level:Math.max(1,Math.min(20,Math.ceil(m.challenge_rating))),saves,resistances:m.damage_resistances.filter(s=>s.length<=100),immunities:m.damage_immunities.filter(s=>s.length<=100),vulnerabilities:m.damage_vulnerabilities.filter(s=>s.length<=100),abilities:magic?.spells.map(spellId)??[],spellSlots:{...magic?.slots},maxSpellSlots:{...magic?.slots},spellAttackBonus:magicBonus,saveDC:magic?.dc??(magicBonus!==undefined?8+magicBonus:undefined)};
}
const subraces=subracesJson.map(r=>({id:r.index,name:russianName('subraces',r.name),race:r.race.index}));
const subclasses=subclassesJson.map(s=>{
 const minimum=Math.min(...levelsJson.filter(l=>'subclass' in l&&l.subclass?.index===s.index).map(l=>l.level));
 const spells=(s.spells??[]).flatMap(entry=>{
  if(entry.prerequisites.some(p=>p.type!=='level'))return [];
  return [{id:entry.spell.index,level:Number(entry.prerequisites[0].index.split('-').at(-1))}];
 });
 // SRD 5.1 Life Domain includes both Death Ward and Guardian of Faith at 7th level.
 if(s.index==='life'&&!spells.some(spell=>spell.id==='guardian-of-faith'))spells.push({id:'guardian-of-faith',level:7});
 return {id:s.index,name:russianName('subclasses',s.name),classId:s.class.index,minimum,spells};
});
export function characterOptions(){
 const list=(kind:string)=>datasets[kind].map(r=>({id:r.index,name:russianName(kind,r.name)}));
 const casting=(levelsJson as unknown as {class:{index:string};subclass?:unknown;level:number;spellcasting?:Record<string,number>}[]).filter(row=>!row.subclass);
 return {
  races:list('races'),classes:list('classes'),subraces,subclasses,
  spells:(datasets.spells as Spell[]).map(s=>({id:s.index,name:russianName('spells',s.name),ritual:s.ritual===true,level:s.level,classes:(s.classes as {index:string}[]).map(c=>c.index)}))
   .sort((a,b)=>a.level-b.level||a.name.localeCompare(b.name,'ru')),
  slots:Object.fromEntries(casting.map(row=>[row.class.index+'-'+row.level,{
   known:row.spellcasting?.spells_known,
   cantrips:row.spellcasting?.cantrips_known??0,
   highest:Math.max(0,...Object.entries(row.spellcasting??{}).filter(([key,n])=>key.startsWith('spell_slots_level_')&&n>0).map(([k])=>Number(k.slice(18)))),
  }]))
 };
}
export function characterToken(command:Command,scene:Scene):Token{
 const race=datasets.races.find(r=>r.index===command.species),characterClass=datasets.classes.find(c=>c.index===command.classId),level=Number(command.level??1);
 if(!race||!characterClass||!Number.isInteger(level)||level<1||level>20)throw new GameError('Выберите расу, класс и уровень 1–20');
 const subrace=subracesJson.find(r=>r.index===command.subraceId);
 const subclass=subclasses.find(s=>s.id===command.subclassId);
 if(command.subraceId&&subrace?.race.index!==race.index)throw new GameError('Подраса не подходит выбранной расе');
 if(command.subclassId&&(!subclass||subclass.classId!==characterClass.index||subclass.minimum>level))throw new GameError('Подкласс недоступен для этого класса или уровня');
 const raw=command.scores as Record<string,number>,keys=['str','dex','con','int','wis','cha'],ru=['Сила','Ловкость','Телосложение','Интеллект','Мудрость','Харизма'];
 if(!raw||keys.some(k=>!Number.isInteger(raw[k])||raw[k]<3||raw[k]>20))throw new GameError('Характеристики должны быть в пределах 3–20');
 const origin=originSchema.parse(command.origin??{});
 checkScores(origin.method,raw);
 const baseScores=Object.fromEntries(keys.map(k=>[k,raw[k]]));
 const scores={...baseScores};
 const bonuses=[...race.ability_bonuses as {ability_score:{index:string};bonus:number}[],...subrace?.ability_bonuses??[]];
 for(const bonus of bonuses)scores[bonus.ability_score.index]=Math.min(20,scores[bonus.ability_score.index]+bonus.bonus);
 const attributes=Object.fromEntries(keys.map((k,i)=>[ru[i],Math.floor((scores[k]-10)/2)]));
 const progression=(levelsJson as unknown as {class:{index:string};subclass?:unknown;level:number;features:{name:string}[];prof_bonus:number;spellcasting?:Record<string,number>;class_specific?:Record<string,unknown>}[]).filter(l=>!l.subclass&&l.class.index===characterClass.index&&l.level<=level),last=progression.find(l=>l.level===level);
 const slots=Object.fromEntries(Object.entries(last?.spellcasting??{}).filter(([k])=>k.startsWith('spell_slots_level_')).map(([k,v])=>[k.slice(18),v]));
 const maxSlot=Math.max(0,...Object.entries(slots).filter(([,v])=>v>0).map(([k])=>Number(k)));
 const granted=subclass?.spells.filter(s=>s.level<=level).map(s=>s.id)??[];
 const expanded=subclass?.id==='fiend'?granted:[];
 const automatic=subclass?.id==='fiend'?[]:granted;
 const selected=Array.isArray(command.abilities)?[...new Set(command.abilities.map(String))].filter(id=>!automatic.includes(id)):[];
 if(selected.length>50||selected.some(id=>!(datasets.spells as Spell[]).some(s=>s.index===id&&(expanded.includes(id)||(s.classes as {index:string}[]).some(c=>c.index===characterClass.index))&&s.level<=maxSlot&&(s.level>0||!!last?.spellcasting?.cantrips_known))))throw new GameError('В списке есть заклинание, недоступное этому классу или уровню');
 const cantrips=selected.filter(id=>datasets.spells.find(s=>s.index===id)?.level===0).length;
 if(cantrips>(last?.spellcasting?.cantrips_known??0))throw new GameError('Выбрано слишком много заговоров для класса и уровня');
 const casting=characterClass.index==='wizard'?attributes['Интеллект']:['cleric','druid','ranger','monk'].includes(characterClass.index)?attributes['Мудрость']:attributes['Харизма'],proficiency=last?.prof_bonus??2;
 const spellsKnown=last?.spellcasting?.spells_known;
 const prepared=typeof spellsKnown==='number'?spellsKnown:Math.max(1,casting+(['paladin','ranger'].includes(characterClass.index)?Math.floor(level/2):level));
 if(selected.length-cantrips>prepared)throw new GameError('Для этого персонажа доступно заклинаний без учёта заговоров — '+prepared);
 const extraHp=(subrace?.index==='hill-dwarf'?level:0)+(subclass?.id==='draconic'?level:0);
 const racialTraits=[...race.traits as {name:string}[],...subrace?.racial_traits??[]].map(t=>russianName('traits',t.name));
 const subclassFeatures=subclass?levelsJson.filter(l=>'subclass' in l&&l.subclass?.index===subclass.id&&l.level<=level).flatMap(l=>l.features.map(f=>russianName('features',f.name))):[];
 const traits=[...racialTraits,...progression.flatMap(p=>p.features.map(f=>russianName('features',f.name))),...subclassFeatures];
 const identity=[russianName('races',race.name),subrace&&russianName('subraces',subrace.name),russianName('classes',characterClass.name),subclass?.name].filter(Boolean).join(' · ');
 const hitDie=Number(characterClass.hit_die),hp=extraHp+Math.max(1,hitDie+attributes['Телосложение'])+(level-1)*Math.max(1,Math.floor(hitDie/2)+1+attributes['Телосложение']);
 const {ranged,attackBonus,damage}=startingAttack(characterClass.index,attributes,level);
 const inventory=origin.gear.map(key=>{
  const gear=equipment(key);
  if(!gear)throw new GameError('Снаряжение не найдено');
  return {id:crypto.randomUUID(),equipmentId:key,name:russianName('equipment',gear.name),quantity:1,kind:slot(gear)==='item'?'item' as const:'gear' as const};
 });
 const hero:Token={baseScores,scores,origin,inventory,xp:thresholds[level-1],spellbook:selected,alwaysPrepared:automatic,id:crypto.randomUUID(),name:String(command.name??russianName('races',race.name)).slice(0,100),x:570,y:690,color:'#89b59c',portrait:characterClass.index==='wizard'||characterClass.index==='sorcerer'?'mage':ranged?'ranger':'warrior',hp,maxHp:hp,armor:(subclass?.id==='draconic'?13:10)+attributes['Ловкость']+(characterClass.index==='barbarian'?Math.max(0,attributes['Телосложение']):characterClass.index==='monk'?Math.max(0,attributes['Мудрость']):0),initiative:attributes['Ловкость'],hidden:false,ownerId:typeof command.ownerId==='string'?command.ownerId:null,attributes,conditions:[],notes:'SRD 5.1 · '+identity,speed:feet(scene,Number(race.speed)),darkvision:(race.traits as {index:string}[]).some(t=>t.index==='darkvision')?feet(scene,60):0,vision:feet(scene,(race.traits as {index:string}[]).some(t=>t.index==='darkvision')?60:30),faction:'party',creatureType:'humanoid',creatureSize:String(race.size).toLowerCase() as Token['creatureSize'],level,species:race.index,subraceId:subrace?.index,classId:characterClass.index,subclassId:subclass?.id,abilities:[...selected,...automatic],spellSlots:slots,maxSpellSlots:{...slots},resistances:race.index==='dwarf'?['poison']:race.index==='tiefling'?['fire']:[],attackBonus,spellAttackBonus:proficiency+casting,attackRange:feet(scene,ranged?80:5),damage,saveDC:8+proficiency+casting,saves:Object.fromEntries((characterClass.saving_throws as {index:string}[]).map(s=>[s.index,attributes[ru[keys.indexOf(s.index)]]+proficiency])),traits:traits.slice(0,100)};
 updateSkills(hero);
 return hero;
}
