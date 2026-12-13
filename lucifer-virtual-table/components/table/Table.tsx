'use client';
import Link from 'next/link';
import { useCallback,useEffect,useRef,useState ,useLayoutEffect} from 'react';
import {
 ArrowUpRight, BookOpen, Check, ChevronDown, ChevronRight, Copy, Dices, Download,
 Eye, EyeOff, Flame, FolderOpen, Globe2, Grid2X2, Heart, Keyboard, Library, LockKeyhole, LogIn,
 Menu, MessageSquare, PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen, Pause, PencilRuler, Play, Plus,
 Search, Send, Settings2, Shield, Swords, Upload, UserPlus, Users, Volume2, VolumeX, WifiOff, X,
} from 'lucide-react';
import type { World,GameEvent,RollResult,Command,Token,CustomDie } from '../../lib/game/types';
import { createSeed } from '../../lib/game/seed';
import { applyCommand,playerView } from '../../lib/game/commands';
import { rollDice } from '../../lib/game/dice';
import { stateSchema } from '../../lib/game/validation';
import Board,{Portrait} from './Board';
import Modal from './Modal';
import DiceStage from './DiceStage';
import Catalog from './Catalog';
import MapEditor from './MapEditor';
import BattlePanel,{type Aim,type AreaAim} from './BattlePanel';
import {activeCombatToken} from '../../lib/game/movement';
import {useRoomSync} from '../../hooks/use-room-sync';
import {invitationPath, loginPath, worldPath} from '../../lib/table-routes';
import {vitalityLabel} from '../../lib/game/vitality';
import {assetUploads,builtInSounds,isBuiltInSound,type AssetKind,type CampaignSound} from '../../lib/game/assets';
import {useTableAudio} from '../../hooks/use-table-audio';
import { CharacterEditor,SceneEditor,JournalEditor,SystemEditor,DiceLibrary,MacroEditor } from './Editors';
type User={id:string;name:string}|null;
const ACTIVITY_TABS = [
 {id: 'chat', icon: MessageSquare, label: 'События'},
 {id: 'combat', icon: Swords, label: 'Бой'},
 {id: 'characters', icon: Users, label: 'Герои'},
 {id: 'journal', icon: BookOpen, label: 'Журнал'},
] as const;
const QUICK_DICE = [4, 6, 8, 10, 12, 20, 100];
const demo=():World=>({id:'demo',title:'Пепел прилива',version:1,state:createSeed(),role:'gm',members:[]});
async function request(url:string,options?:RequestInit){const response=await fetch(url,{...options,headers:{'Content-Type':'application/json',...options?.headers}});const data=await response.json() as World & {events:GameEvent[];worlds:{id:string;title:string;role:string}[];event:GameEvent;token:string;url:string;error?:string};if(!response.ok)throw new Error(data.error??'Не удалось связаться со столом');return data;}
const post=(url:string,data:unknown)=>request(url,{method:'POST',body:JSON.stringify(data)});
export default function Table({user,initialWorldId,demoOnly,setup}:{user:User;initialWorldId:string|null;demoOnly:boolean;setup:boolean}){
 const [clock,setClock]=useState(0);useEffect(()=>{const first=requestAnimationFrame(()=>setClock(Date.now())),timer=setInterval(()=>setClock(Date.now()),15000);return()=>{cancelAnimationFrame(first);clearInterval(timer);};},[]);
 const [targets,setTargets]=useState<Record<string,NonNullable<Aim>>>({}),[aimingFor,setAimingFor]=useState<string|null>(null);
 const [areaAim,setAreaAim]=useState<AreaAim|null>(null);
 const [ready,setReady]=useState(false),[loadError,setLoadError]=useState('');
 const [tab, setTab] = useState<(typeof ACTIVITY_TABS)[number]['id']>('chat');
 const [sidebar, setSidebar] = useState(true), [compactSidebar, setCompactSidebar] = useState(false);
 const [activityOpen, setActivityOpen] = useState(true);
 const [world,setWorld]=useState<World>(demo),[events,setEvents]=useState<GameEvent[]>([]),[worlds,setWorlds]=useState<{id:string;title:string;role:string}[]>([]),[modal,setModal]=useState<string|null>(null),[selected,setSelected]=useState<string|null>(null),[formula,setFormula]=useState('1d20+4'),[message,setMessage]=useState(''),[visibility,setVisibility]=useState<'all'|'gm'>('all'),[toast,setToast]=useState(''),[connected,setConnected]=useState(true),[pending,setPending]=useState(false),[rolling,setRolling]=useState(false),[animation,setAnimation]=useState<{roll:RollResult;custom:CustomDie[]}|null>(null),[reduced,setReduced]=useState(false),[color,setColor]=useState('#ad6142'),[playerPreview,setPlayerPreview]=useState(false),[campaignName,setCampaignName]=useState(''),[invite,setInvite]=useState(''),[query,setQuery]=useState('');
 const [remotePing,setRemotePing]=useState<{x:number;y:number;id:string}|null>(null);const incoming=useRef<{world:string;ids:Set<string>}>({world:'',ids:new Set()});
 const worldRef=useRef(world),busy=useRef(false),toastTimer=useRef<ReturnType<typeof setTimeout>|null>(null),log=useRef<HTMLDivElement>(null),file=useRef<HTMLInputElement>(null);useLayoutEffect(()=>{worldRef.current=world;},[world]);
 const notify=useCallback((text:string)=>{setToast(text);if(toastTimer.current)clearTimeout(toastTimer.current);toastTimer.current=setTimeout(()=>setToast(''),5000);},[]);
 const closeAnimation=useCallback(()=>setAnimation(null),[]);
 const gm=world.role==='gm',isDemo=world.id==='demo',state=world.state,scene=state.scenes.find(s=>s.id===state.activeScene)!,token=scene.tokens.find(t=>t.id===selected),uid=user?.id??'demo';
 const battleActorId=state.combat.active?(token?.id??activeCombatToken(state)):null;
 const targetKey=battleActorId?JSON.stringify([world.id,scene.id,battleActorId]):null;
 const savedTarget=targetKey?targets[targetKey]:null,targetToken=savedTarget?.id?scene.tokens.find(t=>t.id===savedTarget.id):null;
 const aim:Aim=savedTarget?.id?(targetToken?{id:targetToken.id,x:targetToken.x,y:targetToken.y}:null):(savedTarget??null);
 const aiming=!!targetKey&&targetKey===aimingFor;
 const setAiming=(value:boolean)=>setAimingFor(previous=>value?targetKey:previous===targetKey?null:previous);
 function setAim(aim:Aim){
  if(!targetKey)return;
  setTargets(previous=>{const next={...previous};if(aim)next[targetKey]=aim;else delete next[targetKey];return next;});
 }
 // eslint-disable-next-line react-hooks/set-state-in-effect -- Synchronizes UI with a browser/WebGL or room subscription lifecycle.
 useEffect(()=>{setReady(true);try{const preferences=JSON.parse(localStorage.getItem('lvt-preferences')??'{}');setReduced(preferences.reduced??matchMedia('(prefers-reduced-motion: reduce)').matches);setColor(preferences.color??'#ad6142');}catch{}if(setup&&user){try{const draft=JSON.parse(sessionStorage.getItem('lvt-campaign-draft')??'null');if(draft){const state=stateSchema.parse(draft.state);setWorld({...demo(),state,title:String(draft.title).slice(0,100)});setCampaignName(String(draft.title).slice(0,100));}}catch{}setModal('campaigns');}},[setup,user]);
 useEffect(()=>{localStorage.setItem('lvt-preferences',JSON.stringify({reduced,color}));},[reduced,color]);
 useEffect(()=>{if(!user)return;fetch('/api/profile').then(r=>r.json()).then((d:unknown)=>{const p=(d as {profile?:{color:string;reduced:boolean}}).profile;if(p){setColor(p.color);setReduced(!!p.reduced);}}).catch(()=>{});},[user]);
 const fetchWorld=useCallback(async(id:string,force=false)=>{const next=await request(`/api/worlds/${id}`);if(!force&&worldRef.current.id!==id)return next;if(!busy.current&&(force||next.version>=worldRef.current.version)){if(incoming.current.world===id){const fresh=next.events.filter(e=>!incoming.current.ids.has(e.id)&&e.userId!==uid&&Date.now()-e.createdAt<8000);const roll=fresh.findLast(e=>e.kind==='roll');if(roll?.data.roll)setAnimation(current=>current??{roll:roll.data.roll!,custom:structuredClone(next.state.system.dice)});const ping=fresh.findLast(e=>e.kind==='ping');if(ping)setRemotePing({id:ping.id,x:ping.data.x??0,y:ping.data.y??0});}incoming.current={world:id,ids:new Set(next.events.map(e=>e.id))};worldRef.current=next;setWorld(next);setEvents(next.events.filter(e=>e.kind!=='ping'));}setConnected(true);return next;},[uid]);
 const refreshLive=useCallback(async()=>{const id=worldRef.current.id;if(id==='demo')return;const start=Date.now();while(busy.current&&Date.now()-start<5000)await new Promise(r=>setTimeout(r,30));if(worldRef.current.id===id&&!busy.current)await fetchWorld(id);},[fetchWorld]);
 const room=useRoomSync(world.id,uid,world.version,refreshLive,notify,()=>{setLoadError('Эта кампания удалена ведущим');});
 useEffect(()=>{
  if(!user)return;
  let cancelled=false;
  request('/api/worlds').then(async data=>{
   if(cancelled)return;
   setWorlds(data.worlds);
   if(initialWorldId){
    if(!data.worlds.some(w=>w.id===initialWorldId))throw new Error('Нет доступа к этой комнате. Попросите ведущего отправить приглашение.');
    await fetchWorld(initialWorldId,true);
   }else if(!setup&&!demoOnly&&data.worlds[0]){
    await fetchWorld(data.worlds[0].id,true);
    if(!cancelled)history.replaceState(null,'',worldPath(data.worlds[0].id));
   }
  }).catch((error:Error)=>{if(!cancelled){if(initialWorldId)setLoadError(error.message);else notify(error.message);}});
  return()=>{cancelled=true;};
 },[user,fetchWorld,notify,initialWorldId,demoOnly,setup]);
 useEffect(()=>{if(isDemo)return;let cancelled=false,timer:ReturnType<typeof setTimeout>;const tick=async()=>{if(!busy.current&&!document.hidden){try{await fetchWorld(world.id);}catch{if(!cancelled)setConnected(false);}}if(!cancelled)timer=setTimeout(tick,room.online?15000:1800);};timer=setTimeout(tick,1800);return()=>{cancelled=true;clearTimeout(timer);};},[world.id,isDemo,fetchWorld,room.online]);
 useEffect(()=>{log.current?.scrollTo({top:log.current.scrollHeight,behavior:'smooth'});},[events.length,tab]);
 const audio=useTableAudio(state.ambience,state.ambienceStartedAt,notify);
 const [tracks,setTracks]=useState<{worldId:string;sounds:CampaignSound[]}|null>(null),[uploadingSound,setUploadingSound]=useState(false);
 const sounds=tracks?.worldId===world.id?tracks.sounds:[];
 const soundName=isBuiltInSound(state.ambience)?builtInSounds[state.ambience]:state.ambienceName??'Загруженный звук';
 useEffect(()=>{
  if(isDemo||!gm)return;
  const controller=new AbortController();
  fetch('/api/worlds/'+world.id+'/sounds',{signal:controller.signal})
   .then(r=>{if(!r.ok)throw new Error('Не удалось загрузить список звуков');return r.json() as Promise<{sounds:CampaignSound[]}>;})
   .then(data=>setTracks({worldId:world.id,sounds:data.sounds}))
   .catch(error=>{if(!controller.signal.aborted)notify(error.message);});
  return()=>controller.abort();
 },[world.id,isDemo,gm,notify]);
 async function command(c:Command):Promise<boolean>{if(busy.current){notify('Дождитесь сохранения текущего действия');return false;}busy.current=true;setPending(true);try{const w=worldRef.current;if(w.id==='demo'){let resolved=c;if(c.type==='catalog.monster'||c.type==='catalog.character'){const response=await post('/api/catalog',{kind:c.type==='catalog.monster'?'monster-token':'character-token',command:c,scene:{unit:scene.unit,gridSize:scene.gridSize,distance:scene.distance}}) as unknown as {token:Token};resolved={type:'token.add',token:response.token};}const next=applyCommand(w.state,resolved,{userId:uid,name:user?.name??'Ведущий',role:w.role});setWorld({...w,state:next,version:w.version+1});}else{const next=await post(`/api/worlds/${w.id}/command`,{version:w.version,command:c});setWorld(v=>({...v,...next}));}return true;}catch(e){notify(e instanceof Error?e.message:'Не удалось сохранить');return false;}finally{busy.current=false;setPending(false);}}
 // eslint-disable-next-line react-hooks/purity -- Timestamps are created by event handlers, never while rendering.
 async function addEvent(kind:'roll'|'chat'|'ping',data:Record<string,unknown>){try{const id=crypto.randomUUID();let event:GameEvent;if(isDemo){const payload=kind==='roll'?{roll:rollDice(String(data.formula),state.system.dice,state.system.cancellations)}:kind==='chat'?{text:String(data.text)}:{x:Number(data.x),y:Number(data.y)};event={id,userId:uid,name:user?.name??'Ведущий',kind,visibility,data:payload,createdAt:Date.now()};}else{const result=await post(`/api/worlds/${world.id}/events`,{id,kind,visibility,...data});event=result.event;if(!event)return;}incoming.current.ids.add(id);if(kind!=='ping')setEvents(v=>[...v.filter(e=>e.id!==id),event].slice(-100));return event;}catch(e){notify(e instanceof Error?e.message:'Событие не отправлено');}}
 async function roll(f=formula){if(rolling)return;setRolling(true);const event=await addEvent('roll',{formula:f});if(event?.data.roll){setAnimation({roll:event.data.roll,custom:structuredClone(state.system.dice)});setModal(m=>m==='dice'?null:m);}setRolling(false);}
 function saveDemoDraft(){sessionStorage.setItem('lvt-campaign-draft',JSON.stringify({title:worldRef.current.title,state:worldRef.current.state}));}
 function beginShared(){if(user){setModal('campaigns');return;}saveDemoDraft();location.href=loginPath('/table?setup=1');}
 async function createCampaign(){if(!user)return;try{const data=await post('/api/worlds',{title:campaignName||world.title,state:isDemo?state:createSeed()});await fetchWorld(data.id,true);setWorlds((await request('/api/worlds')).worlds);history.replaceState(null,'',worldPath(data.id));sessionStorage.removeItem('lvt-campaign-draft');setModal(null);notify('Кампания сохранена. Можно приглашать игроков.');}catch(e){notify((e as Error).message);}}
 async function switchCampaign(id:string){try{await fetchWorld(id,true);history.replaceState(null,'',worldPath(id));setModal(null);setSelected(null);}catch(e){notify((e as Error).message);}}
 async function uploadMedia(file:File,kind:AssetKind):Promise<CampaignSound|null>{
  const id=worldRef.current.id;
  if(id==='demo'){notify('Сначала сохраните кампанию, чтобы загрузить свои файлы');return null;}
  try{
   const spec=assetUploads[kind];
   if(file.size>spec.limit)throw new Error('Превышен размер файла. '+spec.hint);
   const params=new URLSearchParams({kind,name:file.name});
   const response=await fetch('/api/worlds/'+id+'/upload?'+params,{method:'POST',headers:{'Content-Type':file.type||'application/octet-stream'},body:file});
   const data=await response.json() as CampaignSound&{error?:string};
   if(!response.ok)throw new Error(data.error??'Не удалось загрузить файл');
   return worldRef.current.id===id?data:null;
  }catch(error){notify(error instanceof Error?error.message:'Не удалось загрузить файл');return null;}
 }
 async function upload(file:File){return (await uploadMedia(file,'map'))?.url??null;}
 async function addSound(file:File){
  setUploadingSound(true);
  try{
   const result=await uploadMedia(file,'audio');if(!result)return;
   const id=worldRef.current.id;
   setTracks(previous=>({worldId:id,sounds:[...(previous?.worldId===id?previous.sounds:[]),result]}));
   notify('Звук добавлен в список атмосферы');
  }finally{setUploadingSound(false);}
 }
 async function generateInvite(){if(isDemo){setModal('campaigns');notify('Сохраните кампанию перед приглашением игроков');return;}try{const data=await post(`/api/worlds/${world.id}/invite`,{});setInvite(location.origin+invitationPath(data.token));setModal('invite');}catch(e){notify((e as Error).message);}}
 async function copy(value:string){try{await navigator.clipboard.writeText(value);notify('Скопировано');}catch{notify('Выделите и скопируйте ссылку вручную');}}
 function exportWorld(){const blob=new Blob([JSON.stringify({format:'lucifer-vtt',version:1,title:world.title,state},null,2)],{type:'application/json'});const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='lucifer-campaign.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);notify('Кампания экспортирована. Загруженные файлы хранятся отдельно.');}
 function addToken(){const t:Token={id:crypto.randomUUID(),name:'Новый персонаж',x:900,y:690,color:'#c29d6b',portrait:'custom',hp:20,maxHp:20,armor:10,initiative:0,hidden:false,ownerId:null,attributes:{},conditions:[],notes:''};void command({type:'token.add',token:t}).then(ok=>{if(ok){setSelected(t.id);setModal('character');}});}
 const sceneForBoard=playerPreview?playerView(state,'preview').scenes[0]:scene;
 if(loadError||initialWorldId&&isDemo)return <main className="account-login"><Flame size={34}/>
  <h1>{loadError?'Кампания недоступна':'Открываем кампанию…'}</h1>
  {loadError&&<><p role="alert">{loadError}</p><Link className="primary" href="/account">Мои кампании</Link><Link href="/">На главную</Link></>}
 </main>;
 return (
  <div
   data-ready={ready}
   data-world-id={world.id}
   data-room-online={room.online}
   className={['app-shell', !sidebar && 'left-closed', compactSidebar && 'compact-open', !activityOpen && 'activity-closed'].filter(Boolean).join(' ')}
  >
   <header className="topbar table-ui">
    <button
     className="icon-button compact-sidebar-toggle"
     aria-label={compactSidebar ? 'Свернуть панель кампании' : 'Показать панель кампании'}
     aria-expanded={compactSidebar}
     aria-controls="campaign-sidebar"
     onClick={() => setCompactSidebar(!compactSidebar)}
    >
     {compactSidebar ? <X size={20}/> : <Menu size={20}/>}
    </button>
    <Link className="table-brand" href="/" aria-label="Lucifer Virtual Table" title="Lucifer Virtual Table">
     <span className="table-brand-icon"><Flame size={21}/></span>
     <span>Lucifer <strong>VTT</strong></span>
    </Link>
    <button
     className="icon-button desktop-sidebar-toggle"
     aria-label={sidebar ? 'Свернуть панель кампании' : 'Показать панель кампании'}
     title={sidebar ? 'Свернуть панель кампании' : 'Показать панель кампании'}
     aria-expanded={sidebar}
     aria-controls="campaign-sidebar"
     onClick={() => setSidebar(!sidebar)}
    >
     {sidebar ? <PanelLeftClose size={19}/> : <PanelLeftOpen size={19}/>}
    </button>
    <button className="campaign-trigger" onClick={() => setModal('campaigns')} title={world.title}>
     <FolderOpen size={17}/>
     <span>{world.title}</span>
     <ChevronDown size={14}/>
    </button>
    <div className="topbar-actions">
     <button
      className="icon-button"
      aria-label={activityOpen ? 'Свернуть панель игры' : 'Показать панель игры'}
      title={activityOpen ? 'Свернуть панель игры' : 'Показать панель игры'}
      aria-expanded={activityOpen}
      aria-controls="table-activity"
      onClick={() => setActivityOpen(!activityOpen)}
     >
      {activityOpen ? <PanelRightClose size={19}/> : <PanelRightOpen size={19}/>}
     </button>
     <button className="icon-button" aria-label="Поиск по кампании" title="Поиск по кампании" onClick={() => setModal('search')}>
      <Search size={18}/>
     </button>
     {gm && !isDemo && (
      <button className="secondary invite-button" aria-label="Пригласить" onClick={generateInvite}>
       <UserPlus size={17}/><span>Пригласить</span>
      </button>
     )}
     <Link className="profile-button" aria-label="Личный кабинет" title="Личный кабинет" href="/account">
      {user ? user.name.slice(0, 1).toUpperCase() : 'GM'}
     </Link>
    </div>
   </header>

   <aside className="campaign-sidebar table-ui" id="campaign-sidebar" aria-label="Панель кампании">
    <section className="sidebar-section sidebar-scenes" aria-labelledby="scenes-heading">
     <div className="section-heading">
      <h2 id="scenes-heading">Сцены</h2>
      {gm && (
       <button
        className="icon-button"
        aria-label="Добавить сцену"
        title="Добавить сцену"
        onClick={() => void command({
         type: 'scene.add',
         scene: {id: crypto.randomUUID(), name: 'Новая сцена', subtitle: '', map: '', grid: 'square', gridSize: 60, distance: 1.5, unit: 'м', fog: false, tokens: [], drawings: []},
        })}
       >
        <Plus size={18}/>
       </button>
      )}
     </div>
     <ul className="scene-list">
      {state.scenes.map(s => (
       <li key={s.id}>
        <button
         className="scene-card"
         aria-current={s.id === state.activeScene ? 'true' : undefined}
         disabled={!gm}
         onClick={() => void command({type: 'scene.activate', id: s.id})}
        >
         <span className="scene-thumb" style={s.map ? {backgroundImage: 'url("' + s.map + '")'} : undefined}>
          {!s.map && <Grid2X2 size={19}/>}
         </span>
         <span className="scene-details">
          <strong>{s.name}</strong>
          <small>{s.id === state.activeScene ? 'Текущая сцена' : s.subtitle}</small>
         </span>
         {s.id === state.activeScene && <Check className="scene-check" size={15}/>}
        </button>
       </li>
      ))}
     </ul>
    </section>

    <nav className="sidebar-section sidebar-tools" aria-labelledby="tools-heading">
     <div className="section-heading"><h2 id="tools-heading">Инструменты</h2></div>
     <div className="sidebar-links">
      <button onClick={() => setModal('catalog')}><Library size={17}/>Каталог SRD</button>
      <button onClick={() => setModal('journal')}><BookOpen size={17}/>Журнал кампании</button>
      <button onClick={() => setModal('dice')}><Dices size={17}/>Библиотека костей</button>
      <button onClick={() => setModal('system')} aria-label="Правила системы">
       <Shield size={17}/><span>Правила системы<small>{state.system.name}</small></span>
      </button>
      <button onClick={() => setModal('help')}><Keyboard size={17}/>Горячие клавиши</button>
      <button onClick={() => setModal('settings')}><Settings2 size={17}/>Настройки стола</button>
     </div>
    </nav>

    <section className="sidebar-section sidebar-players" aria-labelledby="players-heading">
     <div className="section-heading"><h2 id="players-heading">За столом</h2></div>
     <ul className="member-list">
      {isDemo ? (
       <li>
        <span className="member-avatar gm">GM</span>
        <div><strong>Вы</strong><small>Ведущий</small></div>
       </li>
      ) : world.members.map(m => {
       const online = clock - (m.lastSeen ?? 0) < 60000;
       return (
        <li key={m.userId}>
         <span className={'member-avatar' + (m.role === 'gm' ? ' gm' : '')}>
          {m.name.slice(0, 2).toUpperCase()}
         </span>
         <div>
          <strong>{m.userId === uid ? 'Вы' : m.name}</strong>
          <small>{m.role === 'gm' ? 'Ведущий' : 'Игрок'}</small>
         </div>
         <span className={'member-status' + (online ? ' online' : '')} title={online ? 'В сети' : 'Не в сети'}>
          <span className="sr-only">{online ? 'В сети' : 'Не в сети'}</span>
         </span>
        </li>
       );
      })}
     </ul>
    </section>

    <section className="sidebar-section sidebar-audio" aria-labelledby="audio-heading" data-audio-playing={audio.playing}>
     <div className="section-heading">
      <h2 id="audio-heading">Звук стола</h2>
      <button className="icon-button" data-audio-toggle
       aria-label={audio.ready&&!audio.muted?'Выключить атмосферу у себя':'Включить атмосферу у себя'}
       aria-pressed={audio.ready&&!audio.muted} onClick={audio.toggle}>
       {audio.ready&&!audio.muted?<Volume2 size={18}/>:<VolumeX size={18}/>}
      </button>
     </div>
     {gm?<><select aria-label="Звук атмосферы" value={state.ambience} onChange={e=>void command({type:'ambience',value:e.target.value})}>
      {Object.entries(builtInSounds).map(([id,name])=><option value={id} key={id}>{name}</option>)}
      {!isBuiltInSound(state.ambience)&&!sounds.some(track=>track.url===state.ambience)&&<option value={state.ambience}>{soundName}</option>}
      {sounds.map(track=><option value={track.url} key={track.url}>{track.name}</option>)}
     </select>
     {!isDemo&&<label className="sound-upload secondary"><Upload size={14}/>{uploadingSound?'Загрузка…':'Добавить свой звук'}
      <input aria-label="Загрузить звук" type="file" accept={assetUploads.audio.accept} disabled={uploadingSound} onChange={e=>{
       const file=e.target.files?.[0];e.target.value='';if(file)void addSound(file);
      }}/></label>}
     </>:<p className="muted">{soundName}</p>}
     {state.ambience!=='none'&&!audio.ready&&!audio.muted&&<button className="secondary sound-unlock" onClick={audio.toggle}>Включить звук</button>}
    </section>
   </aside>

   <main className="table-main table-ui">
    <div className="table-heading">
     <div className="table-title">
      <h1>{scene.name}</h1>
      {scene.subtitle && <p>{scene.subtitle}</p>}
     </div>
     {gm && (
      <div className="table-heading-actions">
       <button className="secondary scene-editor-button" aria-label="Редактор карт" title="Редактор карт" onClick={() => setModal('map-editor')}>
        <PencilRuler size={16}/><span>Редактор карт</span>
       </button>
       <div className="control-group scene-controls" role="group" aria-label="Управление сценой">
        <button
         className="icon-button"
         aria-label="Предпросмотр игрока"
         title="Предпросмотр игрока"
         aria-pressed={playerPreview}
         onClick={() => setPlayerPreview(!playerPreview)}
        >
         <Eye size={17}/>
        </button>
        <button
         className="icon-button"
         aria-label={state.paused ? 'Продолжить игру' : 'Приостановить игру'}
         title={state.paused ? 'Продолжить игру' : 'Приостановить игру'}
         onClick={() => void command({type: 'pause'})}
        >
         {state.paused ? <Play size={17}/> : <Pause size={17}/>}
        </button>
        <button className="icon-button" aria-label="Настроить сцену" title="Настроить сцену" onClick={() => setModal('scene')}>
         <Settings2 size={17}/>
        </button>
       </div>
      </div>
     )}
    </div>

    <div className={'room-bar ' + (isDemo ? 'demo-room' : 'shared-room')}>
     {connected ? <Users size={17}/> : <WifiOff size={17}/>}
     <div className="room-details">
      <strong>{isDemo ? 'Локальное демо' : 'Общая комната'}</strong>
      <span className="connection">
       {isDemo ? 'Здесь у каждого браузера свой стол.' : !connected ? 'Переподключение…' : pending ? 'Сохранение…' : room.online ? 'Все изменения сохранены' : 'Подключаем синхронизацию…'}
      </span>
     </div>
     {isDemo ? (
      <button className="secondary" onClick={beginShared}>Создать общую кампанию</button>
     ) : (
      <button className="icon-button" aria-label="Скопировать ссылку комнаты" title="Ссылка для действующих участников" onClick={() => void copy(location.origin + worldPath(world.id))}>
       <Copy size={16}/>
      </button>
     )}
    </div>

    <div className="map-frame">
     <Board
      scene={sceneForBoard}
      gm={gm}
      userId={uid}
      paused={state.paused}
      selected={selected}
      onSelect={setSelected}
      onSheet={id => { setSelected(id); setModal('character'); }}
      command={command}
      ping={p => { void addEvent('ping', p); }}
      playerPreview={playerPreview}
      remotePing={remotePing}
      liveTokens={playerPreview ? {} : room.tokens}
      onDrag={room.send}
      revokedDrag={room.revoked}
      combat={state.combat}
      systemId={state.system.id}
      onError={notify}
      effects={state.combat.effects ?? []}
      aiming={tab==='combat'&&aiming}
      aim={tab==='combat'?aim:null}
      areaAim={tab==='combat'&&areaAim?.actorId===battleActorId?areaAim:null}
      onCancelAim={()=>setAiming(false)}
      onTarget={point => { setAim(point); setAiming(false); }}
     />
     <div className="board-footer">
      <span><Users size={14}/>Персонажи <strong>{sceneForBoard.tokens.length}</strong></span>
      <span>
       <Grid2X2 size={14}/>
       {scene.grid === 'none' ? 'Без сетки' : scene.grid === 'hex' ? 'Гексы' : 'Квадратная сетка'}
       {scene.grid !== 'none' && <span>· {scene.distance.toLocaleString('ru-RU')} {scene.unit} / кл.</span>}
      </span>
     </div>
    </div>

    <section className="dice-console" aria-label="Броски костей">
     {(gm || state.macros.length > 0) && (
      <div className="macro-bar">
       <h2>Макросы</h2>
       <div className="macro-buttons">
        {state.macros.map(m => (
         <button key={m.id} onClick={() => void roll(m.formula)} title={m.formula} disabled={rolling}>
          {m.name}<code>{m.formula}</code>
         </button>
        ))}
       </div>
       {gm && (
        <button className="icon-button" aria-label="Настроить макросы" title="Настроить макросы" onClick={() => setModal('macros')}>
         <Plus size={17}/>
        </button>
       )}
      </div>
     )}
     <div className="dice-tray">
      <div className="dice-picker">
       <button className="icon-button dice-library-button" aria-label="Все кости и формулы" title="Все кости и формулы" onClick={() => setModal('dice')}>
        <Dices size={19}/>
       </button>
       <div className="control-group quick-dice" role="group" aria-label="Быстрый выбор костей">
        {QUICK_DICE.map(n => (
         <button key={n} aria-label={'Выбрать d' + n} aria-pressed={formula === '1d' + n} onClick={() => setFormula('1d' + n)}>
          d{n}
         </button>
        ))}
        <button aria-label="Выбрать Fate" aria-pressed={formula === '4dF'} onClick={() => setFormula('4dF')}>Fate</button>
       </div>
      </div>
      <form className="roll-form" onSubmit={e => { e.preventDefault(); void roll(); }}>
       <div className="formula-input">
        <input aria-label="Формула броска" value={formula} onChange={e => setFormula(e.target.value)} maxLength={300} spellCheck={false}/>
        <button
         className="icon-button"
         type="button"
         aria-label="Сменить видимость броска"
         title={visibility === 'all' ? 'Бросок виден всем' : 'Только ведущему'}
         onClick={() => setVisibility(v => v === 'all' ? 'gm' : 'all')}
        >
         {visibility === 'all' ? <Globe2 size={16}/> : <LockKeyhole size={16}/>}
        </button>
       </div>
       <button className="primary roll-button" disabled={rolling || !ready}>
        <Dices size={17}/>{rolling ? 'Бросаем…' : 'Бросить'}
       </button>
      </form>
     </div>
    </section>
   </main>

   <aside className="activity-sidebar table-ui" id="table-activity" aria-label="Панель игры" hidden={!activityOpen}>
    <div
     className="activity-tabs"
     role="tablist"
     aria-label="Разделы игры"
     onKeyDown={e => {
      const index = ACTIVITY_TABS.findIndex(item => item.id === tab);
      const last = ACTIVITY_TABS.length - 1;
      let next: number;
      switch (e.key) {
       case 'ArrowRight': next = index === last ? 0 : index + 1; break;
       case 'ArrowLeft': next = index === 0 ? last : index - 1; break;
       case 'Home': next = 0; break;
       case 'End': next = last; break;
       default: return;
      }
      e.preventDefault();
      const id = ACTIVITY_TABS[next].id;
      setTab(id);
      e.currentTarget.querySelector<HTMLButtonElement>('#activity-tab-' + id)?.focus();
     }}
    >
     {ACTIVITY_TABS.map(item => (
      <button
       id={'activity-tab-' + item.id}
       role="tab"
       aria-selected={tab === item.id}
       aria-controls="activity-panel"
       tabIndex={tab === item.id ? 0 : -1}
       key={item.id}
       onClick={() => setTab(item.id)}
      >
       <item.icon size={16}/>{item.label}
      </button>
     ))}
    </div>
    <div className="activity-pane" role="tabpanel" id="activity-panel" aria-labelledby={'activity-tab-' + tab} tabIndex={0}>
     {tab === 'chat' && (
      <>
       <div className="event-list" ref={log}>
        {events.length === 0 && (
         <div className="empty-panel">
          <MessageSquare size={23}/>
          <div><h3>Пока нет событий</h3><p>Здесь появятся сообщения и броски.</p></div>
         </div>
        )}
        {events.map(event => (
         <div className="event" key={event.id}>
          <div className="event-meta">
           <span className="event-avatar">{event.kind === 'roll' ? <Dices size={15}/> : event.name.slice(0, 1)}</span>
           <strong>{event.name === user?.name ? 'Вы' : event.name}</strong>
           {event.visibility === 'gm' && <LockKeyhole size={12} aria-label="Только ведущему"/>}
           <time>{new Date(event.createdAt).toLocaleTimeString('ru-RU', {hour: '2-digit', minute: '2-digit'})}</time>
          </div>
          {event.data.roll ? (
           <div className="roll-card">
            <div className="roll-card-top">
             <code>{event.data.roll.formula}</code>
             <button className="icon-button" aria-label="Повторить бросок" title="Повторить бросок" onClick={() => void roll(event.data.roll!.formula)}>
              <Dices size={16}/>
             </button>
            </div>
            <div className="roll-card-result">
             <span className="roll-total">{event.data.roll.total}</span>
             <div>
              <strong>{event.data.roll.groups.some(g => g.successes) ? 'Успехи' : 'Результат броска'}</strong>
              <small>{event.data.roll.groups.map(g => g.notation).join(' + ') || 'Вычисление'}</small>
             </div>
            </div>
            <div className="rolled-faces">
             {event.data.roll.groups.flatMap((g, gi) => g.items.map((d, i) => (
              <span title={g.notation + (d.rerolled ? ' · переброс' : d.exploded ? ' · взрыв' : '')} key={gi + '-' + i} className={(d.dropped ? 'dropped' : '') + (d.exploded ? ' exploded' : '')}>{d.label}</span>
             ))).slice(0, 60)}
             {event.data.roll.groups.reduce((n, g) => n + g.items.length, 0) > 60 && <small>…</small>}
            </div>
            {Object.keys(event.data.roll.symbols).length > 0 && (
             <div className="roll-symbols">{Object.entries(event.data.roll.symbols).map(([k, v]) => <span key={k}>{k} <b>{v}</b></span>)}</div>
            )}
           </div>
          ) : <p className="chat-text">{event.data.text}</p>}
         </div>
        ))}
       </div>
       <form className="chat-form" onSubmit={async e => {
        e.preventDefault();
        if (!message.trim()) return;
        if (message.startsWith('/r ')) { void roll(message.slice(3)); setMessage(''); return; }
        const result = await addEvent('chat', {text: message});
        if (result) setMessage('');
       }}>
        <div className="chat-visibility">
         <button type="button" onClick={() => setVisibility(v => v === 'all' ? 'gm' : 'all')}>
          {visibility === 'all' ? <Globe2 size={14}/> : <LockKeyhole size={14}/>}
          {visibility === 'all' ? 'Видно всем' : 'Только ведущему'}<ChevronDown size={12}/>
         </button>
         <span><code>/r</code> для броска</span>
        </div>
        <div className="chat-input">
         <input aria-label="Сообщение в чат" value={message} onChange={e => setMessage(e.target.value)} placeholder="Сообщение…" maxLength={4000}/>
         <button className="icon-button" aria-label="Отправить сообщение" disabled={!message.trim()}><Send size={17}/></button>
        </div>
       </form>
      </>
     )}
     {tab === 'combat' && (
      <>
       <div className="activity-heading">
        <h2>Порядок ходов</h2>
        {state.combat.active && <span className="subtle-tag">Раунд {state.combat.round}</span>}
       </div>
       <div className="panel-content">
        {state.combat.active ? (
         <>
          {state.combat.order.map(id => {
           const t = scene.tokens.find(t => t.id === id);
           return t ? (
            <button className={'combatant' + (t.id === activeCombatToken(state) ? ' active' : '')} key={id} onClick={() => { setSelected(id); setModal('character'); }}>
             <b>{t.initiative}</b><Portrait token={t} size={36}/>
             <span><strong>{t.name}</strong><small>{t.hp} / {t.maxHp} HP{state.system.id==='d20'&&t.hp<=0?' · '+vitalityLabel(t):''}</small></span>
             {t.id === activeCombatToken(state) && <ChevronRight size={17}/>}
            </button>
           ) : null;
          })}
          <BattlePanel key={targetKey??world.id} world={world} userId={uid} actorId={battleActorId} aim={aim} aiming={aiming} onAim={setAiming} onTarget={setAim} onAreaChange={setAreaAim} command={command} notify={notify}/>
          {gm && (
           <>
            <button className="primary full" onClick={() => void command({type: 'combat.next'})}>Следующий ход<ChevronRight size={16}/></button>
            <button className="secondary full" onClick={() => void command({type: 'combat.stop'})}>Завершить бой</button>
           </>
          )}
         </>
        ) : (
         <>
          <div className="empty-panel"><Swords size={23}/><div><h3>Бой не начат</h3><p>Очередь определяется инициативой персонажей на сцене.</p></div></div>
          {gm && <button className="primary full" onClick={() => void command({type: 'combat.start'})}><Swords size={16}/>Начать бой</button>}
         </>
        )}
       </div>
      </>
     )}
     {tab === 'characters' && (
      <>
       <div className="activity-heading">
        <h2>Персонажи</h2>
        {gm && <button className="icon-button" aria-label="Добавить персонажа" title="Добавить персонажа" onClick={addToken}><Plus size={17}/></button>}
       </div>
       <div className="panel-content">
        {scene.tokens.map(t => (
         <button className="character-card" key={t.id} onClick={() => { setSelected(t.id); setModal('character'); }}>
          <Portrait token={t} size={40}/>
          <span>
           <strong>{t.name}{t.hidden && <EyeOff size={13}/>}</strong>
           <small><Heart size={12}/>{t.hp} / {t.maxHp}<i/><Shield size={12}/>{t.armor}</small>
           <span className="hp-bar"><i style={{width: Math.max(0, Math.min(100, t.hp / t.maxHp * 100)) + '%', background: t.color}}/></span>
          </span>
          <ChevronRight size={16}/>
         </button>
        ))}
        {scene.tokens.length === 0 && <div className="empty-panel"><Users size={23}/><p>На сцене пока нет персонажей.</p></div>}
       </div>
      </>
     )}
     {tab === 'journal' && (
      <>
       <div className="activity-heading">
        <h2>Журнал кампании</h2>
        <button className="icon-button" aria-label="Открыть редактор журнала" title="Открыть редактор журнала" onClick={() => setModal('journal')}><ArrowUpRight size={18}/></button>
       </div>
       <div className="panel-content">
        {state.journal.length === 0 && <div className="empty-panel"><BookOpen size={23}/><p>В журнале пока нет записей.</p></div>}
        {state.journal.map(n => (
         <button className="note-card" key={n.id} onClick={() => setModal('journal')}>
          <span>{n.public ? <BookOpen size={14}/> : <LockKeyhole size={14}/>} {n.public ? 'Общая запись' : 'Только ведущему'}</span>
          <h3>{n.title}</h3>
          <p>{n.body.slice(0, 180)}{n.body.length > 180 && '…'}</p>
         </button>
        ))}
       </div>
      </>
     )}
    </div>
   </aside>
 {toast&&<div className="toast table-ui" role="status"><span>{toast}</span><button className="icon-button" aria-label="Закрыть уведомление" onClick={()=>setToast('')}><X size={15}/></button></div>}
 {animation&&<DiceStage roll={animation.roll} custom={animation.custom} color={color} reduced={reduced} onClose={closeAnimation}/>}
 {modal==='map-editor'&&gm&&<MapEditor key={world.id+scene.id} scene={scene} draftKey={'lvt-map-draft-'+uid+'-'+world.id+'-'+scene.id} command={command} upload={upload} onClose={()=>setModal(null)} notify={notify}/>}
 {modal&&modal!=='map-editor'&&<Modal title={modal==='catalog'?'Каталог SRD':modal==='character'?(token?.name??'Персонаж'):({campaigns:'Кампании',scene:'Настройки сцены',dice:'Библиотека костей',system:'Игровая система',journal:'Журнал кампании',macros:'Макросы',settings:'Настройки стола',invite:'Приглашение в кампанию',search:'Поиск по кампании',help:'Горячие клавиши',delete:'Удаление кампании'}[modal]??'Lucifer Virtual Table')} onClose={()=>setModal(null)} wide={['dice','system','journal','catalog'].includes(modal)}>
 {modal==='catalog'&&<Catalog gm={gm} scene={scene} command={command} members={world.members} notify={notify}/>}
 {modal==='character'&&token&&<CharacterEditor upload={uploadMedia} token={token} world={world} command={command} onClose={()=>setModal(null)} userId={uid}/>}
 {modal==='scene'&&gm&&<SceneEditor scene={scene} upload={upload} save={async patch=>{if(await command({type:'scene.update',patch}))setModal(null);}}/>}
 {modal==='dice'&&<DiceLibrary system={state.system} onRoll={f=>void roll(f)} onFormula={f=>{setFormula(f);setModal(null);}}/>}
 {modal==='system'&&<SystemEditor system={state.system} gm={gm} onSave={async system=>{if(await command({type:'system',system})){setFormula(system.formula);setModal(null);}}}/>}
 {modal==='journal'&&<JournalEditor notes={state.journal} gm={gm} save={note=>command({type:'journal.save',note})} remove={id=>{void command({type:'journal.delete',id});setModal(null);}}/>}
 {modal==='macros'&&gm&&<MacroEditor macros={state.macros} save={macro=>command({type:'macro.save',macro})} remove={id=>void command({type:'macro.delete',id})}/>}
 {modal==='campaigns'&&(user ? (
  <>
   {worlds.length > 0 && (
    <div className="world-list">
     {worlds.map(w => (
      <button key={w.id} onClick={() => void switchCampaign(w.id)}>
       <FolderOpen size={19}/><span><strong>{w.title}</strong><small>{w.role === 'gm' ? 'Ведущий' : 'Игрок'}</small></span>
       {w.id === world.id ? <Check size={17}/> : <ChevronRight size={17}/>}
      </button>
     ))}
    </div>
   )}
   <form onSubmit={e => { e.preventDefault(); void createCampaign(); }}>
    <label>
     {isDemo ? 'Сохранить этот стол как кампанию' : 'Создать новую кампанию'}
     <input value={campaignName} onChange={e => setCampaignName(e.target.value)} placeholder={isDemo ? world.title : 'Название кампании'} maxLength={100}/>
    </label>
    <div className="modal-actions"><button className="primary"><Plus size={16}/>{isDemo ? 'Сохранить кампанию' : 'Создать кампанию'}</button></div>
   </form>
  </>
 ) : (
  <div className="signin-panel">
   <p>Войдите, чтобы сохранить кампанию или присоединиться к общему столу.</p>
   <a className="primary" href={loginPath('/table?setup=1')} onClick={saveDemoDraft}>
    <LogIn size={17}/>Войти в аккаунт
   </a>
  </div>
 ))}
 {modal==='invite'&&<><p>Ссылка действует 24 часа. По ней могут присоединиться до 8 игроков.</p><div className="copy-field"><input aria-label="Ссылка приглашения" readOnly value={invite}/><button className="primary" aria-label="Скопировать приглашение" onClick={()=>void copy(invite)}><Copy size={17}/></button></div><div className="hint">Игрокам нужен аккаунт и доступ к вашему серверу.</div></>}
 {modal==='settings'&&<><h4>Внешний вид и движение</h4><label className="check-label"><input type="checkbox" checked={reduced} onChange={e=>setReduced(e.target.checked)}/>Сократить анимацию костей</label><label>Цвет ваших костей<div className="dice-colors">{['#ad6142','#446b58','#545e96','#814d72','#b39558','#343944'].map(c=><button key={c} aria-label={`Цвет костей ${c}`} style={{background:c}} className={c===color?'selected':''} onClick={()=>setColor(c)}>{c===color&&<Check size={16}/>}</button>)}</div></label><label>Свой цвет<input type="color" value={color} onChange={e=>setColor(e.target.value)}/></label>{gm&&<><h4>Данные кампании</h4><div className="settings-buttons"><button className="secondary" onClick={exportWorld}><Download size={16}/>Экспорт JSON</button><button className="secondary" onClick={()=>file.current?.click()}><Upload size={16}/>Импорт JSON</button></div><input type="file" accept="application/json,.json" hidden ref={file} onChange={async e=>{const f=e.target.files?.[0];if(!f)return;try{if(f.size>500000)throw new Error('Файл слишком большой');const data=JSON.parse(await f.text());const imported=stateSchema.parse(data.state??data);if(await command({type:'import',state:imported})){setModal(null);notify('Кампания импортирована');}}catch(e){notify((e as Error).message);}if(file.current)file.current.value='';}}/><p className="muted">Импорт заменяет содержимое текущего стола. JSON содержит сцены, персонажей, макросы и записи. Загруженные изображения в него не включаются.</p>{!isDemo&&<details className="danger-zone"><summary>Удаление кампании</summary><p>Кампания, история бросков и загруженные карты будут удалены.</p><button className="danger-button" onClick={()=>setModal('delete')}>Перейти к удалению</button></details>}</>}<div className="hint">Параметры костей сохраняются только на этом устройстве. Кампания сохраняется на сервере.</div></>}
 {modal==='delete'&&<><p>Чтобы удалить кампанию <strong>{world.title}</strong>, введите её название.</p><input aria-label="Название кампании для удаления" value={query} onChange={e=>setQuery(e.target.value)}/><div className="modal-actions"><button className="danger-button" disabled={query!==world.title} onClick={async()=>{try{await request(`/api/worlds/${world.id}`,{method:'DELETE'});location.assign('/account');}catch(e){notify((e as Error).message);}}}>Удалить кампанию навсегда</button></div></>}
 {modal==='search'&&<><div className="search-field"><Search size={19}/><input autoFocus aria-label="Поиск" placeholder="Сцена, персонаж, заметка или макрос…" value={query} onChange={e=>setQuery(e.target.value)}/></div><div className="search-results">{scene.tokens.filter(t=>t.name.toLowerCase().includes(query.toLowerCase())).map(t=><button key={t.id} onClick={()=>{setSelected(t.id);setModal('character');}}><Users size={17}/><span>{t.name}<small>Персонаж</small></span><ArrowUpRight size={15}/></button>)}{state.journal.filter(n=>n.title.toLowerCase().includes(query.toLowerCase())).map(n=><button key={n.id} onClick={()=>setModal('journal')}><BookOpen size={17}/><span>{n.title}<small>Журнал</small></span><ArrowUpRight size={15}/></button>)}{state.macros.filter(m=>m.name.toLowerCase().includes(query.toLowerCase())).map(m=><button key={m.id} onClick={()=>{setFormula(m.formula);setModal(null);}}><Dices size={17}/><span>{m.name}<small>{m.formula}</small></span><ArrowUpRight size={15}/></button>)}</div></>}
 {modal==='help'&&<><p className="muted">Перетаскивайте свои токены. Двойной щелчок по персонажу открывает лист. Колесо мыши меняет масштаб; Shift + перетаскивание двигает карту.</p><div className="shortcut-list">{[['V','Выбрать токен'],['H','Двигать карту'],['R','Измерить расстояние'],['P','Пинг на карте'],['B','Линия'],['C','Круглая область'],['O','Открыть туман'],['F','Закрыть область'],['E','Удалить область или туман'],['0','Восстановить масштаб'],['Esc','Снять выбор']].map(([key,label])=><div key={key}><span>{label}</span><kbd>{key}</kbd></div>)}</div><p className="muted">В чате введите <code>/r 2d20kh1+4</code> для броска. Все формулы и примеры доступны в библиотеке костей.</p></>}
 </Modal>}
 </div>
 );
}
