'use client';
import {useEffect,useState} from 'react';
import {Pencil,Plus,Trash2,Upload} from 'lucide-react';
import {uploadPersonalAsset} from '../../lib/client/assets';
import {deletePersonalToken,getPersonalTokens,savePersonalToken} from '../../lib/client/personal-tokens';
import {assetUploads} from '../../lib/game/assets';
import {tokenAssetKinds,type PersonalToken,type TokenAssetKind} from '../../lib/game/personal-tokens';
import PersonalTokenThumbnail from './PersonalTokenThumbnail';

const assetFields={portrait:'portraitAsset',model:'modelAsset'} as const;
const assetLabels={portrait:'Загрузить портрет',model:'Загрузить GLB'};
type SelectedFiles=Partial<Record<TokenAssetKind,File>>;

export default function PersonalTokens(){
 const [tokens,setTokens]=useState<PersonalToken[]|null>(null);
 const [draft,setDraft]=useState<PersonalToken|null>(null),[files,setFiles]=useState<SelectedFiles>({});
 const [busy,setBusy]=useState(false),[progress,setProgress]=useState('');
 const [error,setError]=useState(''),[notice,setNotice]=useState(''),[confirmDelete,setConfirmDelete]=useState<string|null>(null);

 useEffect(()=>{
  const controller=new AbortController();
  getPersonalTokens(controller.signal).then(setTokens).catch(error=>{if(!controller.signal.aborted)setError(error.message);});
  return ()=>controller.abort();
 },[]);

 function edit(token?:PersonalToken){
  setDraft(token??{id:crypto.randomUUID(),name:'',portraitAsset:null,modelAsset:null,modelHeight:null});
  setFiles({});
  setConfirmDelete(null);
  setNotice('');
  setError('');
 }

 function chooseFile(kind:TokenAssetKind,file:File){
  const spec=assetUploads[kind];
  if(!file.size||file.size>spec.limit){
   setError(!file.size?'Файл пуст':'Превышен размер файла. '+spec.hint);
   return;
  }
  setError('');
  setFiles(previous=>({...previous,[kind]:file}));
 }

 async function save(){
  if(!draft||!draft.name.trim()||busy)return;
  setBusy(true);setError('');setNotice('');
  let prepared=draft;
  try{
   for(const kind of tokenAssetKinds){
    const file=files[kind];
    if(!file)continue;
    const label=kind==='portrait'?'Портрет':'3D-модель';
    setProgress(label+' · 0%');
    const asset=await uploadPersonalAsset(file,kind,percent=>setProgress(label+' · '+percent+'%'));
    prepared={...prepared,[assetFields[kind]]:asset.url};
    setDraft(prepared);
    setFiles(previous=>({...previous,[kind]:undefined}));
   }
   const token=await savePersonalToken(prepared);
   setTokens(previous=>[token,...(previous??[]).filter(t=>t.id!==token.id)]);
   setDraft(null);
   setNotice('Токен сохранён');
  }catch(error){
   setError((error as Error).message);
  }finally{
   setBusy(false);setProgress('');
  }
 }

 async function remove(id:string){
  setBusy(true);setError('');setNotice('');
  try{
   await deletePersonalToken(id);
   setTokens(previous=>previous?.filter(token=>token.id!==id)??[]);
   setConfirmDelete(null);
   setNotice('Токен удалён из библиотеки');
  }catch(error){
   setError((error as Error).message);
  }finally{
   setBusy(false);
  }
 }

 return <section className="personal-tokens" aria-label="Личная библиотека токенов">
  {notice&&<p role="status" className="account-notice">{notice}</p>}
  {error&&<p role="alert" className="form-error">{error}</p>}
  {!draft&&<button type="button" className="primary" disabled={busy} onClick={()=>edit()}><Plus size={17}/>Новый токен</button>}
  {draft&&<form className="personal-token-form" onSubmit={e=>{e.preventDefault();void save();}}>
   <label>Название токена<input required maxLength={100} value={draft.name} disabled={busy}
    onChange={e=>setDraft({...draft,name:e.target.value})}/></label>
   <div className="personal-token-files">
    {tokenAssetKinds.map(kind=>{
     const field=assetFields[kind],attached=draft[field],file=files[kind];
     return <div key={kind}>
      <label>{assetLabels[kind]}<small>{assetUploads[kind].hint}</small>
       <input type="file" accept={assetUploads[kind].accept} disabled={busy} onChange={e=>{
        const file=e.currentTarget.files?.[0];
        e.currentTarget.value='';
        if(file)chooseFile(kind,file);
       }}/>
      </label>
      {(file||attached)&&<div className="personal-token-file-status">
       <span>{file?.name??'Файл загружен'}</span>
       <button className="icon-button" type="button" aria-label={kind==='portrait'?'Убрать портрет':'Убрать 3D-модель'}
        disabled={busy} onClick={()=>{
         setFiles({...files,[kind]:undefined});
         setDraft({...draft,[field]:null});
        }}><Trash2 size={15}/></button>
      </div>}
     </div>;
    })}
   </div>
   {(draft.modelAsset||files.model)&&<label>Высота 3D-модели <small>Единицы сцены</small>
    <input type="number" min={.1} max={20} step={.01} disabled={busy} value={draft.modelHeight??''}
     onChange={e=>setDraft({...draft,modelHeight:e.target.value===''?null:e.target.valueAsNumber})}/>
   </label>}
   <div className="personal-token-actions">
    {progress&&<span role="status"><Upload size={15}/>{progress}</span>}
    <button type="button" className="secondary" disabled={busy} onClick={()=>{setDraft(null);setError('');}}>Отмена</button>
    <button type="submit" className="primary" disabled={busy||!draft.name.trim()}>{busy?'Сохранение…':'Сохранить токен'}</button>
   </div>
  </form>}
  {tokens===null&&!error&&<p className="muted">Загружаем токены…</p>}
  {tokens?.length===0&&!draft&&<p className="muted">В библиотеке пока пусто.</p>}
  {!!tokens?.length&&<ul className="personal-token-grid">
   {tokens.map(token=><li key={token.id} className="personal-token-card">
    <PersonalTokenThumbnail token={token}/>
    <div className="personal-token-description">
     <strong>{token.name}</strong>
     {token.modelAsset&&<small>3D-модель</small>}
    </div>
    {confirmDelete===token.id
     ? <div className="personal-token-delete">
      <button type="button" className="secondary" disabled={busy} onClick={()=>setConfirmDelete(null)}>Отмена</button>
      <button type="button" className="danger-button" disabled={busy} onClick={()=>void remove(token.id)}>Удалить из библиотеки</button>
     </div>
     : <div className="personal-token-card-actions">
      <button type="button" className="icon-button" aria-label={'Изменить '+token.name} title="Изменить" disabled={busy||!!draft} onClick={()=>edit(token)}><Pencil size={16}/></button>
      <button type="button" className="icon-button" aria-label={'Удалить '+token.name} title="Удалить" disabled={busy||!!draft} onClick={()=>setConfirmDelete(token.id)}><Trash2 size={16}/></button>
     </div>}
   </li>)}
  </ul>}
 </section>;
}
