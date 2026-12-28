import type {Scene,Token,WorldState} from './types';
import {elapseSpell} from './magic-effects';
import {regainPact} from './class-levels';
import {GameError} from './errors';
import {clearConcentration,healToken} from './vitality';
import {rollDice} from './dice';

export function hitDie(token:Token) {
 if(token.classId==='barbarian')return 12;
 if(['fighter','paladin','ranger'].includes(token.classId??''))return 10;
 if(['sorcerer','wizard'].includes(token.classId??''))return 6;
 return 8;
}

export const potions={
 healing:{name:'Зелье лечения',dice:'2d4+2'},greater:{name:'Зелье большого лечения',dice:'4d4+4'},
 superior:{name:'Зелье превосходного лечения',dice:'8d4+8'},supreme:{name:'Зелье высшего лечения',dice:'10d4+20'},
};

export function elapsedTime(token:Token,hours:number){
 delete token.shortRest;
 if(hours>0){
  if(token.torch)token.torch=Math.max(0,token.torch-hours*60);
  delete token.inspirationMinutes;delete token.inspirationDie;delete token.rage;
  if(token.wildShape&&(token.wildShape.hours-=hours)<=0)delete token.wildShape;
 }
 if(token.recoveryWait)token.recoveryWait=Math.max(0,token.recoveryWait-hours);
 if(token.hoursSinceLongRest!==undefined)token.hoursSinceLongRest=Math.min(24,token.hoursSinceLongRest+hours);
}
export function longRestWait(token:Token){
 return Math.max(0,16-(token.hoursSinceLongRest??24));
}
export function rest(state:WorldState,scene:Scene,token:Token,kind:unknown,spend=true,classId=token.classId) {
 if(state.combat.active||token.hp<=0)throw new GameError('Отдых доступен вне боя при положительном здоровье');
 const level=token.level??1,spent=token.spentHitDice??0;
 if(kind==='short'||kind==='die'){
  if(kind==='short'){
   elapsedTime(token,1);elapseSpell(scene,token,600);
   token.shortRest=true;
   for(const i of token.inventory??[])if(i.magic?.refresh==='short')i.magic.charges=i.magic.max;
   for(const [key,used] of Object.entries(token.expended??{}))if(used.recharge)delete token.expended![key];
   if(token.pact)regainPact(token);
   else if(token.classId==='warlock'&&token.maxSpellSlots)token.spellSlots={...token.maxSpellSlots};
   delete token.lastRecovery;
   if(!spend)return;
  }else if(!token.shortRest)throw new GameError('Сначала завершите короткий отдых');
  if(spent>=level)throw new GameError('Не осталось костей хитов');
  if(token.hp>=token.maxHp)throw new GameError('Здоровье уже восстановлено');
  const con=token.attributes['Телосложение']??0;
  if(token.levels){
   if(!classId||!Object.hasOwn(token.levels,classId))throw new GameError('Выберите класс');
   const used=token.spentDiceByClass??={[token.classId!]:spent};
   if((used[classId]??0)>=token.levels[classId])throw new GameError('Кости хитов этого класса потрачены');
   used[classId]=(used[classId]??0)+1;
  }
  const roll=rollDice('1d'+hitDie({...token,classId})+(con>=0?'+':'')+con);
  const healed=healToken(token,Math.max(0,roll.total));
  token.lastRecovery={name:'Кость хитов',roll,healed};
  token.spentHitDice=spent+1;
  return;
 }
 if(kind!=='long')throw new GameError('Выберите вид отдыха');
 if(state.system.id==='d20'&&longRestWait(token)>0)
  throw new GameError('Долгий отдых даёт эффект раз в 24 часа. До начала следующего отдыха осталось '+longRestWait(token)+' ч.');
 elapsedTime(token,8);
 delete token.wildShape;
 token.hoursSinceLongRest=0;
 token.canPrepare=true;delete token.preparedClasses;
 for(const i of token.inventory??[])if(i.magic&&i.magic.refresh!=='none')i.magic.charges=i.magic.max;
 delete token.expended;
 delete token.shortRest;
 token.lastRecovery={name:'Долгий отдых',healed:healToken(token,token.maxHp)};
 if(token.pact)token.pact.spent=0;
 token.tempHp=0;
 token.spentHitDice=Math.max(0,spent-Math.max(1,Math.floor(level/2)));
 if(token.spentDiceByClass){
  let left=spent-token.spentHitDice;
  for(const key of Object.keys(token.spentDiceByClass).sort((a,b)=>hitDie({...token,classId:b})-hitDie({...token,classId:a}))){
   const recovered=Math.min(left,token.spentDiceByClass[key]);left-=recovered;token.spentDiceByClass[key]-=recovered;
  }
 }
 if(token.maxSpellSlots)token.spellSlots={...token.maxSpellSlots};
 clearConcentration(scene,token);
 token.shieldUntilTurn=false;
 token.conditions=token.conditions.filter(condition=>condition!=='Уклонение'&&!token.statusEffects?.some(effect=>effect.condition===condition));
 token.statusEffects=[];
}
