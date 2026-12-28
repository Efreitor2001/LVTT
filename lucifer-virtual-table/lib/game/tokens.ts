import type {SystemProfile,Token} from './types';

export function createToken(name='Новый персонаж'):Token{
 return {
  id:crypto.randomUUID(),name,x:900,y:690,color:'#c29d6b',portrait:'custom',faction:'party',
  hp:20,maxHp:20,armor:10,initiative:0,hidden:false,ownerId:null,attributes:{},conditions:[],notes:'',
 };
}

export function checkBase(system:SystemProfile) {
 if(system.id==='d20')return '1d20';
 if(system.id==='fate')return '4dF';
 return system.formula;
}

export function sheetFormula(system:SystemProfile,modifier:number){
 const base=checkBase(system);
 if(!modifier)return base;
 const value=Math.abs(modifier);
 const fraction=Number.isInteger(value)?String(value):Math.round(value*1e6)+'/1000000';
 return (system.id==='d20'?base:'('+base+')')+(modifier>0?'+':'-')+fraction;
}

export const skills:Record<string,string>={
 'Атлетика':'Сила','Акробатика':'Ловкость','Ловкость рук':'Ловкость','Скрытность':'Ловкость',
 'Анализ':'Интеллект','История':'Интеллект','Магия':'Интеллект','Природа':'Интеллект','Религия':'Интеллект',
 'Внимательность':'Мудрость','Выживание':'Мудрость','Медицина':'Мудрость','Проницательность':'Мудрость',
 'Уход за животными':'Мудрость','Выступление':'Харизма','Запугивание':'Харизма','Обман':'Харизма','Убеждение':'Харизма',
};

export function attributeModifier(token:Token,attribute:string):number {
 const key=attribute.trim().toLowerCase();
 if(token.invocations?.includes('influence')&&['обман','убеждение'].includes(key)&&!token.origin?.trained.includes(attribute))return (token.attributes['Харизма']??0)+2+Math.floor(((token.level??1)-1)/4);
 const value=Object.entries(token.attributes).find(([name])=>name.toLowerCase()===key)?.[1];
 if(value!==undefined)return value;
 if(key==='медицина'&&token.medicineBonus!=null)return token.medicineBonus;
 if(['внимательность','внимание','восприятие'].includes(key)){
  return token.attributes['Восприятие']??token.attributes['Внимание']??token.attributes['Внимательность']??token.attributes['Мудрость']??0;
 }
 const ability=Object.entries(skills).find(([name])=>name.toLowerCase()===key)?.[1];
 return ability?token.attributes[ability]??0:0;
}
