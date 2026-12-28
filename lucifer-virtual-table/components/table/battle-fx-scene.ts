import {effectVisual,spellVisual} from '../../lib/game/combat-visuals';
import {groundFloor,floorFrame,floorOf,type FloorZone} from '../../lib/game/floors';
import {pointOnFloor,worldPoint,zoneSlice} from '../../lib/game/floor-geometry';
import {sceneDistanceScale} from '../../lib/game/area';
import {conditionKey} from '../../lib/game/srd-ru';
import type {CombatEffect} from '../../lib/game/combat-types';
import type {Scene,Token} from '../../lib/game/types';
import {tokenBadges} from './token-status';
import {fxSeed,type FxCue,type FxPoint,type StatusCue,type ZoneCue} from './battle-fx-art';

const legacyZones:Record<string,string>={
 'лунный луч':'moonbeam','духовные стражи':'spirit-guardians','облако кинжалов':'cloud-of-daggers',
 'смертельное облако':'cloudkill','зловонное облако':'stinking-cloud','туманное облако':'fog-cloud','тьма':'darkness','тишина':'silence',
};
export function zoneProfile(zone:FloorZone){
 const key=zone.spellId?.startsWith('spell:')?zone.spellId.slice(6):legacyZones[zone.name.toLowerCase()];
 const profile=key&&spellVisual(key);
 return profile?{...profile,tone:zone.tone??profile.tone}:{style:'mist',tone:'nature'} as const;
}
export function buildZones(location:Scene,floor:string):ZoneCue[]{
 const frame=floorFrame(location,floor);
 return (location.floorZones??[]).filter(zone=>zone.active).slice(-8).flatMap(zone=>{
  const strips=zoneSlice(location,zone,floor);
  if(!strips.length)return [];
  const world=worldPoint(location,zone),p=pointOnFloor(location,world,floor);
  const bottom=Math.max(0,world.z-frame.z),top=world.z+zone.height-frame.z;
  return [{centre:[p.x,p.y,bottom/frame.scale] as FxPoint,radius:zone.radius/frame.scale,height:Math.max(0,top-bottom)/frame.scale,
   profile:zoneProfile(zone),seed:fxSeed(zone.id),contains:(x:number,y:number)=>strips.some(s=>x>=s.x&&x<=s.x+s.width&&y>=s.y&&y<=s.y+s.height)}];
 });
}
export function tokenStatusCues(tokens:Token[],scene:Scene):StatusCue[]{
 const scale=sceneDistanceScale(scene);
 return tokens.flatMap(token=>{
  if(token.reserve||token.hp<=0)return [];
  const badges=tokenBadges(token);
  const buff=badges.find(badge=>badge.kind==='buff'&&badge.glyph!=='focus'),
   harm=badges.find(badge=>badge.kind==='harm');
  if(!buff&&!harm)return [];
  const binding=token.conditions.some(name=>['restrained','grappled','paralyzed'].includes(conditionKey(name)));
  return [{point:[token.x,token.y,(token.altitude??0)*scale] as FxPoint,buff:buff?.color,harm:harm?.color,binding,seed:fxSeed(token.id)}];
 }).slice(-16);
}

export function prepareCue(effect:CombatEffect,tokens:Token[],scene:Scene):FxCue{
 const scale=sceneDistanceScale(scene),profile=effectVisual(effect),byId=new Map(tokens.map(token=>[token.id,token]));
 const ids=effect.visual?.routes?.length?effect.visual.routes:effect.targetIds;
 const targets=ids.slice(0,12).flatMap(id=>{
  const token=byId.get(id);
  if(!token)return [];
  const result=effect.results.find(item=>item.id===id);
  // A creature can be on a different floor for a large area. Only the current floor has pawn anchors here.
  const point=[token.x,token.y,(token.altitude??0)*scale] as FxPoint;
  return [{point,hit:result?.hit??true,saved:result?.saved,warded:result?.warded}];
 });
 const from=[effect.from.x,effect.from.y,(effect.visual?.fromZ??0)*scale] as FxPoint;
 const to=[effect.to.x,effect.to.y,(effect.visual?.toZ??0)*scale] as FxPoint;
 const centre=effect.area?.points&&profile.style==='lance'?
  effect.area.points.slice(2).reduce((point,p)=>[point[0]+p.x/2,point[1]+p.y/2,point[2]] as FxPoint,[0,0,to[2]] as FxPoint):to;
 return {from,to:centre,area:effect.area,targets,profile,seed:fxSeed(effect.id),count:effect.visual?.routes?.length?targets.length||1:effect.visual?.count??1,
  radius:effect.area?.shape==='sphere'||effect.area?.shape==='cylinder'?effect.area.size:Math.max(47,Math.min(158,effect.radius*scale*.56))};
}

export function visibleFxTokens(tokens:Token[],floor:string,gm:boolean){
 return tokens.filter(token=>(floorOf(token)??groundFloor)===floor&&!token.reserve&&(gm||!token.hidden));
}

export function resultLabel(result:CombatEffect['results'][number],kind:string){
 if(result.warded&&!result.hit)return {text:'ЩИТ',color:'#c8e6ff'};
 if(!result.hit)return result.saved?{text:'СПАСБРОСОК',color:'#c8e6ff'}
  :kind==='death-save'?{text:'ПРОВАЛ',color:'#ffab9b'}:{text:'ПРОМАХ',color:'#e0dbec'};
 if(result.amount<0)return {text:'+'+(-result.amount),color:'#b9f7cc'};
 if(result.amount>0)return {text:'−'+result.amount,color:result.critical?'#ffdc8c':'#fff0de'};
 if(kind==='death-save')return {text:'УСПЕХ',color:'#caf1cc'};
 return null;
}
