'use client';

import {useEffect, useId, useRef, useState} from 'react';
import type {RulingContext} from './Rulings';
import {Reveal} from './Audience';
import {finishers} from './finisher-art';
import {Crosshair, Dices, Flame, Footprints, Play, Shield} from 'lucide-react';
import type {World, Command, RollResult} from '../../lib/game/types';
import type {BattleAction, BattlePoint} from '../../lib/game/combat-types';
import {activeCombatToken, movementLeft,walkingSpeed} from '../../lib/game/movement';
import {floorMap,floorOf} from '../../lib/game/floors';
import {explorationSpell,legendaryActors,legendaryPoints,projectileCount,spellTurnProblem} from '../../lib/game/battle';
import {needsAreaPoint} from '../../lib/game/area';
import {blinded, cannotMove, deathSaves, incapacitated, invisible, isProne, vitalityLabel} from '../../lib/game/vitality';
import {naturalRolls,rollSelections} from '../../lib/game/roll-display';
import {NaturalRollBadges,RollFaces} from './RollDetails';

export type AimMode = 'token' | 'point';
export type Aim = (BattlePoint & {id?: string;floorId?:string}) | null;
export type AreaAim = {actorId: string; action: Pick<BattleAction, 'id' | 'range' | 'radius' | 'shape' | 'width' | 'centered' | 'spreadsAroundCorners'>};

import {rank} from '../../lib/game/class-levels';
import {classActions} from '../../lib/game/class-actions';
import {Tactics} from './Tactics';
import {ClassActions} from './ClassActions';
import {CombatAdjudication,type Adjudication} from './CombatAdjudication';
import {ZoneControls} from './ZoneControls';
import type {GuardianChoices} from '../../lib/game/spell-zones';
import {spatialClear,spatialDistance} from '../../lib/game/floor-geometry';
import {sightDistance} from '../../lib/game/vision';
import {hasTimedEffect} from '../../lib/game/timed-effects';

const measurements = {sphere: 'радиус', cylinder: 'радиус', cone: 'длина конуса', line: 'длина линии', cube: 'сторона куба'};
const format = (number: number) => new Intl.NumberFormat('ru-RU', {maximumFractionDigits: 2}).format(number);

export default function BattlePanel({world, openRuling, userId, actorId, aim, aiming, onAim, onTarget, onAreaChange, command, notify, audience}: {
  openRuling:(context:RulingContext)=>void;
  world: World; userId: string; actorId: string | null; aim: Aim; aiming: boolean; onAim: (value: boolean, mode?: AimMode) => void;
  onTarget: (aim: Aim) => void; onAreaChange: (area: AreaAim | null) => void;
  command: (command: Command) => Promise<boolean>; notify: (message: string) => void; audience?:React.ReactNode;
}) {
  const actionHintId=useId();
  const projectileFields=useRef<HTMLFieldSetElement>(null);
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
  const [readyText,setReadyText]=useState('');
  const [allocate,setAllocate]=useState(false);
  const [projectiles,setProjectiles]=useState<string[]>([]);
  const [groupTargets,setGroupTargets]=useState<string[]>([]);
  const [blindness,setBlindness]=useState<'blinded'|'deafened'>('blinded');
  const [guardianSelection,editGuardians]=useState<{actorId:string;choices:GuardianChoices}>();
  const [zoneChoice,setZoneChoice]=useState('');
  const [busy, setBusy] = useState(false);
  const [adjustment,setAdjustment]=useState<Adjudication>({});

  const sceneScale = JSON.stringify({unit: scene.unit, gridSize: scene.gridSize, distance: scene.distance});
  const actorData = JSON.stringify(actor && {
    id: actor.id, attributes: actor.attributes, level: actor.level, classId: actor.classId, monsterId: actor.monsterId,
    invocations:actor.invocations,levels:actor.levels,classSpells:actor.classSpells,flurry:actor.flurry,spellbook:actor.spellbook,inventory:actor.inventory, species:actor.species, subraceId:actor.subraceId, subclassId:actor.subclassId, abilities: actor.abilities, attackRange: actor.attackRange, attackBonus: actor.attackBonus,
    spellAttackBonus: actor.spellAttackBonus, damage: actor.damage, saveDC: actor.saveDC,customPowers:actor.customPowers,
  });
  // The demo catalog requires the complete token schema; keep it separate from the action cache key.
  const mode = world.id, lookup = mode + ':' + scene.id + ':' + sceneScale + ':' + actorData;
  const exploring=!state.combat.active;
  const legendaryWindow=gm?state.combat.legendary?.window:undefined;
  const legendaryReady=!!legendaryWindow&&!!actor&&legendaryActors(state,legendaryWindow.after).includes(actor);
  const actions=available?.key===lookup?available.actions.filter(a=>a.legendaryCost?legendaryReady:
    !legendaryWindow&&(exploring?explorationSpell(a):!a.ritualOnly&&(!a.longCast||gm&&override)&&(!['spell:shield','spell:counterspell'].includes(a.id)||gm&&override)&&(d20||a.id!=='first-aid'))):[];
  const held=actor?.readiedSpell;
  const releasing=!!held&&actionId==='held-spell';
  const action = releasing?held.action:actions.find(a => a.id === actionId) ?? actions[0];
  const defaultSlot=action?.level?Object.entries(actor?.spellSlots??{}).find(([n,count])=>Number(n)>=action.level&&count>0)?.[0]:undefined;
  const ritual=!!(exploring&&action?.ritual&&(ritualCast||action.ritualOnly));
  const slot = action&&(releasing||action.innate||ritual)?action.level:slotChoice.id === action?.id ? slotChoice.level : Number(defaultSlot??action?.level??0);
  const radius = action?.radius === undefined ? undefined : action.radius + (action.radiusPerSlot ?? 0) * (slot - action.level);
  const magic=!!(action?.id.startsWith('spell:')&&actor&&rank(actor,'sorcerer')>=3&&!action.longCast);
  const metamagic=magic&&!releasing?meta:'';
  const actionRange = metamagic==='distant'&&action?action.range*(action.touch?6:2):action?.range, shape = action?.shape, width = action?.width, centered = action?.centered, spreadsAroundCorners = action?.spreadsAroundCorners;
  const displayedAction=action?.id;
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
    if (can && actorId && displayedAction && radius && actionRange !== undefined && !disabledByCondition) {
      onAreaChange({actorId, action: {id:displayedAction,radius, range: actionRange, shape, width, centered, spreadsAroundCorners}});
      return () => onAreaChange(null);
    }
  }, [can, actorId, displayedAction, radius, actionRange, shape, width, centered, spreadsAroundCorners, disabledByCondition, onAreaChange]);

  if (!actor) return null;
  const turn = exploring||activeCombatToken(state) === actor.id;
  const count=action?projectileCount(action,slot):1;
  const groupLimit=action?.targetLimit?Math.max(1,action.targetLimit+(action.targetsPerSlot??0)*(slot-action.level)):0;
  const split=allocate&&count>1;
  const distribution=Array.from({length:count},(_,i)=>projectiles[i]??aim?.id??'');
  const livingTargets=scene.tokens.filter(token=>!token.reserve&&deathSaves(token)?.status!=='dead');
  const livingTargetIds=new Set(livingTargets.map(token=>token.id));
  const chosenProjectiles=distribution.filter(id=>livingTargetIds.has(id)).length;
  const cost = releasing||action?.cost === 'reaction' ? 'reactions' : metamagic==='quick'||action?.cost === 'bonus' ? 'bonus' : 'actions';
  const spent = state.combat[cost]?.[actor.id], known = actor.spellSlots ?? {};
  const health = d20 ? deathSaves(actor) : null, deathSaveDue = health?.status === 'dying' && state.combat.deathSavePending === actor.id;
  const noPoint = !!radius && !!action && needsAreaPoint(action) && !aim;
  const aimToken=aim?.id?scene.tokens.find(t=>t.id===aim.id):null;
  const dispelling=action?.id==='spell:dispel-magic';
  const spiritGuardians=action?.id==='spell:spirit-guardians';
  const guardians=guardianSelection?.actorId===actor.id?guardianSelection.choices:{};
  const setGuardians=(choices:GuardianChoices)=>editGuardians({actorId:actor.id,choices});
  const exempt=guardians.exempt??[actor.id];
  const zones=dispelling?(scene.floorZones??[]).filter(zone=>zone.temporary&&zone.active):[];
  const selectedZone=zones.find(zone=>zone.id===zoneChoice);
  const availableTarget=!!aimToken&&(!d20||!!radius||deathSaves(aimToken)?.status!=='dead');
  const noTarget=dispelling?!selectedZone&&!availableTarget:groupLimit?groupTargets.length<1||groupTargets.length>groupLimit||groupTargets.some(id=>!livingTargetIds.has(id)):
   split?chosenProjectiles<count:!!action&&!radius&&action.range>0&&(action.kind!=='utility'||action.id==='first-aid'||count>1)&&!availableTarget;
  const spellError=action&&!override&&!releasing?spellTurnProblem(state,actor,metamagic==='quick'?{...action,cost:'bonus'}:action):undefined;
  const remainingUses=action?.uses?Math.max(0,action.uses-(actor.expended?.[action.id]?.spent??0)):undefined;
  const free=gm&&!releasing&&!action?.legendaryCost&&!metamagic&&!!adjustment.free;
  const emptySlot=!free&&!releasing&&(remainingUses===0||!ritual&&!action?.innate&&slot>0&&!(known[String(slot)]>0));
  const legendary=action?.legendaryCost;
  const spentAction=!free&&spent&&action?.id!=='flurry'&&
   !(action?.id==='weapon'&&(state.combat.attacksRemaining?.[actor.id]??0)>0)&&!override;
  const actionProblem=spellError??(
   legendary&&legendaryPoints(state,actor)<legendary?'Легендарные действия закончились':
   releasing&&spent?'Реакция уже потрачена':
   !legendary&&!releasing&&!turn&&action?.cost!=='reaction'&&!override?'Сейчас ход другого персонажа':
   !legendary&&!releasing&&spentAction?'Действие на этом ходу уже потрачено':
   noPoint?'Укажите точку на карте':
   noTarget?(split?(action?.id.startsWith('monster:')?'Выберите цель для каждого удара':'Выберите цель для каждого снаряда'):
    groupLimit>1?`Выберите от 1 до ${groupLimit} целей`:'Выберите цель'):
   emptySlot?'Нет доступных ячеек или применений':null
  );

  async function cast(mode:'cast'|'weapon'|'prepare'|'release'='cast') {
    if (!action || !actor) return;
    setBusy(true);
    try {
      let prepared = action;
      if (world.id === 'demo'&&mode!=='release') {
        const response = await fetch('/api/catalog', {method: 'POST', headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({kind: 'action', actor, scene: JSON.parse(sceneScale), actionId: action.id, slotLevel: slot})});
        const result = await response.json() as {action: BattleAction; error?: string};
        if (!response.ok) throw new Error(result.error);
        prepared = result.action;
      }
      const adjudication=gm&&mode!=='prepare'?{...adjustment,free:free&&mode==='cast'?true:undefined}:undefined;
      const ok = await command({
        type:mode==='prepare'?'combat.prepare-spell':mode==='release'?'combat.release-spell':'combat.act', actorId: actor.id, actionId: action.id, slotLevel: slot || undefined,
        ritual,metamagic,targetIds:selectedZone?[]:groupLimit?groupTargets:split?distribution:aim?.id?[aim.id]:[],
        point:!selectedZone&&aim?{x:aim.x,y:aim.y,floorId:aim.floorId}:undefined,dispelZoneId:selectedZone?.id,
        spellChoice:action.id==='spell:blindness-deafness'?blindness:undefined,
        guardians:spiritGuardians?{...guardians,exempt}:undefined,
        resolvedAction: prepared, readied:mode==='weapon',prepareText:mode==='prepare'?readyText:undefined,override:override&&mode==='cast',knockout:knockout&&!!action.melee,
        adjudication:adjudication&&Object.values(adjudication).some(field=>field!==undefined)?adjudication:undefined,
      });
      if (ok){setMeta('');setAdjustment({});onAim(false);setProjectiles([]);setGroupTargets([]);setGuardians({});setZoneChoice('');setAllocate(false);if(mode==='prepare'){setAction('held-spell');setReadyText('');}}
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Не удалось выполнить действие');
    } finally {
      setBusy(false);
    }
  }

  return <div className="battle-panel" tabIndex={-1}>
   <div className="battle-form-body">
    <div className="battle-actor"><h3>{actor.name}</h3><span className={turn ? 'turn-label' : 'muted'}>{exploring?'Вне боя':turn ? 'Ход персонажа' : 'Выбранный персонаж'}</span></div>
    {health && <div className="vitality-card">
      <strong>{vitalityLabel(actor)}</strong>
      {health.status === 'dying' && <span>Успехи {health.successes} / 3 · провалы {health.failures} / 3</span>}
      {health.status === 'stable' && <span>Остаётся при 0 хитов до лечения или восстановления.</span>}
      {can && deathSaveDue && <button className="primary full" onClick={() => void command({type: 'combat.death-save', actorId: actor.id})}><Dices size={16}/>Спасбросок от смерти</button>}
    </div>}
    {!exploring&&!disabledByCondition && <div className="battle-resources"><span><Footprints size={13}/>{movementLeft(state,actor,state.system.id==='d20'?floorMap(scene,floorOf(actor)):undefined).toFixed(1)} {scene.unit} осталось</span><span className={state.combat.actions?.[actor.id] ? 'spent' : ''}>◆ Действие</span><span className={state.combat.bonus?.[actor.id] ? 'spent' : ''}>◇ Бонус</span><span className={state.combat.reactions?.[actor.id] ? 'spent' : ''}>↶ Реакция</span></div>}
    {can ? <>
      {!disabledByCondition && <>
        <div className="battle-choice-grid">
        {(!legendaryWindow||legendaryReady||held)&&<label className="battle-field">Действие<select aria-label="Боевое действие" value={releasing?'held-spell':action?.id??''} onChange={e => {setAction(e.target.value);setAdjustment({});setMeta(''); setKnockout(false);setAllocate(false);setProjectiles([]);setGroupTargets([]);setGuardians({});setZoneChoice('');setRitual(false); onAim(false);}}>{held&&<option value="held-spell">Подготовлено · {held.action.name}</option>}{actions.map(a => <option key={a.id} value={a.id}>{a.level ? '✦ ' + a.level : '◇'} · {a.name}{a.legendaryCost?' · '+a.legendaryCost+' из запаса':a.ritualOnly?' · только ритуал':''}</option>)}</select></label>}
          {action&&!selectedZone&&!split&&(!groupLimit||!!radius)&&(action.range > 0 || radius && needsAreaPoint(action)) && <div className="battle-target">
            <label className="battle-field">{radius ? 'Точка или направление' : 'Цель'}<select aria-label="Цель боевого действия" value={availableTarget?aimToken?.id??'':''} onChange={e => {
              const target = scene.tokens.find(t => t.id === e.target.value);
              onTarget(target ? {id: target.id, x: target.x, y: target.y} : null);
            }}><option value="">{radius?'Выберите фишку или точку':'Выберите цель'}</option>{scene.tokens.filter(t => !t.reserve && (radius || !d20 || deathSaves(t)?.status !== 'dead')).map(t => <option key={t.id} value={t.id}>{t.name} · {t.hp} ОЗ</option>)}</select></label>
            <button type="button" title="Указать цель на карте" aria-label={aiming?'Выберите точку на карте':'Указать цель на карте'}
             aria-pressed={aiming} className="secondary aim-button" onClick={()=>onAim(!aiming,radius?'point':'token')}><Crosshair size={17}/><span>На карте</span></button>
            {aim&&!aim.id&&<div className="aim-caption"><span>Точка {Math.round(aim.x)}, {Math.round(aim.y)}</span><button type="button" className="secondary" onClick={()=>{onTarget(null);onAim(false);}}>Снять цель</button></div>}
          </div>}
        </div>
        {!action&&exploring&&<p className="muted">У героя нет доступных заклинаний вне боя.</p>}
          {action && <>
          <p className="battle-action-meta">{releasing||action.cost==='reaction'?'Реакция':action.cost==='bonus'?'Бонусное действие':'Действие'}
           {' · '}{action.range===0?'От персонажа':format(action.range)+' '+scene.unit}
           {radius?' · '+measurements[action.shape??'sphere']+' '+format(radius)+' '+scene.unit:''}</p>
          {action.innate&&<small>Врождённая магия · {action.uses?'без ячейки':'без ограничения применений'}</small>}
          {remainingUses!==undefined&&<small>Осталось применений — {remainingUses} из {action.uses}. {typeof action.recharge==='number'?'В начале хода перезарядка на '+action.recharge+' или выше на 1d6.':action.recharge?'Восстановление после короткого или долгого отдыха.':'Восстановление после долгого отдыха.'}</small>}
          {magic&&!releasing&&<label>Метамагия<select value={metamagic} onChange={e=>setMeta(e.target.value)}>
           <option value="">Без метамагии</option>
           {!exploring&&action.cost==='action'&&<option value="quick">Ускоренное · 2 ед.</option>}
           {action.range>0&&<option value="distant">Далёкое · 1 ед.</option>}
          </select></label>}
          {exploring&&action.ritual&&<label className="check-label"><input type="checkbox" checked={ritual} disabled={action.ritualOnly} onChange={e=>setRitual(e.target.checked)}/>Ритуал · +10 минут, без ячейки</label>}
          {!releasing&&action.level > 0 && !action.innate && !ritual && <label>Ячейка<select aria-label="Уровень ячейки заклинания" value={slot} onChange={e => setSlot({id: action.id, level: Number(e.target.value)})}>{Array.from({length: 10 - action.level}, (_, i) => i + action.level).map(n => <option key={n} value={n} disabled={!(known[String(n)] > 0)}>{n} уровень · осталось {known[String(n)] ?? 0}</option>)}</select></label>}
          {count>1&&<label className="check-label"><input type="checkbox" checked={allocate} onChange={e=>{
           setAllocate(e.target.checked);
           if(e.target.checked)requestAnimationFrame(()=>projectileFields.current?.scrollIntoView({block:'nearest'}));
          }}/>{action.id.startsWith('monster:')?'Назначить цели ударам':'Распределить снаряды'} · {count}</label>}
          {split&&<fieldset className="battle-target-list" ref={projectileFields}>
           <legend>{action.id.startsWith('monster:')?'Цели ударов':'Цели снарядов'} · {chosenProjectiles} из {count}</legend>
           <div className="battle-target-grid">{distribution.map((id,index)=><label className="battle-field" key={index}>
            {action.id.startsWith('monster:')?`${index+1}. ${action.sequence?.[index].name}`:`Снаряд ${index+1}`}
            <select aria-label={(action.id.startsWith('monster:')?'Цель удара ':'Цель снаряда ')+(index+1)}
             value={livingTargetIds.has(id)?id:''} onChange={e=>{
              const next=distribution.slice();next[index]=e.target.value;setProjectiles(next);
             }}>
             <option value="">Выберите цель</option>
             {livingTargets.map(token=><option key={token.id} value={token.id}>{token.name}</option>)}
            </select>
           </label>)}</div>
          </fieldset>}
          {action.id==='spell:blindness-deafness'&&<label>Наложить состояние<select value={blindness} onChange={event=>setBlindness(event.target.value==='deafened'?'deafened':'blinded')}>
           <option value="blinded">Ослепление</option><option value="deafened">Глухота</option>
          </select></label>}
          {spiritGuardians&&<fieldset><legend>Духовные стражи</legend>
           <label>Тип урона<select value={guardians.damageType??'radiant'} onChange={event=>setGuardians({...guardians,damageType:event.target.value==='necrotic'?'necrotic':'radiant'})}>
            <option value="radiant">Излучение</option><option value="necrotic">Некротический</option>
           </select></label>
           <details><summary>Кого зона не затрагивает · {exempt.length}</summary>
            {scene.tokens.filter(t=>!t.reserve&&(gm||t.id===actor.id||!blinded(actor)&&(!invisible(t)||hasTimedEffect(t,'faerie-fire'))&&
             spatialDistance(scene,actor,t)<=sightDistance(scene,actor)&&spatialClear(scene,actor,t,'vision'))).map(t=>
             <label className="check-label" key={t.id}><input type="checkbox" checked={exempt.includes(t.id)}
              onChange={event=>setGuardians({...guardians,exempt:event.target.checked?[...exempt,t.id]:exempt.filter(id=>id!==t.id)})}/>{t.name}</label>)}
           </details>
          </fieldset>}
          {groupLimit>0&&<fieldset className="battle-target-list">
           <legend>Цели действия · {groupTargets.length} из {groupLimit}</legend>
           <div className="battle-target-grid">{livingTargets.map(token=><label className="check-label battle-target-option" key={token.id}>
            <input type="checkbox" checked={groupTargets.includes(token.id)} disabled={!groupTargets.includes(token.id)&&groupTargets.length>=groupLimit}
             onChange={event=>setGroupTargets(event.target.checked?[...groupTargets,token.id]:groupTargets.filter(id=>id!==token.id))}/>
            <span>{token.name}</span>
           </label>)}</div>
          </fieldset>}
          {!!zones.length&&<label>Магическая зона<select value={zoneChoice} onChange={event=>{setZoneChoice(event.target.value);onAim(false);}}>
           <option value="">Выбрать существо</option>{zones.map(zone=><option key={zone.id} value={zone.id}>{zone.name}</option>)}
          </select></label>}
        </>}
      </>}
          {action?.id==='weapon'&&state.combat.tactics?.readyWeapon?.[actor.id]&&<button type="button" className="secondary full" disabled={busy||noTarget||state.combat.reactions?.[actor.id]} onClick={()=>void cast('weapon')}>Исполнить подготовленную атаку</button>}
        {d20&&actor.concentration==='spell:moonbeam'&&actor.spellZone&&<div className="vitality-card">
          <strong>Лунный луч</strong>
          <button type="button" className="secondary" disabled={!turn||!!state.combat.actions?.[actor.id]} onClick={()=>onAim(true,'point')}>Выбрать новое место луча</button>
          <button type="button" className="secondary" disabled={!aim||!turn||!!state.combat.actions?.[actor.id]||busy} onClick={async()=>{
            if(aim&&await command({type:'combat.moonbeam',actorId:actor.id,point:aim})){onTarget(null);onAim(false);}
          }}>Переместить луч</button>
        </div>}
        {held&&<div className="vitality-card"><strong>Подготовлено · {held.action.name}</strong><span>{held.trigger}</span>
          {!releasing&&<button type="button" className="secondary" onClick={()=>setAction('held-spell')}>Выбрать цель подготовленного заклинания</button>}
        </div>}
      {!exploring&&!disabledByCondition&&<div className="basic-actions">
          <button disabled={!turn || state.combat.actions?.[actor.id]} onClick={() => void command({type: 'combat.dash', actorId: actor.id})}><Footprints size={15}/>Рывок</button>
          <button disabled={!turn || state.combat.actions?.[actor.id]} onClick={() => void command({type: 'combat.dodge', actorId: actor.id})}><Shield size={15}/>Уклонение</button>
          {d20&&<button disabled={!turn||state.combat.actions?.[actor.id]} onClick={()=>void command({type:'combat.disengage',actorId:actor.id})}>Отход</button>}
          {d20 && isProne(actor) && <button disabled={!turn || cannotMove(actor) || movementLeft(state, actor) < walkingSpeed(actor)/2} onClick={() => void command({type: 'combat.stand', actorId: actor.id})}>Встать</button>}
      </div>}
      {(!disabledByCondition||!!actor.timedEffects?.length||gm&&d20)&&<details className="battle-extra">
       <summary>Дополнительно</summary>
       <div className="battle-extra-controls">
      {!exploring&&d20&&<button type="button" className="secondary full" onClick={()=>openRuling({
        actor:actor.id,title:'Перемещение · '+actor.name,target:actor.id,move:aim?{x:aim.x,y:aim.y}:undefined,
      })}>{gm?'Решение мастера для движения':'Предложить перемещение'}</button>}
        {action&&!disabledByCondition&&<>
          <details className="ability-description">
           <summary>Описание и особые правила</summary>
           <p>{action.description}</p>
           {action.originalDescription&&<details><summary>Исходный текст правил</summary><p lang="en">{action.originalDescription}</p></details>}
           <p className="muted">{action.automated?'Особые условия из описания проверяет ведущий.':'Действие отмечается в журнале. Его эффект разрешает ведущий.'}</p>
          </details>
          {d20&&action.melee&&<label className="check-label"><input type="checkbox" checked={knockout}
           onChange={e=>setKnockout(e.target.checked)}/>Лишить сознания при снижении до 0 хитов</label>}
          {d20&&!legendary&&!releasing&&<button type="button" className="secondary full" onClick={()=>openRuling({
           actor:actor.id,title:action.name,target:aimToken?.id,slot:ritual||action.innate?undefined:slot||undefined,resource:exploring?undefined:cost,
          })}>{gm?'Решение мастера для действия':'Предложить особое действие'}</button>}
          {gm&&d20&&<CombatAdjudication action={action} value={adjustment} target={aimToken??undefined} update={setAdjustment} canUseFree={!releasing&&!legendary&&!metamagic}/>}
          {d20&&!exploring&&turn&&!legendaryWindow&&!releasing&&action.id.startsWith('spell:')&&action.cost==='action'&&!action.longCast&&<details className="class-tools">
           <summary>Подготовить заклинание</summary><label>Условие срабатывания<input maxLength={200} value={readyText} onChange={e=>setReadyText(e.target.value)}/></label>
           <p className="hint">Ячейка расходуется при подготовке. Удержание требует концентрации до вашего следующего хода.</p>
           <button type="button" className="secondary full" disabled={busy||spent||emptySlot||free||!!spellError||!!metamagic||!readyText.trim()} onClick={()=>void cast('prepare')}>Удерживать заклинание</button>
          </details>}
        </>}
        {d20&&!exploring&&!disabledByCondition&&<Tactics world={world} actor={actor} command={command}/>}
        {d20&&!exploring&&(classActions(actor).length>0||actor.concentration)&&<details className="class-tools"><summary>Способности класса</summary>
          <ClassActions key={actor.id} token={actor} world={world} command={command} pending={busy}/>
        </details>}
      {!exploring&&gm && !disabledByCondition && <label className="check-label"><input type="checkbox" checked={override} onChange={e => setOverride(e.target.checked)}/>Разрешить действие вне очереди</label>}
    {!!actor.timedEffects?.length&&<details className="class-tools"><summary>Действующие эффекты · {actor.timedEffects.length}</summary>
     {actor.timedEffects.map(effect=><div className="session-row" key={effect.id}><span>{effect.name}</span>
      {gm&&<button type="button" className="secondary" disabled={busy} aria-label={'Снять эффект '+effect.name}
       onClick={()=>void command({type:'combat.effect.remove',id:actor.id,effectId:effect.id})}>Снять</button>}
     </div>)}
    </details>}
    {gm&&d20&&<ZoneControls actor={actor} tokens={scene.tokens} command={command} pending={busy}/>}
       </div>
      </details>}
    </> : <p className="hint">Выберите своего персонажа.</p>}
   </div>
   {can&&action&&!disabledByCondition&&
    <div className="battle-submit">
           {audience}
           <button type="button" className="primary cast-button" aria-describedby={actionProblem?actionHintId:undefined}
            disabled={busy||!!actionProblem} onClick={()=>void cast(releasing?'release':'cast')}>
            <Flame size={17}/>{busy?'Выполняем…':legendary?'Исполнить легендарное действие':releasing?'Выпустить заклинание':action.kind==='attack'?'Атаковать':'Применить'}
           </button>
           {actionProblem&&<p className="battle-action-hint" id={actionHintId}>{actionProblem}</p>}
          </div>}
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
