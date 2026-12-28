import {useState} from 'react';
import {classNames,levelsOf,invocationNames,invocationLimit,rank} from '../../lib/game/class-levels';
import {advance,abilities,thresholds} from '../../lib/game/progression';
import type {Command,World,Token} from '../../lib/game/types';

export function Advancement({world,token,command,pending}:{world:World;token:Token;command:(c:Command)=>Promise<boolean>;pending:boolean}){
 const [picked,setPicked]=useState(token.classId),[feat,setFeat]=useState(''),[points,setPoints]=useState(['','']);
 const rules=world.state.optionalRules??{feats:false,multiclass:false};
 const chosen=rules.multiclass?picked:token.classId;
 const [preview,setPreview]=useState(false),[milestone,setMilestone]=useState(false);
 const level=token.level??1,gm=world.role==='gm',xp=token.xp??thresholds[level-1]??0;
 const warlock=rank(token,'warlock'),ranger=rank(token,'ranger');
 const blocked=pending||world.state.combat.active;
 function changes(withChoices:boolean){
  try{return advance(token,chosen,withChoices&&rules.feats?feat.trim():'',withChoices?points.filter(Boolean):[]);}
  catch(e){return (e as Error).message;}
 }
 const baseline=changes(false),change=typeof baseline==='string'?null:baseline;
 const outcome=changes(true),result=typeof outcome==='string'?null:outcome;
 return <div className="adventure-panel">
  <h3>{token.name} · уровень {level}</h3>
  <small>Опыт · {xp.toLocaleString('ru-RU')}{level<20?' / '+thresholds[level].toLocaleString('ru-RU'):''}</small>
  {token.scores&&<div className="attribute-grid">{Object.entries(abilities).map(([id,name])=><div className="treasure-row" key={id}>
   <small>{name}</small><b>{token.scores![id]} ({token.attributes[name]>=0?'+':''}{token.attributes[name]})</b>
  </div>)}</div>}
  {token.origin&&<><p>{[token.origin.background,token.origin.languages,token.origin.proficiencies].filter(Boolean).join(' · ')}</p>
   <small>{token.origin.trained.map(k=>k+(token.origin?.expertise.includes(k)?' ×2':'')).join(', ')}</small></>}
  <p>{Object.entries(levelsOf(token)).map(([id,n])=>classNames[id]+' '+n).join(' · ')}</p>
  {!!token.feats?.length&&<p>Черты · {token.feats.join(', ')}</p>}
  {!!token.favored?.length&&<p>Избранные враги · {token.favored.join(', ')}. Преимущество при выслеживании и вспоминании сведений отмечает мастер.</p>}
  {token.boon&&<p>Дар договора · {token.boon}</p>}
  {token.invocations?.map(id=><small key={id}>{invocationNames[id]}</small>)}
  {gm&&(warlock>=2||ranger>0)&&<details className="checkpoint-panel"><summary>Выбор особенностей класса</summary>
   <form onSubmit={e=>{
    e.preventDefault();const data=new FormData(e.currentTarget);
    void command({type:'hero.specialize',id:token.id,boon:data.get('boon')||undefined,invocations:data.getAll('invocation'),favored:data.getAll('favored').filter(Boolean)});
   }}>
    {warlock>=3&&<label>Дар договора<select name="boon" defaultValue={token.boon}><option value="">Выберите дар</option>
     <option>Цепь</option><option>Клинок</option><option>Гримуар</option>
    </select></label>}
    {warlock>=2&&<><p>Таинственные воззвания · до {invocationLimit(warlock)}</p>
     {Object.entries(invocationNames).map(([id,label])=><label key={id} className="check-label">
      <input type="checkbox" name="invocation" value={id} defaultChecked={token.invocations?.includes(id)}/>{label}</label>)}
    </>}
    {ranger>0&&Array.from({length:ranger>=14?3:ranger>=6?2:1},(_,i)=><label key={i}>Избранный враг<input maxLength={100} name="favored" defaultValue={token.favored?.[i]}/></label>)}
    <button className="secondary" disabled={blocked}>Сохранить особенности</button>
   </form>
  </details>}
  {gm&&<details className="checkpoint-panel"><summary>Дополнительные правила кампании</summary>
   {(['multiclass','feats'] as const).map(key=><label key={key} className="check-label"><input type="checkbox" disabled={blocked} checked={rules[key]} onChange={e=>{
    setFeat('');setPicked(token.classId);setPoints(['','']);void command({type:'hero.rules',rules:{...rules,[key]:e.target.checked}});
   }}/>{key==='feats'?'Черты':'Мультиклассирование'}</label>)}
  </details>}
  {gm&&<form className="feature-options" onSubmit={e=>{
   e.preventDefault();void command({type:'hero.xp',id:token.id,amount:Number(new FormData(e.currentTarget).get('xp'))});
  }}><label>Начислить опыт<input type="number" name="xp" min="1" max="1000000" defaultValue="100"/></label>
   <button disabled={blocked} className="secondary">Начислить</button></form>}
  {rules.multiclass&&level<20&&<label>В каком классе повысить уровень<select value={chosen} onChange={e=>{setPicked(e.target.value);setFeat('');setPoints(['','']);}}>
   {Object.entries(classNames).map(([id,label])=><option key={id} value={id}>{label} · {(levelsOf(token)[id]??0)+1} ур.</option>)}
  </select></label>}
  {typeof outcome==='string'&&level<20&&<p role="status">{outcome}</p>}
  {change&&<button className="secondary" onClick={()=>setPreview(!preview)}>Предпросмотр · уровень {level+1}</button>}
  {change&&preview&&<article className="treasure-row">
   <strong>Хиты {token.maxHp} → {result?.next.maxHp??'—'} · бонус мастерства +{2+Math.floor(level/4)}</strong>
   <p>{change.features.join(', ')||'Новых особенностей класса нет'}</p>
   {change.improvement&&<>
    {rules.feats&&<label>Черта вместо повышения характеристик<input placeholder="Название, эффекты ведёт мастер" value={feat} maxLength={100} onChange={e=>{setFeat(e.target.value);setPoints(['','']);}}/></label>}
    {token.scores&&!feat&&<div className="form-grid">{points.map((value,index)=><label key={index}>+1 к характеристике<select value={value} onChange={e=>setPoints(points.map((p,i)=>i===index?e.target.value:p))}>
     <option value="">Назначить позже вручную</option>{Object.entries(abilities).map(([id,name])=><option key={id} value={id}>{name} · {token.scores?.[id]}</option>)}
    </select></label>)}</div>}
   </>}
   {result&&<small>{Object.entries(result.next.attributes).filter(([key,n])=>n!==token.attributes[key]).map(([key,n])=>key+' '+token.attributes[key]+' → '+n).join(' · ')}</small>}
   <small>Ячейки {Object.entries(change.next.maxSpellSlots??{}).filter(([,n])=>n).map(([k,n])=>k+' ур. × '+n).join(', ')||'—'}</small>
   {gm&&<>
    <label className="check-label"><input type="checkbox" checked={milestone} onChange={e=>setMilestone(e.target.checked)}/>Повысить за сюжетную веху</label>
    <button type="button" className="primary" disabled={!result||blocked||!milestone&&xp<thresholds[level]} onClick={async()=>{
     if(await command({type:'hero.advance',id:token.id,milestone,chosen,feat:rules.feats?feat.trim():'',increases:points.filter(Boolean)})){setPreview(false);setMilestone(false);setFeat('');setPoints(['','']);}
    }}>Подтвердить повышение</button>
   </>}
  </article>}
 </div>;
}
