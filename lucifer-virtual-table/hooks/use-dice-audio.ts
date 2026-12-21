'use client';

import {useCallback,useEffect,useRef,useState} from 'react';
import type {NaturalRoll} from '../lib/game/roll-display';

const preferenceKey='lvt-dice-sound';
const cues={
 high:{length:1.03,harmonics:[0,1,.5,.36,.23,.19,.11],notes:[
  [0,392,.14,.1],[.15,523.25,.14,.11],[.3,659.25,.15,.12],
  [.46,783.99,.55,.12],[.47,523.25,.54,.065],[.48,659.25,.53,.045],
 ]},
 low:{length:1.28,harmonics:[0,1,.71,.48,.31,.21,.13,.08],notes:[
  [0,233.08,.18,.13,.97],[.21,220,.18,.13,.97],[.42,207.65,.2,.14,.97],[.65,196,.61,.15,.79],
 ]},
} as const;

type DiceAudio={
 context:AudioContext; voices:Set<OscillatorNode>; brass:Partial<Record<NaturalRoll,PeriodicWave>>;
 resuming?:Promise<void>;
};
type Note={at:number;frequency:number;duration:number;volume:number;endFrequency:number;wave?:PeriodicWave};

function playNote(audio:DiceAudio,{at,frequency,duration,volume,endFrequency,wave}:Note){
 const {context,voices}=audio,oscillator=context.createOscillator(),gain=context.createGain(),end=at+duration;
 if(wave)oscillator.setPeriodicWave(wave);else oscillator.type='triangle';
 oscillator.frequency.setValueAtTime(frequency,at);
 if(endFrequency!==frequency)oscillator.frequency.exponentialRampToValueAtTime(endFrequency,end);
 gain.gain.setValueAtTime(.0001,at);
 gain.gain.exponentialRampToValueAtTime(volume,at+(wave ? .025 : .004));
 gain.gain.exponentialRampToValueAtTime(volume*.72,at+duration*.6);
 gain.gain.exponentialRampToValueAtTime(.0001,end);
 oscillator.connect(gain);gain.connect(context.destination);
 oscillator.onended=()=>{voices.delete(oscillator);oscillator.disconnect();gain.disconnect();};
 oscillator.start(at);voices.add(oscillator);oscillator.stop(end);
}

export function useDiceAudio(){
 const [enabled,setEnabled]=useState(true);
 const enabledRef=useRef(true),audioRef=useRef<DiceAudio|null>(null),generation=useRef(0),lastImpact=useRef(-Infinity);

 const unlock=useCallback(()=>{
  if(!enabledRef.current)return;
  try{
   const audio=audioRef.current??={context:new AudioContext(),voices:new Set(),brass:{}};
   if(audio.context.state!=='running'&&!audio.resuming){
    audio.resuming=audio.context.resume().catch(()=>{}).finally(()=>{audio.resuming=undefined;});
   }
  }catch{/* Dice still resolve in browsers without Web Audio. */}
 },[]);

 const stop=useCallback(()=>{
  generation.current++;
  const voices=audioRef.current?.voices;
  if(!voices)return;
  for(const voice of voices)voice.stop();
  voices.clear();
 },[]);

 useEffect(()=>{
  try{
   const saved=localStorage.getItem(preferenceKey)!=='false';
   enabledRef.current=saved;
   // eslint-disable-next-line react-hooks/set-state-in-effect -- Read the browser preference after hydration.
   setEnabled(saved);
  }catch{}
  function onInteract(event:Event){if(event.isTrusted)unlock();}
  const interactions=['pointerup','keydown','click'] as const;
  for(const name of interactions)window.addEventListener(name,onInteract,true);
  return()=>{
   for(const name of interactions)window.removeEventListener(name,onInteract,true);
   stop();
   const audio=audioRef.current;audioRef.current=null;
   if(audio&&audio.context.state!=='closed')void audio.context.close().catch(()=>{});
  };
 },[stop,unlock]);

 function toggle(){
  const next=!enabledRef.current;
  enabledRef.current=next;setEnabled(next);
  try{localStorage.setItem(preferenceKey,String(next));}catch{}
  if(next)unlock();else stop();
 }

 const impact=useCallback((speed:number)=>{
  const audio=audioRef.current,now=performance.now();
  if(!enabledRef.current||audio?.context.state!=='running'||now-lastImpact.current<40)return;
  lastImpact.current=now;
  try{
   playNote(audio,{at:audio.context.currentTime,frequency:130+Math.random()*80,endFrequency:45,duration:.09,volume:Math.min(.065,speed*.007)});
  }catch{/* An unavailable audio device must not interrupt the throw. */}
 },[]);

 const critical=useCallback((results:NaturalRoll[])=>{
  const audio=audioRef.current,request=generation.current;
  if(!results.length||!enabledRef.current||!audio)return;
  function play(){
   if(!audio||audioRef.current!==audio||!enabledRef.current||request!==generation.current||audio.context.state!=='running')return;
   try{
    let at=audio.context.currentTime+.012;
    for(const result of new Set(results)){
     const {notes,harmonics,length}=cues[result];
     const wave=audio.brass[result]??=audio.context.createPeriodicWave(new Float32Array(harmonics.length),Float32Array.from(harmonics));
     for(const [offset,frequency,duration,volume,slide] of notes){
      playNote(audio,{at:at+offset,frequency,duration,volume,endFrequency:frequency*(slide??1),wave});
     }
     at+=length+.08;
    }
   }catch{/* An unavailable audio device must not interrupt the result. */}
  }
  if(audio.context.state==='running')play();else void audio.resuming?.then(play);
 },[]);

 return {enabled,toggle,impact,critical,stop};
}
