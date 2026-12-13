import type {WorldState, Token, Member, Command, RollResult} from './types';
import type {BattleAction, BattlePoint, CombatEffect} from './combat-types';
import {GameError} from './errors';
import {rollDice, secureInt} from './dice';
import {activeCombatToken, mapDistance, movementLeft} from './movement';
import {visibleOnMap, segmentClear} from './vision';
import {areaCoverage, areaTemplate, feetToScene} from './area';
import {
  applyDeathSave, cannotMove, clearConcentration, damageToken, deathSaves,
  healToken, incapacitated, isProne, isUnconscious, putDown, removeProne, vitalityLabel,
} from './vitality';

const abilityNames: Record<string, string> = {str: 'Сила', dex: 'Ловкость', con: 'Телосложение', int: 'Интеллект', wis: 'Мудрость', cha: 'Харизма'};
const colors: Record<string, string> = {fire: '#ff914d', cold: '#8fddff', lightning: '#c6adff', healing: '#91e4b3', necrotic: '#bc8ae6', radiant: '#ffe9a3', acid: '#b8dd68', poison: '#9bc77d', force: '#d7b2ff', slash: '#f4d3ad', shield: '#88c8ed'};
const paralyzed = (token: Token) => token.conditions.some(c => /^(paralyzed|парализован)$/i.test(c));
const stunned = (token: Token) => token.conditions.some(c => /^(stunned|ошеломлён)$/i.test(c));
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
    : result ? vitalityLabel(actor) : 'Восстановлено 1 HP';
  const point = {x: actor.x, y: actor.y};
  addEffect(state, {
    id: crypto.randomUUID(), name: 'Спасбросок от смерти', kind: 'death-save',
    actorId: actor.id, targetIds: [actor.id], from: point, to: point, radius: 0, color: '#e9b881', createdAt: Date.now(),
    results: [{id: actor.id, hit: roll.total >= 10, amount: result ? 0 : -1, detail, rolls: [roll]}],
  });
}

export function beginTurn(state: WorldState) {
  const id = state.combat.order[state.combat.turn];
  delete state.combat.currentTokenId;
  if (!id) return;
  state.combat.movement = {...state.combat.movement, [id]: 0};
  state.combat.actions = {...state.combat.actions, [id]: false};
  state.combat.bonus = {...state.combat.bonus, [id]: false};
  state.combat.reactions = {...state.combat.reactions, [id]: false};
  state.combat.dash = {...state.combat.dash, [id]: 0};
  state.combat.attacksRemaining = {...state.combat.attacksRemaining, [id]: 0};
  const actor = activeScene(state).tokens.find(t => t.id === id);
  if (actor) {
    actor.shieldUntilTurn = false;
    actor.conditions = actor.conditions.filter(c => c !== 'Уклонение');
  }
  markDeathSave(state);
}

export function nextTurn(state: WorldState, random: (sides: number) => number = secureInt) {
  const scene = activeScene(state), previous = scene.tokens.find(t => t.id === activeCombatToken(state));
  const pending = pendingDeathSave(state);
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
      beginTurn(state);
      return;
    }
  }
  state.combat.active = false;
  delete state.combat.deathSavePending;
}

function actingToken(state: WorldState, member: Member, command: Command) {
  const actor = activeScene(state).tokens.find(t => t.id === command.actorId);
  if (!actor) throw new GameError('Персонаж не найден');
  if (member.role !== 'gm' && actor.ownerId !== member.userId) throw new GameError('Это чужой персонаж', 403);
  if (state.paused && member.role !== 'gm') throw new GameError('Игра приостановлена', 403);
  if (!state.combat.active) throw new GameError('Сначала начните бой');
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
    const cost = (actor.speed ?? 9) / 2;
    if (!cost || movementLeft(state, actor) < cost) throw new GameError('Чтобы встать, нужно потратить половину скорости', 403);
    state.combat.movement = {...state.combat.movement, [actor.id]: (state.combat.movement?.[actor.id] ?? 0) + cost};
    removeProne(actor);
    return;
  }
  if (incapacitated(actor)) throw new GameError('Персонаж сейчас не может действовать', 403);
  if (state.combat.actions?.[actor.id]) throw new GameError('Действие на этом ходу уже потрачено', 403);
  state.combat.actions = {...state.combat.actions, [actor.id]: true};
  if (command.type === 'combat.dash') {
    state.combat.dash = {...state.combat.dash, [actor.id]: (state.combat.dash?.[actor.id] ?? 0) + (cannotMove(actor) ? 0 : actor.speed ?? 9)};
  }
  if (command.type === 'combat.dodge' && !actor.conditions.includes('Уклонение')) actor.conditions.push('Уклонение');
}

function saveAgainst(target: Token, ability: string, dc: number, random: (sides: number) => number, d20: boolean) {
  if (d20 && (ability === 'str' || ability === 'dex') && (isUnconscious(target) || paralyzed(target) || stunned(target))) return {saved: false};
  const dice = d20 && ability === 'dex' && dodging(target) ? '2d20kh1' : '1d20';
  const roll = rollDice(dice + '+' + savingBonus(target, ability), [], [], random);
  return {saved: roll.total >= dc, roll};
}

function targetPoint(command: Command): BattlePoint | undefined {
  const point = command.point as Partial<BattlePoint> | undefined;
  return point && typeof point.x === 'number' && typeof point.y === 'number' && Number.isFinite(point.x) && Number.isFinite(point.y)
    ? {x: point.x, y: point.y} : undefined;
}

export function executeBattle(state: WorldState, member: Member, command: Command, random: (sides: number) => number = secureInt) {
  const actor = actingToken(state, member, command), scene = activeScene(state), action = command.resolvedAction as BattleAction;
  if (!action) throw new GameError('Действие не найдено');
  const gm = member.role === 'gm', d20 = state.system.id === 'd20', override = gm && command.override === true;
  if (incapacitated(actor)) throw new GameError('Персонаж сейчас не может действовать', 403);
  if (action.cost !== 'reaction' && activeCombatToken(state) !== actor.id && !override) throw new GameError('Сейчас ход другого участника', 403);
  const budget = action.cost === 'bonus' ? 'bonus' : action.cost === 'reaction' ? 'reactions' : 'actions';
  const remaining = state.combat.attacksRemaining?.[actor.id] ?? 0, extra = action.id === 'weapon' && remaining > 0;
  if (state.combat[budget]?.[actor.id] && !extra && !override) throw new GameError('Этот ресурс на текущем ходу уже потрачен', 403);

  const selected = Array.isArray(command.targetIds) ? [...new Set(command.targetIds.filter((id): id is string => typeof id === 'string'))] : [];
  const actorPoint = {x: actor.x, y: actor.y}, first = scene.tokens.find(t => t.id === selected[0]);
  const isArea = !!action.radius, self = action.range === 0;
  if (!isArea && selected.length > 1) throw new GameError('Для этого действия выберите одну цель');
  const aim = isArea ? targetPoint(command) ?? first : first ?? targetPoint(command);
  const area = areaTemplate(scene, actor, aim, action);
  if (isArea && !area) throw new GameError('Укажите точку или направление на карте');
  const point = area?.origin ?? (self ? actorPoint : aim ?? actorPoint);
  if (point.x < 0 || point.x > 1800 || point.y < 0 || point.y > 1200) throw new GameError('Цель находится за пределами карты');
  if (!self && mapDistance(scene, actor, point, d20) > action.range + .01) throw new GameError('Цель слишком далеко', 403);
  if (!self && !segmentClear(scene, actor, point, 'movement')) throw new GameError('Цель закрыта стеной', 403);

  let targets = area ? scene.tokens.filter(areaCoverage(scene, area)) : self ? [actor] : first ? [first] : [];
  if (!gm && !area && targets.some(t => t.hidden || t.ownerId !== member.userId && !visibleOnMap(scene, t, member.userId))) {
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
  if (!area && !targets.length && action.kind !== 'utility') throw new GameError('Выберите цель');

  if (action.level > 0) {
    const available = actor.spellSlots?.[String(action.level)] ?? 0;
    if (available < 1) throw new GameError('Нет ячеек этого уровня', 403);
    actor.spellSlots = {...actor.spellSlots, [String(action.level)]: available - 1};
  }
  if (extra) state.combat.attacksRemaining = {...state.combat.attacksRemaining, [actor.id]: remaining - 1};
  else {
    state.combat[budget] = {...state.combat[budget], [actor.id]: true};
    if (action.id === 'weapon') {
      const level = actor.level ?? 1;
      const hasExtraAttack = ['fighter', 'barbarian', 'ranger', 'paladin', 'monk'].includes(actor.classId ?? '');
      const count = actor.classId === 'fighter' && level >= 11 ? level >= 20 ? 4 : 3 : hasExtraAttack && level >= 5 ? 2 : 1;
      state.combat.attacksRemaining = {...state.combat.attacksRemaining, [actor.id]: count - 1};
    }
  }
  if (action.concentration) {
    clearConcentration(scene, actor);
    actor.concentration = action.id;
  }
  if (action.id === 'spell:shield') actor.shieldUntilTurn = true;
  const edge = self ? area?.points?.slice(1,3) : undefined;
  const impact = edge ? {x:(edge[0].x+edge[1].x)/2,y:(edge[0].y+edge[1].y)/2} : {x:point.x,y:point.y};
  const effect: CombatEffect = {
    id: crypto.randomUUID(), name: action.name, kind: action.effect, actorId: actor.id,
    targetIds: targets.map(t => t.id), from: actorPoint, to: impact, radius: action.radius ?? 0, area: area ?? undefined,
    color: colors[action.effect] ?? '#cba5ff', createdAt: Date.now(), results: [],
  };
  const sharedDamage = new Map<string, RollResult>();
  const actions = action.sequence ?? [action];
  for (const target of targets) {
    if (firstAid) {
      const roll = rollDice('1d20+' + (actor.medicineBonus ?? actor.attributes['Мудрость'] ?? 0), [], [], random);
      const hit = roll.total >= 10;
      if (hit) putDown(target, scene, 'stable', random);
      effect.results.push({id: target.id, hit, amount: 0, detail: hit ? 'Стабилизирован' : 'Медицина, Сл 10 · неудача', rolls: [roll]});
      continue;
    }
    const rolls: RollResult[] = [];
    let total = 0, anyHit = false, anyCritical = false, saved = false;
    const adjacent = mapDistance(scene, actor, target, d20) <= feetToScene(scene, 5) + .01;
    for (const [actionIndex, sub] of actions.entries()) {
      if (d20 && deathSaves(target)?.status === 'dead') break;
      let hit = true, critical = false, multiplier = 1;
      saved = false;
      if (sub.kind === 'attack') {
        const helpless = d20 && (isUnconscious(target) || paralyzed(target));
        const advantage = d20 && (helpless || stunned(target) || isProne(target) && adjacent);
        const disadvantage = dodging(target) || d20 && (isProne(actor) || isProne(target) && !adjacent);
        const dice = advantage === disadvantage ? '1d20' : advantage ? '2d20kh1' : '2d20kl1';
        const roll = rollDice(dice + '+' + (sub.attackBonus ?? actor.attackBonus ?? 4), [], [], random);
        rolls.push(roll);
        const natural = roll.groups[0].items.find(i => !i.dropped)!.value;
        hit = natural !== 1 && (natural === 20 || roll.total >= target.armor + (target.shieldUntilTurn ? 5 : 0));
        critical = hit && (natural === 20 || helpless && adjacent);
      }
      if (sub.kind === 'save' && sub.automated) {
        const check = saveAgainst(target, sub.saveAbility ?? 'dex', sub.saveDC ?? actor.saveDC ?? 12, random, d20);
        if (check.roll) rolls.push(check.roll);
        saved = check.saved;
        if (saved) {
          multiplier = sub.halfOnSave ? .5 : 0;
          hit = !!sub.halfOnSave;
        }
      }
      if (hit && sub.automated) {
        let damage = 0;
        for (const [partIndex, part] of sub.damage.entries()) {
          const dice = critical ? part.dice.replace(/(\d*)d(\d+)/g, (_, n, sides) => String(2 * Number(n || 1)) + 'd' + sides) : part.dice;
          const key = actionIndex + ':' + partIndex;
          const shared = !!area && sub.kind !== 'attack';
          const roll = (shared ? sharedDamage.get(key) : undefined) ?? rollDice(dice, [], [], random);
          if (shared) sharedDamage.set(key, roll);
          rolls.push(roll);
          let amount = Math.max(0, Math.floor(roll.total * multiplier));
          if (sub.kind === 'heal') {
            if (d20) total -= healToken(target, amount);
            else {
              const previousHp = target.hp;
              target.hp = Math.min(target.maxHp, target.hp + amount);
              total -= target.hp - previousHp;
              if (target.hp > 0) target.conditions = target.conditions.filter(c => c !== 'Без сознания');
            }
            continue;
          }
          if (target.immunities?.includes(part.type) || target.shieldUntilTurn && sub.id === 'spell:magic-missile') continue;
          if (target.resistances?.includes(part.type)) amount = Math.floor(amount / 2);
          if (target.vulnerabilities?.includes(part.type)) amount *= 2;
          damage += amount;
        }
        const isMelee = sub.melee ?? (sub.id === 'weapon' && sub.range <= feetToScene(scene, 5) + .01);
        damageToken(target, scene, damage, {critical, knockout: command.knockout === true && sub.kind === 'attack' && isMelee, d20, random});
        total += damage;
        if (target.concentration && damage > 0) {
          const concentration = rollDice('1d20+' + savingBonus(target, 'con'), [], [], random);
          rolls.push(concentration);
          if (concentration.total < Math.max(10, Math.floor(damage / 2))) clearConcentration(scene, target);
        }
        if (sub.condition && !saved && (!d20 || deathSaves(target)?.status !== 'dead')) {
          if (!target.conditions.includes(sub.condition)) target.conditions.push(sub.condition);
          target.statusEffects = [...(target.statusEffects ?? []).filter(e => !(e.sourceId === actor.id && e.condition === sub.condition)), {
            id: crypto.randomUUID(), condition: sub.condition, sourceId: actor.id, rounds: sub.durationRounds ?? 10,
            concentration: !!sub.concentration, saveAbility: sub.saveAbility, saveDC: sub.saveDC,
          }];
          if (target.concentration && incapacitated(target)) clearConcentration(scene, target);
        }
      }
      anyHit ||= hit;
      anyCritical ||= critical;
    }
    effect.results.push({
      id: target.id, hit: anyHit, amount: total, saved, critical: anyCritical, rolls,
      detail: d20 && target.hp === 0 ? vitalityLabel(target) : undefined,
    });
  }
  addEffect(state, effect);
}
