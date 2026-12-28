import {useState} from 'react';
import {classActions,classProblem,featureSlots,resourceLeft} from '../../lib/game/class-actions';
import {rank} from '../../lib/game/class-levels';
import {floorOf} from '../../lib/game/floors';
import type {Command,Token,World} from '../../lib/game/types';

type Props={world:World;token:Token;command:(c:Command)=>Promise<boolean>;pending?:boolean};
export function ClassActions({world,token,command,pending}:Props){
 const state=world.state,scene=state.scenes.find(s=>s.id===state.activeScene)!;
 const [busy,setBusy]=useState(false);
 const [patient,setPatient]=useState(token.id);
 const [selected,setSelected]=useState<number[]>([]);
 const target=scene.tokens.find(t=>t.id===patient);
 const levels=[1,2,3,4,5],budget=Math.ceil(rank(token,'wizard')/2),total=selected.reduce((s,l)=>s+l,0);
 const last=state.combat.effects?.findLast(e=>e.kind==='feature'&&e.actorId===token.id);
 const result=last?.results[0];
 const features=classActions(token);
 if(state.system.id!=='d20')return null;
 return <div className="class-actions">
  <div className="feature-head"><b>{token.name}</b><span>{token.hp} / {token.maxHp} хитов</span></div>
  {token.concentration&&<div className="treasure-row">
   <strong>Концентрация {token.magicDuration?'· '+token.magicDuration+' раундов':''}</strong>
   <button disabled={pending} className="secondary" onClick={()=>void command({type:'magic.end',id:token.id})}>Завершить концентрацию</button>
   {(world.role==='gm'||token.mark)&&<><label>Связать с эффектом<select value={patient} onChange={e=>setPatient(e.target.value)}>
    {scene.tokens.filter(t=>!t.reserve).map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
    {world.role==='gm'&&<small>При потере концентрации привязанное существо исчезнет с карты. Выберите только призванное существо.</small>}
    {world.role==='gm'&&<button className="secondary" disabled={pending||target===token||!!target?.ownerId} onClick={()=>void command({type:'magic.bind',id:token.id,target:patient})}>Связать призванное существо</button>}
    {token.mark&&<button className="secondary" disabled={pending||patient===token.id} onClick={()=>void command({type:'magic.mark',id:token.id,target:patient})}>Перенести Метку охотника</button>}
   </>}
  </div>}
  {last&&result&&<div className="feature-last" role="status">
   {last.name} · {result.amount<0?'Лечение +'+(-result.amount):result.detail}
   {result.rolls.map((roll,i)=><small key={i}>{roll.formula} = {roll.total}</small>)}
  </div>}
  {token.classId==='warlock'&&<div>Магия договора · ячейки восстанавливаются после короткого или долгого отдыха.
   {Object.entries(token.spellSlots??{}).map(([level,count])=><small key={level}>{level} ур. · {count} / {token.maxSpellSlots?.[level]??count}</small>)}
  </div>}
  {features.map(f=>{
   const left=resourceLeft(token,f),slots=featureSlots(token,f);
   const heal=f.id==='hands',recover=f.id==='recovery';
   const maxHeal=target?Math.min(left??0,target.maxHp-target.hp):0;
   const why=classProblem(state,token,f)??(heal&&!maxHeal?'Выберите раненую цель':recover&&!selected.length?'Выберите потраченные ячейки':undefined);
   const cost=f.cost==='bonus'?'Бонусное действие':f.cost==='actions'?'Действие':undefined;
   const refill=f.max?(f.short?'короткий или долгий отдых':'долгий отдых'):undefined;
   return <form key={f.id} onSubmit={async event=>{
    event.preventDefault();
    if(why||pending||busy)return;
    const data=new FormData(event.currentTarget);
    setBusy(true);
    try{
     if(await command({type:'combat.feature',actorId:token.id,feature:f.id,
      ...(f.id==='inspiration'?{target:data.get('target')}:{}),
      ...(f.id==='shape'?{form:data.get('form'),hp:data.get('form')==='Волк'?11:data.get('form')==='Кошка'?2:34}:{}),
      ...(slots?{slot:Number(data.get('slot'))}:{}),...(heal?{target:patient,amount:Number(data.get('amount'))}:{}),...(recover?{slots:selected}:{})})){
      if(recover)setSelected([]);
     }
    }finally{setBusy(false);}
   }}>
    <div className="feature-head"><strong>{f.name}</strong>{f.max&&<b>{left} / {f.max}</b>}</div>
    <small>{[cost,refill].filter(Boolean).join(' · ')}</small>
    <p>{f.hint}</p>
    {slots&&slots.length>0&&<label>Уровень ячейки<select name="slot" key={slots.map(s=>s.level).join('-')}>
     {slots.map(s=><option key={s.level} value={s.level}>{s.label}</option>)}</select></label>}
    {f.id==='inspiration'&&<label>Кого вдохновить<select required name="target" defaultValue="">
     <option value="">Выберите союзника</option>{scene.tokens.filter(t=>t.id!==token.id&&!t.reserve&&floorOf(t)===floorOf(token)&&!t.inspirationDie).map(t=><option key={t.id} value={t.id}>{t.name}</option>)}
    </select></label>}
    {f.id==='shape'&&<label>Облик<select name="form"><option value="Волк">Волк · 11 хитов</option><option value="Кошка">Кошка · 2 хита</option>
      {rank(token,'druid')>=8&&<option value="Бурый медведь">Бурый медведь · 34 хита</option>}</select></label>}
    {heal&&<>
     <label>Кого лечить<select value={patient} onChange={e=>setPatient(e.target.value)}>
      {scene.tokens.filter(t=>!t.reserve&&floorOf(t)===floorOf(token)).map(t=><option value={t.id} key={t.id}>{t.name} · {t.hp}/{t.maxHp}</option>)}
     </select></label>
     {maxHeal>0&&<label>Вернуть хитов<input type="number" name="amount" min="1" max={maxHeal} key={patient+'-'+maxHeal} defaultValue={maxHeal} required/></label>}
    </>}
    {recover&&token.shortRest&&!token.recoveryWait&&<>
     <div className="feature-options">{levels.map(level=>{
      const lost=(token.maxSpellSlots?.[level]??0)-(token.spellSlots?.[level]??0);
      const count=selected.filter(s=>s===level).length;
      return lost>0&&level<=budget?<button key={level} type="button" className="secondary" disabled={count>=lost||level+total>budget}
       onClick={()=>setSelected(old=>[...old,level])}>{level} ур. · {count}/{lost}</button>:null;
     })}</div>
     <div className="feature-head">Уровни · {total} / {budget}<button type="button" onClick={()=>setSelected([])}>Сбросить</button></div>
    </>}
    <button className="secondary full" disabled={!!why||busy||pending} type="submit">{why??(f.manual?'Отметить расход':'Применить')}</button>
   </form>;
  })}
 </div>;
}
