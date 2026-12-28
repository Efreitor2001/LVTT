import {useLayoutEffect,useRef,useState} from 'react';
import {effectVisual} from '../../lib/game/combat-visuals';
import type {CombatEffect} from '../../lib/game/combat-types';
import type {Token} from '../../lib/game/types';
import {impactTime} from './battle-fx-art';
import {readTokenHealth,type PresentedHealth} from './token-health';

type Hold={health:PresentedHealth;effectId:string;until:number};
type Snapshot={scope:string;effects:Set<string>;health:Map<string,PresentedHealth>;holds:Map<string,Hold>};
const equal=(a:PresentedHealth|undefined,b:PresentedHealth|undefined)=>a?.hp===b?.hp&&a?.max===b?.max&&a?.dead===b?.dead;

// This clock only stages already-visible health on the map. The rules and the sheet use the latest token immediately.
export function useCombatHealth(scope:string,tokens:Token[],effects:CombatEffect[],held:string|undefined,d20:boolean){
 const previous=useRef<Snapshot>(null),[shown,setShown]=useState<ReadonlyMap<string,PresentedHealth>>(()=>new Map());
 useLayoutEffect(()=>{
  const media=matchMedia('(prefers-reduced-motion: reduce)'),now=Date.now();
  const old=previous.current?.scope===scope?previous.current:null;
  const health=new Map(tokens.map(token=>[token.id,readTokenHealth(token,d20)]));
  const byId=new Map(effects.map(effect=>[effect.id,effect]));
  const holds=new Map<string,Hold>();
  if(old&&!media.matches){
   for(const [id,hold] of old.holds){
    const effect=byId.get(hold.effectId);
    if(!effect||!health.has(id))continue;
    const until=effect.id===held?Infinity:effect.createdAt+impactTime(effectVisual(effect).style);
    if(until>now)holds.set(id,{...hold,until});
   }
   for(const effect of effects){
    if(old.effects.has(effect.id))continue;
    const until=effect.id===held?Infinity:effect.createdAt+impactTime(effectVisual(effect).style);
    if(until<=now)continue;
    for(const result of effect.results){
     const id=result.id,before=old.health.get(id),after=health.get(id);
     if(!before||!after||equal(before,after))continue;
     const pending=holds.get(id);
     if(!pending||until>=pending.until)holds.set(id,{health:pending?.health??before,until,effectId:effect.id});
    }
   }
  }
  previous.current={scope,effects:new Set(byId.keys()),health,holds};
  let frame=0;
  function publish(){
   const at=Date.now();
   for(const [id,hold] of holds)if(hold.until<=at||media.matches)holds.delete(id);
   const next=new Map([...holds].map(([id,hold])=>[id,hold.health]));
   setShown(current=>current.size===next.size&&[...current].every(([id,value])=>equal(value,next.get(id)))?current:next);
  }
  function tick(){
   frame=0;
   if([...holds.values()].some(hold=>hold.until<=Date.now()))publish();
   if([...holds.values()].some(hold=>Number.isFinite(hold.until)))frame=requestAnimationFrame(tick);
  }
  // The first presentation must be committed before the browser paints the updated room snapshot.
  publish();
  if([...holds.values()].some(hold=>Number.isFinite(hold.until)))frame=requestAnimationFrame(tick);
  media.addEventListener('change',publish);
  return()=>{cancelAnimationFrame(frame);media.removeEventListener('change',publish);};
 },[scope,tokens,effects,held,d20]);
 return shown;
}
