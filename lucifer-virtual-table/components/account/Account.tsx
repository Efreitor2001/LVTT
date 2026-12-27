'use client';
import Brand from '../Brand';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {useEffect,useState} from 'react';
import {invitationPath, loginPath, worldPath} from '../../lib/table-routes';
import PasswordSettings from './PasswordSettings';
import {HeroLibrary} from './HeroLibrary';
import PersonalTokens from './PersonalTokens';
import {Flame,ArrowLeft,ArrowUpRight,Plus,Users,Shield,Dices,Library,Settings2,LogOut,LogIn,Check,FolderOpen,Copy,UserPlus,Search} from 'lucide-react';
type Profile={name:string;bio:string;color:string;reduced:boolean;createdAt?:number};
type WorldSummary={id:string;title:string;role:string;version:number};
async function api(path:string,body?:unknown){const r=await fetch('/api/'+path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});const d=await r.json() as {error?:string;profile:Profile;worlds:WorldSummary[];stats:{campaigns:number;hosted:number;rolls:number};id:string;token:string};if(!r.ok)throw new Error(d.error??'Не удалось загрузить данные');return d;}
type AccountView='worlds'|'tokens'|'profile'|'heroes';
export default function Account({user,initialView}:{user:{name:string;email:string}|null;initialView:AccountView}){
 const router=useRouter();
 const [profile,setProfile]=useState<Profile>({name:user?.name??'',bio:'',color:'#ad6142',reduced:false}),[worlds,setWorlds]=useState<WorldSummary[]>([]),[stats,setStats]=useState({campaigns:0,hosted:0,rolls:0}),[view,setView]=useState(initialView),[filter,setFilter]=useState('all'),[title,setTitle]=useState(''),[busy,setBusy]=useState(false),[loading,setLoading]=useState(!!user),[notice,setNotice]=useState(''),[invite,setInvite]=useState<{id:string;link:string}|null>(null),[inviteInput,setInviteInput]=useState('');
 const [query,setQuery]=useState('');
 const [inviting,setInviting]=useState(false);
 function showView(next:AccountView){
  setNotice('');
  setView(next);
  history.replaceState(null,'',next==='worlds'?'/account':'/account?view='+next);
 }
 useEffect(()=>{if(!user)return;Promise.all([api('profile'),api('worlds')]).then(([p,w])=>{setProfile({...p.profile,reduced:!!p.profile.reduced});setStats(p.stats);setWorlds(w.worlds);}).catch(e=>setNotice(e.message)).finally(()=>setLoading(false));},[user]);
 async function create(){if(!title.trim()||busy)return;setBusy(true);try{const d=await api('worlds',{title});location.href=worldPath(d.id);}catch(e){setNotice((e as Error).message);setBusy(false);}}
 async function save(){setBusy(true);try{await api('profile',profile);localStorage.setItem('lvt-preferences',JSON.stringify({color:profile.color,reduced:profile.reduced}));setNotice('Профиль и настройки сохранены');}catch(e){setNotice((e as Error).message);}setBusy(false);}
 async function invitation(id:string){
  if(invite?.id===id){setInvite(null);return;}
  setInviting(true);
  try{
   const d=await api('worlds/'+id+'/invite',{});
   setInvite({id,link:location.origin+invitationPath(d.token)});
  }catch(e){setNotice((e as Error).message);}
  finally{setInviting(false);}
 }
 const search=query.trim().toLocaleLowerCase('ru');
 const filteredWorlds=worlds.filter(w=>(filter==='all'||w.role===filter)&&w.title.toLocaleLowerCase('ru').includes(search));

 return <div className="account-page"><header className="account-header"><Brand/><Link className="back-table" href="/"><ArrowLeft size={15}/>На главную</Link>{user&&<a className="account-signout" aria-label="Выйти" href="/login" onClick={async e=>{e.preventDefault();await fetch('/api/auth/logout',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});router.replace('/login');router.refresh();}}><LogOut size={16}/>Выйти</a>}</header>{!user?<main className="account-login"><h1>Миры меняются.<br/>Ваши истории остаются.</h1><p>Создавайте кампании, собирайте друзей и возвращайтесь к приключениям с любого устройства.</p><a className="primary" href={loginPath(view==='tokens'?'/account?view=tokens':'/account')} target="_top"><LogIn size={17}/>Войти в аккаунт</a><Link href="/table?demo=1" className="muted">Или исследовать демонстрационный стол <ArrowUpRight size={13}/></Link></main>:<div className="account-layout"><aside className="account-nav"><div className="account-avatar" style={{background:profile.color+'30',borderColor:profile.color,color:profile.color}}>{profile.name.slice(0,2).toUpperCase()}</div><h2>{profile.name}</h2><span className="account-email">{user.email}</span><nav className="account-nav-links" aria-label="Разделы личного кабинета"><button aria-current={view==='worlds'?'page':undefined} className={view==='worlds'?'active':''} onClick={()=>showView('worlds')}><FolderOpen size={18}/>Мои кампании</button><button aria-current={view==='heroes'?'page':undefined} className={view==='heroes'?'active':''} onClick={()=>showView('heroes')}><Users size={18}/>Мои герои</button><button aria-current={view==='tokens'?'page':undefined} className={view==='tokens'?'active':''} onClick={()=>showView('tokens')}><Library size={18}/>Мои токены</button><button aria-current={view==='profile'?'page':undefined} className={view==='profile'?'active':''} onClick={()=>showView('profile')}><Settings2 size={18}/>Профиль и настройки</button></nav></aside><main className="account-main"><div className="account-intro"><h1>{view==='worlds'?'Следующая история ждёт.':view==='heroes'?'Герои D&D':view==='tokens'?'Мои токены':'Профиль и настройки'}</h1><p className="account-subtitle">{view==='worlds'?'Откройте кампанию или присоединитесь к игре по приглашению.':view==='heroes'?'Создайте героя и предложите его ведущему во вкладке «Герои».':view==='tokens'?'Сохранённые токены доступны за любым столом во вкладке «Герои».':'Здесь можно изменить имя, цвет костей и пароль.'}</p>{view==='worlds'&&!loading&&<div className="account-stats"><div><FolderOpen size={19}/><strong>{stats.campaigns??0}</strong><span>Кампаний</span></div><div><Shield size={19}/><strong>{stats.hosted??0}</strong><span>Вы — ведущий</span></div><div><Dices size={19}/><strong>{stats.rolls??0}</strong><span>Бросков костей</span></div></div>}</div>
{notice&&<div role="status" className="account-notice">{notice}<button aria-label="Закрыть уведомление" onClick={()=>setNotice('')}>×</button></div>}{view==='heroes'?<HeroLibrary/>:view==='tokens'?<PersonalTokens/>:loading?<div className="account-loading">Открываем ваши миры…</div>:view==='worlds'?<>
<div className="campaign-layout">
<section>
<div className="account-world-heading">
 <h2>Мои кампании</h2>
 <div role="group" aria-label="Роль в кампании">
  {[['all','Все миры'],['gm','Ведущий'],['player','Игрок']].map(([v,label])=>
   <button key={v} aria-pressed={filter===v} className={filter===v?'active':''} onClick={()=>setFilter(v)}>{label}</button>)}
 </div>
</div>
{worlds.length>0&&<label className="world-search"><Search size={18}/>
 <input type="search" aria-label="Поиск кампаний" placeholder="Найти кампанию" value={query} onChange={e=>setQuery(e.target.value)}/>
</label>}
<div className="account-worlds">
 {filteredWorlds.length===0&&<p className="muted" role="status">{search?'Кампаний с таким названием не найдено.':worlds.length?'У вас пока нет кампаний с этой ролью.':'Здесь появятся кампании, которые вы создадите или в которые вступите.'}</p>}
 {filteredWorlds.map(w=><article className="account-world" key={w.id}>
  <a href={worldPath(w.id)} className="account-world-art">
   <span aria-hidden="true" className="world-cover" style={{backgroundImage:w.id.charCodeAt(0)%2?"url('/maps/whispering-wood.svg')":"url('/maps/sunken-temple.svg')"}}/>
   <span className="world-role">{w.role==='gm'?<Shield size={15}/>:<Users size={15}/>} {w.role==='gm'?'Ведущий':'Игрок'}</span>
   <h3>{w.title}</h3>
  </a>
  <div className="world-links">
   <a href={worldPath(w.id)}>Открыть стол<ArrowUpRight size={16}/></a>
   {w.role==='gm'&&<button aria-label={'Пригласить в '+w.title} title="Пригласить игроков" aria-expanded={invite?.id===w.id} disabled={inviting} onClick={()=>void invitation(w.id)}><UserPlus size={18}/></button>}
  </div>
  {invite?.id===w.id&&<div className="account-invite">
   <h4>Приглашение для игроков</h4>
   <p>Ссылка действует 24 часа, до 8 игроков. Участникам нужен аккаунт Lucifer Virtual Table и доступ к вашему серверу.</p>
   <div className="copy-field">
    <input readOnly aria-label="Приглашение в кампанию" value={invite.link} onFocus={e=>e.currentTarget.select()}/>
    <button className="primary" aria-label="Скопировать приглашение" onClick={async()=>{
     try{await navigator.clipboard.writeText(invite.link);setNotice('Приглашение скопировано');}
     catch{setNotice('Скопируйте ссылку из поля');}
    }}><Copy size={16}/></button>
   </div>
  </div>}
 </article>)}
</div>
</section>
<aside className="campaign-actions">
<form className="new-world-card" onSubmit={e=>{e.preventDefault();void create();}}><Plus size={27}/><h3>Новая кампания</h3><input aria-label="Название новой кампании" value={title} onChange={e=>setTitle(e.target.value)} placeholder="Название кампании" maxLength={100} required/><button className="primary" disabled={busy}>Создать кампанию</button></form>
<form className="join-world-form" onSubmit={async e=>{e.preventDefault();try{const value=inviteInput.includes('?invite=')?new URL(inviteInput).searchParams.get('invite'):inviteInput;const d=await api('join',{token:value});location.href=worldPath(d.id);}catch(e){setNotice((e as Error).message);}}}><div><h3>Войти по приглашению</h3><p>Вставьте ссылку или код, полученный от ведущего.</p></div><input aria-label="Ссылка или код приглашения" value={inviteInput} onChange={e=>setInviteInput(e.target.value)} placeholder="Ссылка или код приглашения" required/><button className="secondary">Войти<ArrowUpRight size={14}/></button></form>
<div className="account-nav-note"><Shield size={22}/><p>Вы управляете своими мирами. Каждый участник видит только те кампании, в которые его пригласили.</p></div>
</aside>
</div>
</>:<div className="profile-columns"><form className="account-profile" onSubmit={e=>{e.preventDefault();void save();}}><h3>Профиль игрока</h3><label>Имя за столом<input required maxLength={60} value={profile.name} onChange={e=>setProfile({...profile,name:e.target.value})}/></label><label>О себе<textarea rows={4} maxLength={500} placeholder="Какие истории вам нравятся?" value={profile.bio} onChange={e=>setProfile({...profile,bio:e.target.value})}/><small>{profile.bio.length}/500</small></label><label>Аккаунт<input readOnly value={user.email}/><small>Эту почту вы используете для входа.</small></label><h3>Ваши кости</h3><label>Цвет костей<input type="color" value={profile.color} onChange={e=>setProfile({...profile,color:e.target.value})}/></label><label className="check-label"><input type="checkbox" checked={profile.reduced} onChange={e=>setProfile({...profile,reduced:e.target.checked})}/>Сократить 3D-анимацию</label><div className="hint">Настройки профиля сохраняются на сервере и применяются при входе с других устройств.</div><div className="modal-actions"><button className="primary" disabled={busy}><Check size={16}/>{busy?'Сохранение…':'Сохранить изменения'}</button></div></form><PasswordSettings/></div>}</main></div>}<footer className="account-footer"><Flame size={14}/> Lucifer VTT <Link href="/table?demo=1">Открыть демо</Link></footer></div>;
}
