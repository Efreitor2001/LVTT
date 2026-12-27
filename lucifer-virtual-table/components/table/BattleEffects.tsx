'use client';
import {useEffect,useLayoutEffect,useRef,useState,type RefObject} from 'react';
import {deathSaves} from '../../lib/game/vitality';
import {Finisher2D} from './Finisher2D';
import type {AreaTemplate,CombatEffect} from '../../lib/game/combat-types';
import type {Scene,Token} from '../../lib/game/types';
import {buildZones,prepareCue,resultLabel,tokenStatusCues} from './battle-fx-scene';
import {fxWindow,impactTime,paintCue,paintStatus,paintZone,reducedFxWindow,type FxBrush,type FxPoint} from './battle-fx-art';
import {groundFloor} from '../../lib/game/floors';
import {finisherSeconds} from './finisher-art';
import {tokenBadges} from './token-status';

export function AreaOutline({area,color,label}:{area:AreaTemplate;color:string;label?:string}){
 return <g className="ability-area" data-area-shape={area.shape} pointerEvents="none" style={{color}}>
  {area.points?<polygon points={area.points.map(p=>p.x+','+p.y).join(' ')}/>:<circle cx={area.origin.x} cy={area.origin.y} r={area.size}/>}
  <circle className="ability-origin" cx={area.origin.x} cy={area.origin.y} r="6"/>
  {label&&<text x={area.origin.x+14} y={area.origin.y-15}>{label}</text>}
 </g>;
}

export function BattleFinishers({effects,tokens}:{effects:CombatEffect[];tokens:Token[]}){
 const [now,setNow]=useState(Date.now),[reduced,setReduced]=useState(true);
 const end=Math.max(0,...effects.filter(effect=>effect.results.some(res=>res.finisher)).map(effect=>effect.createdAt+finisherSeconds*1000));
 useEffect(()=>{
  const query=matchMedia('(prefers-reduced-motion: reduce)'),change=()=>setReduced(query.matches);
  change();query.addEventListener('change',change);
  return()=>query.removeEventListener('change',change);
 },[]);
 useEffect(()=>{
  if(end<=Date.now())return;
  const timer=setTimeout(()=>setNow(Date.now()),end-Date.now()+15);
  return()=>clearTimeout(timer);
 },[end]);
 if(reduced||end<=now)return null;
 return <g pointerEvents="none" aria-hidden="true">{effects.slice(-6).map(effect=>effect.results.flatMap(result=>{
  const token=tokens.find(t=>t.id===result.id);
  return result.finisher&&token&&deathSaves(token)?.status==='dead'&&effect.createdAt+finisherSeconds*1000>now
   ?[<g key={effect.id+':'+result.id} transform={'translate('+token.x+' '+token.y+')'}>
     <Finisher2D id={result.finisher} createdAt={effect.createdAt}/>
    </g>]:[];
 }))}</g>;
}

type Props={effects:CombatEffect[];tokens:Token[];scene:Scene;location:Scene;anchor:RefObject<SVGGElement|null>};
const y=(p:FxPoint)=>p[1]-p[2]*.38;

export default function BattleEffects(props:Props){
 const canvas=useRef<HTMLCanvasElement>(null),latest=useRef(props),refresh=useRef<(()=>void)|null>(null);
 useLayoutEffect(()=>{latest.current=props;refresh.current?.();});
 useEffect(()=>{
  const layer=canvas.current,ctx=layer?.getContext('2d');
  if(!layer||!ctx)return;
  const surface=layer,context=ctx;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)'),stamps=new Map<string,HTMLCanvasElement>();
  let frame=0,layerWidth=0,layerHeight=0,previous=0,dirty=true;
  let zones=buildZones(latest.current.location,latest.current.scene.viewFloorId??groundFloor);
  let statuses=tokenStatusCues(latest.current.tokens,latest.current.scene);
  let tacticalTokens:{x:number;y:number;badgeCount:number}[]=[];
  let zoneSource:Scene['floorZones'],lastFloor:string|undefined,signature='';
  const cues=new Map<string,ReturnType<typeof prepareCue>>();
  function invalidate(){
   if(!frame&&!document.hidden)frame=requestAnimationFrame(draw);
  }
  function wake(){dirty=true;invalidate();}
  function resize(){
   const ratio=Math.min(devicePixelRatio||1,1.75);
   layerWidth=surface.clientWidth;layerHeight=surface.clientHeight;
   const w=Math.round(layerWidth*ratio),h=Math.round(layerHeight*ratio);
   if(surface.width!==w||surface.height!==h){surface.width=w;surface.height=h;}
   wake();
  }
  function stamp(color:string){
   const cached=stamps.get(color);
   if(cached)return cached;
   const bitmap=document.createElement('canvas');bitmap.width=96;bitmap.height=96;
   const painter=bitmap.getContext('2d')!,gradient=painter.createRadialGradient(48,48,0,48,48,48);
   gradient.addColorStop(0,color+'e5');gradient.addColorStop(.2,color+'aa');
   gradient.addColorStop(.48,color+'48');gradient.addColorStop(.8,color+'10');gradient.addColorStop(1,color+'00');
   painter.fillStyle=gradient;painter.fillRect(0,0,96,96);stamps.set(color,bitmap);return bitmap;
  }
  const brush:FxBrush={
   line(from,to,width,color,alpha){
    if(alpha<=.01)return;
    context.strokeStyle=color;context.lineWidth=width;context.globalAlpha=alpha;
    context.beginPath();context.moveTo(from[0],y(from));context.lineTo(to[0],y(to));context.stroke();
   },
   glow(p,radius,color,alpha){
    if(alpha<=.01||radius<=0)return;
    context.globalAlpha=alpha;context.drawImage(stamp(color),p[0]-radius,y(p)-radius,radius*2,radius*2);
   },
  };
  const tokenMask=document.createElement('canvas');
  tokenMask.width=tokenMask.height=110;
  const maskContext=tokenMask.getContext('2d')!;
  const rim=maskContext.createRadialGradient(55,55,0,55,55,55);
  rim.addColorStop(0,'#000b');rim.addColorStop(.54,'#000c');
  rim.addColorStop(.75,'#000f');rim.addColorStop(.83,'#000e');rim.addColorStop(1,'#0000');
  maskContext.fillStyle=rim;maskContext.fillRect(0,0,110,110);
  function protectTokenReadout(){
   context.globalCompositeOperation='destination-out';
   for(const token of tacticalTokens){
    context.globalAlpha=1;
    context.drawImage(tokenMask,token.x-55,token.y-55);
    context.fillStyle='#000';context.globalAlpha=.96;
    context.beginPath();
    context.roundRect(token.x-65,token.y+46,130,25,6);
    if(token.badgeCount){
     const height=token.badgeCount*18;
     context.roundRect(token.x+49,token.y-height/2-1,19,height+2,5);
    }
    context.fill();
   }
   context.globalCompositeOperation='source-over';
  }
  function draw(moment:number){
   frame=0;
   const p=latest.current,quiet=reduced.matches,stamp=Date.now(),floor=p.scene.viewFloorId??groundFloor;
   const ageLimit=quiet?reducedFxWindow:fxWindow;
   const active=p.effects.filter(effect=>stamp-effect.createdAt<ageLimit).slice(-6);
   if(dirty){
    if(zoneSource!==p.location.floorZones||lastFloor!==floor){
     const key=JSON.stringify([floor,p.location.floorZones,p.location.mapRevision,p.scene.mapRevision]);
     if(signature!==key){signature=key;zones=buildZones(p.location,floor);}
     zoneSource=p.location.floorZones;lastFloor=floor;
    }
    statuses=tokenStatusCues(p.tokens,p.scene);
    tacticalTokens=p.tokens.map(token=>({x:token.x,y:token.y,badgeCount:Math.min(5,tokenBadges(token).length)}));
    const visible=new Set(active.map(effect=>effect.id));
    for(const id of cues.keys())if(!visible.has(id))cues.delete(id);
    for(const effect of active)if(!cues.has(effect.id))cues.set(effect.id,prepareCue(effect,p.tokens,p.scene));
   }
   const ambient=zones.length>0||statuses.length>0;
   if(!dirty&&!active.length&&ambient&&!quiet&&moment-previous<41){invalidate();return;}
   dirty=false;previous=moment;
   const matrix=p.anchor.current?.getScreenCTM();
   context.setTransform(1,0,0,1,0,0);context.clearRect(0,0,surface.width,surface.height);
   if(!matrix||!layerWidth||!layerHeight)return;
   const {left,top}=surface.getBoundingClientRect(),rx=surface.width/layerWidth,ry=surface.height/layerHeight;
   context.setTransform(matrix.a*rx,matrix.b*ry,matrix.c*rx,matrix.d*ry,(matrix.e-left)*rx,(matrix.f-top)*ry);
   context.lineCap='round';context.lineJoin='round';
   for(const zone of zones)paintZone(brush,zone,moment/1000,quiet);
   for(const status of statuses)paintStatus(brush,status,moment/1000,quiet);
   for(const effect of active){
    const cue=cues.get(effect.id);if(!cue)continue;
    const age=Math.max(0,stamp-effect.createdAt);
    paintCue(brush,cue,age,quiet);
   }
   if(active.length||ambient)protectTokenReadout();
   for(const effect of active){
    const cue=cues.get(effect.id);if(!cue)continue;
    const age=Math.max(0,stamp-effect.createdAt);
    const progress=(age-(quiet?50:impactTime(cue.profile.style)))/(quiet?875:1450);
    if(progress<0||progress>1)continue;
    for(const result of effect.results.slice(0,12)){
     const token=p.tokens.find(item=>item.id===result.id),label=resultLabel(result,effect.kind);
     if(!token||!label)continue;
     const large=label.text.length<5,pointY=token.y-59-(quiet?0:29*progress);
     context.globalAlpha=Math.min(1,progress*12,(1-progress)*3.2);
     context.font=(result.critical?'800 ':'700 ')+(large?(result.critical?37:30):15)+'px system-ui, sans-serif';
     context.textAlign='center';context.textBaseline='middle';
     context.strokeStyle='#17121f';context.lineWidth=large?4.2:3;context.strokeText(label.text,token.x,pointY);
     context.fillStyle=label.color;context.fillText(label.text,token.x,pointY);
    }
   }
   surface.dataset.activeStyles=[...new Set(active.map(effect=>cues.get(effect.id)?.profile.style).filter(Boolean))].join(' ');
   if(surface.dataset.motion!==(quiet?'reduced':'full'))surface.dataset.motion=quiet?'reduced':'full';
   if(active.length||ambient&&!quiet)invalidate();
  }
  function visibility(){
   if(document.hidden){cancelAnimationFrame(frame);frame=0;}else wake();
  }
  refresh.current=wake;
  const observer=new ResizeObserver(resize);observer.observe(surface);resize();
  document.addEventListener('visibilitychange',visibility);
  reduced.addEventListener('change',wake);
  return()=>{
   refresh.current=null;cancelAnimationFrame(frame);observer.disconnect();
   document.removeEventListener('visibilitychange',visibility);reduced.removeEventListener('change',wake);
  };
 },[]);
 return <canvas ref={canvas} className="battle-effects board-fx" aria-hidden="true"/>;
}
