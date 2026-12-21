'use client';
import {useEffect,useState} from 'react';
import {mapSnapshotSchema,type MapSnapshot} from '../lib/game/map-document';

type StoredDraft=MapSnapshot&{revision:number};
const equal=(a:MapSnapshot,b:MapSnapshot)=>a===b||JSON.stringify(a)===JSON.stringify(b);

export function useMapDraft(key:string,initial:()=>MapSnapshot,revision:number,onError:(message:string)=>void){
 const [saved,setSaved]=useState(initial),[draft,setDraft]=useState(saved);
 const [base,setBase]=useState(revision),[recovery,setRecovery]=useState<StoredDraft|null>(null);
 const [history,setHistory]=useState<{past:MapSnapshot[];future:MapSnapshot[]}>({past:[],future:[]});
 const dirty=!equal(draft,saved);

 useEffect(()=>{
  try{
   const raw=localStorage.getItem(key);if(!raw)return;
   const stored=JSON.parse(raw),parsed=mapSnapshotSchema.parse({document:stored.document??stored.doc,image:stored.image??''});
   if(!equal(parsed,draft)){
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Recover a previously persisted draft on open.
    setRecovery({...parsed,revision:typeof stored.revision==='number'?stored.revision:base});
   }
  }catch{/* Older or damaged drafts do not affect the published map. */}
  // eslint-disable-next-line react-hooks/exhaustive-deps -- Recovery is read once per editor instance.
 },[key]);

 useEffect(()=>{
  if(!dirty)return;
  function persist(){
   try{localStorage.setItem(key,JSON.stringify({...draft,revision:base}));}
   catch{onError('Черновик не поместился в хранилище браузера. Сохраните карту или экспортируйте ZIP.');}
  }
  const timer=setTimeout(persist,250);
  const onHide=()=>{if(document.hidden)persist();};
  window.addEventListener('pagehide',persist);document.addEventListener('visibilitychange',onHide);
  return()=>{clearTimeout(timer);window.removeEventListener('pagehide',persist);document.removeEventListener('visibilitychange',onHide);};
 },[key,draft,dirty,base,onError]);

 function commit(next:MapSnapshot){
  if(equal(next,draft))return;
  setDraft(next);setHistory(h=>({past:[...h.past.slice(-49),draft],future:[]}));
  if(equal(next,saved))discardRecovery();
 }
 function undo(){
  const previous=history.past.at(-1);if(!previous)return;
  setDraft(previous);setHistory({past:history.past.slice(0,-1),future:[draft,...history.future]});
  if(equal(previous,saved))discardRecovery();
 }
 function redo(){
  const next=history.future[0];if(!next)return;
  setDraft(next);setHistory({past:[...history.past,draft],future:history.future.slice(1)});
  if(equal(next,saved))discardRecovery();
 }
 function discardRecovery(){
  setRecovery(null);
  try{localStorage.removeItem(key);}catch{}
 }
 function restoreRecovery(){if(recovery){commit({document:recovery.document,image:recovery.image});setRecovery(null);}}
 function flush(){
  if(!dirty||recovery)return true;
  try{localStorage.setItem(key,JSON.stringify({...draft,revision:base}));return true;}
  catch{onError('Черновик не сохранился. Опубликуйте карту или экспортируйте ZIP.');return false;}
 }
 function markSaved(next:MapSnapshot,nextRevision:number){
  setSaved(next);setDraft(next);setBase(nextRevision);discardRecovery();
 }
 function reload(next:MapSnapshot,nextRevision:number){
  commit(next);setSaved(next);setBase(nextRevision);discardRecovery();
 }
 return {draft,dirty,base,recovery,restoreRecovery,discardRecovery,commit,undo,redo,canUndo:!!history.past.length,canRedo:!!history.future.length,flush,markSaved,reload};
}
