import type {Macro,Token,WorldState} from './types';
import {abilityFormula,weaponStats} from './equipment';
import {attributeModifier} from './tokens';

export const maxMacros = 30;
export const defaultMacros: Macro[] = [
 {id:'attack',name:'Атака',formula:'1d20+4'},
 {id:'damage',name:'Урон',formula:'2d6+3'},
 {id:'advantage',name:'Преимущество',formula:'2d20kh1'},
 {id:'perception',name:'Внимательность',formula:'1d20+2'},
 {id:'percent',name:'Процентная',formula:'1d100'},
];

function checkFormula(modifier:number){
 return '1d20' + (modifier>0 ? '+'+modifier : modifier<0 ? String(modifier) : '');
}

export function macrosForToken(state:WorldState,token:Token):Macro[]{
 const macros=new Map(state.macros.map(macro=>[macro.id,macro]));
 if(state.system.id==='d20'){
  const gear=weaponStats(token);
  const formulas=new Map([
   ['attack',abilityFormula(token,'Атака',checkFormula(gear?.attackBonus??token.attackBonus??4))],
   ['damage',gear?.damage[0]?.dice||token.damage?.trim()||'1d8+2'],
   ['perception',abilityFormula(token,'Внимательность',checkFormula(attributeModifier(token,'Внимательность')))],
  ]);
  for(const template of defaultMacros){
   const macro=macros.get(template.id),formula=formulas.get(template.id);
   const legacy=template.id==='perception'&&macro?.name==='Внимание';
   if(macro&&(macro.name===template.name||legacy)&&macro.formula===template.formula&&formula)macros.set(template.id,{...macro,name:template.name,formula});
  }
 }
 for(const macro of token.macros??[]){
  if('removed' in macro)macros.delete(macro.id);
  else macros.set(macro.id,macro);
 }
 return [...macros.values()];
}
