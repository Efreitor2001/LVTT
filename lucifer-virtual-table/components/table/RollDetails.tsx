import {Sparkles,TriangleAlert} from 'lucide-react';
import {naturalRoll,naturalRollLabels,type NaturalRoll} from '../../lib/game/roll-display';
import type {RollResult} from '../../lib/game/types';

export function NaturalRollBadges({results}:{results:NaturalRoll[]}){
 if(!results.length)return null;
 return <span className="natural-roll-badges">{results.map(result=>{
  const Icon=result==='high'?Sparkles:TriangleAlert;
  return <span className="natural-roll-badge" data-natural={result} key={result}><Icon size={14} aria-hidden="true"/>{naturalRollLabels[result]}</span>;
 })}</span>;
}

export function RollFaces({roll,limit=60}:{roll:RollResult;limit?:number}){
 const faces=roll.groups.flatMap((group,gi)=>group.items.map((item,i)=>{
  const natural=naturalRoll(group,item);
  const status=item.rerolled?'Переброс':item.dropped?'Отброшен':item.exploded?'Взрыв':null;
  const description=[group.notation,status,natural?naturalRollLabels[natural]:null].filter(Boolean).join(' · ');
  return <span key={gi+'-'+i} className={[item.dropped?'dropped':'',item.exploded?'exploded':''].join(' ').trim()}
   title={description} data-natural={natural}>{item.label}</span>;
 }));
 return <div className="rolled-faces">{faces.slice(0,limit)}{faces.length>limit&&<small>…</small>}</div>;
}
