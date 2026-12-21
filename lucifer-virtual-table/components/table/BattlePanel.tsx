'use client';

import {useEffect, useState} from 'react';
import type {RulingContext} from './Rulings';
import {Reveal} from './Audience';
import {finishers} from './finisher-art';
import {Crosshair, Dices, Flame, Footprints, Play, Shield, SkipForward} from 'lucide-react';
import type {World, Command, RollResult} from '../../lib/game/types';
import type {BattleAction, BattlePoint} from '../../lib/game/combat-types';
import {activeCombatToken, movementLeft} from '../../lib/game/movement';
import {explorationSpell,projectileCount,spellTurnProblem} from '../../lib/game/battle';
import {needsAreaPoint} from '../../lib/game/area';
import {cannotMove, deathSaves, incapacitated, isProne, vitalityLabel} from '../../lib/game/vitality';
import {naturalRolls,rollSelections} from '../../lib/game/roll-display';
import {NaturalRollBadges,RollFaces} from './RollDetails';

export type Aim = (BattlePoint & {id?: string;floorId?:string}) | null;
export type AreaAim = {actorId: string; action: Pick<BattleAction, 'range' | 'radius' | 'shape' | 'width' | 'centered' | 'spreadsAroundCorners'>};

import {rank} from '../../lib/game/class-levels';
import {classActions} from '../../lib/game/class-actions';
import {Tactics} from './Tactics';
import {ClassActions} from './ClassActions';

const measurements = {sphere: 'радиус', cylinder: 'радиус', cone: 'длина конуса', line: 'длина линии', cube: 'сторона куба'};
const format = (number: number) => new Intl.NumberFormat('ru-RU', {maximumFractionDigits: 2}).format(number);

export default function BattlePanel({world, openRuling, userId, actorId, aim, aiming, onAim, onTarget, onAreaChange, command, notify, onShowRoll}: {
  openRuling:(context:RulingContext)=>void;
  world: World; userId: string; actorId: string | null; aim: Aim; aiming: boolean; onAim: (value: boolean) => void;
  onTarget: (aim: Aim) => void; onAreaChange: (area: AreaAim | null) => void;
  command: (command: Command) => Promise<boolean>; notify: (message: string) => void; onShowRoll: (roll: RollResult) => void;
}) {
  const state = world.state, scene = state.scenes.find(s => s.id === state.activeScene)!;
  const actor = scene.tokens.find(t => t.id === actorId), gm = world.role === 'gm', d20 = state.system.id === 'd20';
  const can = !!actor && (gm || actor.ownerId === userId);
  const [available, setAvailable] = useState<{key: string; actions: BattleAction[]}>();
  const [actionId, setAction] = useState('weapon');
  const [slotChoice, setSlot] = useState<{id: string; level: number}>({id: '', level: 0});
  const [override, setOverride] = useState(false);
  const [knockout, setKnockout] = useState(false);
  const [meta,setMeta]=useState('');
  const [ritualCast,setRitual]=useState(false);
  const [allocate,setAllocate]=useState(false);
  const [projectiles,setProjectiles]=useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const sceneScale = JSON.stringify({unit: scene.unit, gridSize: scene.gridSize, distance: scene.distance});
  const actorData = JSON.stringify(actor && {
    id: actor.id, attributes: actor.attributes, level: actor.level, classId: actor.classId, monsterId: actor.monsterId,
    invocations:actor.invocations,levels:actor.levels,classSpells:actor.classSpells,flurry:actor.flurry,spellbook:actor.spellbook,inventory:actor.inventory, species:actor.species, subraceId:actor.subraceId, subclassId:actor.subclassId, abilities: actor.abilities, attackRange: actor.attackRange, attackBonus: actor.attackBonus,
    spellAttackBonus: actor.spellAttackBonus, damage: actor.damage, saveDC: actor.saveDC,
  });
  // The demo catalog requires the complete token schema; keep it separate from the action cache key.
  const mode = world.id, lookup = mode + ':' + scene.id + ':' + sceneScale + ':' + actorData;
  const exploring=!state.combat.active;
  const actions=available?.key===lookup?available.actions.filter(a=>exploring?explorationSpell(a):!a.ritualOnly&&(!a.longCast||gm&&override)&&(!['spell:shield','spell:counterspell'].includes(a.id)||gm&&override)&&(d20||a.id!=='first-aid')):[];
  const action = actions.find(a => a.id === actionId) ?? actions[0];
  const defaultSlot=action?.level?Object.entries(actor?.spellSlots??{}).find(([n,count])=>Number(n)>=action.level&&count>0)?.[0]:undefined;
  const ritual=!!(exploring&&action?.ritual&&(ritualCast||action.ritualOnly));
  const slot = action?.innate||ritual?action.level:slotChoice.id === action?.id ? slotChoice.level : Number(defaultSlot??action?.level??0);
  const radius = action?.radius === undefined ? undefined : action.radius + (action.radiusPerSlot ?? 0) * (slot - action.level);
  const magic=!!(action?.id.startsWith('spell:')&&actor&&rank(actor,'sorcerer')>=3&&!action.longCast);
  const metamagic=magic?meta:'';
  const actionRange = metamagic==='distant'&&action?action.range*(action.touch?6:2):action?.range, shape = action?.shape, width = action?.width, centered = action?.centered, spreadsAroundCorners = action?.spreadsAroundCorners;
  const disabledByCondition = !!actor && incapacitated(actor);

  useEffect(() => {
    if (!actor || !can) return;
    const controller = new AbortController();
    const request = mode === 'demo'
      ? fetch('/api/catalog', {method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({kind: 'actions', actor, scene: JSON.parse(sceneScale)}), signal: controller.signal})
      : fetch('/api/worlds/' + mode + '/actions?token=' + encodeURIComponent(actor.id), {signal: controller.signal});
    request.then(r => {if (!r.ok) throw new Error();return r.json() as Promise<{actions: BattleAction[]}>;})
      .then(result => setAvailable({key: lookup, actions: result.actions ?? []})).catch(() => {});
    return () => controller.abort();
    // The serialized lookup tracks every action field used by the server.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lookup, can]);

  useEffect(() => {
    if (can && actorId && radius && actionRange !== undefined && !disabledByCondition) {
      onAreaChange({actorId, action: {radius, range: actionRange, shape, width, centered, spreadsAroundCorners}});
      return () => onAreaChange(null);
    }
  }, [can, actorId, radius, actionRange, shape, width, centered, spreadsAroundCorners, disabledByCondition, onAreaChange]);

  if (!actor) return null;
  const turn = exploring||activeCombatToken(state) === actor.id;
  const count=action?projectileCount(action,slot):1;
  const split=allocate&&count>1;
  const distribution=Array.from({length:count},(_,i)=>projectiles[i]||aim?.id||'');
  const cost = metamagic==='quick'||action?.cost === 'bonus' ? 'bonus' : action?.cost === 'reaction' ? 'reactions' : 'actions';
  const spent = state.combat[cost]?.[actor.id], known = actor.spellSlots ?? {};
  const health = d20 ? deathSaves(actor) : null, deathSaveDue = health?.status === 'dying' && state.combat.deathSavePending === actor.id;
  const noPoint = !!radius && !!action && needsAreaPoint(action) && !aim;
  const aimToken=aim?.id?scene.tokens.find(t=>t.id===aim.id):null;
  const availableTarget=!!aimToken&&(!d20||!!radius||deathSaves(aimToken)?.status!=='dead');
  const noTarget = split?distribution.some(id=>!scene.tokens.some(t=>t.id===id)):!!action && !radius && action.range > 0 && (action.kind !== 'utility' || action.id === 'first-aid' || count>1) && !availableTarget;
  const spellError=action&&!override?spellTurnProblem(state,actor,metamagic==='quick'?{...action,cost:'bonus'}:action):undefined;
  const remainingUses=action?.uses?Math.max(0,action.uses-(actor.expended?.[action.id]?.spent??0)):undefined;
  const emptySlot=remainingUses===0||!ritual&&!action?.innate&&slot>0&&!(known[String(slot)]>0);

  async function cast() {
    if (!action || !actor) return;
    setBusy(true);
    try {
      let prepared = action;
      if (world.id === 'demo') {
        const response = await fetch('/api/catalog', {method: 'POST', headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({kind: 'action', actor, scene: JSON.parse(sceneScale), actionId: action.id, slotLevel: slot})});
        const result = await response.json() as {action: BattleAction; error?: string};
        if (!response.ok) throw new Error(result.error);
        prepared = result.action;
      }
      const ok = await command({
        type: 'combat.act', actorId: actor.id, actionId: action.id, slotLevel: slot || undefined,
        ritual,metamagic,targetIds: split?distribution:aim?.id ? [aim.id] : [], point: aim ? {x: aim.x, y: aim.y,floorId:aim.floorId} : undefined,
        resolvedAction: prepared, override, knockout: knockout && !!action.melee,
      });
      if (ok){setMeta('');onAim(false);setProjectiles([]);setAllocate(false);}
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Не удалось выполнить действие');
    } finally {
      setBusy(false);
    }
  }

  return <div className="battle-panel">
    <div className="battle-actor"><h3>{actor.name}</h3><span className={turn ? 'turn-label' : 'muted'}>{exploring?'Вне боя':turn ? 'Ход персонажа' : 'Выбранный персонаж'}</span></div>
    {health && <div className="vitality-card">
      <strong>{vitalityLabel(actor)}</strong>
      {health.status === 'dying' && <span>Успехи {health.successes} / 3 · провалы {health.failures} / 3</span>}
      {health.status === 'stable' && <span>Остаётся при 0 хитов до лечения или восстановления.</span>}
      {can && deathSaveDue && <button className="primary full" onClick={() => void command({type: 'combat.death-save', actorId: actor.id})}><Dices size={16}/>Спасбросок от смерти</button>}
    </div>}
    {!exploring&&!disabledByCondition && <div className="battle-resources"><span><Footprints size={13}/>{movementLeft(state, actor).toFixed(1)} / {actor.speed ?? 9} {scene.unit}</span><span className={state.combat.actions?.[actor.id] ? 'spent' : ''}>◆ Действие</span><span className={state.combat.bonus?.[actor.id] ? 'spent' : ''}>◇ Бонус</span><span className={state.combat.reactions?.[actor.id] ? 'spent' : ''}>↶ Реакция</span></div>}
    {can ? <>
      {!disabledByCondition && <>
        {d20&&!exploring&&<Tactics world={world} actor={actor} command={command}/>}
        {d20&&!exploring&&(classActions(actor).length>0||actor.concentration)&&<details className="class-tools"><summary>Способности класса</summary>
          <ClassActions key={actor.id} token={actor} world={world} command={command} pending={busy}/>
        </details>}
        <label>Действие<select aria-label="Боевое действие" value={action?.id ?? ''} onChange={e => {setAction(e.target.value);setMeta(''); setKnockout(false);setAllocate(false);setProjectiles([]);setRitual(false); onAim(false);}}>{actions.map(a => <option key={a.id} value={a.id}>{a.level ? '✦ ' + a.level : '◇'} · {a.name}{a.ritualOnly?' · только ритуал':''}</option>)}</select></label>
        {!action&&exploring&&<p className="muted">У героя нет доступных заклинаний вне боя.</p>}
          {action && <>
          <div className="ability-description"><strong>{action.name}</strong>
            <small>{action.range === 0 ? 'От персонажа' : format(action.range) + ' ' + scene.unit} · {action.cost === 'bonus' ? 'Бонусное действие' : action.cost === 'reaction' ? 'Реакция' : 'Действие'}{radius ? ' · ' + measurements[action.shape ?? 'sphere'] + ' ' + format(radius) + ' ' + scene.unit : ''}</small>
            <details><summary>Описание и особые правила</summary><p>{action.description}</p>{action.originalDescription&&<details><summary>Исходный текст правил</summary><p lang="en">{action.originalDescription}</p></details>}<p className="muted">{action.automated ? 'Особые условия из описания проверяет ведущий.' : 'Действие отмечается в журнале. Его эффект разрешает ведущий.'}</p></details>
          </div>
          {action.innate&&<small>Врождённая магия · {action.uses?'без ячейки':'без ограничения применений'}</small>}
          {remainingUses!==undefined&&<small>Осталось применений — {remainingUses} из {action.uses}. {typeof action.recharge==='number'?'В начале хода перезарядка на '+action.recharge+' или выше на 1d6.':action.recharge?'Восстановление после короткого или долгого отдыха.':'Восстановление после долгого отдыха.'}</small>}
          {magic&&<label>Метамагия<select value={metamagic} onChange={e=>setMeta(e.target.value)}>
           <option value="">Без метамагии</option>
           {!exploring&&action.cost==='action'&&<option value="quick">Ускоренное · 2 ед.</option>}
           {action.range>0&&<option value="distant">Далёкое · 1 ед.</option>}
          </select></label>}
          {exploring&&action.ritual&&<label className="check-label"><input type="checkbox" checked={ritual} disabled={action.ritualOnly} onChange={e=>setRitual(e.target.checked)}/>Ритуал · +10 минут, без ячейки</label>}
          {action.level > 0 && !action.innate && !ritual && <label>Ячейка<select aria-label="Уровень ячейки заклинания" value={slot} onChange={e => setSlot({id: action.id, level: Number(e.target.value)})}>{Array.from({length: 10 - action.level}, (_, i) => i + action.level).map(n => <option key={n} value={n} disabled={!(known[String(n)] > 0)}>{n} уровень · осталось {known[String(n)] ?? 0}</option>)}</select></label>}
          {count>1&&<label className="check-label"><input type="checkbox" checked={allocate} onChange={e=>setAllocate(e.target.checked)}/>Распределить снаряды · {count}</label>}
          {split&&distribution.map((id,index)=><label key={index}>Снаряд {index+1}<select aria-label={'Цель снаряда '+(index+1)} value={id} onChange={e=>{
           const next=distribution.slice();next[index]=e.target.value;setProjectiles(next);
          }}><option value="">Выберите цель</option>{scene.tokens.filter(t=>!t.reserve&&deathSaves(t)?.status!=='dead').map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>)}
          {!split&&(action.range > 0 || radius && needsAreaPoint(action)) && <>
            <label>{radius ? 'Точка или направление' : 'Цель'}<select aria-label="Цель боевого действия" value={availableTarget?aimToken?.id??'':''} onChange={e => {
              const target = scene.tokens.find(t => t.id === e.target.value);
              onTarget(target ? {id: target.id, x: target.x, y: target.y} : null);
            }}><option value="">Без выбранной фишки</option>{scene.tokens.filter(t => !t.reserve && (radius || !d20 || deathSaves(t)?.status !== 'dead')).map(t => <option key={t.id} value={t.id}>{t.name} · {t.hp} ОЗ</option>)}</select></label>
            <button className={aiming ? 'primary full' : 'secondary full'} onClick={() => onAim(!aiming)}><Crosshair size={15}/>{aiming ? 'Выберите точку на карте' : 'Указать цель на карте'}</button>
            {aim && <div className="aim-caption">{!aim.id && <span>Точка {Math.round(aim.x)}, {Math.round(aim.y)}</span>}<button className="secondary" onClick={() => {onTarget(null); onAim(false);}}>Снять цель</button></div>}
          </>}
          {d20 && action.melee && <label className="check-label"><input type="checkbox" checked={knockout} onChange={e => setKnockout(e.target.checked)}/>Лишить сознания при снижении до 0 хитов</label>}
          {spellError&&<p className="muted">{spellError}</p>}
          {d20&&<button type="button" className="secondary full" onClick={()=>openRuling({
           actor:actor.id,title:action.name,target:aimToken?.id,slot:ritual||action.innate?undefined:slot||undefined,resource:exploring?undefined:cost,
          })}>{gm?'Решение мастера для действия':'Предложить особое действие'}</button>}
          <button className="primary full cast-button" disabled={busy || !!spellError || !turn && action.cost !== 'reaction' && !override || spent && action.id!=='flurry' && !(action.id === 'weapon' && (state.combat.attacksRemaining?.[actor.id] ?? 0) > 0) && !override || noPoint || noTarget || emptySlot} onClick={() => void cast()}><Flame size={17}/>{busy ? 'Разрешаем действие…' : action.kind === 'attack' ? 'Атаковать' : 'Применить'}</button>
        </>}
      </>}
      {!exploring&&d20&&<button type="button" className="secondary full" onClick={()=>openRuling({
        actor:actor.id,title:'Перемещение · '+actor.name,target:actor.id,move:aim?{x:aim.x,y:aim.y}:undefined,
      })}>{gm?'Решение мастера для движения':'Предложить перемещение'}</button>}
      {!exploring&&<div className="basic-actions">
        {!disabledByCondition && <>
          <button disabled={!turn || state.combat.actions?.[actor.id]} onClick={() => void command({type: 'combat.dash', actorId: actor.id})}><Footprints size={15}/>Рывок</button>
          <button disabled={!turn || state.combat.actions?.[actor.id]} onClick={() => void command({type: 'combat.dodge', actorId: actor.id})}><Shield size={15}/>Уклонение</button>
          {d20&&<button disabled={!turn||state.combat.actions?.[actor.id]} onClick={()=>void command({type:'combat.disengage',actorId:actor.id})}>Отход</button>}
          {d20 && isProne(actor) && <button disabled={!turn || cannotMove(actor) || movementLeft(state, actor) < (actor.speed ?? 9) / 2} onClick={() => void command({type: 'combat.stand', actorId: actor.id})}>Встать</button>}
        </>}
        <button disabled={!turn || deathSaveDue} onClick={() => void command({type: 'combat.end-turn', actorId: actor.id})}><SkipForward size={15}/>Конец хода</button>
      </div>}
      {!exploring&&gm && !disabledByCondition && <label className="check-label"><input type="checkbox" checked={override} onChange={e => setOverride(e.target.checked)}/>Разрешить действие вне очереди</label>}
    </> : <p className="hint">Выберите своего персонажа.</p>}
    {!exploring&&<BattleLog world={world} command={command} onShowRoll={onShowRoll}/>}
  </div>;
}

export function BattleLog({world,onShowRoll,command}:{world:World;command:(c:Command)=>Promise<boolean>;onShowRoll:(roll:RollResult)=>void}){
 const state=world.state,scene=state.scenes.find(s=>s.id===state.activeScene)!;
 return <div className="battle-log"><h4>Журнал боя</h4>{(state.combat.effects ?? []).slice().reverse().map(effect => {
      const highlights=[...new Set(effect.results.flatMap(result=>result.rolls.flatMap(naturalRolls)))];
      return <details key={effect.id}><summary><span style={{color: effect.color}}>✦</span>
        <span className="battle-log-heading">{scene.tokens.find(token=>token.id===effect.actorId)?.name} · {effect.name}<NaturalRollBadges results={highlights}/></span>
        <small>{effect.kind === 'death-save' ? effect.results[0]?.rolls[0]?.total : effect.results.reduce((n, result) => n + result.amount, 0)}</small>
      </summary>
      {world.role==='gm'&&!!effect.castMinutes&&<button className="secondary" disabled={effect.clockApplied||world.state.combat.active}
       onClick={()=>void command({type:'workshop',kind:'march',castId:effect.id})}>
       {effect.clockApplied?'Время учтено':'Учесть время накладывания'} · {effect.castMinutes} мин</button>}
      {effect.results.map(result => <div className="battle-roll-result" key={result.id}>
        <p><b>{scene.tokens.find(t => t.id === result.id)?.name}</b>{effect.kind === 'death-save' || effect.kind === 'first-aid'
          ? ' · ' + result.detail
          : (result.critical ? ' · Критическое попадание' : '') + (result.hit ? result.amount < 0 ? ' · Лечение ' + -result.amount : result.amount > 0 ? ' · Урон ' + result.amount : '' : result.saved ? '' : ' · Промах') + (result.saved ? ' · спасбросок успешен' : '') + (result.detail ? ' · ' + result.detail : '')}
          {result.finisher&&<span className="finisher-name"> · Добивание «{finishers[result.finisher].name}»</span>}</p>
        {result.rolls.map((roll,index)=>{
          const showFaces=naturalRolls(roll).length>0||rollSelections(roll).some(Boolean);
          return <div className="battle-roll" key={index}>
            <code>{roll.formula} = {roll.total}</code>
            {showFaces&&<><RollFaces roll={roll} limit={12}/><button type="button" className="icon-button" aria-label={'Показать бросок '+roll.formula} onClick={()=>onShowRoll(roll)}><Play size={13}/></button></>}
          </div>;
        })}
      </div>)}
      {effect.privateTo&&world.role==='gm'&&<Reveal world={world} onReveal={to=>command({type:'combat.reveal',id:effect.id,to})}/>}
      </details>;
    })}
  </div>;
}
