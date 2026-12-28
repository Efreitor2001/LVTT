import levels from '../../data/srd2014/levels.json';
import {GameError} from './errors';
import {levelsOf,classNames} from './class-levels';
import {hitDie} from './rest';
import {russianName} from './srd-ru';
import {skills} from './tokens';
import type {Token} from './types';

export const thresholds=[0,300,900,2700,6500,14000,23000,34000,48000,64000,85000,100000,120000,140000,165000,195000,225000,265000,305000,355000];
export const abilities:Record<string,string>={str:'Сила',dex:'Ловкость',con:'Телосложение',int:'Интеллект',wis:'Мудрость',cha:'Харизма'};
const values=[0,1,2,3,4,5,7,9];
export function pointCost(scores:Record<string,number>){
 return Object.keys(abilities).reduce((sum,k)=>sum+(values[scores[k]-8]??Infinity),0);
}
export function checkScores(method:string,scores:Record<string,number>){
 if(method==='standard'&&Object.keys(abilities).map(k=>scores[k]).sort((a,b)=>a-b).join(',')!=='8,10,12,13,14,15')throw new GameError('Распределите стандартный набор без повторов');
 if(method==='points'&&pointCost(scores)>27)throw new GameError('Бюджет 27 очков. Значения до расовых бонусов от 8 до 15.');
 if(method==='rolled'&&Object.values(scores).some(n=>n>18))throw new GameError('Максимум на костях до бонусов — 18');
}
export function startingAttack(cls:string,attributes:Token['attributes'],level:number){
 const ranged=cls==='ranger'||cls==='rogue';
 const mod=attributes[ranged?'Ловкость':'Сила']??0;
 return {ranged,attackBonus:2+Math.floor((level-1)/4)+mod,damage:'1d8'+(mod<0?'':'+')+mod};
}
export function updateSkills(t:Token){
 if(!t.origin)return;
 const prof=2+Math.floor(((t.level??1)-1)/4);
 const trained=new Set(t.origin.trained);
 if(t.species==='elf')trained.add('Внимательность');
 if(t.species==='half-orc')trained.add('Запугивание');
 for(const skill of trained){
  if(!Object.hasOwn(skills,skill))throw new GameError('Проверьте выбранные навыки');
  t.attributes[skill]=(t.attributes[skills[skill]]??0)+prof*(t.origin.expertise.includes(skill)?2:1);
 }
 if(t.origin.expertise.some(k=>!trained.has(k)))throw new GameError('Для компетентности требуется владение навыком');
}
type Row={level:number;class:{index:string};subclass?:{index:string};features:{name:string}[];spellcasting?:Record<string,number>};
const needs:Record<string,string[]>={barbarian:['str'],bard:['cha'],wizard:['int'],druid:['wis'],cleric:['wis'],paladin:['str','cha'],ranger:['dex','wis'],monk:['dex','wis'],rogue:['dex'],warlock:['cha'],sorcerer:['cha']};
function qualifies(t:Token,id:string){
 const score=(key:string)=>t.scores?.[key]??10+2*(t.attributes[abilities[key]]??0);
 if(id==='fighter')return Math.max(score('str'),score('dex'))>=13;
 return needs[id]?.every(key=>score(key)>=13);
}
const rowAt=(id:string,n:number)=>(levels as Row[]).find(r=>r.class.index===id&&r.level===n&&!r.subclass);
function slotMap(row?:Row){
 return Object.fromEntries(Object.entries(row?.spellcasting??{}).filter(([k])=>k.startsWith('spell_slots_level_')).map(([k,n])=>[k.slice(18),n]));
}
export function advance(t:Token,chosen=t.classId,feat='',increases:string[]=[]){
 const old=t.level??1,level=old+1;
 if(!t.classId||t.monsterId||level>20)throw new GameError('Повышение уровня недоступно');
 if(!chosen||!Object.hasOwn(classNames,chosen))throw new GameError('Выберите класс');
 const current=levelsOf(t),ranks={...current,[chosen]:(current[chosen]??0)+1},lv=ranks[chosen];
 if(!current[chosen]&&![chosen,...Object.keys(current)].every(k=>qualifies(t,k)))throw new GameError('Не выполнены требования к характеристикам для мультиклассирования');
 if(Object.values(ranks).reduce((a,b)=>a+b,0)!==level)throw new GameError('Проверьте уровни классов');
 const rows=(levels as Row[]).filter(r=>r.class.index===chosen&&r.level===lv&&(!r.subclass||r.subclass.index===t.subclassId));
 const row=rows.find(r=>!r.subclass);
 if(!row)throw new GameError('Класс не найден');
 const next=structuredClone(t);
 next.level=level;
 if(t.restedMaxHp)next.maxHp=t.restedMaxHp;
 if(Object.keys(ranks).length>1){
  next.levels=ranks;
  next.classSpells??={[t.classId]:[...t.abilities??[]]};
  next.spentDiceByClass??={[t.classId]:t.spentHitDice??0};
 }
 const improvement=([4,8,12,16,19].includes(lv)||chosen==='fighter'&&[6,14].includes(lv)||chosen==='rogue'&&lv===10);
 if(feat||increases.length){
  if(!improvement||!!feat&&!!increases.length)throw new GameError('На этом уровне улучшение недоступно');
  if(feat){
   if(next.feats?.includes(feat))throw new GameError('Эта черта уже выбрана');
   (next.feats??=[]).push(feat);
  }else{
   if(increases.length>2)throw new GameError('Доступно два очка');
   for(const k of increases){
    if(!next.scores||!Object.hasOwn(abilities,k)||next.scores[k]>=20)throw new GameError('Проверьте характеристики. Максимум 20');
    const key=abilities[k],delta=Number(++next.scores[k]%2===0);
    next.attributes[key]+=delta;
    if(next.saves?.[k]!==undefined)next.saves[k]+=delta;
    if(k==='con'){next.maxHp+=old*delta;if(next.hp>0)next.hp+=old*delta;}
    if(k==='dex'){next.initiative+=delta;next.armor+=delta;}
    if((k==='wis'&&next.classId==='monk'||k==='con'&&next.classId==='barbarian')&&next.attributes[key]>0)next.armor+=delta;
    const cast=next.classId==='wizard'?'int':['cleric','druid','ranger','monk'].includes(next.classId??'')?'wis':'cha';
    if(cast===k){
     if(next.spellAttackBonus!==undefined)next.spellAttackBonus+=delta;
     if(next.saveDC!==undefined)next.saveDC+=delta;
    }
   }
  }
 }
 const gain=Math.max(1,Math.floor(hitDie({...t,classId:chosen})/2)+1+(next.attributes['Телосложение']??0))+
  Number(t.subraceId==='hill-dwarf')+Number(t.subclassId==='draconic'&&chosen==='sorcerer');
 next.maxHp+=gain;
 if(t.hp>0)next.hp+=gain;
 if(t.restedMaxHp){
  next.restedMaxHp=next.maxHp;next.maxHp=Math.max(1,Math.floor(next.maxHp/2));
  next.hp=t.hp>0?Math.min(next.maxHp,t.hp+next.maxHp-t.maxHp):0;
 }
 const features=rows.flatMap(r=>r.features.map(f=>russianName('features',f.name)));
 next.traits=[...new Set([...t.traits??[],...features])].slice(-100);
 const prof=Number((level-1)%4===0);
 for(const field of ['attackBonus','saveDC','spellAttackBonus'] as const)if(next[field]!==undefined)next[field]+=prof;
 if(next.saves)for(const k of Object.keys(next.saves))next.saves[k]+=prof;
 // Only recalculate the original attack profile. Custom weapons keep their own formulas.
 const before=startingAttack(t.classId,t.attributes,old);
 if(t.scores&&t.attackBonus===before.attackBonus&&t.damage===before.damage){
  const after=startingAttack(t.classId,next.attributes,level);
  next.attackBonus=after.attackBonus;
  next.damage=after.damage;
 }
 updateSkills(next);
 const casters=Object.entries(ranks).filter(([id,n])=>id!=='warlock'&&rowAt(id,n)?.spellcasting);
 if(casters.length||ranks.warlock){
  const casterLevel=casters.reduce((sum,[id,n])=>sum+(['paladin','ranger'].includes(id)?Math.floor(n/2):n),0);
  const slots=casters.length===1?slotMap(rowAt(...casters[0])):slotMap(rowAt('wizard',casterLevel));
  const max=t.maxSpellSlots??t.spellSlots??{};
  const used=Object.fromEntries(Object.keys(max).map(k=>[k,Math.max(0,max[k]-(t.spellSlots?.[k]??0))]));
  if(ranks.warlock){
   const [key,count]=Object.entries(slotMap(rowAt('warlock',ranks.warlock))).find(([,n])=>n>0)??['1',1];
   const spent=t.pact?.spent??(t.classId==='warlock'?Object.values(used).reduce((n,x)=>n+x,0):0);
   if(t.pact)used[t.pact.level]=Math.max(0,(used[t.pact.level]??0)-spent);
   else if(t.classId==='warlock')for(const k of Object.keys(used))used[k]=0;
   slots[key]=(slots[key]??0)+count;
   used[key]=(used[key]??0)+spent;
   if(next.levels)next.pact={level:Number(key),max:count,spent:Math.min(count,spent)};
  }
  next.maxSpellSlots=slots;
  next.spellSlots=Object.fromEntries(Object.entries(slots).map(([k,n])=>[k,Math.max(0,n-(used[k]??0))]));
 }
 return {next,features,gain,prof,improvement,lv};
}
