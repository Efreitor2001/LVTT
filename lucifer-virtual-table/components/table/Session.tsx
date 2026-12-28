import {useEffect,useRef,useState} from 'react';
import {Map as MapIcon,BookOpen,Bookmark,Download,Upload,Eye,LockKeyhole,MapPin,Pencil,Plus,ScrollText,Trash2,Users,X} from 'lucide-react';
import type {Command,Journal,Scene,World} from '../../lib/game/types';
import {availableHero} from '../../lib/game/session';
import {assetUploads} from '../../lib/game/assets';
import {deathSaves} from '../../lib/game/vitality';
import {Portrait} from './Board';
import {TransitionPoint} from './Floors';
import {floorMap,hasFloor} from '../../lib/game/floors';
import {mapSize} from '../../lib/game/map-space';
import {responseJson} from '../../lib/client/http';

type Actions={pending:boolean;command:(command:Command)=>Promise<boolean>};
const categories={
 note:'Запись',clue:'Улика',quest:'Открытое задание',completed:'Выполненное задание',recap:'Итоги сессии',
};
export function noteLabel(entry:Journal){
 return categories[entry.category??'note']+' · '+(entry.public?'Всем':entry.recipientId?'Личная':'Ведущему');
}
function NoteContent({note}:{note:Journal}){
 return <article className="note-reading">
  <small>{noteLabel(note)}</small>
  <h3>{note.title}</h3>
  {note.image&&<picture><img src={note.image} alt={note.title}/></picture>}
  <p>{note.body}</p>
 </article>;
}

export function Handout({note,gm,command,pending}:{note:Journal;gm:boolean}&Actions){
 const [dismissed,setDismissed]=useState(false);
 if(dismissed)return <button className="secondary handout-reopen" onClick={()=>setDismissed(false)}><ScrollText size={15}/>Открыть материал</button>;
 return <div className="handout-stage table-ui" role="region" aria-label="Материал ведущего"
  onPointerDown={event=>event.stopPropagation()} onWheel={event=>event.stopPropagation()}>
  <div className="handout-paper">
   <button className="icon-button" aria-label="Свернуть материал" onClick={()=>setDismissed(true)}><X size={18}/></button>
   <NoteContent note={note}/>
   {gm&&<button className="secondary" disabled={pending} onClick={()=>void command({type:'journal.dismiss'})}>Завершить показ</button>}
  </div>
 </div>;
}

function blankNote():Journal{
 return {id:crypto.randomUUID(),title:'',body:'',category:'note',public:false};
}

function PrivateNotebook({worldId}:{worldId:string}){
 const [open,setOpen]=useState(false),[body,setBody]=useState(''),[revision,setRevision]=useState<number>();
 const [status,setStatus]=useState(''),[busy,setBusy]=useState(false);
 const endpoint='/api/worlds/'+worldId+'/notebook';
 useEffect(()=>{
  if(!open||revision!==undefined)return;
  const controller=new AbortController();
  fetch(endpoint,{signal:controller.signal}).then(r=>responseJson<{body:string;revision:number}>(r)).then(data=>{
   if(!controller.signal.aborted){setBody(data.body);setRevision(data.revision);}
  }).catch(e=>{if(!controller.signal.aborted)setStatus(e.message);});
  return ()=>controller.abort();
 },[endpoint,open,revision]);
 async function save(){
  setBusy(true);
  try{
   const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision,body})});
   const data=await responseJson<{revision:number}>(response);setRevision(data.revision);setStatus('Сохранено');
  }catch(e){setStatus((e as Error).message);}finally{setBusy(false);}
 }
 return <details className="checkpoint-panel" onToggle={event=>setOpen(event.currentTarget.open)}>
  <summary>Личные заметки</summary>
  <p>Доступны только вам. Ведущий не видит их в кампании или её архиве.</p>
  <textarea aria-label="Мой блокнот" rows={7} maxLength={30000} value={body} disabled={busy||revision===undefined}
   onChange={e=>{setBody(e.target.value);setStatus('Есть несохранённые изменения');}}/>
  <div className="session-row"><button className="secondary" disabled={busy||revision===undefined} onClick={()=>void save()}>Сохранить заметки</button><small role="status">{status}</small></div>
 </details>;
}

export function JournalEditor({world,initialId,activeFloor,command,pending,upload,close}:Actions&{
 world:World;initialId?:string;activeFloor:string;upload:(file:File)=>Promise<string|null>;close:()=>void;
}){
 const notes=world.state.journal,gm=world.role==='gm';
 const [draft,setDraft]=useState<Journal>(()=>notes.find(n=>n.id===initialId)??notes[0]??blankNote());
 const [editing,setEditing]=useState(gm&&notes.length===0);
 const [working,setWorking]=useState(false);
 const location=world.state.scenes.find(s=>s.id===world.state.activeScene)!;
 const markerScene=world.state.scenes.find(s=>s.id===draft.marker?.sceneId);
 const bounds=mapSize(floorMap(location,activeFloor).mapData);
 const selected=editing?draft:notes.find(n=>n.id===draft.id)??notes[0];
 const patch=(changes:Partial<Journal>)=>setDraft(previous=>({...previous,...changes}));
 async function save(present:boolean){
  if(await command({type:'journal.save',note:draft,present}))close();
 }
 const disabled=working||pending;
 return <div className="campaign-journal">
  {(gm||world.id!=='demo')&&<div className="journal-toolbar">
   {gm&&<button type="button" className="secondary" disabled={disabled} onClick={()=>{setDraft(blankNote());setEditing(true);}}><Plus size={16}/>Новая запись</button>}
   {world.id!=='demo'&&<PrivateNotebook key={world.id} worldId={world.id}/>}
  </div>}
  <div className="journal-layout">
  {notes.length>0&&<>
  <label className="journal-compact-list">Запись
   <select value={selected?.id??''} disabled={disabled} onChange={event=>{
    const note=notes.find(item=>item.id===event.target.value);
    if(note){setDraft(note);setEditing(false);}
   }}>
    {!notes.some(note=>note.id===selected?.id)&&<option value="">Новая запись</option>}
    {notes.map(note=><option key={note.id} value={note.id}>{note.title}</option>)}
   </select>
  </label>
  <div className="journal-list">
   {notes.map(note=><button type="button" disabled={disabled} aria-current={note.id===selected?.id?'true':undefined} className={note.id===selected?.id?'active':''} key={note.id}
    onClick={()=>{setDraft(note);setEditing(false);}}>
    <span>{note.title}<small>{noteLabel(note)}</small></span>{note.public?<Eye size={14}/>:<LockKeyhole size={14}/>}
   </button>)}
  </div>
  </>}
  {!editing?(selected?<div className="journal-reading">
   <NoteContent note={selected}/>
   {gm&&<div className="session-row journal-reading-actions">
    <button type="button" className="secondary" onClick={()=>{setDraft(selected);setEditing(true);}}><Pencil size={15}/>Редактировать</button>
    {(selected.public||selected.recipientId)&&<button type="button" className="primary" disabled={pending} onClick={async()=>{
     if(await command({type:'journal.save',note:selected,present:true}))close();
    }}><Eye size={15}/>Показать за столом</button>}
   </div>}
  </div>:<div className="journal-reading"><BookOpen size={24}/><h3>Журнал пока пуст</h3><p>Здесь появятся задания и записи, которыми поделится мастер.</p></div>):
  <form className="journal-edit" onSubmit={event=>{event.preventDefault();void save(false);}}>
   <label>Название<input value={draft.title} required maxLength={100} onChange={e=>patch({title:e.target.value})}/></label>
   <div className="form-grid">
    <label>Раздел<select value={draft.category??'note'} onChange={e=>patch({category:e.target.value as Journal['category']})}>
     {Object.entries(categories).map(([id,name])=><option key={id} value={id}>{name}</option>)}
    </select></label>
    <label>Кому доступно<select value={draft.public?'all':draft.recipientId??'gm'} onChange={e=>{
     const value=e.target.value;
     patch({public:value==='all',recipientId:['gm','all'].includes(value)?undefined:value});
    }}>
     <option value="gm">Только ведущему</option><option value="all">Всем игрокам</option>
     {world.members.filter(m=>m.role==='player').map(member=><option key={member.userId} value={member.userId}>{member.name}</option>)}
    </select></label>
   </div>
   <label>История<textarea value={draft.body} maxLength={16000} onChange={e=>patch({body:e.target.value})} rows={8} placeholder="Место, персонаж, зацепка…"/></label>
   <details><summary>Связь с местом и персонажем · только мастер</summary>
    <label>Локация<select value={draft.related?.sceneId??''} onChange={e=>patch({related:e.target.value?{sceneId:e.target.value}:undefined})}>
     <option value="">Нет связи</option>{world.state.scenes.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
    </select></label>
    {draft.related&&<label>Персонаж<select value={draft.related.tokenId??''} onChange={e=>patch({related:{sceneId:draft.related!.sceneId,tokenId:e.target.value||undefined}})}>
     <option value="">Вся локация</option>{world.state.scenes.find(s=>s.id===draft.related?.sceneId)?.tokens.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>}
   </details>
   <details key={draft.id}>
    <summary>Секретная метка на карте{draft.marker?' · '+(markerScene?.name??'Нет сцены'):''}</summary>
    <p className="muted">Только ведущий видит эту метку в 2D и может открыть с неё запись.</p>
    {draft.marker&&markerScene&&hasFloor(markerScene,draft.marker.floorId)&&
     <TransitionPoint key={markerScene.id} scene={markerScene} label="Метка ведущего" suffix="Marker"
      initial={draft.marker} onChange={point=>patch({marker:{...point,sceneId:markerScene.id}})}/>}
    <div className="session-row">
     {(!draft.marker||markerScene!==location)&&<button type="button" className="secondary" onClick={()=>
      patch({marker:{sceneId:location.id,floorId:activeFloor,x:bounds.width/2,y:bounds.height/2}})}>Отметить на текущей сцене</button>}
     {draft.marker&&<button type="button" className="secondary" onClick={()=>patch({marker:undefined})}>Убрать метку</button>}
    </div>
   </details>
   {draft.image&&<div className="session-row">
    <picture><img className="handout-thumbnail" src={draft.image} alt={draft.title}/></picture>
    <button type="button" className="secondary" onClick={()=>patch({image:undefined})}>Убрать изображение</button>
   </div>}
   {world.id!=='demo'&&<label>Изображение или портрет <small>{assetUploads.handout.hint}</small>
    <input type="file" accept={assetUploads.handout.accept} disabled={disabled} onChange={async e=>{
     const file=e.target.files?.[0];e.target.value='';
     if(!file)return;
     setWorking(true);
     try{const image=await upload(file);if(image)patch({image});}finally{setWorking(false);}
    }}/>
   </label>}
   <div className="modal-actions">
    {notes.length>0&&<button type="button" className="secondary" disabled={disabled} onClick={()=>setEditing(false)}>Отменить правки</button>}
    {notes.some(n=>n.id===draft.id)&&<button type="button" className="danger-button" disabled={disabled} onClick={async()=>{
     if(await command({type:'journal.delete',id:draft.id}))close();
    }}><Trash2 size={15}/>Удалить</button>}
    <button className="secondary" disabled={disabled||!draft.title.trim()}>Сохранить запись</button>
    <button className="primary" type="button" disabled={disabled||!draft.title.trim()||!draft.public&&!draft.recipientId} onClick={()=>void save(true)}><Eye size={15}/>Сохранить и показать</button>
   </div>
  </form>}
 </div></div>;
}

type OverviewProps={world:World;scene:Scene;uid:string};
function choices({world,scene,uid}:OverviewProps){
 if(world.role!=='player'||world.state.combat.active||world.state.paused||scene.tokens.some(t=>t.ownerId===uid))return [];
 return scene.tokens.filter(availableHero);
}
export function SessionBar({region,overview,...props}:OverviewProps&{region:()=>void;overview:()=>void}){
 const select=choices(props).length>0;
 return <div className="session-bar">
  <button type="button" className="secondary" title="Карта региона" aria-label="Карта региона" onClick={region}><MapIcon size={17}/><span>Карта региона</span></button>
  <button type="button" className={select?'primary':'secondary'} title={select?'Выбрать героя':'Приключение'} aria-label={select?'Выбрать героя':'Приключение'} onClick={overview}>
   {select?<Users size={17}/>:<BookOpen size={17}/>}<span>{select?'Выбрать героя':'Приключение'}</span>
  </button>
 </div>;
}

export function SessionOverview({command,pending,openNote,openHero,...props}:OverviewProps&Actions&{
 openNote:(id?:string)=>void;openHero:(id:string)=>void;
}){
 const {world,scene,uid}=props,heroes=choices(props);
 const recap=world.state.journal.findLast(note=>note.category==='recap');
 const owned=scene.tokens.filter(t=>t.ownerId===uid);
 const splitParty=world.role==='gm'&&<details className="checkpoint-panel">
   <summary>Разделить партию</summary>
   <p>Герой переходит вместе с игроком. У каждой группы своя сцена и очередь боя. Чтобы собрать отряд, верните героев в основную локацию.</p>
   {world.state.groups&&<div className="session-row">{world.state.scenes.map(s=><button className="secondary" key={s.id} disabled={pending||scene.id===s.id} onClick={()=>void command({type:'scene.activate',id:s.id})}>
    {s.name}{s.id===world.state.groups?.home?' · основная':''}{world.state.groups?.battles.find(b=>b.sceneId===s.id)?.combat.active?' · бой':''}</button>)}</div>}
   {scene.tokens.filter(t=>t.ownerId&&!t.hidden&&!t.reserve).map(t=><form key={t.id} className="session-row" onSubmit={e=>{
    e.preventDefault();const destination=new FormData(e.currentTarget).get('destination');
    void command({type:'party.send',id:t.id,destination});
   }}><label>{t.name}<select name="destination" required defaultValue=""><option value="">Куда отправить</option>
    {world.state.scenes.filter(s=>s.id!==scene.id).map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
   </select></label><button className="secondary" disabled={pending||world.state.combat.active}>Отправить</button></form>)}
  </details>;
 return <div className="adventure-panel session-story">
  <header className="story-location" style={scene.map?{backgroundImage:'linear-gradient(90deg,#121411f2,#161711b3 52%,#16171140),url("'+scene.map+'")'}:undefined}>
   <span><MapPin size={15}/>Сейчас на карте</span><h3>{scene.name}</h3>
   {(world.state.combat.active||scene.subtitle)&&<p>{world.state.combat.active?'Идёт бой · раунд '+world.state.combat.round:scene.subtitle}</p>}
  </header>
  {heroes.length>0&&<section className="quick-heroes"><h3>Выберите героя для игры</h3>
   {heroes.map(hero=><button className="secondary" disabled={pending} key={hero.id} onClick={async()=>{
    if(await command({type:'hero.claim',sceneId:scene.id,id:hero.id}))openHero(hero.id);
   }}><Portrait token={hero} size={38}/><span>{hero.name}<small>{hero.hp} хитов · КД {hero.armor}</small></span></button>)}
  </section>}
  {world.role==='player'&&owned.map(hero=><button className="secondary" key={hero.id} onClick={()=>openHero(hero.id)}>Открыть лист · {hero.name}</button>)}
  {recap&&<div className="story-recap"><NoteContent note={recap}/></div>}
  {(['quest','clue','completed'] as const).map(category=>{
   const notes=world.state.journal.filter(note=>note.category===category&&(category!=='clue'||note.public||note.recipientId));
   if(!notes.length)return null;
   return <section className="summary-notes" key={category}>
    <h3>{{quest:'Задания',clue:'Найденные улики',completed:'Выполнено'}[category]}</h3>
    {notes.map(note=><button key={note.id} onClick={()=>openNote(note.id)}>
     <ScrollText size={17}/><span><strong>{note.title}</strong><small>{note.body.slice(0,145)}{note.body.length>145?'…':''}</small></span>
    </button>)}
   </section>;
  })}
  <div className="session-row">
   <button className="secondary" onClick={()=>openNote()}><BookOpen size={16}/>Открыть журнал</button>
   {world.role==='gm'&&world.state.journal.some(n=>n.id==='secret')&&<button className="secondary" onClick={()=>openNote('secret')}>Сценарий «Затонувший храм»</button>}
  </div>
  {splitParty}
 </div>;
}

export function EncounterPanel({world,scene,command,pending}:Actions&{world:World;scene:Scene}){
 const [name,setName]=useState(''),[ids,setIds]=useState<string[]>([]);
 const groups=[...new Set(scene.tokens.flatMap(t=>t.reserve?[t.reserve]:[]))];
 const available=scene.tokens.filter(t=>!t.ownerId&&!t.reserve&&t.faction!=='party'&&deathSaves(t)?.status!=='dead');
 const active=world.state.combat.active;
 return <div className="encounter-panel">
  {groups.map(group=><div className="reserve-row" key={group}>
   <strong>{group}</strong><small>{scene.tokens.filter(t=>t.reserve===group).map(t=>t.name).join(', ')}</small>
   <div className="session-row">
    <button className="secondary" disabled={pending} onClick={()=>void command({type:'encounter.release',name:group})}>{active?'Ввести подкрепление':'Показать на карте'}</button>
    {!active&&<button className="primary" disabled={pending} onClick={()=>void command({type:'encounter.release',name:group,start:true})}>Начать встречу</button>}
   </div>
  </div>)}
  {!active&&<details>
   <summary>Подготовить засаду</summary>
   {available.length?<form onSubmit={async event=>{
    event.preventDefault();
    if(await command({type:'encounter.prepare',name,ids})){setIds([]);setName('');}
   }}>
    <p className="muted">Группа скроется от игроков и вступит в бой по вашей команде.</p>
    <input aria-label="Название группы" value={name} onChange={event=>setName(event.target.value)} placeholder="Название группы" maxLength={80} required/>
    {available.map(t=><label key={t.id} className="check-label">
     <input type="checkbox" checked={ids.includes(t.id)} onChange={e=>setIds(e.target.checked?[...ids,t.id]:ids.filter(id=>id!==t.id))}/>
     {t.name} · {scene.floors?.find(f=>f.id===t.floorId)?.name??scene.groundName??'Основной этаж'}
    </label>)}
    <button className="secondary full" disabled={pending||!name.trim()||!ids.length}>Убрать в резерв</button>
   </form>:<p>Добавьте противников из каталога или смените сторону персонажа в его листе.</p>}
  </details>}
 </div>;
}

export function CampaignArchive({worldId,onLoaded}:{worldId?:string;onLoaded:(id:string)=>Promise<void>}){
 const picker=useRef<HTMLInputElement>(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 async function restore(file:File){
  setBusy(true);setError('');
  try{
   const response=await fetch('/api/archives',{method:'POST',body:file,headers:{'Content-Type':'application/zip'}});
   const {id}=await responseJson<{id:string}>(response);
   await onLoaded(id);
  }catch(e){setError((e as Error).message);}finally{setBusy(false);}
 }
 return <section className="campaign-archive">
  <div className="session-row">
   {worldId&&<a className="secondary" href={'/api/worlds/'+worldId+'/archive'} download><Download size={16}/>Скачать ZIP</a>}
   <button type="button" className="secondary" disabled={busy} onClick={()=>picker.current?.click()}>
    <Upload size={16}/>{busy?'Открываем архив…':'Открыть ZIP как новую кампанию'}
   </button>
  </div>
  <input hidden type="file" accept=".zip,application/zip" aria-label="Архив кампании" ref={picker} onChange={e=>{
   const file=e.currentTarget.files?.[0];e.currentTarget.value='';if(file)void restore(file);
  }}/>
  {worldId&&<p className="muted">ZIP содержит карты, героев, звук, контрольную точку, журнал и чат, включая секреты ведущего. Храните его у себя. Для копии понадобятся новые приглашения.</p>}
  {error&&<p role="alert">{error}</p>}
 </section>;
}

type Checkpoint={name:string;id:string;createdAt:number;scene?:string;round?:string;tokens?:{name:string;hp:number;maxHp:number}[]};
export function CheckpointPanel({worldId,command,pending}:Actions&{worldId:string}){
 const [point,setPoint]=useState<Checkpoint|null>(),[name,setName]=useState('');
 const [history,setHistory]=useState<Checkpoint[]>([]),[selected,setSelected]=useState('');
 const preview=history.find(p=>p.id===selected)??point;
 const [confirm,setConfirm]=useState<'replace'|'restore'>();
 const [error,setError]=useState(''),[reload,setReload]=useState(0);
 useEffect(()=>{
  const controller=new AbortController();
  fetch('/api/worlds/'+worldId+'/checkpoint',{signal:controller.signal})
   .then(response=>responseJson<{checkpoint:Checkpoint|null;history:Checkpoint[]}>(response))
   .then(data=>{if(!controller.signal.aborted){setPoint(data.checkpoint);setHistory(data.history);setSelected('');}})
   .catch(e=>{if(!controller.signal.aborted)setError(e.message);});
  return ()=>controller.abort();
 },[worldId,reload]);
 async function apply(restore=false){
  if(point&&confirm!==(restore?'restore':'replace')){setConfirm(restore?'restore':'replace');return;}
  const ok=await command(restore?{type:'checkpoint.restore',id:preview?.id}:{type:'checkpoint.save',name,previous:point?.id??null});
  if(ok){
   setName('');setConfirm(undefined);setPoint(undefined);setReload(n=>n+1);
   setError(restore?'Состояние стола восстановлено.':'Контрольная точка сохранена.');
  }
 }
 return <details className="checkpoint-panel">
  <summary>Контрольная точка</summary>
  {point&&history.length>0&&<label>История сохранений<select value={preview?.id} disabled={pending}
   onChange={e=>{setSelected(e.target.value);setConfirm(undefined);}}>
   {[point,...history].map(p=><option key={p.id} value={p.id}>{p.name} · {new Date(p.createdAt).toLocaleString('ru-RU')}</option>)}
  </select></label>}
  {point&&preview&&<><p><strong>{preview.name}</strong> · {new Date(preview.createdAt).toLocaleString('ru-RU')}</p>
   <div className="muted">{preview.scene} · {preview.round?'Раунд '+preview.round:'Вне боя'}</div>
   <p>{preview.tokens?.map(t=>t.name+' '+t.hp+'/'+t.maxHp).join(' · ')}</p></>}
  {point===null&&<p>Сохраните состояние стола перед важной сценой.</p>}
  <label>Название точки<input maxLength={100} value={name} onChange={e=>{setName(e.target.value);setConfirm(undefined);}}/></label>
  <div className="session-row">
   <button type="button" className="secondary" disabled={point===undefined||pending||!name.trim()} onClick={()=>void apply()}><Bookmark size={15}/>{point?'Заменить точку':'Создать точку'}</button>
   {point&&<button type="button" className="secondary" disabled={pending} onClick={()=>void apply(true)}>Восстановить</button>}
  </div>
  {confirm&&<><p>{confirm==='restore'?'Карты, герои, журнал и бой вернутся к сохранённому состоянию. История чата сохранится.':'Предыдущая точка останется в истории сохранений.'}</p>
   <div className="session-row">
    <button type="button" className="danger-button" disabled={pending} onClick={()=>void apply(confirm==='restore')}>{confirm==='restore'?'Подтвердить восстановление':'Подтвердить замену'}</button>
    <button type="button" className="secondary" onClick={()=>setConfirm(undefined)}>Отмена</button>
   </div></>}
  {error&&<p role="status">{error}</p>}
 </details>;
}
