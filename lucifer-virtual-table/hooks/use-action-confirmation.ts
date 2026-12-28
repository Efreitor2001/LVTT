import {useRef,useState} from 'react';
import {TransferInterrupted} from '../lib/client/http';

type Confirmation = {
 worldId:string;
 label:string;
 phase:'sending'|'accepted'|'unconfirmed';
};

export function useActionConfirmation(worldId:string){
 const [confirmation,setConfirmation]=useState<Confirmation|null>(null);
 const outstanding=useRef<{worldId:string;retry:()=>Promise<unknown>;sending:boolean}|null>(null);
 const blocked=()=>outstanding.current?.worldId===worldId;

 function submit<T>(label:string,send:()=>Promise<T>,fail:(error:unknown)=>void){
  const operation={worldId,retry:async()=>{
   if(operation.sending)return;
   operation.sending=true;
   setConfirmation({worldId,label,phase:'sending'});
   try{
    const result=await send();
    if(outstanding.current===operation){
     outstanding.current=null;
     setConfirmation({worldId,label,phase:'accepted'});
    }
    return result;
   }catch(error){
    if(outstanding.current===operation){
     if(error instanceof TransferInterrupted)setConfirmation({worldId,label,phase:'unconfirmed'});
     else {outstanding.current=null;setConfirmation(null);}
     fail(error);
    }
   }finally{operation.sending=false;}
  },sending:false};
  outstanding.current=operation;
  return operation.retry();
 }

 return {blocked,submit,status:confirmation?.worldId===worldId?confirmation:null,
  retry:()=>{if(blocked())void outstanding.current?.retry();},clear:()=>setConfirmation(null)};
}
