'use client';
import {useEffect,useState} from 'react';
import {BookOpen,Download,History,Trash2,Upload} from 'lucide-react';
import {addLibraryMap,libraryMaps,packMap,readMapPackage,removeLibraryMap} from '../../lib/client/map-package';
import {responseJson} from '../../lib/client/http';
import {mapSnapshotSchema,type MapSnapshot} from '../../lib/game/map-document';

type Version={revision:number;createdAt:number};
type Library=Awaited<ReturnType<typeof libraryMaps>>;
type Mode='files'|'history'|'library';
const date=new Intl.DateTimeFormat('ru-RU',{dateStyle:'short',timeStyle:'short'});

export function downloadMap(blob:Blob,name:string) {
 const url=URL.createObjectURL(blob),link=document.createElement('a');
 link.href=url;link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}

export default function MapEditorDocuments({worldId,sceneId,floorId,title,scope,revision,snapshot,upload,replace,notify,exportImage,pngDouble}: {
 worldId:string;sceneId:string;floorId?:string;title:string;scope:string;revision:number;snapshot:MapSnapshot;upload:(file:File)=>Promise<string|null>;
 replace:(snapshot:MapSnapshot)=>void;notify:(text:string)=>void;exportImage:(png:boolean)=>Promise<void>;pngDouble:boolean;
}){
 const [mode,setMode]=useState<Mode|null>(null),[versions,setVersions]=useState<{revision:number;items:Version[]}|null>(null);
 const [library,setLibrary]=useState<Library|null>(null),[name,setName]=useState(title),[busy,setBusy]=useState(false);
 const [loadError,setLoadError]=useState('');
 const route='/api/worlds/'+worldId+'/map-versions?'+new URLSearchParams({scene:sceneId,...(floorId?{floor:floorId}:{})});
 useEffect(()=>{
  if(mode!=='history'&&mode!=='library')return;
  let cancelled=false;
  if(mode==='history')fetch(route,{cache:'no-store'}).then(responseJson<{versions:Version[]}>).then(data=>{if(!cancelled)setVersions({revision,items:data.versions});}).catch(error=>{if(!cancelled)setLoadError(error.message);});
  else libraryMaps(scope).then(data=>{if(!cancelled)setLibrary(data);}).catch(()=>{if(!cancelled)setLoadError('Не удалось открыть локальную библиотеку');});
  return()=>{cancelled=true;};
 },[mode,revision,route,scope]);

 async function run(action:()=>Promise<void>){
  setBusy(true);
  try{await action();}catch(error){notify(error instanceof Error?error.message:'Не удалось обработать карту');}
  finally{setBusy(false);}
 }
 function open(next:Mode){setLoadError('');setMode(mode===next?null:next);}
 function fromFile(file:Blob){return run(async()=>{replace(await readMapPackage(file,upload));setMode(null);notify('Карта загружена в черновик');});}
 function exportZip(){return run(async()=>downloadMap(await packMap(snapshot),'lucifer-map.zip'));}

 return <div className="editor-documents" aria-label="Файлы и версии карты">
  <button className={'secondary'+(mode==='files'?' active':'')} type="button" onClick={()=>open('files')} aria-expanded={mode==='files'}><Download size={14}/>Файлы</button>
  {worldId!=='demo'&&<button className={'secondary'+(mode==='history'?' active':'')} type="button" onClick={()=>open('history')} aria-expanded={mode==='history'}><History size={14}/>Версии</button>}
  <button className={'secondary'+(mode==='library'?' active':'')} type="button" onClick={()=>open('library')} aria-expanded={mode==='library'}><BookOpen size={14}/>Библиотека</button>
  <button className="secondary editor-png" type="button" onClick={()=>void exportImage(true)} disabled={busy}>{pngDouble?'PNG ×2':'PNG'}</button>
  {mode&&<div className="editor-document-panel" onKeyDown={event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();setMode(null);}}}>
   {loadError&&<p role="alert">{loadError}</p>}
   {mode==='files'&&<div className="editor-file-actions">
    <label className="secondary editor-file-button"><Upload size={14}/>Импорт ZIP или JSON<input type="file" aria-label="Импорт карты ZIP или JSON" accept=".zip,.json,application/zip,application/json" disabled={busy} onChange={event=>{const file=event.currentTarget.files?.[0];event.currentTarget.value='';if(file)void fromFile(file);}}/></label>
    <button className="secondary" type="button" disabled={busy} onClick={()=>void exportZip()}><Download size={14}/>Скачать ZIP</button>
    <button className="secondary" type="button" disabled={busy} onClick={()=>downloadMap(new Blob([JSON.stringify({format:'lucifer-map',version:2,...snapshot},null,2)],{type:'application/json'}),'lucifer-map.json')}>Скачать JSON</button>
    <button className="secondary" type="button" disabled={busy} onClick={()=>void exportImage(false)}>Скачать SVG</button>
   </div>}
   {mode==='history'&&!loadError&&(versions?.revision!==revision?<p>Загружаем версии…</p>:versions.items.length===0?<p>Версии появятся после публикации.</p>:<ul>
    {versions.items.map(item=><li key={item.revision}><span>Версия {item.revision}<small>{date.format(item.createdAt)}</small></span>
     <button className="secondary" type="button" disabled={busy||revision===item.revision} onClick={()=>void run(async()=>{
      const data=await responseJson<{snapshot:unknown}>(await fetch(route+'&revision='+item.revision));
      replace(mapSnapshotSchema.parse(data.snapshot));setMode(null);notify('Версия открыта в черновике');
     })}>{revision===item.revision?'На столе':'В черновик'}</button></li>)}
   </ul>)}
   {mode==='library'&&!loadError&&<>
    <form onSubmit={event=>{event.preventDefault();void run(async()=>{
     const entry=await addLibraryMap(scope,name.trim()||title,await packMap(snapshot));
     setLibrary(items=>[entry,...(items??[])]);notify('Карта добавлена в библиотеку этого браузера');
    });}}>
     <label>Название шаблона<input value={name} onChange={event=>setName(event.target.value)} maxLength={100}/></label>
     <button className="secondary" disabled={busy||!library}>Добавить в библиотеку</button>
    </form>
    {library?.length===0&&<p>В этом браузере пока нет сохранённых карт.</p>}
    <ul>{library?.map(item=><li key={item.id}><span>{item.name}</span>
     <button className="secondary" type="button" disabled={busy} onClick={()=>void fromFile(item.package)}>Открыть</button>
     <button className="secondary" type="button" title="Удалить шаблон" aria-label={'Удалить шаблон '+item.name} disabled={busy} onClick={()=>void run(async()=>{
      await removeLibraryMap(item.id);setLibrary(items=>items?.filter(value=>value.id!==item.id)??[]);
     })}><Trash2 size={14}/></button></li>)}</ul>
   </>}
   {busy&&<p role="status">Обрабатываем файлы карты…</p>}
  </div>}
 </div>;
}
