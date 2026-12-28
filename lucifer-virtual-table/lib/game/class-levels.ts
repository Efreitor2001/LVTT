import type {Token} from './types';
export const classNames:Record<string,string>={barbarian:'Варвар',bard:'Бард',fighter:'Воин',wizard:'Волшебник',druid:'Друид',cleric:'Жрец',
 warlock:'Колдун',monk:'Монах',paladin:'Паладин',rogue:'Плут',ranger:'Следопыт',sorcerer:'Чародей'};
export const invocationNames:Record<string,string>={
 agonizing:'Мучительный взрыв · Харизма к урону Мистического заряда',spear:'Мистическое копьё · дальность Мистического заряда 300 футов',
 devil:'Дьявольский взор · зрение в темноте на 120 футов',runes:'Глаза хранителя рун · читать письмена',
 influence:'Обманчивое влияние · владение Обманом и Убеждением',chain:'Глас хозяина цепи · речь через фамильяра',
 armor:'Доспех теней · Доспехи мага',mask:'Маска многих лиц · Маскировка',beasts:'Речь зверей · Разговор с животными',
 mist:'Туманные видения · Безмолвный образ',vigor:'Дьявольская живучесть · Псевдожизнь',
};
export const invoked:Record<string,string>={armor:'mage-armor',mask:'disguise-self',beasts:'speak-with-animals',mist:'silent-image',vigor:'false-life'};
export function invocationLimit(level:number){return [0,0,2,2,3,3,4,4,4,5,5,5,6,6,6,7,7,7,8,8,8][level]??0;}
export function levelsOf(t:Token):Record<string,number>{
 return t.levels??(t.classId?{[t.classId]:t.level??1}:{});
}
export function rank(t:Token,id:string){
 return levelsOf(t)[id]??0;
}
export function spendSlot(t:Token,n:number){
 if(t.pact?.level===n&&t.pact.spent<t.pact.max)t.pact.spent++;
 t.spellSlots![n]--;
}
export function regainPact(t:Token){
 const p=t.pact;
 if(!p||!p.spent)return;
 t.spellSlots={...t.spellSlots,[p.level]:(t.spellSlots?.[p.level]??0)+p.spent};p.spent=0;
}
