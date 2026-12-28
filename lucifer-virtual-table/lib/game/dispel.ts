import {rank} from './class-levels';
import {visibleFear} from './condition-sources';
import {rollDice} from './dice';
import {abilityFormula} from './equipment';
import {conditionKey} from './srd-ru';
import {clearConcentration} from './vitality';
import type {BattleAction,CombatEffect} from './combat-types';
import type {Scene,Token} from './types';

type Result=CombatEffect['results'][number];

export function dispel(scene:Scene,actor:Token,target:Token,action:BattleAction,zone:boolean,random:(sides:number)=>number):Result{
 const result:Result={id:zone?actor.id:target.id,hit:true,amount:0,rolls:[]};
 const checks=new Map<string,boolean>();
 const bonus=(action.checkBonus??0)+(rank(actor,'bard')>=2?Math.floor((2+Math.floor(((actor.level??1)-1)/4))/2):0);
 function succeeds(key:string,level:number){
  if(level<=action.level)return true;
  const prior=checks.get(key);
  if(prior!==undefined)return prior;
  const roll=rollDice(abilityFormula(actor,'Магия','1d20+'+bonus,visibleFear(scene,actor)),[],[],random);
  result.rolls.push(roll);
  const success=roll.total>=10+level;
  checks.set(key,success);
  return success;
 }
 if(zone&&target.spellZone){
  const effect=target.spellZone;
  const level=effect.spellLevel??effect.pulse?.slot;
  if(level===undefined){result.detail='Уровень зоны задаёт мастер';return result;}
  const ended=succeeds(effect.id,level);
  if(ended)clearConcentration(scene,target);
  result.detail=ended?'Магическая зона рассеяна':'Магическая зона сохранилась · Сл '+(10+level);
  return result;
 }
 const ended=new Set<string>(),resisted=new Set<string>();
 function removed(effect:{sourceId:string;spellId?:string;spellLevel?:number}){
  if(!effect.spellId||effect.spellLevel===undefined)return false;
  const key=effect.sourceId+':'+effect.spellId;
  if(succeeds(key,effect.spellLevel)){ended.add(key);return true;}
  resisted.add(key);return false;
 }
 if(target.timedEffects)target.timedEffects=target.timedEffects.filter(effect=>!removed(effect));
 if(target.statusEffects){
  const expired=target.statusEffects.filter(removed);
  target.statusEffects=target.statusEffects.filter(effect=>!expired.includes(effect));
  target.conditions=target.conditions.filter(name=>!expired.some(effect=>conditionKey(effect.condition)===conditionKey(name))||
   target.statusEffects?.some(effect=>conditionKey(effect.condition)===conditionKey(name)));
 }
 if(target.shieldUntilTurn&&removed({sourceId:target.id,spellId:'spell:shield',spellLevel:target.shieldLevel??1})){
  target.shieldUntilTurn=false;delete target.shieldLevel;
 }
 result.detail=ended.size||resisted.size?`Заклинаний рассеяно ${ended.size}, осталось ${resisted.size}`:'На цели нет учтённых эффектов заклинаний';
 return result;
}
