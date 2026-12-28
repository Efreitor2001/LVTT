import type {RollGroup,RollItem,RollResult,RollSelection} from './types';

export type NaturalRoll = 'high' | 'low';
export const naturalRollLabels:Record<NaturalRoll,string>={high:'Натуральная 20',low:'Натуральная 1'};
export const rollSelectionLabels:Record<RollSelection,string>={advantage:'Преимущество',disadvantage:'Помеха'};

export function d20Selection(modifier:string):RollSelection|undefined {
 if(modifier==='kh'||modifier==='dl')return 'advantage';
 if(modifier==='kl'||modifier==='dh')return 'disadvantage';
}

export function naturalRoll(group:RollGroup,item:RollItem):NaturalRoll|undefined {
 if(item.dropped||item.rerolled||!/^\d+d0*20$/i.test(group.notation))return;
 if(item.value===20)return 'high';
 if(item.value===1)return 'low';
}

export function rollSelections(roll:RollResult) {
 // Stored results from earlier versions only contain the formula and dropped flags.
 const legacy=roll.groups.length===1?/^0*2d0*20(kh|kl|dh|dl)0*1(?:[+-]\d+)*$/i.exec(roll.formula.replace(/\s/g,''))?.[1]:undefined;
 return roll.groups.map(group=>{
  const selection=group.selection??(legacy?d20Selection(legacy.toLowerCase()):undefined);
  if(!selection||!/^2d0*20$/i.test(group.notation))return;
  const items=group.items.filter(item=>!item.rerolled);
  if(items.length!==2||items.filter(item=>!!item.dropped).length!==1)return;
  return selection;
 });
}

export function naturalRolls(roll:RollResult):NaturalRoll[] {
 const results=new Set<NaturalRoll>();
 for(const group of roll.groups)for(const item of group.items){
  const result=naturalRoll(group,item);
  if(result)results.add(result);
 }
 return [...results];
}
