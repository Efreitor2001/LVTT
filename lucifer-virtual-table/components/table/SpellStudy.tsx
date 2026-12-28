import {useEffect,useState} from 'react';
import {classNames,levelsOf} from '../../lib/game/class-levels';
import {studyOptions,type StudyOptions} from '../../lib/game/spell-study';
import type {Command,Token,World} from '../../lib/game/types';

function toggle(list:string[],id:string){return list.includes(id)?list.filter(x=>x!==id):[...list,id];}
export function SpellStudy({world,token,command,pending}:{world:World;token:Token;command:(c:Command)=>Promise<boolean>;pending:boolean}){
 const [data,setData]=useState<StudyOptions>(),[error,setError]=useState('');
 const [cls,setClass]=useState(token.classId??'');
 const [spells,setSpells]=useState(token.classSpells?.[cls]??token.abilities??[]),[book,setBook]=useState(token.spellbook??token.abilities??[]);
 const [query,setQuery]=useState('');
 useEffect(()=>{
  const controller=new AbortController();
  fetch('/api/catalog?kind=creation',{signal:controller.signal}).then(r=>r.json()).then(d=>setData(d as StudyOptions))
   .catch(()=>{if(!controller.signal.aborted)setError('Не удалось загрузить список');});
  return ()=>controller.abort();
 },[]);
 const rules=data&&studyOptions(token,data,cls);
 if(!rules)return <p>{error||'Открываем список…'}</p>;
 const {available,automatic,prepared,limit,cantrips}=rules;
 const gm=world.role==='gm',editable=!world.state.combat.active&&(gm||prepared&&token.canPrepare&&!token.preparedClasses?.includes(cls));
 const chosen=available.filter(s=>spells.includes(s.id)&&!automatic.includes(s.id));
 const count=chosen.filter(s=>s.level).length,zero=chosen.length-count;
 const pages=available.filter(s=>s.level&&book.includes(s.id)).map(s=>s.id);
 return <section className="adventure-panel">
  {token.levels&&<label>Заклинания класса<select value={cls} onChange={e=>{
   setClass(e.target.value);setSpells(token.classSpells?.[e.target.value]??[]);setQuery('');
  }}>{Object.entries(levelsOf(token)).map(([id,n])=><option value={id} key={id}>{classNames[id]} · {n}</option>)}</select></label>}
  <h3>{rules.book?'Книга волшебника · '+pages.length:prepared?'Подготовка заклинаний':'Известные заклинания'}</h3>
  <p>Заговоры {zero}/{cantrips} · {prepared?'Подготовлено':'Известно'} {count}/{limit}</p>
  <small>{gm?'Подтвердите изучение или смену заклинаний вне боя.':prepared?'Сменить подготовку можно после долгого отдыха. Изучение подтверждает мастер.':'Изменения вносит мастер.'}
   {rules.book&&' Ритуалы из книги доступны без подготовки.'}</small>
  <input aria-label="Поиск заклинания" placeholder="Фильтр по названию" value={query} onChange={e=>setQuery(e.target.value)}/>
  <div className="spell-selection">
  {available.filter(s=>s.name.toLowerCase().includes(query.toLowerCase())).map(s=>{
   const free=automatic.includes(s.id),entry=!!(rules.book&&s.level&&!free),inBook=pages.includes(s.id);
   if(!gm&&entry&&!inBook)return null;
   return <div key={s.id}>
    <label className="check-label"><input type="checkbox" checked={free||spells.includes(s.id)}
     disabled={free||!editable||!gm&&!s.level||entry&&!inBook} onChange={()=>setSpells(toggle(spells,s.id))}/>
     <span>{s.name}<small>{s.level?s.level+' ур.':'Заговор'}{free?' · всегда подготовлено':''}{s.ritual?' · ритуал':''}</small></span>
    </label>
    {gm&&entry&&<label className="check-label"><input type="checkbox" checked={inBook} disabled={!editable}
     onChange={()=>{setBook(toggle(book,s.id));if(inBook)setSpells(spells.filter(id=>id!==s.id));}}/>В книге</label>}
   </div>;
  })}
  </div>
  {editable&&<button className="primary" disabled={pending||zero>cantrips||count>limit}
    onClick={()=>void command({type:'hero.prepare',id:token.id,classId:cls,book:pages,spells:available.filter(s=>spells.includes(s.id)).map(s=>s.id)})}>Сохранить выбор</button>}
 </section>;
}
