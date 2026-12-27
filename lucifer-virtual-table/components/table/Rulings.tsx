import {useRef,useState} from 'react';
import type {Command,World} from '../../lib/game/types';
import {verdictLabels,type Decision,type Ruling} from '../../lib/game/rulings';
import Modal from './Modal';

export type RulingContext=Pick<Decision,'actor'|'title'>&Partial<Pick<Decision,'target'|'slot'|'item'|'resource'|'move'>>;
type Props={
 context?:RulingContext;
 world:World;uid:string;selected:string|null;pending:boolean;notice:string;
 command:(c:Command)=>Promise<boolean>;close:()=>void;ask:(actor:string)=>void;
};
const costs={actions:'Действие',bonus:'Бонусное действие',reactions:'Реакция',movement:'Всё движение'};
const scopes={once:'Только сейчас',scene:'До смены сцены',session:'До конца сессии',campaign:'Домашнее правило'};
export default function Rulings(props:Props){
 const {world,uid,selected,pending,notice,command,close,ask}=props;
 const [proposal,setProposal]=useState<Ruling>(),[preset,setPreset]=useState<Ruling>();
 const state=world.state,scene=state.scenes.find(s=>s.id===state.activeScene)!,gm=world.role==='gm';
 const actors=scene.tokens.filter(t=>!t.reserve&&(gm||t.ownerId===uid));
 const initial=actors.find(t=>t.id===selected)??actors[0];
 const entries=[...state.rulings??[]].reverse();
 const waiting=entries.filter(r=>!r.decision&&!r.closed);
 const id=useRef<string|null>(null);
 return <Modal title={gm?'Решение мастера':'Предложить действие'} wide={gm} onClose={close}>
  {gm?<div className="ruling-layout">
   <div className="ruling-history">
    <h3>Предложения · {waiting.length}</h3>
    {!waiting.length&&<p className="muted">Пока нет новых действий</p>}
    {waiting.map(r=><article key={r.id}>
     <b>{r.actorName}</b><p>{r.title}</p>
     {scene.id===r.sceneId&&actors.some(t=>t.id===r.actor)?<div>
      <button type="button" className="secondary" onClick={()=>{setPreset(undefined);setProposal(r);}}>Решить</button>
      <button type="button" className="secondary" onClick={()=>ask(r.actor)}>Проверка</button>
     </div>:<small>Другая сцена или герой недоступен</small>}
     <button type="button" onClick={()=>void command({type:'ruling.remove',id:r.id})}>Закрыть</button>
    </article>)}
    <h3>История и правила</h3>
    {entries.some(r=>r.decision?.scope==='session')&&<button className="secondary" onClick={()=>void command({type:'ruling.endSession'})}>Завершить правила сессии</button>}
    {entries.map(r=>r.decision&&<article key={r.id}>
     <small>{scopes[r.decision.scope]} · {r.actorName}</small>
     <p>{r.title}</p><strong>{verdictLabels[r.decision.verdict.outcome]}</strong>
     <p>{r.decision.verdict.note}</p>
     {state.combatUndo?.rulingId===r.id?<button className="secondary" disabled={pending} onClick={()=>void command({type:'ruling.undo',id:r.id})}>Отменить решение</button>:<small>Откат недоступен после изменений стола</small>}
     <div>{r.decision.scope!=='once'&&<button className="secondary" onClick={()=>{setProposal(undefined);setPreset(r);}}>Использовать</button>}
     <button onClick={()=>void command({type:'ruling.remove',id:r.id})}>Убрать запись</button></div>
    </article>)}
   </div>
   {initial?<DecisionForm key={proposal?.id??preset?.id??'new'} {...props} proposal={proposal} preset={preset} initial={initial.id}
    reset={()=>{setProposal(undefined);setPreset(undefined);}}/>:<p>На сцене нет участников.</p>}
  </div>:<form className="ruling-form" onSubmit={async e=>{
   e.preventDefault();
   if(await command({type:'ruling.propose',id:id.current??=crypto.randomUUID(),...Object.fromEntries(new FormData(e.currentTarget))}))close();
  }}>
   {initial?<><label>Кто действует<select name="actor" defaultValue={initial.id}>{actors.map(t=><option value={t.id} key={t.id}>{t.name}</option>)}</select></label>
   <label>Что хотите сделать?<textarea name="title" defaultValue={props.context?.title} required maxLength={240} placeholder="Перерезать верёвку и обрушить люстру на стражу"/></label>
   <p className="muted">Предложение увидит только мастер. Он может назначить проверку или сразу определить исход.</p>
   <button className="primary" disabled={pending}>Отправить мастеру</button></>:<p>Сначала выберите героя отряда.</p>}
  </form>}
  {notice&&<p className="form-error" role="alert">{notice}</p>}
 </Modal>;
}

function DecisionForm({world,context,initial,preset,proposal,command,close,reset,pending}:Props&{initial:string;preset?:Ruling;proposal?:Ruling;reset:()=>void}){
 const scene=world.state.scenes.find(s=>s.id===world.state.activeScene)!;
 const tokens=scene.tokens.filter(t=>!t.reserve);
 const saved=preset?.decision,actorId=proposal?.actor??initial;
 const seed=!proposal&&!preset&&context?.actor===actorId?context:undefined;
 const [choice,setChoice]=useState(actorId),[targetId,setTarget]=useState(seed?.target&&tokens.some(t=>t.id===seed.target)?seed.target:actorId);
 const actor=tokens.find(t=>t.id===choice),target=tokens.find(t=>t.id===targetId);
 const [preview,setPreview]=useState<{version:number;decision:Decision}>();
 const id=useRef<string|null>(null);
 const plan=preview?.decision;
 if(!target||!actor)return <p>Участник недоступен</p>;
 const options=tokens.map(t=><option value={t.id} key={t.id}>{t.name}</option>);
 return <form className="ruling-form" onChange={()=>setPreview(undefined)} onSubmit={async e=>{
  e.preventDefault();
  if(preview&&preview.version===world.version){
   if(await command({type:'ruling.apply',id:proposal?.id??(id.current??=crypto.randomUUID()),decision:preview.decision}))close();
   return;
  }
  const f=Object.fromEntries(new FormData(e.currentTarget));
  const decision:Decision={
   actor:actor.id,target:target.id,title:String(f.title),scope:f.scope as Decision['scope'],
   verdict:{outcome:f.outcome as Decision['verdict']['outcome'],note:String(f.note),audience:f.audience as Decision['verdict']['audience']},
   health:Number(f.health),condition:String(f.condition),conditionMode:f.conditionMode==='remove'?'remove':undefined,
   conditionRounds:f.conditionMode!=='remove'&&Number(f.conditionRounds)?Number(f.conditionRounds):undefined,
   refund:!!f.refund,resource:(f.resource||undefined) as Decision['resource'],
   slot:Number(f.slot)||undefined,item:f.item?String(f.item):undefined,
   move:f.x!==''&&f.y!==''?{x:Number(f.x),y:Number(f.y)}:undefined
  };
  setPreview({version:world.version,decision});
 }}>
  {(proposal||preset)&&<button type="button" className="secondary" onClick={reset}>Новое решение</button>}
  <label>Действие<input name="title" maxLength={240} required readOnly={!!proposal} defaultValue={proposal?.title??saved?.title??seed?.title} placeholder="Например, сбить стража с ног"/></label>
  <div className="form-grid">
   <label>Кто действует<select disabled={!!proposal} value={choice} onChange={e=>setChoice(e.target.value)}>{options}</select></label>
   <label>Цель решения<select value={targetId} onChange={e=>setTarget(e.target.value)}>{options}</select></label>
   <label>Исход<select name="outcome" defaultValue={saved?.verdict.outcome}>{Object.entries(verdictLabels).map(([v,t])=><option value={v} key={v}>{t}</option>)}</select></label>
   <label>Итог и объяснение<select name="audience" defaultValue={saved?.verdict.audience??(proposal?'owner':'gm')}>
    <option value="gm">Только мастер</option>
    {actor.ownerId&&<option value="owner">Мастер и владелец</option>}
    <option value="all">Вся группа</option>
   </select></label>
  </div>
  <label>Пояснение<textarea name="note" maxLength={600} defaultValue={saved?.verdict.note} placeholder="Что произошло и какой ценой"/></label>
  <div className="form-grid">
   <label>Изменение хитов цели<input type="number" name="health" min="-1000000" max="1000000" defaultValue={saved?.health??0}/></label>
   <label>Состояние цели<input name="condition" maxLength={40} defaultValue={saved?.condition} placeholder="Без изменений"/></label>
   <label>Изменение состояния<select name="conditionMode" defaultValue={saved?.conditionMode??'apply'}>
    <option value="apply">Наложить или обновить</option><option value="remove">Снять с цели</option>
   </select></label>
   <label>Длительность в раундах<input type="number" name="conditionRounds" min={1} max={10000} defaultValue={saved?.conditionRounds} placeholder="До снятия мастером"/></label>
  </div>
  <details open={seed?true:undefined}><summary>Ресурсы героя и перемещение цели</summary>
   <div className="form-grid" key={actor.id}>
    {world.state.combat.active&&<label>В бою<select name="resource" defaultValue={saved?.resource??seed?.resource}><option value="">Без расхода</option>
     {Object.entries(costs).map(([v,t])=><option key={v} value={v}>{t}</option>)}</select></label>}
    <label>Ячейка<select name="slot" defaultValue={saved?.slot??(actor.id===seed?.actor?seed?.slot:undefined)}><option value="">Без расхода</option>
     {Object.keys(actor.maxSpellSlots??actor.spellSlots??{}).map(level=><option key={level} value={level}>{level} ур. · {actor.spellSlots?.[level]??0}</option>)}</select></label>
    <label>Предмет<select name="item" defaultValue={actor.id===seed?.actor?seed?.item:undefined}><option value="">Без расхода</option>{actor.inventory?.map(i=><option value={i.id} key={i.id}>{i.name} × {i.quantity}</option>)}</select></label>
    <label className="check-label"><input type="checkbox" name="refund" defaultChecked={saved?.refund}/>Вернуть ресурсы</label>
   </div>
   <div className="form-grid" key={'point'+target.id}>
    <label>Переместить по X<input type="number" min="0" step="any" name="x" defaultValue={seed?.move?.x} placeholder={String(target.x)}/></label>
    <label>Переместить по Y<input type="number" min="0" step="any" name="y" defaultValue={seed?.move?.y} placeholder={String(target.y)}/></label>
   </div>
  </details>
  <label>Сохранить как шаблон<select name="scope" defaultValue="once">{Object.entries(scopes).map(([v,t])=><option key={v} value={v}>{t}</option>)}</select></label>
  {plan&&<div className="ruling-preview" role="status">
   <b>{actor.name} → {target.name} · {verdictLabels[plan.verdict.outcome]}</b>
   <p>{plan.health?'Хиты '+(plan.health>0?'+':'')+plan.health:'Хиты без изменений'} {plan.condition&&' · '+(plan.conditionMode==='remove'?'Снять: ':'Наложить: ')+plan.condition}
    {plan.condition&&plan.conditionRounds?' · раундов: '+plan.conditionRounds:''}{plan.move&&' · Перемещение '+plan.move.x+', '+plan.move.y}</p>
   {(plan.resource||plan.slot||plan.item)&&<p>{plan.refund?'Вернуть':'Списать'} · {[plan.resource&&costs[plan.resource],plan.slot&&'ячейка '+plan.slot,actor.inventory?.find(i=>i.id===plan.item)?.name].filter(Boolean).join(', ')}</p>}
   {preview.version!==world.version&&<p>Стол изменился. Повторите просмотр.</p>}
   <small>Изменения на карте видны по правилам сцены. Видимость пояснения выбирается отдельно.</small>
  </div>}
  <button className="primary" disabled={pending}>{preview?.version===world.version?'Применить решение':'Проверить последствия'}</button>
 </form>;
}
