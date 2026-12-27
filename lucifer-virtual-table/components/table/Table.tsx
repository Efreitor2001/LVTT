'use client';
import Link from 'next/link';
import Brand from '../Brand';
import {useRouter} from 'next/navigation';
import { useCallback,useEffect,useRef,useState ,useLayoutEffect} from 'react';
import {
 ArrowUpRight, BookOpen, Check, ChevronDown, ChevronLeft, ChevronRight, ClipboardCheck, Copy, Dices, Download,
 Eye, EyeOff, Flame, FolderOpen, Grid2X2, Heart, Keyboard, Library, LockKeyhole, LogIn,
 Menu, MessageSquare, PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen, Pause, PencilRuler, PictureInPicture2, Play, Plus,
 Search, Send, Settings2, Shield, Swords, Upload, UserPlus, Users, WifiOff, X,
} from 'lucide-react';
import type { World,GameEvent,RollResult,Command,Token,CustomDie } from '../../lib/game/types';
import { createSeed } from '../../lib/game/seed';
import { applyCommand,playerView } from '../../lib/game/commands';
import { rollDice } from '../../lib/game/dice';
import {macrosForToken} from '../../lib/game/macros';
import {armorClass} from '../../lib/game/equipment';
import {createToken} from '../../lib/game/tokens';
import {naturalRolls,rollSelections,type NaturalRoll} from '../../lib/game/roll-display';
import { stateSchema } from '../../lib/game/validation';
import RegionMap from './RegionMap';
import type {Daylight} from './TimeOfDayControl';
import {groupRegionExits,regionCharacters} from '../../lib/game/region';
import {FloorControls,FloorEditor} from './Floors';
import {floorMap,floorOf,groundFloor,hasFloor} from '../../lib/game/floors';
import Board,{Portrait} from './Board';
import FloatingChat from './FloatingChat';
import {CheckCard,CheckRequestForm} from './CheckRequests';
import {verdictLabels} from '../../lib/game/rulings';
import {answered} from '../../lib/game/checks';
import Rulings,{type RulingContext} from './Rulings';
import {Audience,Reveal,audienceData} from './Audience';
import Modal from './Modal';
import DiceStage from './DiceStage';
import {NaturalRollBadges,RollFaces} from './RollDetails';
import Catalog from './Catalog';
import MapEditor from './MapEditor';
import BattlePanel,{BattleLog,type Aim,type AreaAim} from './BattlePanel';
import PersonalTokenPicker from './PersonalTokenPicker';
import {activeCombatToken} from '../../lib/game/movement';
import {legendaryActors,legendaryPoints,resistanceUses} from '../../lib/game/battle';
import {useRoomSync} from '../../hooks/use-room-sync';
import {invitationPath, loginPath, worldPath} from '../../lib/table-routes';
import {vitalityLabel} from '../../lib/game/vitality';
import {assetUploads,builtInSounds,isBuiltInSound,type AssetKind,type CampaignSound} from '../../lib/game/assets';
import {uploadCampaignAsset} from '../../lib/client/assets';
import {responseJson,retryTransfer} from '../../lib/client/http';
import {useTableAudio} from '../../hooks/use-table-audio';
import {chatActorForSender,chatAvatarForEvent} from '../../lib/game/chat-avatar';
import {TableAudioControl} from './TableAudioControl';
import {useDiceAudio} from '../../hooks/use-dice-audio';
import {Coins, Hammer, MessagesSquare} from 'lucide-react';
import {Workshop} from './Workshop';
import {LairTurn} from './LairTurn';
import {InitiativeControls} from './InitiativeControls';
import {HeroLibrary} from '../account/HeroLibrary';
import {Treasury} from './Treasury';
import {Adventurer} from './Adventurer';
import {JournalEditor,SessionBar,SessionOverview,EncounterPanel,Handout,CheckpointPanel,CampaignArchive,noteLabel} from './Session';
import { CharacterEditor,SceneEditor,SystemEditor,DiceLibrary,MacroEditor } from './Editors';
type User={id:string;name:string}|null;
const ACTIVITY_TABS = [
 {id: 'chat', icon: MessageSquare, label: 'События'},
 {id: 'combat', icon: Swords, label: 'Бой'},
 {id: 'characters', icon: Users, label: 'Герои'},
 {id: 'journal', icon: BookOpen, label: 'Журнал'},
] as const;
type ChatHistory={world:string;rows:GameEvent[];before?:string;expanded?:boolean};
function mergeHistory(current:ChatHistory,id:string,page:GameEvent[],mode:'refresh'|'older'|'sent'):ChatHistory{
 const same=current.world===id;
 const expanded=mode==='older'||same&&current.expanded;
 const old=same?current.rows:[];
 const batch=page.filter(e=>e.kind!=='ping');
 const rows=[...new Map([...old,...batch].map(e=>[e.id,e])).values()]
  .sort((a,b)=>a.createdAt-b.createdAt||a.id.localeCompare(b.id));
 const kept=expanded?rows:rows.slice(-100);
 let before=same?current.before:undefined;
 if(mode==='older')before=page.length===100?page[0].id:undefined;
 else if(!expanded&&(rows.length>100||before||page.length===100))before=kept[0]?.id??page[0]?.id;
 return {world:id,rows:kept,before,expanded};
}
const QUICK_DICE = [4, 6, 8, 10, 12, 20, 100];
type DiceAnimation={roll:RollResult;custom:CustomDie[];criticalSounds?:NaturalRoll[]};
const demo=():World=>({id:'demo',title:'Пепел прилива',version:1,state:createSeed(),role:'gm',members:[]});
async function request(url:string,options?:RequestInit){const response=await fetch(url,{...options,headers:{'Content-Type':'application/json',...options?.headers}});const data=await response.json() as World & {events:GameEvent[];worlds:{id:string;title:string;role:string}[];event:GameEvent;token:string;url:string;error?:string};if(!response.ok)throw new Error(data.error??'Не удалось связаться со столом');return data;}
const post=(url:string,data:unknown)=>request(url,{method:'POST',body:JSON.stringify(data)});
export default function Table({user,initialWorldId,demoOnly,setup}:{user:User;initialWorldId:string|null;demoOnly:boolean;setup:boolean}){
 const router=useRouter();
 const [floorSelection,setFloorSelection]=useState<{key:string;id:string}|null>(null),[followFloor,setFollowFloor]=useState(false);
 const [clock,setClock]=useState(0);useEffect(()=>{const first=requestAnimationFrame(()=>setClock(Date.now())),timer=setInterval(()=>setClock(Date.now()),15000);return()=>{cancelAnimationFrame(first);clearInterval(timer);};},[]);
 const [targets,setTargets]=useState<Record<string,NonNullable<Aim>>>({}),[aimingFor,setAimingFor]=useState<string|null>(null);
 const [areaAim,setAreaAim]=useState<AreaAim|null>(null);
 const [ready,setReady]=useState(false),[loadError,setLoadError]=useState('');
 const [tab, setTab] = useState<(typeof ACTIVITY_TABS)[number]['id']>('chat');
 const [sidebar, setSidebar] = useState(true), [compactSidebar, setCompactSidebar] = useState(false);
 const [activityOpen, setActivityOpen] = useState(true);
 const [chatFloating,setChatFloating]=useState(false),chatScroll=useRef(0),detachChatButton=useRef<HTMLButtonElement>(null),pendingCheckFocus=useRef<string|null>(null);
 const [macroTarget,setMacroTarget]=useState<{worldId:string;sceneId:string;tokenId:string}|null>(null);
 const [world,setWorld]=useState<World>(demo),[worlds,setWorlds]=useState<{id:string;title:string;role:string}[]>([]),[modal,setModal]=useState<string|null>(null),[selected,setSelected]=useState<string|null>(null),[formula,setFormula]=useState('1d20+4'),[toast,setToast]=useState(''),[connected,setConnected]=useState(true),[pending,setPending]=useState(false),[rolling,setRolling]=useState(false),[animation,setAnimation]=useState<DiceAnimation|null>(null),[reduced,setReduced]=useState(false),[color,setColor]=useState('#ad6142'),[playerPreview,setPlayerPreview]=useState(false),[campaignName,setCampaignName]=useState(''),[invite,setInvite]=useState(''),[query,setQuery]=useState('');
 const [remotePing,setRemotePing]=useState<{x:number;y:number;id:string;sceneId?:string;floorId?:string}|null>(null);const incoming=useRef<{world:string;ids:Set<string>}>({world:'',ids:new Set()});
 const worldRef=useRef(world),busy=useRef(false),toastTimer=useRef<ReturnType<typeof setTimeout>|null>(null),log=useRef<HTMLDivElement>(null),file=useRef<HTMLInputElement>(null);useLayoutEffect(()=>{worldRef.current=world;},[world]);
 const notify=useCallback((text:string)=>{setToast(text);if(toastTimer.current)clearTimeout(toastTimer.current);toastTimer.current=setTimeout(()=>setToast(''),5000);},[]);
 const diceAudio=useDiceAudio(),stopDiceAudio=diceAudio.stop;
 // Only the client rolling with advantage/disadvantage sees the dice dialog.
 // Hold the local effect until the dice dialog clears, without changing the shared combat log.
 const [delayedStrike,setDelayedStrike]=useState<{id:string;start?:number}|null>(null);
 const closeAnimation=useCallback(()=>{
  stopDiceAudio();
  setAnimation(null);
  const start=Date.now();
  setDelayedStrike(prev=>prev&&prev.start===undefined?{...prev,start}:prev);
 },[stopDiceAudio]);
 const showBattleRoll=useCallback((roll:RollResult)=>setAnimation({roll,custom:[]}),[]);
 const gm=world.role==='gm',isDemo=world.id==='demo',state=world.state,scene=state.scenes.find(s=>s.id===state.activeScene)!,token=scene.tokens.find(t=>t.id===selected),uid=user?.id??'demo';
 const sceneList=useRef<HTMLUListElement>(null);
 useLayoutEffect(()=>{
  const list=sceneList.current;
  const current=list?.querySelector<HTMLElement>('[aria-current="true"]');
  if(!list||!current||!list.clientWidth)return;
  const rect=current.getBoundingClientRect(), bounds=list.getBoundingClientRect();
  if(rect.left<bounds.left)list.scrollLeft+=rect.left-bounds.left;
  else if(rect.right>bounds.right)list.scrollLeft+=rect.right-bounds.right;
 },[state.activeScene,sidebar,compactSidebar,activityOpen]);
 function scrollScenes(direction:number){
  const list=sceneList.current;
  if(list)list.scrollBy({left:direction*list.clientWidth*.85});
 }
 const [visibility,setVisibility]=useState('all'),[address,setAddress]=useState('all');
 const [drafts,setDrafts]=useState<Record<string,string>>({});
 const draftKey=world.id+'/'+address,message=drafts[draftKey]??'';
 const chatInput=useRef<HTMLInputElement>(null);
 const setMessage=(text:string)=>setDrafts(old=>({...old,[draftKey]:text}));
 const [historyPage,setHistoryPage]=useState<ChatHistory>({world:'demo',rows:[]});
 const events=historyPage.rows;
 const [historyBusy,setHistoryBusy]=useState(false);
 const readKey='lvt-read:'+uid+':'+world.id;
 const [read,setRead]=useState<{key:string;time:number}>();
 const privateMessages=events.filter(e=>e.visibility==='gm'&&e.userId!==uid&&e.kind==='chat'&&!e.data.archived);
 const unread=privateMessages.filter(e=>e.createdAt>(read?.key===readKey?read.time:0)).length;
 const newestPrivate=privateMessages.at(-1)?.createdAt??0;
 const viewingChat=chatFloating||activityOpen&&tab==='chat';
 useEffect(()=>{
  const mark=()=>{
   let saved=0;
   try{saved=Number(localStorage.getItem(readKey))||0;}catch{}
   if(viewingChat&&!document.hidden&&log.current?.getClientRects().length&&chatScroll.current<60){
    saved=Math.max(newestPrivate,saved);
    if(saved)try{localStorage.setItem(readKey,String(saved));}catch{}
   }
   setRead(prev=>prev?.key===readKey&&prev.time===saved?prev:{key:readKey,time:saved});
  };
  const frame=requestAnimationFrame(mark);
  document.addEventListener('visibilitychange',mark);
  return ()=>{cancelAnimationFrame(frame);document.removeEventListener('visibilitychange',mark);};
 },[readKey,viewingChat,newestPrivate,chatFloating]);
 const [surprise,setSurprise]=useState<string[]>([]),[voluntary,setVoluntary]=useState(false);
 const reaction=state.interrupt;
 const resistance=gm?state.resistancePrompt:undefined;
 const resistanceTarget=resistance?scene.tokens.find(t=>t.id===resistance.hits[0]?.targetId):undefined;
 const [checkActor,setCheckActor]=useState<string>();
 const rulings=state.rulings??[],proposals=rulings.filter(r=>!r.decision&&!r.closed);
 const rulingLabel=gm?'Решение мастера':'Предложить действие';
 const [rulingContext,setRulingContext]=useState<RulingContext>();
 function openRuling(context?:RulingContext){setRulingContext(context);setToast('');setModal('rulings');}
 function showRulings(){openRuling();}
 const [noteId,setNoteId]=useState<string>();
 function openNote(id?:string){setNoteId(id);setToast('');setModal('journal');}
 const presentation=state.journal.find(note=>note.presentation);
 const checks=state.checks??[];
 const waitingCheck=!gm?checks.findLast(check=>!check.closed&&check.participants.some(target=>target.ownerId===uid&&!answered(target))):undefined;
 const floorKey=JSON.stringify([world.id,scene.id]);
 const enteringToken=state.region?.inside?.sceneId===scene.id?scene.tokens.find(t=>t.ownerId===uid):undefined;
 const chosenFloor=floorSelection?.key===floorKey?floorSelection.id:floorOf(enteringToken??{});
 const floorId=followFloor&&token?floorOf(token):hasFloor(scene,chosenFloor)?chosenFloor:groundFloor;
 const chooseFloor=(id:string)=>{setFollowFloor(false);setFloorSelection({key:floorKey,id});};
 const boardMap=floorMap(scene,floorId);
 async function floorCommand(c:Command) {
  return command({...c,sceneId:c.sceneId??scene.id,floorId:c.floorId??floorId});
 }
 const macroToken=token&&(gm||token.ownerId===uid)?token:undefined;
 const macros=macroToken?macrosForToken(state,macroToken):[];
 const macroEditorToken=modal==='macros'&&macroTarget?.worldId===world.id&&macroTarget.sceneId===scene.id
  ? scene.tokens.find(t=>t.id===macroTarget.tokenId&&(gm||t.ownerId===uid))
  : undefined;
 const [caster,setCaster]=useState<string>();
 const [explorationOpen,setExplorationOpen]=useState(false);
 const casters=state.system.id==='d20'&&!state.combat.active?scene.tokens.filter(t=>(t.abilities?.length||t.spellbook?.length||t.invocations?.length)&&!t.reserve&&(gm||t.ownerId===uid)):[];
 const battleActorId=state.combat.active?(token?.id??activeCombatToken(state)):casters.find(t=>t.id===(caster??selected))?.id??casters[0]?.id??null;
 const targetKey=battleActorId?JSON.stringify([world.id,scene.id,battleActorId]):null;
 const savedTarget=targetKey?targets[targetKey]:null,targetToken=savedTarget?.id?scene.tokens.find(t=>t.id===savedTarget.id):null;
 const aim:Aim=savedTarget?.id?(targetToken?{id:targetToken.id,x:targetToken.x,y:targetToken.y,floorId:floorOf(targetToken)}:null):(savedTarget??null);
 const aiming=!!targetKey&&targetKey===aimingFor;
 const setAiming=(value:boolean)=>setAimingFor(previous=>value?targetKey:previous===targetKey?null:previous);
 function setAim(aim:Aim){
  if(!targetKey)return;
  setTargets(previous=>{const next={...previous};if(aim)next[targetKey]=aim;else delete next[targetKey];return next;});
 }
 // eslint-disable-next-line react-hooks/set-state-in-effect -- Synchronizes UI with a browser/WebGL or room subscription lifecycle.
 useEffect(()=>{setReady(true);try{const preferences=JSON.parse(localStorage.getItem('lvt-preferences')??'{}');setReduced(preferences.reduced??matchMedia('(prefers-reduced-motion: reduce)').matches);setColor(preferences.color??'#ad6142');}catch{}if(setup&&user){try{const draft=JSON.parse(sessionStorage.getItem('lvt-campaign-draft')??'null');if(draft){const state=stateSchema.parse(draft.state);setWorld({...demo(),state,title:String(draft.title).slice(0,100)});setCampaignName(String(draft.title).slice(0,100));}}catch{}setModal('campaigns');}},[setup,user]);
 useEffect(()=>{if(ready){try{localStorage.setItem('lvt-preferences',JSON.stringify({reduced,color}));}catch{}}},[ready,reduced,color]);
 useEffect(()=>{if(!user)return;fetch('/api/profile').then(r=>r.json()).then((d:unknown)=>{const p=(d as {profile?:{color:string;reduced:boolean}}).profile;if(p){setColor(p.color);setReduced(!!p.reduced);}}).catch(()=>{});},[user]);
 const fetchWorld=useCallback(async(id:string,force=false)=>{const next=await request(`/api/worlds/${id}`);if(!force&&worldRef.current.id!==id)return next;if(!busy.current&&(force||next.version>=worldRef.current.version)){if(incoming.current.world===id){const fresh=next.events.filter(e=>!incoming.current.ids.has(e.id)&&e.userId!==uid&&Date.now()-e.createdAt<8000);const roll=fresh.findLast(e=>e.kind==='roll'&&e.visibility==='all'&&!e.data.revealed);if(roll?.data.roll)setAnimation(current=>current??{roll:roll.data.roll!,custom:structuredClone(next.state.system.dice)});const ping=fresh.findLast(e=>e.kind==='ping');if(ping)setRemotePing({id:ping.id,x:ping.data.x??0,y:ping.data.y??0,sceneId:ping.data.sceneId,floorId:ping.data.floorId});}incoming.current={world:id,ids:new Set(next.events.map(e=>e.id))};worldRef.current=next;setWorld(next);setHistoryPage(old=>mergeHistory(old,id,next.events,'refresh'));}setConnected(true);return next;},[uid]);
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
 const positionChat=useCallback((list:HTMLDivElement)=>{
  if(pendingCheckFocus.current){
   const card=list.querySelector('#check-'+CSS.escape(pendingCheckFocus.current));
   if(card){
    pendingCheckFocus.current=null;
    list.scrollTop+=card.getBoundingClientRect().top-list.getBoundingClientRect().top-8;
    chatScroll.current=list.scrollHeight-list.clientHeight-list.scrollTop;
    card.querySelector('button')?.focus({preventScroll:true});
    return;
   }
  }
  list.scrollTop=list.scrollHeight-list.clientHeight-chatScroll.current;
 },[]);
 // Measure after FloatingChat has applied its saved size, before the browser paints.
 useLayoutEffect(()=>{
  const list=log.current;
  if(list&&(chatFloating||activityOpen&&tab==='chat'))positionChat(list);
 },[events,state.checks,state.rulings,tab,chatFloating,activityOpen,positionChat]);
 const audio=useTableAudio(state.ambience,state.ambienceStartedAt,notify);
 const previousAudio=useRef<{worldId:string;sound:string}|null>(null);
 useEffect(()=>{
  if(!gm||state.ambience==='none')return;
  previousAudio.current={worldId:world.id,sound:state.ambience};
  try{localStorage.setItem('lvt-ambience-last-sound-'+world.id,state.ambience);}catch{}
 },[gm,world.id,state.ambience]);
 const [tracks,setTracks]=useState<{worldId:string;sounds:CampaignSound[]}|null>(null),[soundProgress,setSoundProgress]=useState<number|null>(null);
 const uploadingSound=soundProgress!==null;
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
 async function command(c:Command):Promise<boolean>{
  if(c.type==='move'&&gm&&voluntary)c={...c,voluntary:true};
  if(c.type==='combat.start')c={...c,surprised:surprise};
  if(['combat.act','combat.tactic','combat.feature','combat.death-save','combat.next','combat.end-turn','combat.lair','combat.prepare-spell','combat.release-spell','token.fall','token.damage'].includes(c.type))c={...c,audience:visibility};
  if(busy.current){notify('Дождитесь сохранения текущего действия');return false;}
  busy.current=true;setPending(true);
  const w=worldRef.current,isMove=c.type==='move'&&typeof c.gestureId==='string';
  let refresh=false;
  try{
   let next:Pick<World,'state'|'version'>;
   if(w.id==='demo'){
    let resolved=c;
    if(c.type==='hero.prepare')resolved={...c,catalog:await (await fetch('/api/catalog?kind=creation')).json()};
    if(c.type==='catalog.monster'||c.type==='catalog.character'){
     const response=await post('/api/catalog',{kind:c.type==='catalog.monster'?'monster-token':'character-token',command:c,scene:{unit:boardMap.unit,gridSize:boardMap.gridSize,distance:boardMap.distance}}) as unknown as {token:Token};
     resolved={...c,type:'token.add',token:response.token};
    }
    next={state:applyCommand(w.state,resolved,{userId:uid,name:user?.name??'Ведущий',role:w.role}),version:w.version+1};
   }else if(isMove){
    const body=JSON.stringify({version:w.version,command:c});
    next=await retryTransfer(async()=>responseJson<Pick<World,'state'|'version'>>(await fetch('/api/worlds/'+w.id+'/command',{
     method:'POST',headers:{'Content-Type':'application/json'},body,signal:AbortSignal.timeout(6000),
    })));
   }else next=await post('/api/worlds/'+w.id+'/command',{version:w.version,command:c});
   if(worldRef.current.id!==w.id)return false;
   if(c.type==='combat.start'||c.type==='combat.stop'){setSurprise([]);setVoluntary(false);}
   if(next.version>=worldRef.current.version){
    const updated={...worldRef.current,...next};worldRef.current=updated;setWorld(updated);
     if(c.type==='combat.act'||c.type==='combat.release-spell'||c.type==='combat.death-save'){
     const effect=next.state.combat.effects?.at(-1);
     if(effect&&effect.actorId===c.actorId&&effect.id!==w.state.combat.effects?.at(-1)?.id){
      const rolls=effect.results.flatMap(result=>result.rolls),criticalSounds=rolls.flatMap(naturalRolls);
      const paired=rolls.find(roll=>rollSelections(roll).some(Boolean));
      if(paired){
       setDelayedStrike({id:effect.id});
       setAnimation(current=>current??{roll:paired,custom:[],criticalSounds});
      }
      else diceAudio.critical(criticalSounds);
     }
    }
   }
   return true;
  }catch(error){
   refresh=w.id!=='demo';
   notify(error instanceof Error?error.message:'Не удалось сохранить');
   return false;
  }finally{
   busy.current=false;setPending(false);
   if(refresh)void fetchWorld(w.id).catch(()=>{});
  }
 }
 async function editTokenMacro(c:Command){
  if(!macroTarget||worldRef.current.id!==macroTarget.worldId)return false;
  return command({...c,sceneId:macroTarget.sceneId,tokenId:macroTarget.tokenId});
 }
 async function addEvent(kind:'roll'|'chat'|'ping'|'reveal',data:Record<string,unknown>,target='all'){
  try{
   const id=crypto.randomUUID(),access=audienceData(target);
   const actor=kind==='chat'||kind==='roll'?chatActorForSender(state,uid,gm,token?.id,scene.id):undefined;
   const identity=actor?{actorTokenId:actor.token.id,sceneId:actor.sceneId}:{};
   let event:GameEvent;
   if(isDemo){
    const source=events.find(e=>e.id===data.sourceId);
    const payload=kind==='reveal'?{roll:source?.data.roll,revealed:true}:kind==='roll'?{label:typeof data.label==='string'?data.label:undefined,roll:rollDice(String(data.formula),state.system.dice,state.system.cancellations)}:kind==='chat'?{text:String(data.text)}:data;
    event={id,userId:uid,name:user?.name??'Ведущий',kind:kind==='reveal'?'roll':kind,visibility:access.visibility,data:{...payload,...identity},createdAt:Date.now()};
   }else{
    const result=await post('/api/worlds/'+world.id+'/events',{id,kind,...data,...identity,...access});
    event=result.event;if(!event||worldRef.current.id!==world.id)return;
   }
   incoming.current.ids.add(id);
   if(kind!=='ping')setHistoryPage(old=>mergeHistory(old,world.id,[event],'sent'));
   return event;
  }catch(e){notify(e instanceof Error?e.message:'Событие не отправлено');}
 }
 async function roll(f=formula,label?:string,target=visibility){
  if(rolling)return;
  setRolling(true);
  const event=await addEvent('roll',{formula:f,label},target);
  if(event?.data.roll)setAnimation({roll:event.data.roll,custom:structuredClone(state.system.dice)});
  if(event?.data.blind)notify('Бросок принят. Итог видит мастер.');
  if(event)setModal(m=>m==='dice'||label?null:m);
  setRolling(false);
  return !!event;
 }
 async function moreHistory(){
  const first=historyPage.before;
  if(!first||historyBusy)return;
  setHistoryBusy(true);
  try{
   const result=await request('/api/worlds/'+world.id+'/events?before='+first);
   setHistoryPage(old=>old.world===world.id?mergeHistory(old,world.id,result.events,'older'):old);
  }catch(error){notify((error as Error).message);}
  finally{setHistoryBusy(false);}
 }
 function saveDemoDraft(){sessionStorage.setItem('lvt-campaign-draft',JSON.stringify({title:worldRef.current.title,state:worldRef.current.state}));}
 function beginShared(){if(user){setModal('campaigns');return;}saveDemoDraft();location.href=loginPath('/table?setup=1');}
 async function createCampaign(){if(!user)return;try{const data=await post('/api/worlds',{title:campaignName||world.title,state:isDemo?state:createSeed()});await fetchWorld(data.id,true);setWorlds((await request('/api/worlds')).worlds);history.replaceState(null,'',worldPath(data.id));sessionStorage.removeItem('lvt-campaign-draft');setModal(null);notify('Кампания сохранена. Можно приглашать игроков.');}catch(e){notify((e as Error).message);}}
 async function openArchive(id:string){
  await switchCampaign(id);
  setWorlds((await request('/api/worlds')).worlds);
 }
 async function switchCampaign(id:string){try{await fetchWorld(id,true);history.replaceState(null,'',worldPath(id));setModal(null);setSelected(null);}catch(e){notify((e as Error).message);}}
 async function uploadMedia(file:File,kind:AssetKind,progress?:(percent:number)=>void):Promise<CampaignSound|null>{
  const id=worldRef.current.id;
  if(id==='demo'){notify('Сначала сохраните кампанию, чтобы загрузить свои файлы');return null;}
  try{
   const asset=await uploadCampaignAsset(id,file,kind,progress);
   return worldRef.current.id===id?asset:null;
  }catch(error){notify(error instanceof Error?error.message:'Не удалось загрузить файл');return null;}
 }
 async function upload(file:File){return (await uploadMedia(file,'map'))?.url??null;}
 async function addSound(file:File){
  setSoundProgress(0);
  try{
   const result=await uploadMedia(file,'audio',setSoundProgress);if(!result)return;
   const id=worldRef.current.id;
   setTracks(previous=>({worldId:id,sounds:[...(previous?.worldId===id?previous.sounds:[]),result]}));
   notify('Звук добавлен в список атмосферы');
  }finally{setSoundProgress(null);}
 }
 async function generateInvite(){if(isDemo){setModal('campaigns');notify('Сохраните кампанию перед приглашением игроков');return;}try{const data=await post(`/api/worlds/${world.id}/invite`,{});setInvite(location.origin+invitationPath(data.token));setModal('invite');}catch(e){notify((e as Error).message);}}
 async function copy(value:string){try{await navigator.clipboard.writeText(value);notify('Скопировано');}catch{notify('Выделите и скопируйте ссылку вручную');}}
 function exportWorld(){const blob=new Blob([JSON.stringify({format:'lucifer-vtt',version:1,title:world.title,state},null,2)],{type:'application/json'});const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='lucifer-campaign.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);notify('Кампания экспортирована. Загруженные файлы хранятся отдельно.');}
 function addToken(){const t=createToken();void floorCommand({type:'token.add',token:t}).then(ok=>{if(ok){setSelected(t.id);setModal('character');}});}
 function dockChat(){
  setActivityOpen(true);setTab('chat');setChatFloating(false);
  requestAnimationFrame(()=>{
   const fullscreenChat=document.querySelector<HTMLButtonElement>('.board-expanded [data-open-fullscreen-chat]');
   (fullscreenChat??detachChatButton.current)?.focus({preventScroll:true});
  });
 }
 function showWaitingCheck(){
  if(waitingCheck)pendingCheckFocus.current=waitingCheck.id;
  if(chatFloating&&log.current)positionChat(log.current);
  else setChatFloating(true);
 }
 function renderChat(){
  const timeline=[
   ...events.map(event=>({createdAt:event.createdAt,event})),
   ...rulings.map(record=>({createdAt:record.createdAt,record})),
   ...checks.map(check=>({createdAt:check.createdAt,check})),
  ].sort((a,b)=>a.createdAt-b.createdAt);
  return (
   <>
    <div className="check-toolbar">
     {gm?<button className="secondary" type="button" onClick={()=>{setCheckActor(undefined);setToast('');setModal('check-request');}}>Запросить бросок</button>
      :waitingCheck&&<button className="secondary" type="button" onClick={()=>{pendingCheckFocus.current=waitingCheck!.id;if(log.current)positionChat(log.current);}}>
       <ClipboardCheck size={16}/>Вас ждёт проверка
      </button>}
     <button className="secondary" type="button" onClick={showRulings}>{rulingLabel}{proposals.length?' · '+proposals.length:''}</button>
    </div>
    <div className="event-list" ref={log} onScroll={event=>{
     const list=event.currentTarget;
     chatScroll.current=Math.max(0,list.scrollHeight-list.clientHeight-list.scrollTop);
     if(chatScroll.current<60&&unread&&newestPrivate&&!document.hidden){
      setRead({key:readKey,time:newestPrivate});
      try{localStorage.setItem(readKey,String(newestPrivate));}catch{}
     }
    }}>
     {!isDemo&&historyPage.before&&<button className="secondary full" type="button" disabled={historyBusy} onClick={()=>void moreHistory()}>Более ранние сообщения</button>}
     {timeline.length === 0 && (
      <div className="empty-panel">
       <MessagesSquare size={36} strokeWidth={1.5} aria-hidden="true"/>
       <div><h3>Пока нет событий</h3><p>Здесь появятся сообщения и броски.</p></div>
      </div>
     )}
     {timeline.map(item=>{
      if('record' in item){
       const r=item.record;
       return <article className="check-card" key={'rule-'+r.id}>
        <strong>{r.actorName} · {r.decision?verdictLabels[r.decision.verdict.outcome]:r.closed?'Рассмотрено':'Предложение'}</strong>
        <p>{r.title}</p>
        {r.decision?.verdict.note&&<p>{r.decision.verdict.note}</p>}
        {gm&&!r.decision&&<button className="secondary" onClick={showRulings}>Рассмотреть</button>}
       </article>;
      }
      if('check' in item)return <CheckCard key={'check-'+item.check.id} check={item.check} member={{role:world.role,userId:uid}}
       world={world} pending={pending} command={command} highlighted={item.check.id===waitingCheck?.id}/>;
      const {event}=item;
      const personal=event.visibility==='gm',peer=gm?(event.data.recipientId??(event.userId!==uid?event.userId:'gm')):'gm';
      const recipient=event.data.recipientName,avatar=chatAvatarForEvent(state,event);
      return <div className={'event'+(personal?' event-private':'')} key={event.id}>
       <div className="event-meta">
        <span className="event-avatar">{avatar?<Portrait token={avatar} size={25}/>:event.kind === 'roll' ? <Dices size={15}/> : event.name.slice(0, 1)}</span>
        <strong>{event.data.archived ? event.name+' · архив' : event.name === user?.name ? 'Вы' : event.name}</strong>
        {event.visibility === 'gm' && <LockKeyhole size={12} aria-label="Приватно"/>}
        <time>{new Date(event.createdAt).toLocaleTimeString('ru-RU', {hour: '2-digit', minute: '2-digit'})}</time>
       </div>
       {personal&&<div className="private-line">
        <span>{event.data.blind?'Вслепую':recipient?'ЛС · '+recipient:gm&&event.userId===uid?'Только мастер':'ЛС мастеру'}</span>
        {event.userId!==uid&&!event.data.archived&&event.kind==='chat'&&<button type="button" onClick={()=>{setAddress(peer);chatInput.current?.focus();}}>Ответить</button>}
       </div>}
       {event.data.revealed&&<small>Мастер раскрыл бросок</small>}
       {event.data.blind&&!event.data.roll?<p className="chat-text">Бросок принят. Итог видит мастер.</p>:event.data.roll ? (
        <div className="roll-card">
         {event.data.label&&<strong className="roll-label">{event.data.label}</strong>}
         <div className="roll-card-top">
          <code>{event.data.roll.formula}</code>
          <button className="icon-button" aria-label="Повторить бросок" title="Повторить бросок" onClick={() => void roll(event.data.roll!.formula,event.data.label,personal?peer:visibility)}>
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
         <div className="roll-card-badges"><NaturalRollBadges results={naturalRolls(event.data.roll)}/></div>
         <RollFaces roll={event.data.roll}/>
         {gm&&personal&&<Reveal world={world} onReveal={async to=>!!await addEvent('reveal',{sourceId:event.id},to)}/>}
         {Object.keys(event.data.roll.symbols).length > 0 && (
          <div className="roll-symbols">{Object.entries(event.data.roll.symbols).map(([k, v]) => <span key={k}>{k} <b>{v}</b></span>)}</div>
         )}
        </div>
       ) : <p className="chat-text">{event.data.text}</p>}
      </div>;
     })}
    </div>
    <form className="chat-form" onSubmit={async e => {
     e.preventDefault();
     if (!message.trim()) return;
     const result=message.startsWith('/r ')?await roll(message.slice(3)):await addEvent('chat',{text:message},address);
     if(result){
      setDrafts(old=>old[draftKey]===message?{...old,[draftKey]:''}:old);
      chatScroll.current=0;
     }
    }}>
     <div className="chat-visibility">
      <Audience world={world} kind="chat" value={address} change={setAddress}/>
      <code>/r</code>
      <Audience world={world} value={visibility} change={setVisibility} label="Видимость броска в чате"/>
     </div>
     <div className="chat-input">
      <input ref={chatInput} aria-label="Сообщение в чат" value={message} onChange={e => setMessage(e.target.value)} placeholder="Сообщение…" maxLength={4000}/>
      <button className="icon-button" aria-label="Отправить сообщение" disabled={!message.trim()}><Send size={17}/></button>
     </div>
    </form>
   </>
  );
 }
 const daylight:Daylight={
  timeOfDay:state.timeOfDay??'day',
  pending,
  change:gm&&!playerPreview?value=>void command({type:'time.set',value}):undefined,
 };
 const previewState=playerPreview?playerView(state,'preview'):undefined;
 const viewScene=previewState?.scenes[0]??scene;
 const sceneForBoard=playerPreview?floorMap(viewScene,floorId):boardMap;
 const floorEffects=((previewState??state).combat.effects??[]).filter(effect=>(effect.floorId??groundFloor)===floorId)
  .map(effect=>effect.id===delayedStrike?.id&&delayedStrike.start!==undefined?{...effect,createdAt:delayedStrike.start}:effect);
 const heldForDice=delayedStrike?.start===undefined?delayedStrike?.id:undefined;
 const floorControls=<FloorControls scene={viewScene} id={floorId} choose={chooseFloor} gm={gm&&!playerPreview} edit={()=>setModal('floors')}
  token={token} userId={uid} fall={()=>{if(token){void floorCommand({type:'token.fall',id:token.id}).then(ok=>{if(ok)setFollowFloor(true);});}}} setAltitude={altitude=>{if(token)void floorCommand({type:'token.altitude',id:token.id,altitude});}} follow={followFloor} toggleFollow={()=>{setFloorSelection({key:floorKey,id:floorId});setFollowFloor(value=>!value);}}
  travel={(link,end)=>{if(!token)return;void command({type:'floor.travel',sceneId:scene.id,floorId,id:token.id,linkId:link.id}).then(ok=>{if(ok)setFloorSelection({key:floorKey,id:end.floorId});});}}/>;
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
    <Brand/>
    <button
     className="icon-button compact-sidebar-toggle"
     aria-label={compactSidebar ? 'Свернуть панель кампании' : 'Показать панель кампании'}
     aria-expanded={compactSidebar}
     aria-controls="campaign-sidebar"
     onClick={() => setCompactSidebar(!compactSidebar)}
    >
     {compactSidebar ? <X size={20}/> : <Menu size={20}/>}
    </button>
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
    <div className="table-heading">
     <div className="table-title" title={[scene.name, scene.subtitle].filter(Boolean).join(" · ")}>
      <h1>{scene.name}</h1>
      {scene.subtitle && <p>{scene.subtitle}</p>}
     </div>
     <div className="table-heading-actions">
      <SessionBar world={world} scene={scene} uid={uid} region={()=>setModal('region')} overview={()=>{setToast('');setModal('summary');}}/>
      {gm && (<>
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
      </>)}
     </div>
    </div>

    <div className="topbar-actions">
     {gm&&proposals.length>0&&<button className="secondary check-notification" title="Рассмотреть предложения" aria-label="Открыть предложения" onClick={showRulings}><ClipboardCheck size={15}/>{proposals.length}</button>}
     {unread>0&&<button type="button" className="secondary check-notification" aria-label={'Непрочитанные ЛС · '+unread} onClick={()=>{chatScroll.current=0;setChatFloating(true);if(log.current)positionChat(log.current);}}><MessageSquare size={15}/>{unread}</button>}
     {waitingCheck&&<button type="button" className="icon-button check-notification" aria-label="Открыть запрос броска" title="Открыть запрос броска"
      onClick={showWaitingCheck}><ClipboardCheck size={19}/></button>}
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
      {user ? user.name.slice(0, 1).toUpperCase() : 'В'}
     </Link>
    </div>
   </header>

   {compactSidebar && <button className="drawer-scrim" aria-label="Закрыть меню" onClick={() => setCompactSidebar(false)}/>}
   <aside className="campaign-sidebar table-ui" id="campaign-sidebar" aria-label="Панель кампании"
    onKeyDown={event => {
     if (event.key === 'Escape' && compactSidebar) {
      setCompactSidebar(false);
      document.querySelector<HTMLButtonElement>('.compact-sidebar-toggle')?.focus();
     }
    }}>
    <section className="sidebar-section sidebar-scenes" aria-labelledby="scenes-heading">
     <div className="section-heading">
      <h2 id="scenes-heading">Сцены <span>{state.scenes.length}</span></h2>
      {state.scenes.length>3&&<>
       <button className="icon-button" aria-label="Прокрутить сцены назад" onClick={()=>scrollScenes(-1)}><ChevronLeft size={18}/></button>
       <button className="icon-button" aria-label="Прокрутить сцены вперёд" onClick={()=>scrollScenes(1)}><ChevronRight size={18}/></button>
      </>}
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
     <ul className="scene-list" ref={sceneList}>
      {state.scenes.map(s => (
       <li key={s.id}>
        <button
         className="scene-card" title={s.name}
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
      <button title="Каталог SRD" aria-label="Каталог SRD" onClick={() => setModal('catalog')}><Library size={21}/><span>Каталог</span></button>
      {gm&&state.system.id==='d20'&&<button title="Мастерская ведущего" aria-label="Мастерская ведущего" onClick={()=>setModal('workshop')}><Hammer size={21}/><span>Мастерская</span></button>}
      {state.system.id==='d20'&&<button title="Добыча и торговля" aria-label="Добыча и торговля" onClick={()=>setModal('treasury')}><Coins size={21}/><span>Добыча</span></button>}
      <button title="Журнал кампании" aria-label="Журнал кампании" onClick={() => openNote()}><BookOpen size={21}/><span>Журнал</span></button>
      <button title="Библиотека костей" aria-label="Библиотека костей" onClick={() => setModal('dice')}><Dices size={21}/><span>Кости</span></button>
      <button onClick={() => setModal('system')} aria-label="Правила системы" title={state.system.name}>
       <Shield size={21}/><span>Правила</span>
      </button>
      <button title="Горячие клавиши" aria-label="Горячие клавиши" onClick={() => setModal('help')}><Keyboard size={21}/><span>Клавиши</span></button>
      <button title="Настройки стола" aria-label="Настройки стола" onClick={() => setModal('settings')}><Settings2 size={21}/><span>Настройки</span></button>
     </div>
    </nav>

   </aside>

   <footer className="table-status table-ui">
    <div className={'room-bar ' + (isDemo ? 'demo-room' : 'shared-room')}>
     {connected ? <Users size={17}/> : <WifiOff size={17}/>}
     <div className="room-details">
      <strong>{isDemo ? 'Локальное демо' : 'Общая комната'}</strong>
      <span className="connection">
       {isDemo ? 'В демо у каждого браузера свой стол.' : !connected ? 'Переподключение…' : pending ? 'Сохранение…' : room.online ? 'Все изменения сохранены' : 'Подключаем синхронизацию…'}
      </span>
     </div>
     {isDemo ? (
      <button className="secondary" aria-label="Создать общую кампанию" onClick={beginShared}><Plus size={16}/>Создать кампанию</button>
     ) : (
      <button className="icon-button" aria-label="Скопировать ссылку комнаты" title="Ссылка для действующих участников" onClick={() => void copy(location.origin + worldPath(world.id))}>
       <Copy size={16}/>
      </button>
     )}
    </div>
    <section className="sidebar-section sidebar-players" aria-labelledby="players-heading">
     <div className="section-heading"><h2 id="players-heading">За столом</h2></div>
     <ul className="member-list">
      {isDemo ? (
       <li>
        <span className="member-avatar gm">В</span>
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
      <TableAudioControl audio={audio} roomOn={state.ambience!=='none'} onRoomToggle={gm?()=>{
       if(state.ambience!=='none'){void command({type:'ambience',value:'none'});return;}
       let previous=previousAudio.current?.worldId===world.id?previousAudio.current.sound:undefined;
       if(!previous)try{previous=localStorage.getItem('lvt-ambience-last-sound-'+world.id)??undefined;}catch{}
       const sound=previous&&previous!=='none'&&(isBuiltInSound(previous)||sounds.some(track=>track.url===previous))?previous:'rain';
       void command({type:'ambience',value:sound});
      }:undefined}/>
     </div>
     {gm?<><select aria-label="Звук атмосферы" value={state.ambience} onChange={e=>void command({type:'ambience',value:e.target.value})}>
      {Object.entries(builtInSounds).map(([id,name])=><option value={id} key={id}>{name}</option>)}
      {!isBuiltInSound(state.ambience)&&!sounds.some(track=>track.url===state.ambience)&&<option value={state.ambience}>{soundName}</option>}
      {sounds.map(track=><option value={track.url} key={track.url}>{track.name}</option>)}
     </select>
     {!isDemo&&<label className="sound-upload secondary"><Upload size={14}/>{uploadingSound?'Загрузка '+soundProgress+'%':'Добавить свой звук'}
      <input aria-label="Загрузить звук" type="file" accept={assetUploads.audio.accept} disabled={uploadingSound} onChange={e=>{
       const file=e.target.files?.[0];e.target.value='';if(file)void addSound(file);
      }}/></label>}
     </>:<p className="muted">{soundName}</p>}
    </section>
   </footer>

   <main className="table-main table-ui">
    <div className="map-frame">
     <Board
      worldId={world.id}
      scene={sceneForBoard}
      daylight={daylight}
      location={viewScene}
      onFloor={chooseFloor}
      markers={gm&&!playerPreview?state.journal.flatMap(note=>note.marker?.sceneId===scene.id&&note.marker.floorId===floorId?
       [{id:note.id,title:note.title,x:note.marker.x,y:note.marker.y}]:[]):[]}
      onMarker={openNote}
      floorControls={floorControls}
      overlay={<>
       {presentation&&<Handout key={presentation.presentation} note={presentation} gm={gm} command={command} pending={pending}/>}
       <FloatingChat open={chatFloating} onDock={dockChat}>{chatFloating&&renderChat()}</FloatingChat>
       {reaction&&!state.shieldPrompt&&<div className="shield-choice table-ui" role="region" aria-label={reaction.label}>
        <strong>{scene.tokens.find(t=>t.id===reaction.actorId)?.name} · {reaction.label}</strong>
        <small>{scene.tokens.find(t=>t.id===reaction.targetId)?.name} {reaction.kind==='counter'?'начинает колдовать. Выберите ячейку для прерывания.':'выходит из досягаемости. Можно нанести один удар до ухода.'}</small>
        <div>{reaction.kind==='counter'?reaction.slots.map(level=><button key={level} className="primary" disabled={pending}
          onClick={()=>void command({type:'combat.react',id:reaction.id,slot:level})}>Прервать · {level} ур.</button>):
         <button className="primary" disabled={pending} onClick={()=>void command({type:'combat.react',id:reaction.id,accept:true})}>Ударить</button>}
         <button className="secondary" disabled={pending} onClick={()=>void command({type:'combat.react',id:reaction.id,slot:null,accept:false})}>Пропустить</button></div>
       </div>}
       {state.shieldPrompt&&<div className="shield-choice table-ui" role="region" aria-label="Реакция Щит">
        <strong>{scene.tokens.find(t=>t.id===state.shieldPrompt?.targetId)?.name} · Реакция «Щит»</strong>
        <small>До начала следующего хода +5 к КД и защита от «Волшебной стрелы».</small>
        <div>{state.shieldPrompt.slots.map(level=><button key={level} className="primary" disabled={pending}
         onClick={()=>void command({type:'combat.shield',id:state.shieldPrompt!.id,slot:level})}>Щит · {level} ур.</button>)}
         <button className="secondary" disabled={pending} onClick={()=>void command({type:'combat.shield',id:state.shieldPrompt!.id,slot:null})}>Пропустить</button>
        </div>
       </div>}
       {resistance&&resistanceTarget&&<div className="shield-choice table-ui" role="region" aria-label="Легендарное сопротивление">
        <strong>{resistanceTarget.name} · Легендарное сопротивление</strong>
        <small>{resistance.effect.name} · спасбросок провален. Осталось применений {resistanceUses(resistanceTarget)}.</small>
        <div>
         <button className="primary" type="button" disabled={pending} onClick={()=>void command({type:'combat.resistance',id:resistance.id,accept:true})}>Засчитать успех</button>
         <button className="secondary" type="button" disabled={pending} onClick={()=>void command({type:'combat.resistance',id:resistance.id,accept:false})}>Оставить провал</button>
        </div>
       </div>}
       {modal==='rulings'&&<Rulings key={world.id} context={rulingContext} world={world} uid={uid} selected={rulingContext?.actor??selected} pending={pending} notice={toast} command={command} close={()=>setModal(null)}
        ask={actor=>{setCheckActor(actor);setToast('');setModal('check-request');}}/>}
       {modal==='check-request'&&gm&&<Modal title="Запрос броска" onClose={()=>setModal(null)} wide>
        <CheckRequestForm initialActor={checkActor} key={world.id} world={world} command={command} pending={pending} notice={toast}
         onClose={()=>{chatScroll.current=0;setModal(null);if(log.current)positionChat(log.current);}}/>
       </Modal>}
      </>}
      fullscreenTools={!chatFloating&&<button type="button" data-open-fullscreen-chat
       className={waitingCheck||unread?'check-notification':undefined} aria-label="Открыть чат" title={waitingCheck?'Чат · есть запрос броска':'Открыть чат'}
       onClick={showWaitingCheck}><MessageSquare size={16}/>{unread||null}</button>}
      gm={gm}
      userId={uid}
      paused={state.paused}
      selected={selected}
      onSelect={setSelected}
      onSheet={id => { setSelected(id); setModal('character'); }}
      command={floorCommand}
      ping={p => { void addEvent('ping', {...p,floorId,sceneId:scene.id}); }}
      playerPreview={playerPreview}
      remotePing={remotePing&&(!remotePing.sceneId||remotePing.sceneId===scene.id)&&floorOf(remotePing)===floorId?remotePing:null}
      liveTokens={playerPreview ? {} : Object.fromEntries(Object.entries(room.tokens).filter(([,item])=>floorOf(item)===floorId))}
      onDrag={room.send}
      revokedDrag={room.revoked}
      combat={{...state.combat,effects:floorEffects}}
      systemId={state.system.id}
      onError={notify}
      heldForDice={heldForDice}
      effects={floorEffects.filter(effect=>effect.id!==heldForDice)}
      aiming={tab==='combat'&&aiming}
      aim={tab==='combat'?aim:null}
      areaAim={tab==='combat'&&areaAim?.actorId===battleActorId?areaAim:null}
      onCancelAim={()=>setAiming(false)}
      onTarget={point => { setAim({...point,floorId}); setAiming(false); }}
     />
    </div>

    <section className="dice-console" aria-label="Броски костей">
     <div className="roll-context">
     <div className="board-footer">
      <span><Users size={14}/>Персонажи <strong>{sceneForBoard.tokens.length}</strong></span>
      <span>
       <Grid2X2 size={14}/>
       {boardMap.grid === 'none' ? 'Без сетки' : boardMap.grid === 'hex' ? 'Гексы' : 'Квадратная сетка'}
       {boardMap.grid !== 'none' && <span>· {boardMap.distance.toLocaleString('ru-RU')} {boardMap.unit} / кл.</span>}
      </span>
     </div>
     <div className="macro-bar">
      <h2 className="macro-heading" title={macroToken?.name}>Макросы{macroToken&&<span>{macroToken.name}</span>}</h2>
      <div className="macro-buttons" role="group" aria-label={macroToken?'Макросы '+macroToken.name:'Макросы персонажа'}>
       {macros.map(m => (
        <button key={m.id} onClick={() => void roll(m.formula)} title={m.formula} disabled={rolling}>
         {m.name}<code>{m.formula}</code>
        </button>
       ))}
       {macros.length===0&&<span className="macro-empty">{macroToken?'Нет макросов':token?'Макросы доступны владельцу и ведущему':'Выберите персонажа'}</span>}
      </div>
      {macroToken&&(
       <button className="icon-button" aria-label="Настроить макросы" title="Настроить макросы" onClick={()=>{
        setMacroTarget({worldId:world.id,sceneId:scene.id,tokenId:macroToken.id});
        setModal('macros');
       }}>
        <Plus size={17}/>
       </button>
      )}
     </div>
     </div>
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
        <Audience world={world} value={visibility} change={setVisibility} compact/>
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
     {tab==='chat'&&(chatFloating
      ? <div className="empty-panel"><p>Чат открыт в отдельном окне.</p><button className="secondary" type="button" onClick={dockChat}>Вернуть в панель</button></div>
      : <>
       <div className="chat-dock-heading">
        <span>Чат</span>
        <button ref={detachChatButton} type="button" className="icon-button" aria-label="Открепить чат" title="Открепить чат" onClick={()=>setChatFloating(true)}><PictureInPicture2 size={17}/></button>
       </div>
       {renderChat()}
      </>)}
     {tab === 'combat' && (
      <>
       <div className="activity-heading">
        <h2>Порядок ходов</h2>
        {state.combat.active && <span className="subtle-tag">Раунд {state.combat.round}</span>}
       </div>
       <div className="panel-content">
        {state.combat.active ? (
         <>
           {gm&&state.combat.legendary?.window&&<div className="vitality-card">
            <strong>Легендарные действия</strong>
            {legendaryActors(state,state.combat.legendary.window.after).map(actor=><button key={actor.id} type="button" className="secondary"
             aria-pressed={battleActorId===actor.id} onClick={()=>setSelected(actor.id)}>{actor.name} · {legendaryPoints(state,actor)} из {actor.legendaryMax}</button>)}
           </div>}
          {state.combat.order.map(id => {
           const t = scene.tokens.find(t => t.id === id);
           return t ? (
            <button className={'combatant' + (t.id === activeCombatToken(state) ? ' active' : '')} key={id} onClick={() => { setSelected(id); setModal('character'); }}>
             <b>{t.initiative}</b><Portrait token={t} size={36}/>
             <span><strong>{t.name}</strong><small>{!gm&&scene.privateStats?.hp&&t.faction==='hostile'?'Хиты скрыты':t.hp+' / '+t.maxHp+' ОЗ'}{state.combat.tactics?.surprised?.includes(t.id)&&' · Врасплох'}{state.system.id==='d20'&&t.hp<=0?' · '+vitalityLabel(t):''}</small></span>
             {t.id === activeCombatToken(state) && <ChevronRight size={17}/>}
            </button>
           ) : null;
          })}
          {gm&&!state.combat.lair?.window&&!state.combat.legendary?.window&&!resistance&&<InitiativeControls key={state.combat.encounterId??scene.id}
           scene={scene} combat={state.combat} command={command} pending={pending}/>}
          <button type="button" className="secondary" onClick={showRulings}>{rulingLabel}</button>
          <Audience world={world} value={visibility} change={setVisibility} label="Видимость боевого броска"/>
          {gm&&state.system.id==='d20'&&<label className="check-label"><input type="checkbox" checked={voluntary} onChange={e=>setVoluntary(e.target.checked)}/>Обычное движение мастером с реакциями</label>}
           {gm&&state.combat.lair?.window?
            <LairTurn key={world.id+':'+state.combat.round} state={state} scene={scene} command={command} pending={pending}/>:
            <BattlePanel openRuling={openRuling} key={targetKey??world.id} world={world} userId={uid} actorId={battleActorId} aim={aim} aiming={aiming} onAim={setAiming} onTarget={setAim} onAreaChange={setAreaAim} command={command} notify={notify} onShowRoll={showBattleRoll}/>}
          {gm && (
           <>
             {!state.combat.lair?.window&&<button className="primary full" disabled={!!resistance||pending} onClick={() => void command({type: 'combat.next'})}>{state.combat.legendary?.window?'Закрыть окно и передать ход':'Следующий ход'}<ChevronRight size={16}/></button>}
             {state.combatUndo&&<button className="secondary full" disabled={pending} onClick={()=>void command({type:'combat.undo'})}>Отменить последнее действие</button>}
            <button className="secondary full" onClick={() => void command({type: 'combat.stop'})}>Завершить бой</button>
           </>
          )}
         </>
        ) : (
         <>
          <div className="empty-panel"><Swords size={23}/><div><h3>Бой не начат</h3><p>Очередь определяется инициативой персонажей на сцене.</p></div></div>
          {gm&&state.system.id==='d20'&&<details><summary>Кого застали врасплох{surprise.length?' · '+surprise.length:''}</summary>
           {scene.tokens.filter(t=>!t.reserve).map(t=><label key={t.id} className="check-label"><input type="checkbox" checked={surprise.includes(t.id)}
             onChange={e=>setSurprise(e.target.checked?[...surprise,t.id]:surprise.filter(id=>id!==t.id))}/>{t.name}</label>)}
          </details>}
          {gm && <button className="primary full" onClick={() => void command({type:'combat.start'})}><Swords size={16}/>Начать бой</button>}
          {gm && <button className="secondary full" onClick={()=>void command({type:'combat.start',rollInitiative:true})}><Dices size={16}/>Бросить инициативу и начать</button>}
          {!!casters.length&&<details className="exploration-cast" onToggle={e=>setExplorationOpen(e.currentTarget.open)}>
           <summary>Магия вне боя</summary>
           <label>Кто колдует<select aria-label="Кто колдует" value={battleActorId??''} onChange={e=>{setCaster(e.target.value);setAiming(false);}}>
            {casters.map(c=><option value={c.id} key={c.id}>{c.name}</option>)}
           </select></label>
           <Audience world={world} value={visibility} change={setVisibility} label="Видимость магии вне боя"/>
           {explorationOpen&&<BattlePanel openRuling={openRuling} key={targetKey??world.id} world={world} userId={uid} actorId={battleActorId} aim={aim} aiming={aiming} onAim={setAiming} onTarget={setAim} onAreaChange={setAreaAim} command={command} notify={notify} onShowRoll={showBattleRoll}/>}
          </details>}
          {gm&&state.combatUndo&&<button type="button" className="secondary full" onClick={()=>void command({type:'combat.undo'})}>Отменить последнее действие</button>}
          {!!state.combat.effects?.length&&<BattleLog world={world} command={command} onShowRoll={showBattleRoll}/>}

         </>
        )}
        {gm&&<EncounterPanel key={floorKey} scene={scene} world={world} command={command} pending={pending}/>}
       </div>
      </>
     )}
     {tab === 'characters' && (
      <>
       <div className="activity-heading">
        <h2>Персонажи</h2>
        <div className="activity-heading-actions">
         {!isDemo&&<button className="icon-button" aria-label="Из моих токенов" title="Из моих токенов" onClick={()=>{setToast('');setModal('personal-tokens');}}><Library size={17}/></button>}
         {gm&&<button className="icon-button" aria-label="Добавить персонажа" title="Добавить персонажа" onClick={addToken}><Plus size={17}/></button>}
        </div>
       </div>
       <div className="panel-content">
        {!isDemo&&state.system.id==='d20'&&<button type="button" className="secondary full" onClick={()=>{setToast('');setModal('heroes');}}>Мои герои и предложения · {state.candidates?.length??0}</button>}
        {scene.tokens.map(t => (
         <button className="character-card" key={t.id} onClick={() => { setSelected(t.id); setModal('character'); }}>
          <Portrait token={t} size={40}/>
          <span>
           <strong>{t.name}{t.hidden && <EyeOff size={13}/>}</strong>
           <small><Heart size={12}/>{!gm&&scene.privateStats?.hp&&t.faction==='hostile'?'?':t.hp+' / '+t.maxHp}<i/><Shield size={12}/>{!gm&&scene.privateStats?.armor&&t.faction==='hostile'?'?':armorClass(t)}</small>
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
        <button className="icon-button" aria-label="Открыть редактор журнала" title="Открыть редактор журнала" onClick={() => openNote()}><ArrowUpRight size={18}/></button>
       </div>
       <div className="panel-content">
        {state.journal.length === 0 && <div className="empty-panel"><BookOpen size={23}/><p>В журнале пока нет записей.</p></div>}
        {state.journal.map(n => (
         <button className="note-card" key={n.id} onClick={() => openNote(n.id)}>
          <span>{n.public ? <BookOpen size={14}/> : <LockKeyhole size={14}/>} {noteLabel(n)}</span>
          <h3>{n.title}</h3>
          <p>{n.body.slice(0, 180)}{n.body.length > 180 && '…'}</p>
         </button>
        ))}
       </div>
      </>
     )}
    </div>
   </aside>
 {toast&&modal!=='rulings'&&modal!=='map-editor'&&modal!=='personal-tokens'&&modal!=='check-request'&&<div className="toast table-ui" role="status"><span>{toast}</span><button className="icon-button" aria-label="Закрыть уведомление" onClick={()=>setToast('')}><X size={15}/></button></div>}
 {animation&&<DiceStage roll={animation.roll} custom={animation.custom} color={color} reduced={reduced} sound={diceAudio} criticalSounds={animation.criticalSounds} onClose={closeAnimation}/>}
 {modal==='map-editor'&&gm&&<MapEditor key={floorKey+floorId} scene={floorId===groundFloor?boardMap:{...boardMap,name:scene.floors!.find(f=>f.id===floorId)!.name}} worldId={world.id} scope={uid} draftKey={'lvt-map-draft-'+uid+'-'+world.id+'-'+scene.id+(floorId===groundFloor?'':'-'+floorId)} command={floorCommand} upload={upload} onClose={()=>setModal(null)} notify={notify} notice={toast}/>}
 {modal&&modal!=='rulings'&&modal!=='map-editor'&&modal!=='check-request'&&<Modal title={modal==='catalog'?'Каталог SRD':modal==='character'?(token?.name??'Персонаж'):({workshop:'Мастерская ведущего',heroes:'Мои герои и предложения',treasury:'Добыча и торговля',summary:'Сводка партии',campaigns:'Кампании',floors:'Этажи и переходы',region:'Карта региона',scene:'Настройки сцены',dice:'Библиотека костей',system:'Игровая система',journal:'Журнал кампании',macros:'Макросы','personal-tokens':'Мои токены',settings:'Настройки стола',invite:'Приглашение в кампанию',search:'Поиск по кампании',help:'Горячие клавиши',delete:'Удаление кампании'}[modal]??'Lucifer Virtual Table')} subtitle={macroEditorToken?.name} onClose={()=>setModal(null)} actions={modal==='character'&&token&&<button className="secondary" onClick={showRulings}>{rulingLabel}</button>}
 wide={['character','workshop','heroes','treasury','dice','system','journal','catalog','region'].includes(modal)}>
 {modal==='heroes'&&<HeroLibrary world={world} command={command} pending={pending}/>}
 {modal==='workshop'&&gm&&<Workshop world={world} floorId={floorId} command={command} pending={pending}/>}
 {modal==='treasury'&&<Treasury world={world} uid={uid} command={command} pending={pending}/>}
 {toast&&['workshop','heroes','treasury','character','journal','summary','settings'].includes(modal)&&<p className="form-error" role="alert">{toast}</p>}
 {modal==='summary'&&<SessionOverview world={world} scene={scene} uid={uid} command={command} pending={pending}
  openNote={openNote} openHero={id=>{setSelected(id);setFollowFloor(true);setModal('character');}}/>}
 {modal==='catalog'&&<Catalog gm={gm} command={command} members={world.members} notify={notify}/>}

 {modal==='character'&&token&&<Adventurer openRuling={openRuling} rollControl={<Audience world={world} value={visibility} change={setVisibility} label="Видимость броска героя"/>} key={floorKey+token.id} token={token} world={world} pending={pending} command={command} userId={uid}
  onRoll={(formula,label)=>void roll(formula,label)}>
  <CharacterEditor upload={uploadMedia} token={token} world={world} command={command} onClose={()=>setModal(null)} userId={uid}/>
 </Adventurer>}
 {modal==='personal-tokens'&&!isDemo&&<PersonalTokenPicker key={JSON.stringify([world.id,scene.id])}
  targets={scene.tokens.filter(t=>gm||t.ownerId===uid&&!t.hidden)} canCreate={gm} selected={token?.ownerId===uid?token.id:undefined}
  pending={pending} error={toast} onApply={async(libraryId,targetId)=>{
   setToast('');
   if(await floorCommand({type:'token.from-library',sceneId:scene.id,libraryId,targetId})){
    setModal(null);
    notify(targetId?'Внешний вид применён':'Токен добавлен на сцену');
   }
  }}/>}
 {modal==='region'&&<RegionMap daylight={daylight} region={state.region} scenes={state.scenes} gm={gm} command={command}
  characters={gm?regionCharacters(state):state.region?.characters} groupExits={gm?groupRegionExits(state):undefined}
  close={id=>{if(id)setSelected(id);setModal(null);setFollowFloor(true);}}/>}
 {modal==='floors'&&gm&&<FloorEditor scene={scene} activeFloor={floorId} token={token} command={floorCommand} upload={upload} openMap={id=>{chooseFloor(id);setModal('map-editor');}}/>}
 {modal==='scene'&&gm&&<SceneEditor scene={boardMap} upload={upload} save={async patch=>{if(await floorCommand({type:'scene.update',patch}))setModal(null);}}/>}
 {modal==='dice'&&<DiceLibrary system={state.system} onRoll={f=>void roll(f)} onFormula={f=>{setFormula(f);setModal(null);}}/>}
 {modal==='system'&&<SystemEditor system={state.system} gm={gm} onSave={async system=>{if(await command({type:'system',system})){setFormula(system.formula);setModal(null);}}}/>}
 {modal==='journal'&&<JournalEditor key={world.id} world={world} initialId={noteId} activeFloor={floorId} command={command} pending={pending}
  upload={file=>uploadMedia(file,'handout').then(result=>result?.url??null)} close={()=>setModal(null)}/>}
 {modal==='macros'&&(macroEditorToken
  ? <MacroEditor key={macroEditorToken.id} macros={macrosForToken(state,macroEditorToken)} pending={pending} save={macro=>editTokenMacro({type:'macro.save',macro})} remove={id=>editTokenMacro({type:'macro.delete',id})}/>
  : <p>Персонаж больше недоступен.</p>)}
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
   <CampaignArchive onLoaded={openArchive}/>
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
 {modal==='settings'&&<><h4>Внешний вид и движение</h4><label className="check-label"><input type="checkbox" checked={reduced} onChange={e=>setReduced(e.target.checked)}/>Сократить анимацию костей</label><label>Цвет ваших костей<div className="dice-colors">{['#ad6142','#446b58','#545e96','#814d72','#b39558','#343944'].map(c=><button key={c} aria-label={`Цвет костей ${c}`} style={{background:c}} className={c===color?'selected':''} onClick={()=>setColor(c)}>{c===color&&<Check size={16}/>}</button>)}</div></label><label>Свой цвет<input type="color" value={color} onChange={e=>setColor(e.target.value)}/></label>{gm&&<><h4>Данные кампании</h4>{!isDemo&&<><CheckpointPanel key={world.id} worldId={world.id} command={command} pending={pending}/><CampaignArchive worldId={world.id} onLoaded={openArchive}/></>}<div className="settings-buttons"><button className="secondary" onClick={exportWorld}><Download size={16}/>Экспорт JSON</button><button className="secondary" onClick={()=>file.current?.click()}><Upload size={16}/>Импорт JSON</button></div><input type="file" accept="application/json,.json" hidden ref={file} onChange={async e=>{const f=e.target.files?.[0];if(!f)return;try{if(f.size>4_000_000)throw new Error('Файл слишком большой');const data=JSON.parse(await f.text());const imported=stateSchema.parse(data.state??data);if(await command({type:'import',state:imported})){setModal(null);notify('Кампания импортирована');}}catch(e){notify((e as Error).message);}if(file.current)file.current.value='';}}/><p className="muted">Импорт заменяет содержимое текущего стола. JSON содержит сцены, персонажей, макросы и записи. Загруженные изображения в него не включаются.</p>{!isDemo&&<details className="danger-zone"><summary>Удаление кампании</summary><p>Кампания, история бросков и загруженные карты будут удалены.</p><button className="danger-button" onClick={()=>setModal('delete')}>Перейти к удалению</button></details>}</>}<div className="hint">Параметры костей сохраняются только на этом устройстве. Кампания сохраняется на сервере.</div></>}
 {modal==='delete'&&<><p>Чтобы удалить кампанию <strong>{world.title}</strong>, введите её название.</p><input aria-label="Название кампании для удаления" value={query} onChange={e=>setQuery(e.target.value)}/><div className="modal-actions"><button className="danger-button" disabled={query!==world.title} onClick={async()=>{try{await request(`/api/worlds/${world.id}`,{method:'DELETE'});router.replace('/account');}catch(e){notify((e as Error).message);}}}>Удалить кампанию навсегда</button></div></>}
 {modal==='search'&&<><div className="search-field"><Search size={19}/><input autoFocus aria-label="Поиск" placeholder="Сцена, персонаж, заметка или макрос…" value={query} onChange={e=>setQuery(e.target.value)}/></div><div className="search-results">{scene.tokens.filter(t=>t.name.toLowerCase().includes(query.toLowerCase())).map(t=><button key={t.id} onClick={()=>{setSelected(t.id);setModal('character');}}><Users size={17}/><span>{t.name}<small>Персонаж</small></span><ArrowUpRight size={15}/></button>)}{state.journal.filter(n=>n.title.toLowerCase().includes(query.toLowerCase())).map(n=><button key={n.id} onClick={()=>openNote(n.id)}><BookOpen size={17}/><span>{n.title}<small>Журнал</small></span><ArrowUpRight size={15}/></button>)}{macros.filter(m=>m.name.toLowerCase().includes(query.toLowerCase())).map(m=><button key={m.id} onClick={()=>{setFormula(m.formula);setModal(null);}}><Dices size={17}/><span>{m.name}<small>{m.formula}</small></span><ArrowUpRight size={15}/></button>)}</div></>}
 {modal==='help'&&<><p className="muted">Перетаскивайте свои токены. Двойной щелчок по персонажу открывает лист. Колесо мыши меняет масштаб; Shift + перетаскивание двигает карту.</p><div className="shortcut-list">{[['V','Выбрать токен'],['H','Двигать карту'],['R','Измерить расстояние'],['P','Пинг на карте'],['B','Линия'],['C','Круглая область'],['O','Открыть туман'],['F','Закрыть область'],['E','Удалить область или туман'],['0','Восстановить масштаб'],['Esc','Снять выбор']].map(([key,label])=><div key={key}><span>{label}</span><kbd>{key}</kbd></div>)}</div><p className="muted">В чате введите <code>/r 2d20kh1+4</code> для броска. Все формулы и примеры доступны в библиотеке костей.</p></>}
 </Modal>}
 </div>
 );
}
