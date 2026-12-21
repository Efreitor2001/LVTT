import {applyMetamagic,elapseSpell,startMagic} from './magic-effects';
import {rank,spendSlot} from './class-levels';
import {consumeAmmo} from './treasury';
import {extraAttacks} from './tactics';
import {intercept,enemies} from './reactions';
import {pointOnFloor,spatialClear,spatialDistance,worldPoint,type SpatialPoint} from './floor-geometry';
import {finisherClass} from './finishers';
import {abilityFormula,armorClass,weaponStats} from './equipment';
import {attributeModifier} from './tokens';
import {mapSize} from './map-space';
import {floorMap,floorOf,groundFloor,hasFloor} from './floors';
import type {Scene, WorldState, Token, Member, Command, RollResult} from './types';
import type {BattleAction, CombatEffect} from './combat-types';
import {GameError} from './errors';
import {rollDice, secureInt} from './dice';
import {activeCombatToken, mapDistance, movementLeft} from './movement';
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
  const roll = rollDice('1d20', [], [], random);
  applyDeathSave(actor, activeScene(state), roll.total, roll.total, random);
  delete state.combat.deathSavePending;
  const result = deathSaves(actor);
  const detail = result?.status === 'dying'
    ? 'Успехи ' + result.successes + ' / 3 · провалы ' + result.failures + ' / 3'
    : result ? vitalityLabel(actor) : 'Восстановлен 1 хит';
  const point = {x: actor.x, y: actor.y};
  addEffect(state, {
    id: crypto.randomUUID(), name: 'Спасбросок от смерти', kind: 'death-save',
    actorId: actor.id, targetIds: [actor.id], from: point, to: point, radius: 0, color: '#e9b881', createdAt: Date.now(),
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
      delete state.combat.tactics.help?.[id];
    }
  }
  if (!id) return;
  state.combat.movement = {...state.combat.movement, [id]: 0};
  state.combat.actions = {...state.combat.actions, [id]: false};
  state.combat.bonus = {...state.combat.bonus, [id]: false};
  state.combat.reactions = {...state.combat.reactions, [id]: false};
  state.combat.dash = {...state.combat.dash, [id]: 0};
  state.combat.attacksRemaining = {...state.combat.attacksRemaining, [id]: 0};
  const actor = activeScene(state).tokens.find(t => t.id === id);
  if (actor) {
    rechargeActions(actor,random);
    actor.shieldUntilTurn = false;
    actor.conditions = actor.conditions.filter(c => c !== 'Уклонение');
  }
  markDeathSave(state);
}

export function nextTurn(state: WorldState, random: (sides: number) => number = secureInt) {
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
  if (pending) rollDeathSave(state, pending, random);
  if (previous?.statusEffects) {
    const removed = previous.statusEffects.filter(effect => {
      if (--effect.rounds <= 0) return true;
      if (!effect.saveAbility || deathSaves(previous)?.status === 'dead') return false;
      return saveAgainst(previous, effect.saveAbility, effect.saveDC ?? 12, random, state.system.id === 'd20').saved;
    });
    previous.statusEffects = previous.statusEffects.filter(e => !removed.includes(e));
    previous.conditions = previous.conditions.filter(c => !removed.some(e => e.condition === c)
      || previous.statusEffects?.some(e => e.condition === c));
  }
  for (let i = 0; i < state.combat.order.length; i++) {
    state.combat.turn++;
    if (state.combat.turn >= state.combat.order.length) {
      state.combat.turn = 0;
      state.combat.round++;
    }
    const actor = scene.tokens.find(t => t.id === state.combat.order[state.combat.turn]);
    if (actor && (state.system.id !== 'd20' || deathSaves(actor)?.status !== 'dead')) {
      beginTurn(state,random);
      return;
    }
  }
  state.combat.active = false;
  delete state.combat.deathSavePending;
}

export function removeCombatant(state:WorldState,id:string) {
  const combat=state.combat,index=combat.order.indexOf(id);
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
    nextTurn(state);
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
    if (pending) throw new GameError('Сначала совершите спасбросок от смерти', 403);
    nextTurn(state, random);
    return;
  }
  if (command.type === 'combat.stand') {
    if (!isProne(actor) || cannotMove(actor)) throw new GameError('Персонаж сейчас не может встать', 403);
    const cost = (actor.speed ?? 9) / ((actor.exhaustion??0)>=2?4:2);
    if (!cost || movementLeft(state, actor) < cost) throw new GameError('Чтобы встать, нужно потратить половину скорости', 403);
    state.combat.movement = {...state.combat.movement, [actor.id]: (state.combat.movement?.[actor.id] ?? 0) + cost};
    removeProne(actor);
    return;
  }
  if (incapacitated(actor)) throw new GameError('Персонаж сейчас не может действовать', 403);
  if (state.combat.actions?.[actor.id]) throw new GameError('Действие на этом ходу уже потрачено', 403);
  state.combat.actions = {...state.combat.actions, [actor.id]: true};
  if(command.type==='combat.disengage')(state.combat.tactics??={}).disengaged=actor.id;
  if (command.type === 'combat.dash') {
    state.combat.dash = {...state.combat.dash, [actor.id]: (state.combat.dash?.[actor.id] ?? 0) + (cannotMove(actor) ? 0 : actor.speed ?? 9)};
  }
  if (command.type === 'combat.dodge' && !actor.conditions.includes('Уклонение')) actor.conditions.push('Уклонение');
}

export function savingDice(target:Token,ability:string){
  if ((ability === 'str' || ability === 'dex') && (isUnconscious(target) || paralyzed(target) || stunned(target) || petrified(target))) return null;
  const advantage = ability === 'dex' && dodging(target)||ability==='str'&&!!target.rage;
  const disadvantage = ability === 'dex' && restrained(target)||(target.exhaustion??0)>=3;
  return advantage === disadvantage ? '1d20' : advantage ? '2d20kh1' : '2d20kl1';
}

function saveAgainst(target: Token, ability: string, dc: number, random: (sides: number) => number, d20: boolean, cover=0) {
  const dice=d20?savingDice(target,ability):'1d20';
  if(!dice)return {saved:false};
  const roll = rollDice(dice + '+' + (savingBonus(target, ability)+(ability==='dex'?cover:0)), [], [], random);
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

function affectedBy(types:string[]|undefined,damage:string,action:BattleAction){
 const spell=action.id.startsWith('spell:');
 return types?.some(type=>type===damage||spell&&type==='damage from spells'||
  !spell&&type.includes('from nonmagical')&&type.split(' from ')[0].split(/,? and |, /).includes(damage));
}

export function explorationSpell(action:BattleAction){
 return action.id.startsWith('spell:')&&action.cost!=='reaction'&&(action.kind==='heal'||action.kind==='utility'&&!action.damage.length);
}

export function projectileCount(action:BattleAction,slot:number){
 if(action.id==='spell:magic-missile')return slot+2;
 if(action.id==='spell:scorching-ray')return slot+1;
 if(action.id==='spell:eldritch-blast')return action.sequence?.length??1;
 return 1;
}

export function concentrationSave(location:Scene,target:Token,damage:number,random=secureInt){
 if(!target.concentration||damage<=0)return;
 const roll=rollDice('1d20+'+savingBonus(target,'con'),[],[],random);
 if(roll.total<Math.max(10,Math.floor(damage/2)))clearConcentration(location,target);
 return roll;
}

export function environmentalDamage(state:WorldState,target:Token,amount:number,options:{critical?:boolean;privateTo?:string;fall?:RollResult;ignoreTemporary?:boolean}={}){
 const scene=activeScene(state),d20=state.system.id==='d20';
 damageToken(target,scene,amount,{d20,critical:options.critical,ignoreTemporary:options.ignoreTemporary});
 const save=d20?concentrationSave(scene,target,amount):undefined;
 if(!save&&!options.fall)return;
 const pos={x:target.x,y:target.y};
 addEffect(state,{id:crypto.randomUUID(),actorId:target.id,targetIds:[target.id],privateTo:options.privateTo,
  name:options.fall?'Падение':'Концентрация',kind:'environment',floorId:floorOf(target),from:pos,to:pos,
  radius:0,color:'#a6b7d2',createdAt:Date.now(),results:[{id:target.id,hit:true,amount,
   rolls:[...options.fall?[options.fall]:[],...save?[save]:[]],
   detail:save?(target.concentration?'Концентрация сохранена':'Концентрация потеряна'):undefined}]});
}

type ShieldQueue=NonNullable<NonNullable<WorldState['shieldPrompt']>['pending']>;
function shieldSlots(state:WorldState,target:Token){
 if(target.rage||target.wildShape||state.combat.tactics?.surprised?.includes(target.id)||!target.abilities?.includes('shield')||target.shieldUntilTurn||incapacitated(target)
  ||state.combat.reactions?.[target.id]||state.combat.spellTurn?.[target.id]==='bonus')return [];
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
 }
 if(cast)result.detail='Щит · +5 к КД';
 if(target.hp===0)result.detail=vitalityLabel(target);
 if(result.amount>0&&deathSaves(target)?.status==='dead'&&actor.id!==target.id)result.finisher=finisherClass(actor.classId);
 pending.hits=pending.hits.filter(h=>h.targetId!==target.id);
 if(pending.hits.length){promptShield(state,pending);return;}
 delete state.shieldPrompt;
 effect.createdAt=Date.now();
 addEffect(state,effect);
}

export function executeBattle(state: WorldState, member: Member, command: Command, random: (sides: number) => number = secureInt, resuming=false) {
  const action=structuredClone(command.resolvedAction) as BattleAction;
  if (!action) throw new GameError('Действие не найдено');
  const exploring=!state.combat.active,ritual=command.ritual===true;
  const actor=actingToken(state,member,command,state.system.id==='d20'&&explorationSpell(action));
  const location=activeScene(state),scene=floorMap(location,floorOf(actor));
  if(ritual&&(!exploring||!action.ritual||!(actor.abilities?.includes(action.id.slice(6))||rank(actor,'wizard')>0&&actor.spellbook?.includes(action.id.slice(6)))))throw new GameError('Ритуал недоступен',403);
  const gm = member.role === 'gm', d20 = state.system.id === 'd20', override = gm && command.override === true;
  if(!override&&action.id.startsWith('spell:')&&(actor.rage||actor.wildShape&&(actor.level??1)<18))throw new GameError('В этом состоянии нельзя накладывать заклинания');
  if(!override&&(!exploring&&action.longCast||action.ritualOnly&&!ritual))throw new GameError('Требуется длительное накладывание вне боя');
  if (incapacitated(actor)) throw new GameError('Персонаж сейчас не может действовать', 403);
  if (!exploring && action.cost !== 'reaction' && activeCombatToken(state) !== actor.id && !override) throw new GameError('Сейчас ход другого участника', 403);
  if(action.id==='offhand'&&state.combat.tactics?.weaponUsed!==actor.id&&!override)throw new GameError('Сначала атакуйте основным оружием');
  if(!resuming&&!override&&action.verbal&&(actor.conditions.includes('Немота')||location.tokens.some(t=>t.concentration==='spell:silence'&&t.spellZone&&
   spatialDistance(location,actor,t.spellZone)<=t.spellZone.radius&&spatialClear(location,actor,t.spellZone,'movement'))))
   throw new GameError('Для заклинания нужен вербальный компонент. Покиньте зону тишины');
  if(!resuming&&command.metamagic)applyMetamagic(actor,action,command.metamagic,!exploring);
  const problem=spellTurnProblem(state,actor,action);
  if(problem&&!override)throw new GameError(problem,403);
  const budget = action.cost === 'bonus' ? 'bonus' : action.cost === 'reaction' ? 'reactions' : 'actions';
  const remaining = state.combat.attacksRemaining?.[actor.id] ?? 0, extra = action.id === 'weapon' && remaining > 0;
  const flurry=action.id==='flurry';
  if(flurry&&(!actor.flurry||!rank(actor,'monk')))throw new GameError('Шквал ударов недоступен');
  if (state.combat[budget]?.[actor.id] && !flurry && !extra && !override) throw new GameError('Этот ресурс на текущем ходу уже потрачен', 403);

  const shots=Array.isArray(command.targetIds)?command.targetIds.filter((id):id is string=>typeof id==='string'):[];
  const selected=[...new Set(shots)];
  const split=selected.length>1&&!action.radius&&projectileCount(action,action.level)>1;
  if(split&&shots.length!==action.sequence?.length)throw new GameError('Распределите все снаряды между целями');
  const actorPoint = {x: actor.x, y: actor.y,floorId:floorOf(actor),altitude:actor.altitude}, first = location.tokens.find(t => t.id === selected[0]);
  if (first?.reserve) throw new GameError('Цель недоступна', 403);
  const isArea = !!action.radius, self = action.range === 0;
  if (!isArea && !split && selected.length > 1) throw new GameError('Для этого действия выберите одну цель');
  const aim=isArea?targetPoint(command)??first:first??targetPoint(command);
  const destination=self?actorPoint:{...(aim??actorPoint),floorId:aim?.floorId??floorOf(actor)};
  const destinationId=floorOf(destination);
  if(!hasFloor(location,destinationId))throw new GameError('Этаж цели не найден');
  const targetMap=floorMap(location,destinationId);
  const projectedActor=destinationId===floorOf(actor)?actor:pointOnFloor(location,worldPoint(location,actor),destinationId);
  const area=areaTemplate(targetMap,projectedActor,aim,action);
  if(isArea&&!area)throw new GameError('Укажите точку или направление на карте');
  const point:SpatialPoint={...(area?.origin??destination),floorId:destinationId,altitude:destination.altitude};
  const bounds=mapSize(targetMap.mapData);
  if (point.x < 0 || point.x > bounds.width || point.y < 0 || point.y > bounds.height) throw new GameError('Цель находится за пределами карты');
  const isSpatial=destinationId!==floorOf(actor)||!!actor.altitude||!!point.altitude;
  const distance=isSpatial?spatialDistance(location,actor,point):mapDistance(scene,actor,point,d20);
  if(!self&&distance>action.range+.01)throw new GameError('Цель слишком далеко',403);
  if(!self&&!(isSpatial?spatialClear(location,actor,point,'movement'):segmentClear(scene,actor,point,'movement')))throw new GameError('Цель закрыта стеной или перекрытием',403);

  let targets=self?[actor]:first?[first]:[];
  if(split){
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
  }
  if (!gm && !area && !split && targets.some(t => t.hidden || t.ownerId !== member.userId && !visibleOnMap(targetMap,t,member.userId)&&(!isSpatial||spatialDistance(location,actor,t)>sightDistance(scene,actor)||!spatialClear(location,actor,t,'vision')))) {
    throw new GameError('Цель недоступна', 403);
  }
  if (d20) {
    if (!area && targets.some(t => deathSaves(t)?.status === 'dead')) throw new GameError('Цель мертва');
    targets = targets.filter(t => deathSaves(t)?.status !== 'dead');
  }
  const firstAid = action.id === 'first-aid' && d20;
  if (action.id === 'first-aid' && !d20) throw new GameError('Первая помощь доступна в правилах D&D 5e');
  if (firstAid && (!targets.length || deathSaves(targets[0])?.status !== 'dying')) {
    throw new GameError('Выберите умирающее существо в пределах досягаемости');
  }
  if (!area && !targets.length && (action.kind !== 'utility'||projectileCount(action,action.level)>1)) throw new GameError('Выберите цель');

  if(d20&&action.id==='spell:hold-person'&&targets.some(t=>t.creatureType&&t.creatureType!=='humanoid'))
    throw new GameError('Удержание личности действует только на гуманоидов');
  if(d20&&['spell:cure-wounds','spell:healing-word','spell:heal'].includes(action.id)&&targets.some(t=>t.creatureType==='undead'||t.creatureType==='construct'))
    throw new GameError('Это заклинание не лечит нежить и конструктов');
  if(d20&&action.id==='weapon'&&state.treasury?.ammunition&&!override)consumeAmmo(actor);
  if(!resuming){
  const used=actor.expended?.[action.id]?.spent??0;
  if(action.uses&&used>=action.uses)throw new GameError(action.recharge?'Действие ещё не перезарядилось':'Использования закончились до долгого отдыха',403);
  if(exploring)delete actor.shortRest;
  if (action.level > 0&&!action.innate&&!ritual) {
    const available = actor.spellSlots?.[String(action.level)] ?? 0;
    if (available < 1) throw new GameError('Нет ячеек этого уровня', 403);
    actor.maxSpellSlots ??= {...actor.spellSlots};
    spendSlot(actor,action.level);
  }
  if(action.uses){
    actor.expended={...actor.expended,[action.id]:{spent:used+1,recharge:action.recharge}};
  }
  if(!exploring&&d20&&action.id.startsWith('spell:')&&(action.level>0||action.cost!=='action')){
    state.combat.spellTurn={...state.combat.spellTurn,[actor.id]:action.cost==='bonus'?'bonus':'other'};
  }
  if(!exploring&&action.id==='weapon')(state.combat.tactics??={}).weaponUsed=actor.id;
  if(flurry)actor.flurry!--;
  else if (!exploring&&extra) state.combat.attacksRemaining = {...state.combat.attacksRemaining, [actor.id]: remaining - 1};
  else if(!exploring){
    state.combat[budget] = {...state.combat[budget], [actor.id]: true};
    if (action.id === 'weapon') {
      state.combat.attacksRemaining = {...state.combat.attacksRemaining, [actor.id]: action.loading?0:extraAttacks(actor)};
    }
  }
  if(!exploring&&d20&&action.id.startsWith('spell:')&&action.id!=='spell:counterspell'&&!(gm&&command.unopposed===true)
    &&intercept(state,actor,action,shots,targetPoint(command),command.knockout===true))return;
  }
  if (action.concentration) {
    clearConcentration(location, actor);
    actor.concentration = action.id;
    startMagic(location,actor,action,point.x,point.y,destinationId,first);
  }
  if (action.id === 'spell:shield') actor.shieldUntilTurn = true;
  const edge = self ? area?.points?.slice(1,3) : undefined;
  const impact = edge ? {x:(edge[0].x+edge[1].x)/2,y:(edge[0].y+edge[1].y)/2} : {x:point.x,y:point.y};
  const effect: CombatEffect = {
    castMinutes:exploring?((action.castMinutes??0)+(ritual?10:0)||undefined):undefined,
    id: crypto.randomUUID(), floorId:destinationId===groundFloor?undefined:destinationId, name: action.name+(ritual?' · ритуал':''), kind: action.effect, actorId: actor.id,
    targetIds: targets.map(t => t.id), from: actorPoint, to: impact, radius: action.radius ?? 0, area: area ?? undefined,
    color: colors[action.effect] ?? '#cba5ff', createdAt: Date.now(), results: [],
  };
  const held:ShieldQueue={effect,hits:[]};
  const sharedDamage = new Map<string, RollResult>();
  const actions = action.sequence ?? [action];
  for (const target of targets) {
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
        const advantage = d20 && (target.reckless || actor.reckless&&melee&&armed&&(gear?.strength??true)&&activeCombatToken(state)===actor.id || hidden || !!helper || helpless || stunned(target) || petrified(target) || blinded(target) || restrained(target) || invisible(actor) || isProne(target) && adjacent);
        const disadvantage = tactics?.hidden?.[target.id]!==undefined || dodging(target)&&!blinded(target)&&!invisible(actor) || d20 && (isProne(actor) || isProne(target) && !adjacent
          || (actor.exhaustion??0)>=3 || poisoned(actor) || restrained(actor) || blinded(actor) || invisible(target) || !melee && threatened(location,actor)
          || !!sub.normalRange && distance>sub.normalRange+.01 || !!sub.heavy && ['tiny','small'].includes(actor.creatureSize??''));
        const dice = advantage === disadvantage ? '1d20' : advantage ? '2d20kh1' : '2d20kl1';
        const roll = rollDice(dice + '+' + (sub.attackBonus ?? actor.attackBonus ?? 4), [], [], random);
        rolls.push(roll);
        const natural = roll.groups[0].items.find(i => !i.dropped)!.value;
        const champion=d20&&actor.subclassId==='champion'&&sub.id==='weapon'&&(actor.level??0)>=3;
        const threshold=champion?((actor.level??0)>=15?18:19):20;
        const protection=armorClass(target)+(state.combat.tactics?.cover?.[target.id]??0);
        hit = natural !== 1 && (natural >= threshold || roll.total >= protection + (target.shieldUntilTurn ? 5 : 0));
        critical = hit && (natural >= threshold || helpless && adjacent);
        if(armed&&hit){
          const ally=location.tokens.some(t=>t.id!==actor.id&&t.id!==target.id&&!t.reserve&&!incapacitated(t)&&enemies(t,target)&&floorOf(t)===floorOf(target)&&mapDistance(scene,t,target,true)<=feetToScene(scene,5)+.01);
          strike={target:target.id,critical,melee,damageType:sub.damage[0]?.type??'physical',
           sneak:(!melee||!!gear?.finesse)&&((!!advantage&&!disadvantage)||!!ally&&(!disadvantage||!!advantage))};
        }
        shieldBlocks=natural<threshold&&roll.total<protection+5;
      }
      if (sub.kind === 'save' && sub.automated) {
        const check = saveAgainst(target, sub.saveAbility ?? 'dex', sub.saveDC ?? actor.saveDC ?? 12, random, d20, state.combat.tactics?.cover?.[target.id]);
        if (check.roll) rolls.push(check.roll);
        saved = check.saved;
        if (saved) {
          multiplier = sub.halfOnSave ? .5 : 0;
          hit = !!sub.halfOnSave;
        }
      }
      if (hit && sub.automated) {
        const beforeDamage=rolls.length;
        let damage = 0;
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
          if (affectedBy(target.immunities,part.type,sub) || target.shieldUntilTurn && sub.id === 'spell:magic-missile') continue;
          if (affectedBy(target.resistances,part.type,sub)||d20&&petrified(target)||target.rage&&['slashing','bludgeoning','piercing','physical'].includes(part.type)) amount = Math.floor(amount / 2);
          if (affectedBy(target.vulnerabilities,part.type,sub)) amount *= 2;
          damage += amount;
        }
        const isMelee = sub.melee ?? (sub.id === 'weapon' && sub.range <= feetToScene(scene, 5) + .01);
        if(d20&&!exploring&&!area&&(sub.kind==='attack'||sub.id==='spell:magic-missile')&&shieldSlots(state,target).length){
          held.hits.push({strike,targetId:target.id,damage,critical,blocks:shieldBlocks,knockout:command.knockout===true&&isMelee&&sub.kind==='attack',rolls:rolls.splice(beforeDamage)});
          continue;
        }
        if(strike)actor.lastStrike=strike;
        damageToken(target, location, damage, {critical, knockout: command.knockout === true && sub.kind === 'attack' && isMelee, d20, random});
        total += damage;
        const save=concentrationSave(location,target,damage,random);
        if(save)rolls.push(save);
        const immune=sub.condition==='Парализован'&&target.conditionImmunities?.includes('paralyzed')
          ||sub.condition==='Ослеплён'&&target.conditionImmunities?.includes('blinded');
        if (sub.condition && !immune && !saved && (!d20 || deathSaves(target)?.status !== 'dead')) {
          if (!target.conditions.includes(sub.condition)) target.conditions.push(sub.condition);
          target.statusEffects = [...(target.statusEffects ?? []).filter(e => !(e.sourceId === actor.id && e.condition === sub.condition)), {
            id: crypto.randomUUID(), condition: sub.condition, sourceId: actor.id, rounds: Math.min(10000,sub.durationRounds ?? 10),
            concentration: !!sub.concentration, saveAbility: sub.saveAbility, saveDC: sub.saveDC,
          }];
          if (target.concentration && incapacitated(target)) clearConcentration(location, target);
        }
      }
      anyHit ||= hit;
      anyCritical ||= critical;
    }
    effect.results.push({
      id: target.id, hit: anyHit, amount: total, saved, critical: anyCritical, rolls,
      finisher: d20 && total > 0 && actor.id !== target.id && deathSaves(target)?.status === 'dead'
        ? finisherClass(actor.classId) : undefined,
      detail: d20 && target.hp === 0 ? vitalityLabel(target) : undefined,
    });
  }
  if(held.hits.length)promptShield(state,held);
  else addEffect(state, effect);
}
