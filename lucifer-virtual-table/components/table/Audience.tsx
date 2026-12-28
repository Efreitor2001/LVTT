import {useState} from 'react';
import {Globe2,LockKeyhole,EyeOff} from 'lucide-react';
import type {World} from '../../lib/game/types';

export function audienceData(target:string){
 if(target==='all')return {visibility:'all' as const};
 return {visibility:'gm' as const,blind:target==='blind'||undefined,recipientId:target==='gm'||target==='blind'?undefined:target};
}
export function Audience({world,value,change,kind='roll',compact=false,label}:{
 world:World;value:string;change:(value:string)=>void;kind?:'roll'|'chat'|'reveal';compact?:boolean;label?:string;
}){
 const gm=world.role==='gm',reveal=kind==='reveal',chat=kind==='chat';
 const options=[
  {id:'all',name:chat?'Общий чат':'Видно всем'},
  ...(!reveal?[{id:'gm',name:gm?(chat?'Заметка себе':'Тайно · только я'):(chat?'ЛС мастеру':'Я и мастер')}]:[]),
  ...(!gm&&!chat&&!reveal?[{id:'blind',name:'Вслепую · только мастер'}]:[]),
  ...(gm?world.members.filter(m=>m.role==='player').map(m=>({id:m.userId,name:(chat?'ЛС · ':'')+m.name})):[]),
 ];
 const active=options.find(o=>o.id===value),Icon=value==='all'?Globe2:value==='blind'?EyeOff:LockKeyhole;
 return <span className={'audience'+(compact?' compact':'')+(value!=='all'?' private':'')} title={active?.name??'Получатель недоступен'}>
  <Icon size={15}/><select aria-label={label??(chat?'Адресат сообщения':reveal?'Кому раскрыть':'Сменить видимость броска')} value={value} onChange={e=>change(e.target.value)}>
   {!active&&<option disabled value={value}>Игрок вышел</option>}
   {options.map(o=><option key={o.id} value={o.id}>{o.name}</option>)}
  </select>
 </span>;
}

export function Reveal({world,onReveal}:{world:World;onReveal:(to:string)=>Promise<boolean>}){
 const [to,setTo]=useState('all'),[busy,setBusy]=useState(false);
 return <details className="reveal-roll"><summary>Раскрыть результат</summary>
  <div><Audience world={world} kind="reveal" value={to} change={setTo}/>
   <button className="secondary" type="button" disabled={busy} onClick={async e=>{
    const details=e.currentTarget.closest('details');
    setBusy(true);
    try{if(await onReveal(to)&&details)details.open=false;}finally{setBusy(false);}
   }}>Показать</button>
  </div>
 </details>;
}
