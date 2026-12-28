import dictionary from '../../data/srd2014/ru.json';
import type {WorldState} from './types';

const names:Record<string,Record<string,string>>=dictionary;
export function russianName(kind:string,name:string){
 const table=names[kind];
 return table&&Object.hasOwn(table,name)?table[name]:name;
}
export const conditionOptions=Object.entries(dictionary.conditions).map(([key,name])=>({id:key.toLowerCase(),name}));
const foldCondition=(value:string)=>value.trim().toLowerCase().replaceAll('ё','е');
const conditionIds=new Map(conditionOptions.flatMap(({id,name})=>[[id,id],[foldCondition(name),id]]));
for(const [label,id] of Object.entries({'ослеплен':'blinded','очарован':'charmed','оглох':'deafened','испуган':'frightened',
 'схвачен':'grappled','недееспособен':'incapacitated','невидим':'invisible','парализован':'paralyzed','окаменел':'petrified',
 'отравлен':'poisoned','сбит с ног':'prone','лежащий':'prone','лежа':'prone','опутан':'restrained','ошеломлен':'stunned','без сознания':'unconscious'}))conditionIds.set(label,id);
export function conditionKey(value:string){
 const label=foldCondition(value);
 return conditionIds.get(label)??label;
}
export const skillsById:Record<string,string>={
 acrobatics:'Акробатика','animal-handling':'Уход за животными',arcana:'Магия',athletics:'Атлетика',
 deception:'Обман',history:'История',insight:'Проницательность',intimidation:'Запугивание',investigation:'Анализ',
 medicine:'Медицина',nature:'Природа',perception:'Внимательность',performance:'Выступление',persuasion:'Убеждение',
 religion:'Религия','sleight-of-hand':'Ловкость рук',stealth:'Скрытность',survival:'Выживание',
};
export const abilityLabels:Record<string,string>={str:'Сила',dex:'Ловкость',con:'Телосложение',int:'Интеллект',wis:'Мудрость',cha:'Харизма'};
export const damageLabels:Record<string,string>={
 acid:'кислота',bludgeoning:'дробящий',cold:'холод',fire:'огонь',force:'силовое поле',lightning:'электричество',
 necrotic:'некротическая энергия',piercing:'колющий',poison:'яд',psychic:'психическая энергия',radiant:'излучение',
 slashing:'рубящий',thunder:'звук',healing:'лечение',physical:'физический',
};
export function damageLabel(type:string){
 if(damageLabels[type])return damageLabels[type];
 if(type==='damage from spells')return 'урон от заклинаний';
 if(type.startsWith('piercing from magic'))return 'колющий от магического оружия добрых существ';
 const physical=type.startsWith('piercing and')?'колющий и рубящий':'дробящий, колющий и рубящий';
 return physical+' от немагических атак'+(type.includes('silvered')?' без серебра':type.includes('adamantine')?' без адамантина':type.includes('stoneskin')?' (Каменная кожа)':'');
}

// Only localize defaults copied verbatim from the SRD. Never translate free-form names or notes.
export function localizeSavedLabels(state:WorldState,monsterNames:Map<string,string>){
 if(state.system.id==='d20'&&state.system.name==='D20 • Фэнтези')state.system.name='D&D 5e • 2014';
 for(const token of [...state.scenes.flatMap(scene=>scene.tokens),...(state.combatUndo?.tokens??[])]){
  for(const item of token.inventory??[])if(item.id==='5ee0dba7-293b-45c9-9226-bd5141cad824'&&item.name==='Зелье лечения'&&item.healing===7){
   delete item.healing;
   item.potion='healing';
  }
  if(state.system.id==='d20'){
   const translate=(name:string)=>russianName('conditions',name);
   token.conditions=token.conditions.map(translate);
   for(const status of token.statusEffects??[])status.condition=translate(status.condition);
  }
  const original=token.monsterId&&monsterNames.get(token.monsterId);
  if(original&&token.name===original)token.name=russianName('monsters',original);
  if(original&&token.notes==='SRD 5.1: '+original)token.notes='SRD 5.1 · '+russianName('monsters',original);
  if(token.species&&token.classId&&token.notes.startsWith('SRD 5.1 · ')){
   const [,race,heroClass,...extra]=token.notes.split(' · ');
   if(!extra.length&&Object.hasOwn(names.races,race)&&Object.hasOwn(names.classes,heroClass))
    token.notes='SRD 5.1 · '+russianName('races',race)+' · '+russianName('classes',heroClass);
  }
  if(token.traits)token.traits=token.traits.map(value=>russianName('features',russianName('traits',value)));
 }
 for(const combat of [state.combat,state.combatUndo?.combat]){
  for(const effect of combat?.effects??[])effect.name=russianName('moves',russianName('spells',effect.name));
 }
}
