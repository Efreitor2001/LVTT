import {useState} from 'react';
import type {Command,Token,World} from '../../lib/game/types';
import {activeCombatToken} from '../../lib/game/movement';

const actions={help:'Помощь при атаке',hide:'Спрятаться',search:'Поиск',grapple:'Захват',escape:'Вырваться',trip:'Сбить с ног',push:'Оттолкнуть',ready:'Подготовить действие'};
export function Tactics({world,actor,command}:{world:World;actor:Token;command:(c:Command)=>Promise<boolean>}){
 const [kind,choose]=useState('help'),[busy,setBusy]=useState(false);
 const s=world.state,f=s.combat,t=f.tactics,id=actor.id;
 const targets=s.scenes.find(x=>x.id===s.activeScene)!.tokens.filter(x=>x.id!==id&&!x.reserve);
 const ready=t?.ready?.[id],turn=activeCombatToken(s)===id,gm=world.role==='gm';
 const canBonus=kind==='hide'&&actor.classId==='rogue'&&(actor.level??1)>=2;
 const send=async(extra:Record<string,unknown>)=>{
  setBusy(true);
  try{await command({type:'combat.tactic',actorId:id,kind,...extra});}finally{setBusy(false);}
 };
 return <>
 {t?.disengaged===id&&<small>Отход · перемещение без провоцированных атак</small>}
 {t?.surprised?.includes(id)&&<p className="hint">Врасплох · пропустите первый ход</p>}
 {t?.hidden?.[id]!==undefined&&<small>В засаде · Скрытность {t.hidden[id]}</small>}
 {!!t?.cover?.[id]&&<small>Укрытие +{t.cover[id]} к КД и спасброскам Ловкости</small>}
 {ready&&<div className="vitality-card"><strong>{ready}</strong>
  {t?.readyWeapon?.[id]?<small>Выберите цель атаки оружием и исполните подготовленную атаку.</small>:
   <button type="button" className="secondary" disabled={busy||f.reactions?.[id]} onClick={()=>void send({kind:'trigger'})}>Условие выполнено · потратить реакцию</button>}
 </div>}
 <details className="class-tools"><summary>Тактика и укрытия</summary>
  <form className="class-actions" onSubmit={e=>{
   e.preventDefault();
   const data=new FormData(e.currentTarget);
   void send({target:data.get('target'),text:data.get('text'),bonus:data.has('bonus'),weapon:data.has('weapon')});
  }}>
   {gm&&<label>Укрытие<select aria-label="Укрытие цели" value={t?.cover?.[id]??0} disabled={busy}
    onChange={e=>void send({kind:'cover',value:Number(e.target.value)})}>
    <option value="0">Нет</option><option value="2">Половина · +2</option><option value="5">Три четверти · +5</option>
   </select></label>}
   <label>Манёвр<select value={kind} onChange={e=>choose(e.target.value)}>
    {Object.entries(actions).map(([key,title])=><option key={key} value={key}>{title}</option>)}
   </select></label>
   {['help','search','grapple','trip','push'].includes(kind)&&<label>Цель манёвра<select required name="target">{targets.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>}
   {kind==='ready'&&<><label>Условие и действие<textarea name="text" maxLength={200} required placeholder="Если враг войдёт, захлопну дверь"/></label>
    {!actor.monsterId&&<label className="check-label"><input type="checkbox" name="weapon"/>Подготовить атаку оружием</label>}
    <small>До начала следующего хода.</small></>}
   {kind==='help'&&<small>Выберите противника рядом с собой. Ближайшая атака союзника против него получит преимущество.</small>}
   {kind==='hide'&&<small>Мастер определяет, можно ли спрятаться. Стол сравнит Скрытность с пассивной Внимательностью. Маскировкой фишки управляет мастер.</small>}
   {canBonus&&<label className="check-label"><input name="bonus" type="checkbox" defaultChecked/>Хитрое действие</label>}
   <button className="secondary" disabled={!turn||busy} type="submit">Выполнить манёвр</button>
  </form>
 </details>
 </>;
}
