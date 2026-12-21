'use client';
import {useEffect,useState} from 'react';
import {CharacterCreator} from '../table/Catalog';
import Modal from '../table/Modal';
import {russianName} from '../../lib/game/srd-ru';
import type {Command,World} from '../../lib/game/types';

type StoredHero={id:string;name:string;creation:{level:number;classId:string;species:string;origin?:{background?:string}}};
type Props={world?:World;command?:(command:Command)=>Promise<boolean>;pending?:boolean};
function label(group:string,id:string){
 return russianName(group,id.charAt(0).toUpperCase()+id.slice(1));
}
export function HeroLibrary({world,command,pending}:Props){
 const [list,setList]=useState<StoredHero[]>(),[open,setOpen]=useState(false),[error,setError]=useState(''),[confirm,setConfirm]=useState('');
 useEffect(()=>{
  const controller=new AbortController();
  fetch('/api/heroes',{signal:controller.signal}).then(async r=>{
   if(!r.ok)throw new Error('Не удалось загрузить героев');
   setList((await r.json() as {heroes:StoredHero[]}).heroes);
  }).catch(e=>{if(!controller.signal.aborted)setError(e.message);});
  return ()=>controller.abort();
 },[]);
 async function save(data:Command){
  try{
   const res=await fetch('/api/heroes',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
   const result=await res.json() as {hero:StoredHero;error:string};if(!res.ok)throw new Error(result.error);
   setList(old=>[result.hero,...old??[]]);setOpen(false);setError('');return true;
  }catch(err){setError((err as Error).message);return false;}
 }
 async function remove(id:string){
  if(confirm!==id){setConfirm(id);return;}
  const r=await fetch('/api/heroes/'+id,{method:'DELETE'});
  if(r.ok){setList(list?.filter(h=>h.id!==id));setConfirm('');}else setError('Не удалось удалить героя');
 }
 return <section className="hero-library table-ui adventure-panel">
  <div className="feature-head"><h3>Мои герои</h3><button className="primary" type="button" onClick={()=>setOpen(true)}>Создать героя</button></div>
  <p className="muted">В каждой кампании мастер принимает отдельную копию. Прогресс остаётся в этой кампании.</p>
  {!open&&error&&<p role="alert">{error}</p>}
  {open&&<Modal title="Создать личного героя" wide onClose={()=>setOpen(false)}>
   {error&&<p className="form-error" role="alert">{error}</p>}
   <CharacterCreator personal members={[]} command={save} notify={()=>{}}/>
  </Modal>}
  {list?.map(h=><div className="treasure-row" key={h.id}>
   <strong>{h.name} · {label('classes',h.creation.classId)} {h.creation.level} ур.</strong>
   <small>{label('races',h.creation.species)} {h.creation.origin?.background}</small>
   {world&&command?<button disabled={pending||world.state.combat.active} className="secondary" onClick={()=>void command({type:'hero.propose',libraryId:h.id})}>Предложить мастеру</button>:
    <div className="feature-options"><button className="secondary" onClick={()=>void remove(h.id)}>{confirm===h.id?'Удалить из библиотеки':'Удалить'}</button>
     {confirm===h.id&&<button onClick={()=>setConfirm('')}>Отмена</button>}</div>}
  </div>)}
  {world&&command&&<><h3>Предложенные герои</h3>
   {!world.state.candidates?.length&&<small>Пока предложений нет</small>}
   {world.state.candidates?.map(h=><article className="treasure-row" key={h.id}>
    <strong>{h.name} · {world.members.find(m=>m.userId===h.ownerId)?.name}</strong>
    <p>{h.notes} · {h.level} ур. · {h.maxHp} хитов · КД {h.armor}</p>
    <small>{Object.entries(h.attributes).map(([key,n])=>key+' '+(n>=0?'+':'')+n).join(' · ')}</small>
    <p>{h.origin?.background} {h.origin?.languages} {h.origin?.proficiencies}</p>
    <small>{h.inventory?.map(i=>i.name).join(', ')}</small>
    {world.role==='gm'&&<div className="feature-options">{[true,false].map(accept=><button key={String(accept)} className={accept?'primary':'secondary'}
     disabled={pending||world.state.combat.active} onClick={()=>void command({type:'hero.decide',id:h.id,accept})}>{accept?'Принять в отряд':'Отклонить'}</button>)}</div>}
   </article>)}
  </>}
 </section>;
}
