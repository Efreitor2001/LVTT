'use client';
import Link from 'next/link';
import {useEffect,useRef,useState} from 'react';
import PersonalTokenThumbnail from '../account/PersonalTokenThumbnail';
import {uploadPersonalAsset} from '../../lib/client/assets';
import {getPersonalTokens,savePersonalToken} from '../../lib/client/personal-tokens';
import {assetUploads} from '../../lib/game/assets';
import type {PersonalToken} from '../../lib/game/personal-tokens';

export default function PersonalTokenPicker({targets,canCreate,selected,fixedTarget,pending,error,onApply}:{
 targets:{id:string;name:string}[];
 canCreate:boolean;
 selected?:string;
 fixedTarget?:{id:string;name:string};
 pending:boolean;
 error:string;
 onApply:(libraryId:string,targetId?:string)=>void;
}){
 const [tokens,setTokens]=useState<PersonalToken[]|null>(null);
 const [libraryId,setLibraryId]=useState('');
 const [targetId,setTargetId]=useState(fixedTarget?.id??(canCreate?'':selected??(targets.length===1?targets[0].id:'')));
 const [loadError,setLoadError]=useState('');
 const [uploading,setUploading]=useState(false),[progress,setProgress]=useState(''),[uploadError,setUploadError]=useState('');
 const [portrait,setPortrait]=useState<File|null>(null),[model,setModel]=useState<File|null>(null);
 const active=useRef(false);

 useEffect(()=>{
  active.current=true;
  const controller=new AbortController();
  getPersonalTokens(controller.signal).then(tokens=>{setTokens(tokens);setLibraryId(tokens[0]?.id??'');})
   .catch(error=>{if(!controller.signal.aborted)setLoadError(error.message);});
  return ()=>{active.current=false;controller.abort();};
 },[]);

 async function uploadAndApply(form:HTMLFormElement){
  const source=portrait??model;
  if(!fixedTarget||!source||uploading||pending)return;
  const name=source.name.replace(/\.[^.]+$/,'').trim().slice(0,100)||fixedTarget.name;
  setUploading(true);setUploadError('');
  try{
   setProgress('Загружаем файлы…');
   const portraitAsset=portrait?await uploadPersonalAsset(portrait,'portrait',percent=>setProgress('Портрет · '+percent+'%')):null;
   if(!active.current)return;
   const modelAsset=model?await uploadPersonalAsset(model,'model',percent=>setProgress('3D-модель · '+percent+'%')):null;
   if(!active.current)return;
   setProgress('Сохраняем в мои токены…');
   const saved=await savePersonalToken({id:crypto.randomUUID(),name,portraitAsset:portraitAsset?.url??null,modelAsset:modelAsset?.url??null,modelHeight:null});
   if(!active.current)return;
   setTokens(previous=>[saved,...(previous??[])]);
   setLibraryId(saved.id);
   form.reset();setPortrait(null);setModel(null);
   onApply(saved.id,fixedTarget.id);
  }catch(error){
   if(active.current)setUploadError(error instanceof Error?error.message:'Не удалось загрузить токен');
  }finally{
   if(active.current){setUploading(false);setProgress('');}
  }
 }

 if(loadError)return <p className="form-error" role="alert">{loadError}</p>;
 if(tokens===null)return <p className="muted">Загружаем токены…</p>;
 if(!tokens.length&&!fixedTarget)return <><p>Сначала создай токен в личном кабинете.</p><Link className="secondary" href="/account?view=tokens">Открыть личную библиотеку</Link></>;
 if(!canCreate&&!targets.length)return <p>Чтобы использовать свой токен, попроси ведущего назначить тебе персонажа на этой сцене.</p>;
 const token=tokens.find(token=>token.id===libraryId);
 const validTarget=targetId?targets.some(target=>target.id===targetId):canCreate;
 const busy=uploading||pending;

 return <div className="personal-token-picker">
 {!!tokens.length&&<form className="personal-token-picker" onSubmit={e=>{
  e.preventDefault();
  if(token&&validTarget&&!busy)onApply(token.id,targetId||undefined);
 }}>
  <div className="personal-token-picker-choice">
   {token&&<PersonalTokenThumbnail token={token}/>}
   <label>Личный токен<select value={libraryId} disabled={busy} onChange={e=>setLibraryId(e.target.value)}>
    {tokens.map(token=><option key={token.id} value={token.id}>{token.name}</option>)}
   </select></label>
  </div>
  {!fixedTarget&&<label>Персонаж на сцене<select value={targetId} disabled={busy} onChange={e=>setTargetId(e.target.value)}>
   {canCreate?<option value="">Новый токен</option>:<option value="" disabled>Выбери персонажа</option>}
   {targets.map(target=><option key={target.id} value={target.id}>{target.name}</option>)}
  </select></label>}
  <div className="modal-actions">
   <button type="submit" className="primary" disabled={busy||!token||!validTarget}>{targetId?'Применить внешний вид':'Добавить на сцену'}</button>
  </div>
 </form>}
 {fixedTarget&&<details className="checkpoint-panel" open={!tokens.length||undefined}>
  <summary>Загрузить новый токен</summary>
  <form className="personal-token-picker" onSubmit={event=>{event.preventDefault();void uploadAndApply(event.currentTarget);}}>
   <label>Изображение токена <small>{assetUploads.portrait.hint}</small>
    <input type="file" accept={assetUploads.portrait.accept} disabled={busy} onChange={event=>setPortrait(event.target.files?.[0]??null)}/>
   </label>
   <label>3D-модель <small>{assetUploads.model.hint}</small>
    <input type="file" accept={assetUploads.model.accept} disabled={busy} onChange={event=>setModel(event.target.files?.[0]??null)}/>
   </label>
   {progress&&<p role="status">{progress}</p>}
   {uploadError&&<p className="form-error" role="alert">{uploadError}</p>}
   <button type="submit" className="secondary" disabled={busy||(!portrait&&!model)}>Сохранить в мои токены и применить</button>
  </form>
 </details>}
 {error&&<p className="form-error" role="alert">{error}</p>}
 </div>;
}
