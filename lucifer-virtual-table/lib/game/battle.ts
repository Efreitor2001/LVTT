import {applyMetamagic,elapseSpell,startMagic} from './magic-effects';
import {rank,spendSlot} from './class-levels';
import {consumeAmmo} from './treasury';
import {extraAttacks} from './tactics';
import {intercept,enemies,canReact} from './reactions';
import {pointOnFloor,spatialClear,spatialDistance,worldPoint,type SpatialPoint} from './floor-geometry';
import {finisherClass} from './finishers';
import {abilityFormula,armorClass,wearsMetalArmor,weaponStats} from './equipment';
import {attributeModifier} from './tokens';
import {mapSize} from './map-space';
import {floorMap,floorOf,groundFloor,hasFloor} from './floors';
import type {Scene, WorldState, Token, Member, Command, RollResult} from './types';
import type {BattleAction, CombatEffect} from './combat-types';
import {adjudicationSchema,guardianChoicesSchema} from './validation';
import {positionedZone,pulseRule,zonePassage} from './spell-zones';
import {actionVisual,featureVisual,spellVisual} from './combat-visuals';
import {activeRollEffects,addSpellEffect,consumeTimedEffect,expireTimedEffects,hasTimedEffect,spellEffects} from './timed-effects';
import {charmedBy,visibleFear} from './condition-sources';
import {conditionKey} from './srd-ru';
import {dispel} from './dispel';
import {GameError} from './errors';
import {rollDice, secureInt} from './dice';
import {activeCombatToken, grantDash, mapDistance, movementLeft,walkingSpeed} from './movement';
import {sightDistance,visibleOnMap, segmentClear} from './vision';
import {areaCoverage, areaTemplate, feetToScene} from './area';
import {
  applyDeathSave, cannotMove, clearConcentration, damageToken, deathSaves,
  blinded, poisoned, restrained, petrified, invisible, healToken, incapacitated, isProne, isUnconscious, putDown, removeProne, vitalityLabel,
} from './vitality';

export const abilityNames: Record<string, string> = {str: 'Сила', dex: 'Ловкость', con: 'Телосложение', int: 'Интеллект', wis: 'Мудрость', cha: 'Харизма'};
const colors: Record<string, string> = {fire: '#ff914d', cold: '#8fddff', lightning: '#c6adff', healing: '#91e4b3', necrotic: '#bc8ae6', radiant: '#ffe9a3', acid: '#b8dd68', poison: '#9bc77d', force: '#d7b2ff', slash: '#f4d3ad', shield: '#88c8ed'};
const paralyzed = (token: Token) => token.conditions.some(c => /^(paralyzed|парализован(?:ный)?)$/i.test(c));
const stunned = (token: Token) => token.conditions.some(c => /^(stunned|ошеломл[её]н(?:ный)?)$/i.test(c));
const dodging = (token: Token) => token.conditions.includes('Уклонение') && !incapacitated(token) && !cannotMove(token) && (token.speed ?? 9) > 0;
const activeScene = (state: WorldState) => state.scenes.find(s => s.id === state.activeScene)!;

export function savingBonus(token: Token, ability: string) {
  return token.saves?.[ability] ?? token.attributes[abilityNames[ability] ?? ability] ?? 0;
}

function addEffect(state: WorldState, effect: CombatEffect) {
  state.combat.effects = [...(state.combat.effects ?? []).slice(-19), effect];
}

export function pendingDeathSave(state: WorldState) {
  const id = state.combat.deathSavePending;
  if (!state.combat.active || !id || activeCombatToken(state) !== id) return null;
  const actor = activeScene(state).tokens.find(t => t.id === id);
  return actor && deathSaves(actor)?.status === 'dying' ? actor : null;
}

export function markDeathSave(state: WorldState) {
  delete state.combat.deathSavePending;
  if (state.system.id !== 'd20') return;
  const scene = activeScene(state), actor = scene.tokens.find(t => t.id === activeCombatToken(state));
  if (!actor || deathSaves(actor)?.status !== 'dying') return;
  if (!actor.deathSaves) putDown(actor, scene, 'dying');
  state.combat.deathSavePending = actor.id;
}

function rollDeathSave(state: WorldState, actor: Token, random: (sides: number) => number) {
  const roll = rollDice('1d20'+activeRollEffects(actor), [], [], random);
  applyDeathSave(actor, activeScene(state), roll.groups[0].items[0].value, roll.total, random);
  delete state.combat.deathSavePending;
  const result = deathSaves(actor);
  const detail = result?.status === 'dying'
    ? 'Успехи ' + result.successes + ' / 3 · провалы ' + result.failures + ' / 3'
    : result ? vitalityLabel(actor) : 'Восстановлен 1 хит';
  const point = {x: actor.x, y: actor.y};
  addEffect(state, {
    id: crypto.randomUUID(), name: 'Спасбросок от смерти', kind: 'death-save',
    actorId: actor.id, targetIds: [actor.id], from: point, to: point, radius: 0, color: '#e9b881', floorId:floorOf(actor),
    visual:{style:'mend',tone:'ash',toZ:actor.altitude},createdAt: Date.now(),
    results: [{id: actor.id, hit: roll.total >= 10, amount: result ? 0 : -1, detail, rolls: [roll]}],
  });
}

export function rechargeActions(actor:Token,random:(sides:number)=>number=secureInt){
 for(const [key,used] of Object.entries(actor.expended??{})){
  if(typeof used.recharge==='number'&&random(6)>=used.recharge)delete actor.expended![key];
 }
}

export function beginTurn(state: WorldState,random:(sides:number)=>number=secureInt) {
  const id = state.combat.order[state.combat.turn];
  delete state.combat.currentTokenId;
  delete state.combat.spellTurn;
  delete state.combat.surged;
  for(const token of activeScene(state).tokens){
    delete token.lastStrike;delete token.sneakUsed;delete token.flurry;
    if(token.id===id)delete token.reckless;
  }
  if(state.combat.tactics){
    delete state.combat.tactics.disengaged;
    delete state.combat.tactics.weaponUsed;
    if(id){
      delete state.combat.tactics.ready?.[id];
      delete state.combat.tactics.readyWeapon?.[id];
      delete state.combat.tactics.help?.[id];
    }
  }
  if (!id) return;
  state.combat.movement = {...state.combat.movement, [id]: 0};
  state.combat.actions = {...state.combat.actions, [id]: false};
  state.combat.bonus = {...state.combat.bonus, [id]: false};
  state.combat.reactions = {...state.combat.reactions, [id]: false};
  state.combat.dash = {...state.combat.dash, [id]: 0};
  if(state.combat.dashUses)delete state.combat.dashUses[id];
  state.combat.attacksRemaining = {...state.combat.attacksRemaining, [id]: 0};
  if(state.combat.legendary)delete state.combat.legendary.spent[id];
  const actor = activeScene(state).tokens.find(t => t.id === id);
  if (actor) {
    expireTimedEffects(activeScene(state),id,'start');
    if(actor.readiedSpell)clearConcentration(activeScene(state),actor);
    rechargeActions(actor,random);
    actor.shieldUntilTurn = false;
    delete actor.shieldLevel;
    actor.conditions = actor.conditions.filter(c => c !== 'Уклонение');
    resolveZonePulses(state,actor,undefined,random);
  }
  markDeathSave(state);
}

export function lairCards(state:WorldState){
 const lair=activeScene(state).lair,last=state.combat.lair?.last;
 if(!lair)return [];
 return (state.workshop?.cards??[]).filter(card=>card.type==='lair'&&lair.cards.includes(card.id)
   &&(card.allowRepeat||last?.id!==card.id||last.round!==state.combat.round-1));
}

function lairActor(state:WorldState){
 const scene=activeScene(state);
 return scene.tokens.find(actor=>actor.id===scene.lair?.actorId&&state.combat.order.includes(actor.id)
  &&!actor.reserve&&!incapacitated(actor)&&!state.combat.tactics?.surprised?.includes(actor.id));
}

function openLair(state:WorldState,window:NonNullable<NonNullable<WorldState['combat']['lair']>['window']>){
 if(state.system.id!=='d20'||!activeScene(state).lair||state.combat.lair?.round===state.combat.round)return false;
 state.combat.lair={round:state.combat.round,last:state.combat.lair?.last};
 if(!lairActor(state)||!lairCards(state).length)return false;
 state.combat.lair.window=window;
 delete state.combat.deathSavePending;
 return true;
}

export function beginFirstTurn(state:WorldState,random=secureInt){
 const current=activeScene(state).tokens.find(t=>t.id===state.combat.order[0]);
 if(!current||current.initiative<20&&openLair(state,'start-combat'))return;
 expireTimedEffects(activeScene(state),current.id,'start');
 rechargeActions(current,random);
 resolveZonePulses(state,current,undefined,random);
 markDeathSave(state);
}

function beginScheduledTurn(state:WorldState,random:(sides:number)=>number){
 const current=activeScene(state).tokens.find(t=>t.id===state.combat.order[state.combat.turn]);
 if(current&&current.initiative<20&&openLair(state,'start-turn'))return;
 beginTurn(state,random);
}

function finishTurn(state:WorldState,random:(sides:number)=>number){
  const scene = activeScene(state), previous = scene.tokens.find(t => t.id === activeCombatToken(state));
  const pending = pendingDeathSave(state);
  if(previous)elapseSpell(scene,previous,1);
  if(previous?.rage){
    if(--previous.rage.rounds<=0||isUnconscious(previous)||!previous.rage.active&&(previous.level??0)<15)delete previous.rage;
    else previous.rage.active=false;
  }
  if(previous?.turned&&--previous.turned<=0){delete previous.turned;previous.conditions=previous.conditions.filter(c=>c!=='Изгнан');}
  if(previous)for(const t of scene.tokens)if(t.stunnedBy===previous.id&&t.statusEffects?.every(e=>e.condition!=='Ошеломлён')!==false){
    delete t.stunnedBy;t.conditions=t.conditions.filter(c=>c!=='Ошеломлён');
  }
  if(previous&&state.combat.tactics?.surprised)state.combat.tactics.surprised=state.combat.tactics.surprised.filter(id=>id!==previous.id);
  if(pending&&state.combatRules?.deathSaveOnPass!==false)rollDeathSave(state,pending,random);
  if (previous?.statusEffects) {
    const removed = previous.statusEffects.filter(effect => {
      if(effect.manual)return false;
      if (--effect.rounds <= 0) return true;
      if (!effect.saveAbility || deathSaves(previous)?.status === 'dead') return false;
      return saveAgainst(previous, effect.saveAbility, effect.saveDC ?? 12, random, state.system.id === 'd20').saved;
    });
    previous.statusEffects = previous.statusEffects.filter(e => !removed.includes(e));
    previous.conditions = previous.conditions.filter(c => !removed.some(e => conditionKey(e.condition) === conditionKey(c))
      || previous.statusEffects?.some(e => conditionKey(e.condition) === conditionKey(c)));
  }
  if(previous)expireTimedEffects(scene,previous.id,'end');
}

function advanceTurn(state:WorldState,random:(sides:number)=>number){
  const scene=activeScene(state);
  if(state.combat.legendary)delete state.combat.legendary.window;
  for (let i = 0; i < state.combat.order.length; i++) {
    if(state.combat.turn+1>=state.combat.order.length&&openLair(state,'end-round'))return;
    state.combat.turn++;
    if (state.combat.turn >= state.combat.order.length) {
      state.combat.turn = 0;
      state.combat.round++;
    }
    const actor = scene.tokens.find(t => t.id === state.combat.order[state.combat.turn]);
    if (actor && (state.system.id !== 'd20' || deathSaves(actor)?.status !== 'dead')) {
      beginScheduledTurn(state,random);
      return;
    }
  }
  state.combat.active = false;
  delete state.combat.deathSavePending;
}

export function legendaryPoints(state:WorldState,actor:Token){
 return Math.max(0,(actor.legendaryMax??0)-(state.combat.legendary?.spent[actor.id]??0));
}

export function legendaryActors(state:WorldState,after:string){
 return activeScene(state).tokens.filter(actor=>actor.id!==after&&!actor.reserve&&!incapacitated(actor)
  &&state.combat.order.includes(actor.id)&&!state.combat.tactics?.surprised?.includes(actor.id)
  &&!state.combat.legendary?.window?.used.includes(actor.id)&&legendaryPoints(state,actor)>0);
}

export function nextTurn(state: WorldState, random: (sides: number) => number = secureInt) {
 if(state.combat.lair?.window)throw new GameError('Сначала разрешите действие логова',409);
 if(state.combat.legendary?.window){advanceTurn(state,random);return;}
 const previous=activeCombatToken(state);
 finishTurn(state,random);
 if(previous&&state.system.id==='d20'&&legendaryActors(state,previous).length){
  (state.combat.legendary??={spent:{}}).window={after:previous,used:[]};
  return;
 }
 advanceTurn(state,random);
}

export function resolveLair(state:WorldState,command:Command,random=secureInt){
 const phase=state.combat.lair;
 if(!state.combat.active||!phase?.window)throw new GameError('Сейчас нет действия логова',409);
 const scene=activeScene(state);
 if(command.skip!==true){
  const actor=lairActor(state),card=lairCards(state).find(item=>item.id===command.id);
  if(!actor||!card)throw new GameError('Действие логова недоступно',403);
  const ids=Array.isArray(command.targetIds)?[...new Set(command.targetIds)]:[];
  const targets=scene.tokens.filter(target=>ids.includes(target.id)&&!target.reserve&&deathSaves(target)?.status!=='dead');
  if(targets.length!==ids.length||card.formula&&!targets.length)throw new GameError('Выберите доступные цели действия логова');
  const type=card.damageType??'force', shared=card.formula?rollDice(card.formula,[],[],random):undefined;
  const results=targets.map(target=>{
   const check=card.saveAbility?saveAgainst(target,card.saveAbility,card.dc,random,true,state.combat.tactics?.cover?.[target.id]):undefined;
   let amount=shared?Math.max(0,shared.total):0;
   if(check?.saved)amount=card.halfOnSave?Math.floor(amount/2):0;
   if(target.immunities?.includes(type))amount=0;
   if(target.resistances?.includes(type)||petrified(target))amount=Math.floor(amount/2);
   if(target.vulnerabilities?.includes(type))amount*=2;
   const rolls=[...check?.roll?[check.roll]:[],...shared?[shared]:[]];
   damageToken(target,scene,amount,{d20:true,random});
   const concentration=concentrationSave(scene,target,amount,random);
   if(concentration)rolls.push(concentration);
   return {id:target.id,hit:!check?.saved||amount>0,saved:check?.saved,amount,rolls,
    detail:card.saveAbility?abilityNames[card.saveAbility]+' · Сл '+card.dc:undefined};
  });
  const point={x:actor.x,y:actor.y};
  const to=targets[0]?{x:targets[0].x,y:targets[0].y}:point;
  addEffect(state,{id:crypto.randomUUID(),name:card.name,kind:'lair',actorId:actor.id,targetIds:targets.map(t=>t.id),
   from:point,to,floorId:floorOf(actor),radius:0,color:colors[type]??'#cba5ff',
   visual:actionVisual({id:'lair',name:card.name,description:card.body,damage:card.formula?[{dice:card.formula,type}]:[],
    cost:'action',kind:'save',range:0,effect:type,level:0,automated:true}),createdAt:Date.now(),results});
  phase.last={id:card.id,round:phase.round};
 }
 const window=phase.window;
 delete phase.window;
 if(window==='end-round')advanceTurn(state,random);
 else if(window==='start-combat')beginFirstTurn(state,random);
 else beginTurn(state,random);
}

export function removeCombatant(state:WorldState,id:string) {
  const combat=state.combat,index=combat.order.indexOf(id);
  expireTimedEffects(activeScene(state),id);
  if(index<0)return;
  combat.order.splice(index,1);
  if(!combat.order.length){
    combat.active=false;
    combat.turn=0;
    delete combat.currentTokenId;
    delete combat.deathSavePending;
  }else if(index<combat.turn){
    combat.turn--;
  }else if(index===combat.turn&&combat.active){
    combat.turn--;
    combat.currentTokenId=null;
    if(combat.deathSavePending===id)delete combat.deathSavePending;
    advanceTurn(state,secureInt);
  }
}

function actingToken(state: WorldState, member: Member, command: Command, exploration=false) {
  const actor = activeScene(state).tokens.find(t => t.id === command.actorId);
  if (!actor || actor.reserve) throw new GameError('Персонаж не найден');
  if (member.role !== 'gm' && actor.ownerId !== member.userId) throw new GameError('Это чужой персонаж', 403);
  if (state.paused && member.role !== 'gm') throw new GameError('Игра приостановлена', 403);
  if (!state.combat.active&&!exploration) throw new GameError('Сначала начните бой');
  return actor;
}

export function performBasicAction(state: WorldState, member: Member, command: Command, random = secureInt) {
  const actor = actingToken(state, member, command);
  if (activeCombatToken(state) !== actor.id) throw new GameError('Сейчас ход другого участника', 403);
  const pending = pendingDeathSave(state);
  if (command.type === 'combat.death-save') {
    if (!pending) throw new GameError('Спасбросок от смерти на этом ходу не требуется', 403);
    rollDeathSave(state, actor, random);
    return;
  }
  if (command.type === 'combat.end-turn') {
    if(state.combat.legendary?.window)throw new GameError('Ведущий завершает окно легендарных действий',409);
    if (pending) throw new GameError('Сначала совершите спасбросок от смерти', 403);
    nextTurn(state, random);
    return;
  }
  if (command.type === 'combat.stand') {
    if (!isProne(actor) || cannotMove(actor)) throw new GameError('Персонаж сейчас не может встать', 403);
    const cost = walkingSpeed(actor)/2;
    if (!cost || movementLeft(state, actor) < cost) throw new GameError('Чтобы встать, нужно потратить половину скорости', 403);
    state.combat.movement = {...state.combat.movement, [actor.id]: (state.combat.movement?.[actor.id] ?? 0) + cost};
    removeProne(actor);
    basicActionEffect(state,actor,'stand','Подъём');
    return;
  }
  if (incapacitated(actor)) throw new GameError('Персонаж сейчас не может действовать', 403);
  if (state.combat.actions?.[actor.id]) throw new GameError('Действие на этом ходу уже потрачено', 403);
  state.combat.actions = {...state.combat.actions, [actor.id]: true};
  if(command.type==='combat.disengage'){
   (state.combat.tactics??={}).disengaged=actor.id;
   basicActionEffect(state,actor,'disengage','Отход');
  }
  if (command.type === 'combat.dash') {
    grantDash(state.combat,actor);
    basicActionEffect(state,actor,'dash','Рывок');
  }
  if(command.type==='combat.dodge'){
   if(!actor.conditions.includes('Уклонение'))actor.conditions.push('Уклонение');
   basicActionEffect(state,actor,'dodge','Уклонение');
  }
}

function basicActionEffect(state:WorldState,actor:Token,key:string,name:string){
 const point={x:actor.x,y:actor.y};
 addEffect(state,{id:crypto.randomUUID(),name,kind:'tactic',actorId:actor.id,targetIds:[actor.id],from:point,to:point,
  floorId:floorOf(actor),radius:0,color:'#e0bd91',createdAt:Date.now(),results:[],
  visual:{...featureVisual(key),toZ:actor.altitude}});
}

export function savingDice(target:Token,ability:string,magical=false){
  if ((ability === 'str' || ability === 'dex') && (isUnconscious(target) || paralyzed(target) || stunned(target) || petrified(target))) return null;
  const advantage = ability === 'dex' && dodging(target)||ability==='str'&&!!target.rage||magical&&!!target.magicResistance;
  const disadvantage = ability === 'dex' && restrained(target)||(target.exhaustion??0)>=3;
  return advantage === disadvantage ? '1d20' : advantage ? '2d20kh1' : '2d20kl1';
}

const adjudicatedDice={normal:'1d20',advantage:'2d20kh1',disadvantage:'2d20kl1'} as const;

function saveAgainst(target: Token, ability: string, dc: number, random: (sides: number) => number, d20: boolean, cover=0,die?:keyof typeof adjudicatedDice,magical=false) {
  const dice=die?adjudicatedDice[die]:d20?savingDice(target,ability,magical):'1d20';
  if(!dice)return {saved:false};
  const roll = rollDice(dice + '+' + (savingBonus(target, ability)+(ability==='dex'?cover:0))+(d20?activeRollEffects(target):''), [], [], random);
  return {saved: roll.total >= dc, roll};
}

function targetPoint(command: Command): SpatialPoint | undefined {
  const point = command.point as Partial<SpatialPoint> | undefined;
  return point && typeof point.x === 'number' && typeof point.y === 'number' && Number.isFinite(point.x) && Number.isFinite(point.y)
    ? {x: point.x, y: point.y,floorId:typeof point.floorId==='string'?point.floorId:undefined} : undefined;
}

function threatened(location:Scene,actor:Token){
 const side=actor.faction??(actor.portrait==='enemy'?'hostile':'party');
 if(side==='neutral'||invisible(actor))return false;
 const map=floorMap(location,floorOf(actor));
 return location.tokens.some(other=>{
  const opponent=other.faction??(other.portrait==='enemy'?'hostile':'party');
  if(opponent===side||opponent==='neutral'||other.reserve||other.hidden||incapacitated(other)||blinded(other))return false;
  const spatial=floorOf(actor)!==floorOf(other)||!!actor.altitude||!!other.altitude;
  const distance=spatial?spatialDistance(location,actor,other):mapDistance(map,actor,other,true);
  return distance<=feetToScene(map,5)+.01&&(spatial?spatialClear(location,other,actor,'vision'):segmentClear(map,other,actor,'vision'));
 });
}

export function spellTurnProblem(state:WorldState,actor:Token,action:BattleAction){
 if(state.system.id!=='d20'||!action.id.startsWith('spell:'))return;
 const used=state.combat.spellTurn?.[actor.id];
 if(used==='bonus'&&(action.level>0||action.cost!=='action')||used==='other'&&action.cost==='bonus')
  return 'В один ход с заклинанием бонусным действием можно наложить только заговор со временем накладывания 1 действие.';
}

function spellAudience(member:Member,command:Command,resuming:boolean){
 const value=command.audience;
 const recipient=resuming?command.castPrivateTo:value==='blind'?'gm':value==='gm'&&member.role!=='gm'?member.userId:value;
 return typeof recipient==='string'&&recipient!=='all'?recipient:undefined;
}

function spendActionUses(actor:Token,action:BattleAction,ritual=false){
 const used=actor.expended?.[action.id]?.spent??0;
 if(action.uses&&used>=action.uses)throw new GameError(action.recharge?'Действие ещё не перезарядилось':'Использования закончились до долгого отдыха',403);
 if(action.level>0&&!action.innate&&!ritual){
  if(!(actor.spellSlots?.[String(action.level)]??0))throw new GameError('Нет ячеек этого уровня',403);
  actor.maxSpellSlots??={...actor.spellSlots};
  spendSlot(actor,action.level);
 }
 if(action.uses)(actor.expended??={})[action.id]={spent:used+1,recharge:action.recharge};
}

function verbalBlocked(location:Scene,actor:Token,action:BattleAction){
 return action.verbal&&(actor.conditions.includes('Немота')||location.tokens.some(t=>t.concentration==='spell:silence'&&t.spellZone&&
   spatialDistance(location,actor,t.spellZone)<=t.spellZone.radius&&spatialClear(location,actor,t.spellZone,'movement')));
}

export function readySpell(state:WorldState,member:Member,command:Command,resuming=false){
 const actor=actingToken(state,member,command),scene=activeScene(state),action=structuredClone(command.resolvedAction) as BattleAction|undefined;
 const trigger=typeof command.prepareText==='string'?command.prepareText.trim():'';
 if(state.system.id!=='d20'||!action?.id.startsWith('spell:')||action.cost!=='action'||action.longCast||action.ritualOnly||!trigger||trigger.length>200)
  throw new GameError('Укажите условие и заклинание со временем накладывания в одно действие');
 if(!resuming){
  if(activeCombatToken(state)!==actor.id||state.combat.actions?.[actor.id]||incapacitated(actor)||actor.rage||actor.wildShape&&(actor.level??1)<18)
   throw new GameError('Подготовить заклинание сейчас нельзя',403);
  if(verbalBlocked(scene,actor,action))throw new GameError('Для заклинания нужен вербальный компонент. Покиньте зону тишины');
  const problem=spellTurnProblem(state,actor,action);
  if(problem)throw new GameError(problem,403);
  spendActionUses(actor,action);
  (state.combat.actions??={})[actor.id]=true;
  if(action.level>0)(state.combat.spellTurn??={})[actor.id]='other';
  clearConcentration(scene,actor);
  if(intercept(state,actor,action,[],undefined,false,{prepareText:trigger}))return;
 }
 actor.concentration='ready:'+action.id;
 actor.readiedSpell={action,trigger,privateTo:spellAudience(member,command,resuming)};
 const point={x:actor.x,y:actor.y};
 addEffect(state,{id:crypto.randomUUID(),actorId:actor.id,targetIds:[],name:'Подготовка заклинания',kind:'tactic',floorId:floorOf(actor),
  from:point,to:point,radius:0,color:'#edbc75',visual:{style:'sigil',tone:actionVisual(action).tone,toZ:actor.altitude},
  createdAt:Date.now(),results:[],privateTo:actor.readiedSpell.privateTo});
}

function affectedBy(types:string[]|undefined,damage:string,action:Pick<BattleAction,'id'>){
 const spell=action.id.startsWith('spell:');
 return types?.some(type=>type===damage||spell&&type==='damage from spells'||
  !spell&&type.includes('from nonmagical')&&type.split(' from ')[0].split(/,? and |, /).includes(damage));
}

const moonbeam={id:'spell:moonbeam'};
const zoneTurn=(state:WorldState)=>`${state.combat.encounterId??''}:${state.combat.round}:${activeCombatToken(state)??''}`;

export function resolveZonePulses(state:WorldState,target:Token,path?:SpatialPoint[],random=secureInt){
 if(state.system.id!=='d20'||!state.combat.active||state.combatRules?.zoneTriggers===false||target.reserve||deathSaves(target)?.status==='dead')return;
 const location=activeScene(state),turn=zoneTurn(state);
 const origin=path?.[0]??target,canStart=!cannotMove(target);
 const affected=location.tokens.flatMap(caster=>{
  const zone=caster.spellZone,pulse=zone?.pulse,rule=pulseRule(caster.concentration);
  if(caster.reserve||!zone||!pulse||!rule||pulse.disabled||pulse.exempt?.includes(target.id)||path&&zone.follow&&caster.id===target.id||
      path&&pulse.entryTurn===turn&&pulse.entered?.includes(target.id))return [];
  const entry=zonePassage(location,positionedZone(zone,caster),path??[target]);
  return entry?[{caster,entry,rule,zoneId:zone.id}]:[];
 }).sort((a,b)=>a.entry.distance-b.entry.distance);
 for(const {caster,entry,rule,zoneId} of affected){
  const zone=caster.spellZone,pulse=zone?.pulse;
  if(!caster.concentration||zone?.id!==zoneId||!pulse||deathSaves(target)?.status==='dead')continue;
  if(path){
   if(pulse.entryTurn!==turn){pulse.entryTurn=turn;pulse.entered=[];}
   (pulse.entered??=[]).push(target.id);
  }
  const ability=rule.save,dice=ability?savingDice(target,ability,true):undefined;
  const save=dice&&ability?rollDice(dice+'+'+savingBonus(target,ability)+activeRollEffects(target),[],[],random):undefined;
  const saved=ability?!!save&&save.total>=pulse.dc:undefined;
  const damage=pulse.damage===undefined?rollDice(rule.dice(pulse.slot),[],[],random):undefined;
  const damageType=pulse.damageType??rule.damage,spell={id:caster.concentration};
  let amount=damage?saved?Math.floor(damage.total/2):damage.total:pulse.damage!;
  if(damage){
   if(affectedBy(target.immunities,damageType,spell))amount=0;
   if(affectedBy(target.resistances,damageType,spell)||petrified(target))amount=Math.floor(amount/2);
   if(affectedBy(target.vulnerabilities,damageType,spell))amount*=2;
  }
  damageToken(target,location,amount,{d20:true,random});
  const concentration=concentrationSave(location,target,amount,random);
  addEffect(state,{id:crypto.randomUUID(),actorId:caster.id,targetIds:[target.id],privateTo:pulse.privateTo,
   name:zone.name,kind:'zone',floorId:floorOf(entry.point),from:pointOnFloor(location,worldPoint(location,zone),floorOf(entry.point)),
   to:entry.point,radius:0,color:colors[damageType]??colors.slash,visual:{
    ...(spellVisual(caster.concentration?.slice(6)??'')??{style:'nova',tone:'arcane'}),
    ...(damageType==='necrotic'?{tone:'ash'}:{}),toZ:entry.point.altitude,
   },createdAt:Date.now(),results:[{id:target.id,
    hit:true,saved,amount,rolls:[...save?[save]:[],...damage?[damage]:[],...concentration?[concentration]:[]],
    detail:(path?'Вход в зону':'Начало хода')+(ability?' · '+abilityNames[ability]+', Сл '+pulse.dc:'')+
      (damage?'':' · Поправка мастера')}]});
  if(path&&canStart&&cannotMove(target)&&floorOf(origin)===floorOf(entry.point)&&origin.altitude===path.at(-1)?.altitude){
   target.x=entry.point.x;target.y=entry.point.y;
   return path.slice(1,entry.segment+1);
  }
 }
}

export function explorationSpell(action:BattleAction){
 return action.id.startsWith('spell:')&&action.cost!=='reaction'&&(action.kind==='heal'||action.kind==='utility'&&!action.damage.length);
}

export function projectileCount(action:BattleAction,slot:number){
 if(action.id==='spell:magic-missile')return slot+2;
 if(action.id==='spell:scorching-ray')return slot+1;
 return action.sequence?.length??1;
}

export function concentrationSave(location:Scene,target:Token,damage:number,random=secureInt){
 if(!target.concentration||damage<=0)return;
 const check=saveAgainst(target,'con',Math.max(10,Math.floor(damage/2)),random,true);
 if(!check.saved)clearConcentration(location,target);
 return check.roll;
}

export function environmentalDamage(state:WorldState,target:Token,amount:number,options:{critical?:boolean;privateTo?:string;fall?:RollResult;ignoreTemporary?:boolean}={}){
 const scene=activeScene(state),d20=state.system.id==='d20';
 damageToken(target,scene,amount,{d20,critical:options.critical,ignoreTemporary:options.ignoreTemporary});
 const save=d20?concentrationSave(scene,target,amount):undefined;
 if(!save&&!options.fall)return;
 const pos={x:target.x,y:target.y};
 addEffect(state,{id:crypto.randomUUID(),actorId:target.id,targetIds:[target.id],privateTo:options.privateTo,
  name:options.fall?'Падение':'Концентрация',kind:'environment',floorId:floorOf(target),from:pos,to:pos,
  radius:0,color:'#a6b7d2',visual:{style:options.fall?'hammer':'ward',tone:'stone',toZ:target.altitude},
  createdAt:Date.now(),results:[{id:target.id,hit:true,amount,
   rolls:[...options.fall?[options.fall]:[],...save?[save]:[]],
   detail:save?(target.concentration?'Концентрация сохранена':'Концентрация потеряна'):undefined}]});
}

type ShieldQueue=NonNullable<NonNullable<WorldState['shieldPrompt']>['pending']>;
type ResistancePrompt=NonNullable<WorldState['resistancePrompt']>;
type HitSpell=ResistancePrompt['hits'][number]['spell'];

export function resistanceUses(token:Token){
 return Math.max(0,(token.legendaryResistance??0)-(token.expended?.['legendary-resistance']?.spent??0));
}

function applyHitSpell(state:WorldState,actor:Token,target:Token,spell:HitSpell,privateTo?:string){
 const scene=activeScene(state);
 if(deathSaves(target)?.status==='dead')return;
 addSpellEffect(target,actor,spell,activeCombatToken(state),privateTo,feetToScene(scene,10));
 const condition=spell.condition,key=condition&&conditionKey(condition);
 if(!condition||!key||target.conditionImmunities?.includes(key)||petrified(target)&&key==='poisoned')return;
 if(!target.conditions.some(label=>conditionKey(label)===key))target.conditions.push(condition);
 target.statusEffects=[...(target.statusEffects??[]).filter(e=>!(e.sourceId===actor.id&&conditionKey(e.condition)===key)),{
  id:crypto.randomUUID(),condition,sourceId:actor.id,rounds:Math.min(10000,spell.durationRounds??10),
  concentration:!!spell.concentration,saveAbility:spell.repeatSave===false?undefined:spell.saveAbility,saveDC:spell.saveDC,
  spellId:spell.id.startsWith('spell:')?spell.id:undefined,spellLevel:spell.id.startsWith('spell:')?spell.level:undefined,
 }];
 if(target.concentration&&incapacitated(target))clearConcentration(scene,target);
}

export function resolveResistance(state:WorldState,command:Command,random=secureInt){
 const pending=state.resistancePrompt,first=pending?.hits[0];
 if(!pending||!first||pending.id!==command.id)throw new GameError('Спасбросок уже разрешён',409);
 if(typeof command.accept!=='boolean')throw new GameError('Выберите исход спасброска');
 const scene=activeScene(state),actor=scene.tokens.find(t=>t.id===pending.effect.actorId),target=scene.tokens.find(t=>t.id===first.targetId);
 if(!actor||!target)throw new GameError('Участник покинул сцену',409);
 if(command.accept){
  if(!resistanceUses(target))throw new GameError('Легендарное сопротивление закончилось',409);
  const pool=target.expended??={};
  pool['legendary-resistance']={spent:(pool['legendary-resistance']?.spent??0)+1};
 }
 const result=pending.effect.results.find(item=>item.id===target.id)!;
 const amount=command.accept?first.pass:first.fail;
 result.saved=command.accept;result.hit=command.accept?first.half:true;
 result.amount+=amount;result.rolls.push(...first.rolls);
 if(command.accept)result.detail='Легендарное сопротивление';
 damageToken(target,scene,amount,{d20:true,random});
 const check=concentrationSave(scene,target,amount,random);
 if(check)result.rolls.push(check);
 if(!command.accept)applyHitSpell(state,actor,target,first.spell,pending.effect.privateTo);
 pending.hits.shift();
 if(pending.hits.length){pending.id=crypto.randomUUID();return;}
 pending.effect.createdAt=Date.now();
 addEffect(state,pending.effect);
 delete state.resistancePrompt;
}

function damageAgainst(target:Token,type:string,action:BattleAction,amount:number,d20:boolean){
 if(affectedBy(target.immunities,type,action)||d20&&type==='poison'&&petrified(target)||target.shieldUntilTurn&&action.id==='spell:magic-missile')return 0;
 if(affectedBy(target.resistances,type,action)||d20&&petrified(target)||target.rage&&['slashing','bludgeoning','piercing','physical'].includes(type))amount=Math.floor(amount/2);
 return affectedBy(target.vulnerabilities,type,action)?amount*2:amount;
}
function shieldSlots(state:WorldState,target:Token){
 if(state.combatRules?.shield===false)return [];
 if(target.rage||target.wildShape||state.combat.tactics?.surprised?.includes(target.id)||!target.abilities?.includes('shield')||target.shieldUntilTurn||incapacitated(target)
  ||hasTimedEffect(target,'shocked')||state.combat.reactions?.[target.id]||state.combat.spellTurn?.[target.id]==='bonus')return [];
 return Object.entries(target.spellSlots??{}).filter(([level,n])=>n>0&&Number(level)>=1&&Number(level)<=9).map(([level])=>Number(level));
}

function promptShield(state:WorldState,pending:ShieldQueue){
 const targetId=pending.hits[0].targetId,target=activeScene(state).tokens.find(t=>t.id===targetId)!;
 state.shieldPrompt={id:crypto.randomUUID(),targetId,slots:shieldSlots(state,target),pending};
}

export function resolveShield(state:WorldState,member:Member,command:Command){
 const prompt=state.shieldPrompt,pending=prompt?.pending;
 if(!prompt||!pending||prompt.id!==command.id)throw new GameError('Реакция уже разрешена',409);
 const scene=activeScene(state),target=scene.tokens.find(t=>t.id===prompt.targetId);
 const effect=pending.effect,actor=scene.tokens.find(t=>t.id===effect.actorId);
 if(!target||!actor||member.role!=='gm'&&(target.ownerId!==member.userId||state.paused||effect.privateTo&&effect.privateTo!==member.userId))
  throw new GameError('Решение принимает владелец цели или мастер',403);
 const cast=command.slot!==null;
 if(cast){
  if(typeof command.slot!=='number'||!shieldSlots(state,target).includes(command.slot))throw new GameError('Ячейка недоступна');
  target.maxSpellSlots??={...target.spellSlots};
  spendSlot(target,command.slot);
  state.combat.reactions={...state.combat.reactions,[target.id]:true};
  state.combat.spellTurn={...state.combat.spellTurn,[target.id]:'other'};
  target.shieldUntilTurn=true;
  target.shieldLevel=command.slot;
 }
 const result=effect.results.find(r=>r.id===target.id)!;
 for(const hit of pending.hits.filter(h=>h.targetId===target.id)){
  if(cast&&hit.blocks||deathSaves(target)?.status==='dead')continue;
  const striker=scene.tokens.find(t=>t.id===effect.actorId);
  if(striker&&hit.strike)striker.lastStrike=hit.strike;
  result.hit=true;
  result.critical||=hit.critical;
  result.amount+=hit.damage;
  result.rolls.push(...hit.rolls);
  damageToken(target,scene,hit.damage,{critical:hit.critical,knockout:hit.knockout});
  const save=concentrationSave(scene,target,hit.damage);
  if(save)result.rolls.push(save);
  if(hit.spell)applyHitSpell(state,actor,target,hit.spell,effect.privateTo);
 }
 if(cast){result.detail='Щит · +5 к КД';result.warded=true;}
 if(target.hp===0)result.detail=vitalityLabel(target);
 if(result.amount>0&&deathSaves(target)?.status==='dead'&&actor.id!==target.id)result.finisher=finisherClass(actor.classId);
 pending.hits=pending.hits.filter(h=>h.targetId!==target.id);
 if(pending.hits.length){promptShield(state,pending);return;}
 delete state.shieldPrompt;
 effect.createdAt=Date.now();
 addEffect(state,effect);
}

export function executeBattle(state: WorldState, member: Member, command: Command, random: (sides: number) => number = secureInt, resuming=false) {
  const releasing=command.type==='combat.release-spell';
  const pending=releasing?actingToken(state,member,command).readiedSpell:undefined;
  const action=structuredClone(releasing?pending?.action:command.resolvedAction) as BattleAction;
  if (!action) throw new GameError('Действие не найдено');
  const exploring=!state.combat.active,ritual=command.ritual===true;
  const actor=actingToken(state,member,command,state.system.id==='d20'&&explorationSpell(action));
  const location=activeScene(state),scene=floorMap(location,floorOf(actor));
  if(releasing){
    if(state.system.id!=='d20'||actor.concentration!=='ready:'+action.id||!canReact(state,actor))throw new GameError('Подготовленное заклинание недоступно',403);
    action.cost='reaction';
  }
  const readied=command.readied===true;
  if(readied){
    if(state.system.id!=='d20'||exploring||action.id!=='weapon'||!state.combat.tactics?.ready?.[actor.id]
      ||!state.combat.tactics.readyWeapon?.[actor.id]||!canReact(state,actor))throw new GameError('Подготовленная атака недоступна',403);
    action.cost='reaction';
  }
  if(ritual&&(!exploring||!action.ritual||!(actor.abilities?.includes(action.id.slice(6))||rank(actor,'wizard')>0&&actor.spellbook?.includes(action.id.slice(6)))))throw new GameError('Ритуал недоступен',403);
  const gm = member.role === 'gm', d20 = state.system.id === 'd20', override = gm && command.override === true;
  if(command.adjudication!==undefined&&(!gm||!d20))throw new GameError('Поправки к расчёту доступны ведущему D&D 5e',403);
  const adjudication=adjudicationSchema.optional().parse(command.adjudication);
  const free=!!adjudication?.free;
  if(free&&(releasing||readied||action.legendaryCost||command.metamagic))throw new GameError('Для этого действия используйте обычный расход или отдельное решение мастера');
  const legendary=action.legendaryCost;
  const window=state.combat.legendary?.window;
  if(legendary&&(!gm||!d20||!window||!legendaryActors(state,window.after).includes(actor)||legendaryPoints(state,actor)<legendary))
    throw new GameError('Легендарное действие недоступно',403);
  if(window&&!legendary&&!readied&&!releasing)throw new GameError('Сначала завершите окно легендарных действий',409);
  if(!override&&action.id.startsWith('spell:')&&(actor.rage||actor.wildShape&&(actor.level??1)<18))throw new GameError('В этом состоянии нельзя накладывать заклинания');
  if(!override&&(!exploring&&action.longCast||action.ritualOnly&&!ritual))throw new GameError('Требуется длительное накладывание вне боя');
  if (incapacitated(actor)) throw new GameError('Персонаж сейчас не может действовать', 403);
  if (!exploring && !legendary && action.cost !== 'reaction' && activeCombatToken(state) !== actor.id && !override) throw new GameError('Сейчас ход другого участника', 403);
  if(action.cost==='reaction'&&!override&&hasTimedEffect(actor,'shocked'))throw new GameError('Персонаж пока не может совершать реакции',403);
  if(action.id==='offhand'&&state.combat.tactics?.weaponUsed!==actor.id&&!override)throw new GameError('Сначала атакуйте основным оружием');
  if(!resuming&&!releasing&&!override&&verbalBlocked(location,actor,action))
   throw new GameError('Для заклинания нужен вербальный компонент. Покиньте зону тишины');
  if(!resuming&&!releasing&&command.metamagic)applyMetamagic(actor,action,command.metamagic,!exploring);
  const problem=releasing?undefined:spellTurnProblem(state,actor,action);
  if(problem&&!override)throw new GameError(problem,403);
  const budget = action.cost === 'bonus' ? 'bonus' : action.cost === 'reaction' ? 'reactions' : 'actions';
  const remaining = state.combat.attacksRemaining?.[actor.id] ?? 0, extra = !readied && action.id === 'weapon' && remaining > 0;
  const flurry=action.id==='flurry';
  if(flurry&&(!actor.flurry||!rank(actor,'monk')))throw new GameError('Шквал ударов недоступен');
  if (state.combat[budget]?.[actor.id] && !legendary && !flurry && !extra && !override&&!free) throw new GameError('Этот ресурс на текущем ходу уже потрачен', 403);

  const shots=Array.isArray(command.targetIds)?command.targetIds.filter((id):id is string=>typeof id==='string'):[];
  const selected=[...new Set(shots)];
  const sustainedPulse=d20?pulseRule(action.id):undefined;
  const guardians=d20&&action.id==='spell:spirit-guardians'?guardianChoicesSchema.optional().parse(command.guardians):undefined;
  if(guardians?.exempt?.some(id=>{
   const t=location.tokens.find(token=>token.id===id&&!token.reserve);
   return !t||!gm&&t!==actor&&(t.hidden||blinded(actor)||invisible(t)&&!hasTimedEffect(t,'faerie-fire')||
    spatialDistance(location,actor,t)>sightDistance(scene,actor)||!spatialClear(location,actor,t,'vision'));
  }))throw new GameError('Исключить можно только существ, которых видит заклинатель',403);
  const spellChoice=action.id==='spell:blindness-deafness'&&command.spellChoice==='deafened'?'deafened':undefined;
  if(spellChoice)action.condition='Оглохший';
  const dispelling=d20&&action.id==='spell:dispel-magic';
  const dispelZoneId=dispelling&&typeof command.dispelZoneId==='string'&&command.dispelZoneId?command.dispelZoneId:undefined;
  const dispelSource=dispelZoneId?location.tokens.find(t=>!t.reserve&&t.spellZone?.id===dispelZoneId&&t.concentration):undefined;
  if(dispelZoneId&&!dispelSource)throw new GameError('Магическая зона уже исчезла',409);
  if(dispelSource&&selected.length)throw new GameError('Выберите существо или одну магическую зону');
  const group=!!action.targetLimit;
  if(group&&(!selected.length||selected.length>action.targetLimit!))throw new GameError('Выберите от 1 до '+action.targetLimit+' целей');
  const split=selected.length>1&&!action.radius&&projectileCount(action,action.level)>1;
  if(split&&shots.length!==action.sequence?.length)throw new GameError(action.id.startsWith('monster:')?'Назначьте цель каждому удару':'Распределите все снаряды между целями');
  const actorPoint = {x: actor.x, y: actor.y,floorId:floorOf(actor),altitude:actor.altitude}, first = location.tokens.find(t => t.id === selected[0]);
  if (first?.reserve) throw new GameError('Цель недоступна', 403);
  const isArea = !!action.radius, self = action.range === 0;
  if (!isArea && !split && !group && selected.length > 1) throw new GameError('Для этого действия выберите одну цель');
  const activeZone=dispelSource?.spellZone;
  const zone=activeZone?.follow?dispelSource:activeZone;
  const aim:SpatialPoint|undefined=zone??(isArea?targetPoint(command)??first:first??targetPoint(command));
  const destination=self?actorPoint:{...(aim??actorPoint),floorId:aim?.floorId??floorOf(actor)};
  const destinationId=floorOf(destination);
  if(!hasFloor(location,destinationId))throw new GameError('Этаж цели не найден');
  const targetMap=floorMap(location,destinationId);
  const projectedActor=destinationId===floorOf(actor)?actor:pointOnFloor(location,worldPoint(location,actor),destinationId);
  const area=areaTemplate(targetMap,projectedActor,aim,action);
  if(isArea&&!area)throw new GameError('Укажите точку или направление на карте');
  if(sustainedPulse&&action.range>0&&!aim)throw new GameError('Укажите положение магической зоны');
  const point:SpatialPoint={...(area?.origin??destination),floorId:destinationId,altitude:destination.altitude};
  const bounds=mapSize(targetMap.mapData);
  if (point.x < 0 || point.x > bounds.width || point.y < 0 || point.y > bounds.height) throw new GameError('Цель находится за пределами карты');
  const isSpatial=destinationId!==floorOf(actor)||!!actor.altitude||!!point.altitude;
  const distance=isSpatial?spatialDistance(location,actor,point):mapDistance(scene,actor,point,d20);
  if(!self&&distance>action.range+.01)throw new GameError('Цель слишком далеко',403);
  if(!self&&!(isSpatial?spatialClear(location,actor,point,'movement'):segmentClear(scene,actor,point,'movement')))throw new GameError('Цель закрыта стеной или перекрытием',403);

  let targets=self?[actor]:first?[first]:[];
  if(split||group&&!isArea){
   targets=selected.map(id=>{
    const t=location.tokens.find(t=>t.id===id);
    if(!t||t.reserve||!gm&&t.hidden)throw new GameError('Цель недоступна',403);
    const spatial=floorOf(actor)!==floorOf(t)||!!actor.altitude||!!t.altitude;
    const range=spatial?spatialDistance(location,actor,t):mapDistance(scene,actor,t,d20);
    if(range>action.range+.01)throw new GameError('Цель слишком далеко',403);
    if(!(spatial?spatialClear(location,actor,t,'movement'):segmentClear(scene,actor,t,'movement')))throw new GameError('Цель закрыта стеной или перекрытием',403);
    if(!gm&&t.ownerId!==member.userId&&!visibleOnMap(floorMap(location,floorOf(t)),t,member.userId)
       &&(!spatial||range>sightDistance(scene,actor)||!spatialClear(location,actor,t,'vision')))throw new GameError('Цель недоступна',403);
    return t;
   });
  }
  if(area){
   const covers=areaCoverage(targetMap,area);
   targets=location.tokens.filter(target=>{
    if(target.reserve)return false;
    if(floorOf(target)===destinationId&&!target.altitude&&!point.altitude)return covers(target);
    if(area.shape!=='sphere')return false;
    return spatialDistance(location,point,target)<=(action.radius??0)+.01&&spatialClear(location,point,target,'movement');
   });
   if(group){
    const inside=targets.filter(target=>selected.includes(target.id)&&(gm||!target.hidden));
    if(inside.length!==selected.length)throw new GameError('Каждая выбранная цель должна быть в области заклинания');
    targets=inside;
   }
  }
  if (!gm && !area && !split && targets.some(t => t.hidden || t.ownerId !== member.userId && !visibleOnMap(targetMap,t,member.userId)&&(!isSpatial||spatialDistance(location,actor,t)>sightDistance(scene,actor)||!spatialClear(location,actor,t,'vision')))) {
    throw new GameError('Цель недоступна', 403);
  }
  if (d20) {
    if (!area && targets.some(t => deathSaves(t)?.status === 'dead')) throw new GameError('Цель мертва');
    targets = targets.filter(t => deathSaves(t)?.status !== 'dead');
  }
  if(action.sequence&&action.id.startsWith('monster:')){
   for(const [index,strike] of action.sequence.entries()){
    const target=split?targets.find(item=>item.id===shots[index]):targets[0];
    if(!target)throw new GameError('Назначьте цель каждому удару');
    const acrossFloors=floorOf(actor)!==floorOf(target)||!!actor.altitude||!!target.altitude;
    const reach=acrossFloors?spatialDistance(location,actor,target):mapDistance(scene,actor,target,d20);
    if(reach>strike.range+.01)throw new GameError('Цель вне досягаемости: '+strike.name,403);
   }
  }
  if(adjudication?.targetId&&!targets.some(t=>t.id===adjudication.targetId))throw new GameError('Цель поправки не участвует в действии');
  if(d20&&!override&&!area&&(action.kind==='attack'||action.kind==='save'||action.damage.some(part=>part.type!=='healing'))&&targets.some(t=>charmedBy(actor,t.id)))
   throw new GameError('Очарованный персонаж не может выбрать источник очарования целью вредного действия',403);
  const firstAid = action.id === 'first-aid' && d20;
  if (action.id === 'first-aid' && !d20) throw new GameError('Первая помощь доступна в правилах D&D 5e');
  if (firstAid && (!targets.length || deathSaves(targets[0])?.status !== 'dying')) {
    throw new GameError('Выберите умирающее существо в пределах досягаемости');
  }
  if (!area && !targets.length && (action.kind !== 'utility'||projectileCount(action,action.level)>1)) throw new GameError('Выберите цель');
  if(dispelling&&!dispelSource&&!first)throw new GameError('Выберите существо или магическую зону');

  if(d20&&action.id==='spell:hold-person'&&targets.some(t=>t.creatureType&&t.creatureType!=='humanoid'))
    throw new GameError('Удержание личности действует только на гуманоидов');
  if(d20&&action.id==='spell:hold-monster'&&targets.some(t=>t.creatureType==='undead'))throw new GameError('Удержание чудовища не действует на нежить');
  if(d20&&['spell:hold-person','spell:hold-monster'].includes(action.id)&&targets.some((t,i)=>targets.slice(i+1).some(other=>
    spatialDistance(location,t,other)>feetToScene(location,30)+.01)))throw new GameError('Цели заклинания должны быть не дальше 30 футов друг от друга');
  if(d20&&['spell:cure-wounds','spell:healing-word','spell:heal','spell:mass-cure-wounds','spell:mass-healing-word','spell:prayer-of-healing'].includes(action.id)&&targets.some(t=>t.creatureType==='undead'||t.creatureType==='construct'))
    throw new GameError('Это заклинание не лечит нежить и конструктов');
  if(d20&&action.id==='weapon'&&state.treasury?.ammunition&&!override&&!free)consumeAmmo(actor);
  if(!resuming){
  if(exploring)delete actor.shortRest;
  if(releasing)clearConcentration(location,actor);
  else if(!free)spendActionUses(actor,action,ritual);
  if(!exploring&&!releasing&&d20&&action.id.startsWith('spell:')&&(action.level>0||action.cost!=='action')){
    state.combat.spellTurn={...state.combat.spellTurn,[actor.id]:action.cost==='bonus'?'bonus':'other'};
  }
  if(readied){
    delete state.combat.tactics!.ready![actor.id];
    delete state.combat.tactics!.readyWeapon![actor.id];
  }else if(!exploring&&!free&&action.id==='weapon')(state.combat.tactics??={}).weaponUsed=actor.id;
  if(legendary){
    const tracks=state.combat.legendary!;
    tracks.spent[actor.id]=(tracks.spent[actor.id]??0)+legendary;
    window!.used.push(actor.id);
  }else if(!free){
    if(flurry)actor.flurry!--;
    else if(!exploring&&extra)state.combat.attacksRemaining={...state.combat.attacksRemaining,[actor.id]:remaining-1};
    else if(!exploring){
      state.combat[budget]={...state.combat[budget],[actor.id]:true};
      if(action.id==='weapon'&&!readied)state.combat.attacksRemaining={...state.combat.attacksRemaining,[actor.id]:action.loading?0:extraAttacks(actor)};
    }
  }
  if(!exploring&&!releasing&&d20&&action.id.startsWith('spell:')&&action.id!=='spell:counterspell'&&!(gm&&command.unopposed===true)
    &&intercept(state,actor,action,shots,targetPoint(command),command.knockout===true,{adjudication,dispelZoneId,spellChoice,guardians}))return;
  }
  if (action.concentration) {
    clearConcentration(location, actor);
    actor.concentration = action.id;
    startMagic(location,actor,action,point,first,pending?.privateTo??spellAudience(member,command,resuming),guardians);
    if(actor.spellZone?.pulse&&!exploring)actor.spellZone.pulse.castTurn=zoneTurn(state);
  }
  if(sustainedPulse)targets=[];
  const privateTo=pending?.privateTo??spellAudience(member,command,resuming);
  if (action.id === 'spell:shield'){actor.shieldUntilTurn=true;actor.shieldLevel=action.level;}
  const edge = self ? area?.points?.slice(1,3) : undefined;
  const impact = edge ? {x:(edge[0].x+edge[1].x)/2,y:(edge[0].y+edge[1].y)/2} : {x:point.x,y:point.y};
  const profile=actionVisual(action),count=Math.min(12,projectileCount(action,action.level));
  const effect: CombatEffect = {
    castMinutes:exploring?((action.castMinutes??0)+(ritual?10:0)||undefined):undefined,
    id: crypto.randomUUID(), floorId:destinationId===groundFloor?undefined:destinationId, name: action.name+(ritual?' · ритуал':''), kind: action.effect, actorId: actor.id,
    targetIds: targets.map(t => t.id), from:{x:projectedActor.x,y:projectedActor.y}, to: impact, radius: action.radius ?? 0, area: area ?? undefined,
    visual:{...profile,count:count>1?count:undefined,routes:split?shots.slice(0,12):undefined,
      fromZ:destinationId===floorOf(actor)?actor.altitude:worldPoint(location,actor).z-worldPoint(location,point).z+(point.altitude??0),
      toZ:point.altitude},
    color: colors[action.effect] ?? '#cba5ff', createdAt: Date.now(), results: [],privateTo,
  };
  const held:ShieldQueue={effect,hits:[]};
  if(dispelling){
    effect.results.push(dispel(location,actor,dispelSource??first!,action,!!dispelSource,random));
    addEffect(state,effect);
    return;
  }
  const resists:ResistancePrompt['hits']=[];
  const sharedDamage = new Map<string, RollResult>();
  const actions = action.sequence ?? [action];
  for (const target of targets) {
    const adjusted=adjudication?.targetId&&adjudication.targetId!==target.id?undefined:adjudication;
    if (firstAid) {
      const roll = rollDice(abilityFormula(actor,'Медицина','1d20+' + attributeModifier(actor,'Медицина')), [], [], random);
      const hit = roll.total >= 10;
      if (hit) putDown(target, scene, 'stable', random);
      effect.results.push({id: target.id, hit, amount: 0, detail: hit ? 'Стабилизирован' : 'Медицина, Сл 10 · неудача', rolls: [roll]});
      continue;
    }
    const rolls: RollResult[] = [];
    let total = 0, anyHit = false, anyCritical = false, saved = false;
    const adjacent = (floorOf(actor)===floorOf(target)&&!actor.altitude&&!target.altitude?mapDistance(scene,actor,target,d20):spatialDistance(location,actor,target)) <= feetToScene(scene, 5) + .01;
    for (const [actionIndex, sub] of actions.entries()) {
      if(split&&shots[actionIndex]!==target.id)continue;
      if (d20 && deathSaves(target)?.status === 'dead') break;
      let hit = true, critical = false, multiplier = 1,shieldBlocks=sub.id==='spell:magic-missile';
      saved = false;
      let strike:Token['lastStrike'];
      const gear=sub.id==='weapon'?weaponStats(actor):undefined;
      const armed=['weapon','offhand','flurry'].includes(sub.id);
      if (sub.kind === 'attack') {
        const helpless = d20 && (isUnconscious(target) || paralyzed(target));
        const melee=sub.melee??(sub.id==='weapon'&&sub.range<=feetToScene(scene,5)+.01);
        const tactics=state.combat.tactics;
        const helper=Object.entries(tactics?.help??{}).find(([id,victim])=>victim===target.id&&id!==actor.id&&location.tokens.some(t=>t.id===id&&!enemies(t,actor)&&!incapacitated(t)));
        const hidden=tactics?.hidden?.[actor.id]!==undefined;
        if(helper)delete tactics!.help![helper[0]];
        if(hidden)delete tactics!.hidden![actor.id];
        if(actor.rage&&enemies(actor,target))actor.rage.active=true;
        const guided=d20&&consumeTimedEffect(target,'guided'),mocked=d20&&consumeTimedEffect(actor,'mocked');
        const lit=d20&&hasTimedEffect(target,'faerie-fire')&&!blinded(actor)&&spatialClear(location,actor,target,'vision');
        const advantage = d20 && (guided||lit||sub.id==='spell:shocking-grasp'&&wearsMetalArmor(target)||target.reckless || actor.reckless&&melee&&armed&&(gear?.strength??true)&&activeCombatToken(state)===actor.id || hidden || !!helper || helpless || stunned(target) || petrified(target) || blinded(target) || restrained(target) || invisible(actor)&&!hasTimedEffect(actor,'faerie-fire') || isProne(target) && adjacent);
        const disadvantage = tactics?.hidden?.[target.id]!==undefined || dodging(target)&&!blinded(target)&&!invisible(actor) || d20 && (isProne(actor) || isProne(target) && !adjacent
          || mocked || visibleFear(location,actor) || (actor.exhaustion??0)>=3 || poisoned(actor) || restrained(actor) || blinded(actor) || invisible(target)&&!lit || !melee && threatened(location,actor)
          || !!sub.normalRange && distance>sub.normalRange+.01 || !!sub.heavy && ['tiny','small'].includes(actor.creatureSize??''));
        const dice = adjusted?.roll?adjudicatedDice[adjusted.roll]:advantage === disadvantage ? '1d20' : advantage ? '2d20kh1' : '2d20kl1';
        const roll = rollDice(dice + '+' + (sub.attackBonus ?? actor.attackBonus ?? 4)+(d20?activeRollEffects(actor):''), [], [], random);
        rolls.push(roll);
        const natural = roll.groups[0].items.find(i => !i.dropped)!.value;
        const champion=d20&&actor.subclassId==='champion'&&sub.id==='weapon'&&(actor.level??0)>=3;
        const threshold=champion?((actor.level??0)>=15?18:19):20;
        const protection=adjusted?.armor??armorClass(target)+(state.combat.tactics?.cover?.[target.id]??0);
        hit = natural !== 1 && (natural >= threshold || roll.total >= protection + (target.shieldUntilTurn ? 5 : 0));
        critical = hit && (natural >= threshold || helpless && adjacent);
        if(adjusted?.attack){hit=adjusted.attack!=='miss';critical=adjusted.attack==='critical';}
        if(armed&&hit){
          const ally=location.tokens.some(t=>t.id!==actor.id&&t.id!==target.id&&!t.reserve&&!incapacitated(t)&&enemies(t,target)&&floorOf(t)===floorOf(target)&&mapDistance(scene,t,target,true)<=feetToScene(scene,5)+.01);
          strike={target:target.id,critical,melee,damageType:sub.damage[0]?.type??'physical',
           sneak:(!melee||!!gear?.finesse)&&(dice==='2d20kh1'||!!ally&&dice!=='2d20kl1')};
        }
        shieldBlocks=natural<threshold&&roll.total<protection+5;
      }
      if (sub.kind === 'save' && sub.automated) {
        const check = saveAgainst(target, sub.saveAbility ?? 'dex', adjusted?.dc??sub.saveDC??actor.saveDC??12, random, d20,
          state.combat.tactics?.cover?.[target.id],adjusted?.roll,sub.id.startsWith('spell:'));
        if (check.roll) rolls.push(check.roll);
        saved = adjusted?.save?adjusted.save==='pass':check.saved;
        if (saved) {
          multiplier = sub.halfOnSave ? .5 : 0;
          hit = !!sub.halfOnSave;
        }
      }
      if (hit && sub.automated) {
        const beforeDamage=rolls.length;
        const canResist=d20&&!exploring&&sub.kind==='save'&&!saved&&!adjusted?.save&&state.combatRules?.legendaryResistance!==false&&resistanceUses(target)>0;
        let damage=0,passingDamage=0;
        for (const [partIndex, part] of sub.damage.entries()) {
          const dice = critical ? part.dice.replace(/(\d*)d(\d+)/g, (_, n, sides) => String(2 * Number(n || 1)) + 'd' + sides) : part.dice;
          const missile=sub.id==='spell:magic-missile';
          const key = (missile?0:actionIndex) + ':' + partIndex;
          const shared = missile || !!area && sub.kind !== 'attack';
          const roll = (shared ? sharedDamage.get(key) : undefined) ?? rollDice(dice, [], [], random);
          if (shared) sharedDamage.set(key, roll);
          rolls.push(roll);
          let amount = Math.max(0, Math.floor(roll.total * multiplier));
          if (sub.kind === 'heal') {
            if(d20&&sub.id==='spell:false-life'){
              const previous=target.tempHp??0;
              target.tempHp=Math.max(previous,amount);
              total-=target.tempHp-previous;
            }else if (d20) total -= healToken(target, amount);
            else {
              const previousHp = target.hp;
              target.hp = Math.min(target.maxHp, target.hp + amount);
              total -= target.hp - previousHp;
              if (target.hp > 0) target.conditions = target.conditions.filter(c => c !== 'Без сознания');
            }
            continue;
          }
          if(armed&&partIndex===0&&actor.mark===target.id&&actor.concentration==='spell:hunters-mark'){
            const bonus=rollDice(critical?'2d6':'1d6',[],[],random);amount+=bonus.total;rolls.push(bonus);
          }
          if(actor.rage&&strike?.melee&&(gear?.strength??true)&&partIndex===0)amount+=rank(actor,'barbarian')>=16?4:rank(actor,'barbarian')>=9?3:2;
          damage+=damageAgainst(target,part.type,sub,amount,d20);
          if(canResist&&sub.halfOnSave)passingDamage+=damageAgainst(target,part.type,sub,Math.max(0,Math.floor(roll.total/2)),d20);
        }
        if(adjusted?.damage!==undefined&&sub.kind!=='heal')damage=adjusted.damage;
        const spell={id:sub.id,name:sub.name,level:sub.level,concentration:sub.concentration,condition:sub.condition,repeatSave:sub.repeatSave,
          durationRounds:sub.durationRounds,saveAbility:sub.saveAbility,saveDC:adjusted?.dc??sub.saveDC};
        if(canResist){
          resists.push({targetId:target.id,fail:damage,pass:passingDamage,half:!!sub.halfOnSave,rolls:rolls.splice(beforeDamage),spell});
          continue;
        }
        const isMelee = sub.melee ?? (sub.id === 'weapon' && sub.range <= feetToScene(scene, 5) + .01);
        if(d20&&!exploring&&!area&&!adjusted?.attack&&(sub.kind==='attack'||sub.id==='spell:magic-missile')&&shieldSlots(state,target).length){
          held.hits.push({strike,targetId:target.id,damage,critical,blocks:shieldBlocks,knockout:command.knockout===true&&isMelee&&sub.kind==='attack',rolls:rolls.splice(beforeDamage),
            spell:!saved&&(sub.condition||Object.hasOwn(spellEffects,sub.id))?spell:undefined});
          continue;
        }
        if(strike)actor.lastStrike=strike;
        damageToken(target, location, damage, {critical, knockout: command.knockout === true && sub.kind === 'attack' && isMelee, d20, random});
        total += damage;
        const save=concentrationSave(location,target,damage,random);
        if(save)rolls.push(save);
        if(d20&&!saved)applyHitSpell(state,actor,target,spell,privateTo);
      }
      anyHit ||= hit;
      anyCritical ||= critical;
    }
    effect.results.push({
      id: target.id, hit: anyHit, amount: total, saved, critical: anyCritical, rolls,
      finisher: d20 && total > 0 && actor.id !== target.id && deathSaves(target)?.status === 'dead'
        ? finisherClass(actor.classId) : undefined,
      detail: [d20&&target.hp===0?vitalityLabel(target):'',adjusted?'Поправка мастера':''].filter(Boolean).join(' · ')||undefined,
    });
  }
  if(resists.length)state.resistancePrompt={id:crypto.randomUUID(),effect,hits:resists};
  else if(held.hits.length)promptShield(state,held);
  else addEffect(state, effect);
}

export function moveMoonbeam(state:WorldState,member:Member,command:Command){
 const actor=actingToken(state,member,command,true),zone=actor.spellZone;
 if(state.system.id!=='d20'||actor.concentration!==moonbeam.id||!zone||incapacitated(actor))throw new GameError('Лунный луч недоступен');
 const fight=state.combat;
 if(fight.active&&(activeCombatToken(state)!==actor.id||fight.actions?.[actor.id]||zone.pulse?.castTurn===zoneTurn(state)))
  throw new GameError('Переместить луч можно действием на одном из следующих ходов');
 const scene=activeScene(state),point=targetPoint(command);
 if(!point||floorOf(point)!==zone.floorId)throw new GameError('Выберите точку на этаже луча');
 const bounds=mapSize(floorMap(scene,zone.floorId).mapData);
 if(point.x<0||point.y<0||point.x>bounds.width||point.y>bounds.height||
    spatialDistance(scene,zone,point)>feetToScene(scene,60)+.01)throw new GameError('Луч можно переместить не дальше 60 футов');
 zone.x=point.x;zone.y=point.y;
 if(fight.active)(fight.actions??={})[actor.id]=true;
}
