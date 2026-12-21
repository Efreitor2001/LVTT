import {levelsOf} from './class-levels';
import {z} from 'zod';
import {GameError} from './errors';
import type {Command,Token} from './types';

export type StudyOptions={
 spells:{id:string;name:string;level:number;classes:string[];ritual?:boolean}[];
 slots:Record<string,{highest:number;cantrips:number;known?:number}>;
 subclasses:{id:string;spells:{id:string;level:number}[]}[];
};
export function studyOptions(t:Token,data:StudyOptions,cls=t.classId??''){
 const classes=levelsOf(t);
 if(!Object.hasOwn(classes,cls))return;
 const level=classes[cls];
 const slots=data.slots[cls+'-'+level];
 if(!slots)return;
 const granted=data.subclasses.find(s=>t.classId===cls&&s.id===t.subclassId)?.spells.filter(s=>s.level<=level).map(s=>s.id)??[];
 const automatic=t.subclassId==='fiend'?[]:granted;
 const available=data.spells.filter(s=>(s.classes.includes(cls)||granted.includes(s.id))&&(s.level?s.level<=slots.highest:slots.cantrips>0));
 const attr=cls==='wizard'?'Интеллект':cls==='paladin'?'Харизма':'Мудрость';
 const limit=slots.known??Math.max(1,(t.attributes[attr]??0)+(cls==='paladin'?Math.floor(level/2):level));
 return {available,automatic,limit,cantrips:slots.cantrips,book:cls==='wizard',prepared:['cleric','druid','paladin','wizard'].includes(cls)};
}
export function studySpells(t:Token,command:Command,gm:boolean){
 const cls=typeof command.classId==='string'?command.classId:t.classId??'';
 const rules=studyOptions(t,command.catalog as StudyOptions,cls);
 if(!rules||!t.classId||t.monsterId)throw new GameError('Список недоступен');
 const {available,automatic,cantrips,limit,book,prepared}=rules;
 const ids=(raw:unknown)=>[...new Set(z.array(z.string().max(100)).max(400).parse(raw))];
 const spells=ids(command.spells).filter(id=>!automatic.includes(id));
 const learned=book?ids(command.book):[];
 const cantrip=(id:string)=>available.some(s=>s.id===id&&!s.level);
 if([...spells,...learned].some(id=>!available.some(s=>s.id===id)))throw new GameError('Недоступно классу или уровню');
 const chosen=spells.filter(id=>!cantrip(id));
 if(spells.length-chosen.length>cantrips||chosen.length>limit)throw new GameError('Превышен лимит заклинаний или заговоров');
 if(book&&(learned.some(cantrip)||chosen.some(id=>!learned.includes(id))))throw new GameError('Сначала добавьте заклинание в книгу');
 if(!gm){
  if(!prepared||!t.canPrepare||t.preparedClasses?.includes(cls))throw new GameError('Сменить подготовку можно после долгого отдыха',403);
  const known=t.classSpells?.[cls]??(t.classId===cls?t.abilities??[]:[]);
  if([...spells,...known].some(id=>cantrip(id)&&spells.includes(id)!==known.includes(id))||
   book&&learned.some(id=>!(t.spellbook??known).includes(id)))throw new GameError('Изучение подтверждает мастер',403);
  if(t.levels)(t.preparedClasses??=[]).push(cls);
  else delete t.canPrepare;
 }
 const list=[...new Set([...spells,...automatic])];
 if(t.levels){
  t.classSpells??={[t.classId]:[...t.abilities??[]]};
  t.classSpells[cls]=list;
  t.abilities=[...new Set(Object.values(t.classSpells).flat())];
 }else t.abilities=list;
 if(gm&&book)t.spellbook=learned;
 if(cls===t.classId)t.alwaysPrepared=automatic;
}
