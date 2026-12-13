'use client';
import {useEffect,useState} from 'react';
import type {AreaTemplate,CombatEffect} from '../../lib/game/combat-types';
import type {Token} from '../../lib/game/types';
export function AreaOutline({area,color,label}:{area:AreaTemplate;color:string;label?:string}){
 return <g className="ability-area" data-area-shape={area.shape} pointerEvents="none" style={{color}}>
 {area.points?<polygon points={area.points.map(p=>p.x+','+p.y).join(' ')}/>:<circle cx={area.origin.x} cy={area.origin.y} r={area.size}/>}
 <circle className="ability-origin" cx={area.origin.x} cy={area.origin.y} r="6"/>
 {label&&<text x={area.origin.x+14} y={area.origin.y-15}>{label}</text>}
 </g>;
}
export default function BattleEffects({effects,tokens,scale}:{effects:CombatEffect[];tokens:Token[];scale:number}){
 const [now,setNow]=useState(()=>Date.now());
 useEffect(()=>{const first=requestAnimationFrame(()=>setNow(Date.now()));if(!effects.some(e=>Date.now()-e.createdAt<2600))return;const timer=setInterval(()=>setNow(Date.now()),40);const finish=setTimeout(()=>clearInterval(timer),2800);return()=>{cancelAnimationFrame(first);clearInterval(timer);clearTimeout(finish);};},[effects]);
 return <g className="battle-effects" pointerEvents="none">{effects.filter(e=>now-e.createdAt<2600&&!['death-save','first-aid'].includes(e.kind)).map(effect=>{
  const targets=effect.targetIds.map(id=>tokens.find(t=>t.id===id)).filter((t):t is Token=>!!t),radius=Math.max(55,effect.radius*scale),healing=effect.kind==='healing',lightning=effect.kind==='lightning',shield=effect.kind==='shield';
  return <g key={effect.id} style={{color:effect.color}}><defs><radialGradient id={'blast-'+effect.id}><stop stopColor={effect.color} stopOpacity=".8"/><stop offset=".45" stopColor={effect.color} stopOpacity=".28"/><stop offset="1" stopColor={effect.color} stopOpacity="0"/></radialGradient><filter id={'glow-'+effect.id} x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="5"/></filter></defs>
   {effect.area&&<AreaOutline area={effect.area} color={effect.color}/>}{!healing&&!shield&&<g className="fx-projectile">{lightning?<path d={'M '+effect.from.x+' '+effect.from.y+' L '+((effect.from.x+effect.to.x)/2-35)+' '+((effect.from.y+effect.to.y)/2+25)+' l 40 -20 L '+effect.to.x+' '+effect.to.y} fill="none" stroke={effect.color} strokeWidth="9"/>:<><line x1={effect.from.x} y1={effect.from.y} x2={effect.to.x} y2={effect.to.y} stroke={effect.color} strokeWidth={effect.kind==='slash'?9:15} strokeLinecap="round" filter={'url(#glow-'+effect.id+')'}/><line x1={effect.from.x} y1={effect.from.y} x2={effect.to.x} y2={effect.to.y} stroke="#fff4d6" strokeWidth="3" strokeLinecap="round"/></>}</g>}
   {!effect.area&&<g transform={'translate('+effect.to.x+' '+effect.to.y+')'}><g className={shield?'fx-ward':'fx-impact'}><circle r={radius} fill={'url(#blast-'+effect.id+')'}/><circle r={radius*.72} fill="none" stroke={effect.color} strokeWidth="5"/><circle r={radius*.95} fill="none" stroke={effect.color} strokeOpacity=".45" strokeWidth="2" strokeDasharray="15 8"/>{Array.from({length:16},(_,i)=>{const angle=i*Math.PI/8;return <line key={i} x1={Math.cos(angle)*radius*.5} y1={Math.sin(angle)*radius*.5} x2={Math.cos(angle)*radius*(1.1+(i%3)*.15)} y2={Math.sin(angle)*radius*(1.1+(i%3)*.15)} stroke={effect.color} strokeWidth={i%2?3:6} strokeLinecap="round"/>;})}{healing&&<path d="M -22 0 H 22 M 0 -22 V 22" stroke="#e4ffe7" strokeWidth="10" strokeLinecap="round"/>}</g></g>}
   {effect.results.map(result=>{const target=targets.find(t=>t.id===result.id);if(!target)return null;return <g key={result.id} transform={'translate('+target.x+' '+target.y+')'}><text className="fx-number" textAnchor="middle" y="-45" fill={result.amount<0?'#b7ffd0':result.critical?'#ffd375':'#fff0df'} fontSize={result.critical?46:36} fontWeight="700">{!result.hit?'ПРОМАХ':result.amount<0?'+'+(-result.amount):result.amount>0?'−'+result.amount:'ЭФФЕКТ'}</text>{result.critical&&<text className="fx-critical" textAnchor="middle" y="-82" fill="#ffd375" fontSize="16" letterSpacing="3">КРИТИЧЕСКОЕ!</text>}</g>;})}
  </g>;
 })}</g>;
}
