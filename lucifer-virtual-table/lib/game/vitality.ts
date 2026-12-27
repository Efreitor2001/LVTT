import type {Scene, Token} from './types';
import {secureInt} from './dice';

export type DeathSaves = {
  status: 'dying' | 'stable' | 'dead';
  successes: number;
  failures: number;
  recoveryHours?: number;
};

export const prone = 'Сбит с ног';
const legacyUnconscious = 'Без сознания';

export function usesDeathSaves(token: Token) {
  if (token.deathSaveMode && token.deathSaveMode !== 'auto') return token.deathSaveMode === 'character';
  return !!token.ownerId || !(token.monsterId || token.faction === 'hostile' || token.portrait === 'enemy');
}

export function deathSaves(token: Token): DeathSaves | null {
  if (token.hp > 0) return null;
  return token.deathSaves ?? {status: usesDeathSaves(token) ? 'dying' : 'dead', successes: 0, failures: 0};
}

export function vitalityLabel(token: Token) {
  const status = deathSaves(token);
  if (status?.status === 'dead') return 'Мёртв';
  if (status?.status === 'stable') return 'Стабилен · без сознания';
  if (status) return 'При смерти';
  return '';
}

export const blinded=(token:Token)=>token.conditions.some(c=>/^(blinded|ослепл[её]н(?:ный)?)$/i.test(c));
export const poisoned=(token:Token)=>token.conditions.some(c=>/^(poisoned|отравлен(?:ный)?)$/i.test(c));
export const restrained=(token:Token)=>token.conditions.some(c=>/^(restrained|опутан(?:ный)?)$/i.test(c));
export const invisible=(token:Token)=>token.conditions.some(c=>/^(invisible|невидим(?:ый)?)$/i.test(c));
export const petrified=(token:Token)=>token.conditions.some(c=>/^(petrified|окаменел|окаменевший)$/i.test(c));

export function isUnconscious(token: Token) {
  return token.hp <= 0 || token.conditions.some(c => /^(unconscious|бессознательный|без сознания)$/i.test(c));
}

export function isProne(token: Token) {
  return isUnconscious(token) || token.conditions.some(c => /^(prone|сбит(?:ый)? с ног|лежащий|лёжа)$/i.test(c));
}

export function incapacitated(token: Token) {
  return isUnconscious(token) || token.conditions.some(c => /^(incapacitated|парализован(?:ный)?|paralyzed|stunned|ошеломл[её]н(?:ный)?|недееспособен|недееспособный|petrified|окаменел|окаменевший)$/i.test(c));
}

export function cannotMove(token: Token) {
  return isUnconscious(token) || token.conditions.some(c => /^(paralyzed|stunned|restrained|grappled|petrified|парализован(?:ный)?|опутан(?:ный)?|схвачен(?:ный)?|ошеломл[её]н(?:ный)?|окаменел|окаменевший)$/i.test(c));
}

export function removeProne(token: Token) {
  token.conditions = token.conditions.filter(c => !/^(prone|сбит(?:ый)? с ног|лежащий|лёжа)$/i.test(c));
}

export function clearConcentration(scene: Scene, actor: Token) {
  actor.concentration = null;
  delete actor.spellZone;delete actor.magicDuration;delete actor.mark;delete actor.readiedSpell;
  for (const token of scene.tokens) {
    if(token.timedEffects)token.timedEffects=token.timedEffects.filter(effect=>!effect.concentration||effect.sourceId!==actor.id);
    const removed = token.statusEffects?.filter(effect => effect.sourceId === actor.id && effect.concentration);
    if (!removed?.length) continue;
    token.statusEffects = token.statusEffects?.filter(effect => !removed.includes(effect));
    token.conditions = token.conditions.filter(condition => !removed.some(e => e.condition === condition)
      || token.statusEffects?.some(e => e.condition === condition));
  }
}

export function putDown(token: Token, scene: Scene, status: DeathSaves['status'], random = secureInt) {
  delete token.rage;
  delete token.wildShape;
  token.hp = 0;
  token.deathSaves = {status, successes: 0, failures: 0};
  if (status === 'stable') token.deathSaves.recoveryHours = random(4);
  if (!token.conditions.includes(prone)) token.conditions.push(prone);
  if (token.concentration) clearConcentration(scene, token);
}

export function setExhaustion(t:Token,scene:Scene,level:number){
  if(level>=4&&!t.restedMaxHp){
    t.restedMaxHp=t.maxHp;
    t.maxHp=Math.max(1,Math.floor(t.maxHp/2));
    t.hp=Math.min(t.hp,t.maxHp);
  }else if(level<4&&t.restedMaxHp){
    t.maxHp=t.restedMaxHp;delete t.restedMaxHp;
  }
  t.exhaustion=level;
  if(level>=6)putDown(t,scene,'dead');
}

export function healToken(token: Token, amount: number, revive = false) {
  if (amount <= 0 || !revive && deathSaves(token)?.status === 'dead') return 0;
  if(token.wildShape){
    const shape=token.wildShape,gain=Math.min(shape.maxHp-shape.hp,amount);
    shape.hp+=gain;
    return gain;
  }
  const before = Math.max(0, token.hp);
  token.hp = Math.min(token.maxHp, before + amount);
  if (token.hp > 0) {
    delete token.deathSaves;
    if (before === 0) {
      if (!token.conditions.includes(prone)) token.conditions.push(prone);
      if (!token.statusEffects?.some(effect => effect.condition === legacyUnconscious)) {
        token.conditions = token.conditions.filter(c => c !== legacyUnconscious);
      }
    }
  }
  return token.hp - before;
}

export function addDeathFailures(token: Token, scene: Scene, count: number) {
  const status = deathSaves(token);
  if (!status || status.status === 'dead') return;
  const failures = status.failures + count;
  if (failures >= 3) putDown(token, scene, 'dead');
  else token.deathSaves = {status: 'dying', successes: status.successes, failures};
}

export function damageToken(token: Token, scene: Scene, amount: number, options: {
  critical?: boolean; knockout?: boolean; d20?: boolean; random?: (sides: number) => number; ignoreTemporary?: boolean;
} = {}) {
  const {critical, knockout, d20 = true, random, ignoreTemporary} = options;
  if (amount <= 0 || d20 && deathSaves(token)?.status === 'dead') return;
  const absorbed = ignoreTemporary ? 0 : Math.min(token.tempHp ?? 0, amount);
  if (absorbed) token.tempHp = (token.tempHp ?? 0) - absorbed;
  if(token.turned){delete token.turned;token.conditions=token.conditions.filter(c=>c!=='Изгнан');}
  if(token.rage)token.rage.active=true;
  if(token.wildShape){
    const loss=Math.min(token.wildShape.hp,amount-absorbed);
    amount-=loss;token.wildShape.hp-=loss;
    if(token.wildShape.hp===0)delete token.wildShape;
    if(amount===absorbed)return;
  }
  const previousHp = token.hp;
  token.hp = Math.max(0, previousHp - (amount - absorbed));
  if (!d20) {
    if (token.hp === 0) {
      if (!token.conditions.includes(legacyUnconscious)) token.conditions.push(legacyUnconscious);
      if (token.concentration) clearConcentration(scene, token);
    }
    return;
  }
  if (token.hp > 0) return;
  if (previousHp <= 0) {
    if (amount >= token.maxHp) putDown(token, scene, 'dead');
    else addDeathFailures(token, scene, critical ? 2 : 1);
  } else if (knockout) {
    putDown(token, scene, 'stable', random);
  } else if (amount - absorbed - previousHp >= token.maxHp) {
    putDown(token, scene, 'dead');
  } else {
    putDown(token, scene, usesDeathSaves(token) ? 'dying' : 'dead');
  }
}

export function applyDeathSave(token: Token, scene: Scene, natural: number, total: number, random = secureInt) {
  const status = deathSaves(token);
  if (status?.status !== 'dying') return;
  if (natural === 20) healToken(token, 1);
  else if (natural === 1 || total < 10) addDeathFailures(token, scene, natural === 1 ? 2 : 1);
  else if (status.successes >= 2) putDown(token, scene, 'stable', random);
  else token.deathSaves = {...status, successes: status.successes + 1};
}
