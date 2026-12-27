'use client';

import {useEffect,useId,useRef,useState} from 'react';
import {Volume2,VolumeX} from 'lucide-react';
import type {useTableAudio} from '../../hooks/use-table-audio';

export function TableAudioControl({audio}:{audio:ReturnType<typeof useTableAudio>}) {
 const root=useRef<HTMLDivElement>(null),trigger=useRef<HTMLButtonElement>(null);
 const panel=useRef<HTMLDivElement>(null);
 const id=useId(),[open,setOpen]=useState(false),[pinned,setPinned]=useState(false);
 const enabled=audio.ready&&!audio.muted;

 function close(){
  setPinned(false);
  setOpen(false);
 }

 useEffect(()=>{
  if(!open)return;
  function onPointerDown(event:PointerEvent){
   if(event.target instanceof Node&&!root.current?.contains(event.target))close();
  }
  document.addEventListener('pointerdown',onPointerDown);
  return ()=>document.removeEventListener('pointerdown',onPointerDown);
 },[open]);

 return <div className="table-audio-control" ref={root}
  onPointerEnter={event=>{if(event.pointerType==='mouse')setOpen(true);}}
  onPointerLeave={event=>{
   if(event.pointerType==='mouse'&&!pinned&&!panel.current?.contains(document.activeElement))close();
  }}
  onBlur={event=>{if(!event.currentTarget.contains(event.relatedTarget))close();}}
  onKeyDown={event=>{
   if(open&&event.key==='Escape'){
    event.preventDefault();event.stopPropagation();close();trigger.current?.focus();
   }
  }}>
  <button type="button" className="icon-button" data-audio-toggle ref={trigger}
   aria-label="Настроить громкость" aria-controls={id} aria-expanded={open}
   onClick={()=>{if(pinned)close();else {setPinned(true);setOpen(true);}}}>
   {enabled&&audio.volume>0?<Volume2 size={18} aria-hidden="true"/>:<VolumeX size={18} aria-hidden="true"/>}
  </button>
  <div ref={panel} className="table-volume-panel" id={id} hidden={!open}>
   <label className="table-volume-label">
    <span>Громкость атмосферы <strong aria-hidden="true">{audio.volume}%</strong></span>
    <input type="range" min={0} max={100} step={1} value={audio.volume} aria-valuetext={audio.volume+'%'}
     onChange={event=>audio.changeVolume(event.currentTarget.valueAsNumber)}/>
   </label>
   <button type="button" className="secondary" data-audio-toggle onClick={audio.toggle}>
    {enabled?'Выключить у себя':'Включить у себя'}
   </button>
  </div>
 </div>;
}
