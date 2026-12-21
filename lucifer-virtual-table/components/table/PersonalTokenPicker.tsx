'use client';
import Link from 'next/link';
import {useEffect,useState} from 'react';
import PersonalTokenThumbnail from '../account/PersonalTokenThumbnail';
import {getPersonalTokens} from '../../lib/client/personal-tokens';
import type {PersonalToken} from '../../lib/game/personal-tokens';

export default function PersonalTokenPicker({targets,canCreate,selected,pending,error,onApply}:{
 targets:{id:string;name:string}[];
 canCreate:boolean;
 selected?:string;
 pending:boolean;
 error:string;
 onApply:(libraryId:string,targetId?:string)=>void;
}){
 const [tokens,setTokens]=useState<PersonalToken[]|null>(null);
 const [libraryId,setLibraryId]=useState('');
 const [targetId,setTargetId]=useState(canCreate?'':selected??(targets.length===1?targets[0].id:''));
 const [loadError,setLoadError]=useState('');

 useEffect(()=>{
  const controller=new AbortController();
  getPersonalTokens(controller.signal).then(tokens=>{setTokens(tokens);setLibraryId(tokens[0]?.id??'');})
   .catch(error=>{if(!controller.signal.aborted)setLoadError(error.message);});
  return ()=>controller.abort();
 },[]);

 if(loadError)return <p className="form-error" role="alert">{loadError}</p>;
 if(tokens===null)return <p className="muted">Загружаем токены…</p>;
 if(!tokens.length)return <><p>Сначала создай токен в личном кабинете.</p><Link className="secondary" href="/account?view=tokens">Открыть личную библиотеку</Link></>;
 if(!canCreate&&!targets.length)return <p>Чтобы использовать свой токен, попроси ведущего назначить тебе персонажа на этой сцене.</p>;
 const token=tokens.find(token=>token.id===libraryId);
 const validTarget=targetId?targets.some(target=>target.id===targetId):canCreate;

 return <form className="personal-token-picker" onSubmit={e=>{
  e.preventDefault();
  if(token&&validTarget&&!pending)onApply(token.id,targetId||undefined);
 }}>
  <div className="personal-token-picker-choice">
   {token&&<PersonalTokenThumbnail token={token}/>}
   <label>Личный токен<select value={libraryId} disabled={pending} onChange={e=>setLibraryId(e.target.value)}>
    {tokens.map(token=><option key={token.id} value={token.id}>{token.name}</option>)}
   </select></label>
  </div>
  <label>Персонаж на сцене<select value={targetId} disabled={pending} onChange={e=>setTargetId(e.target.value)}>
   {canCreate?<option value="">Новый токен</option>:<option value="" disabled>Выбери персонажа</option>}
   {targets.map(target=><option key={target.id} value={target.id}>{target.name}</option>)}
  </select></label>
  {error&&<p className="form-error" role="alert">{error}</p>}
  <div className="modal-actions">
   <button type="submit" className="primary" disabled={pending||!token||!validTarget}>{targetId?'Применить внешний вид':'Добавить на сцену'}</button>
  </div>
 </form>;
}
