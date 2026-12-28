import {GameError} from './errors';
import {clearConcentration,incapacitated} from './vitality';
import {floorOf} from './floors';
import {feetToScene} from './area';
import {activeCombatToken} from './movement';
import {spatialClear,spatialDistance} from './floor-geometry';
import {rank} from './class-levels';
import type {Scene,Token,WorldState,Member,Command} from './types';
import type {BattleAction} from './combat-types';
import type {SpatialPoint} from './floor-geometry';
import {positionedZone,pulseRule,type GuardianChoices} from './spell-zones';

export function applyMetamagic(t:Token,spell:BattleAction,kind:unknown,combat:boolean){
 if(kind!=='quick'&&kind!=='distant')throw new GameError('Выберите вариант метамагии');
 const level=rank(t,'sorcerer');
 if(level<3||!spell.id.startsWith('spell:')||spell.longCast)throw new GameError('Метамагия недоступна');
 const cost=kind==='quick'?2:1;
 const spent=(t.expended?.['class:sorcery']?.spent??0)+cost;
 if(spent>level)throw new GameError('Не хватает единиц чародейства');
 if(kind==='quick'){
  if(!combat||spell.cost!=='action')throw new GameError('Требуется заклинание с временем накладывания в одно действие');
  spell.cost='bonus';
 }else{
  if(!spell.range)throw new GameError('Дистанцию этого заклинания нельзя увеличить');
  spell.range*=spell.touch?6:2;
 }
 (t.expended??={})['class:sorcery']={spent};
}

const zones:Record<string,[number,number,boolean]>={
 'spirit-guardians':[15,30,true],'cloud-of-daggers':[2.5,5,false],moonbeam:[5,40,false],darkness:[15,30,false],
 'fog-cloud':[20,40,false],cloudkill:[20,40,false],'sleet-storm':[40,20,false],'stinking-cloud':[20,40,false],
 'antilife-shell':[10,20,true],'globe-of-invulnerability':[10,20,false],silence:[20,40,false]
};
export function startMagic(scene:Scene,t:Token,a:BattleAction,point:SpatialPoint,target?:Token,privateTo?:string,guardians?:GuardianChoices){
 const id=a.id.slice(6);
 const duration=id==='hunters-mark'?(a.level>=5?14400:a.level>=3?4800:600):a.durationRounds;
 t.magicDuration=duration;
 if(id==='hunters-mark'){
  if(!target||target.id===t.id)throw new GameError('Выберите цель Метки охотника');
  t.mark=target.id;
 }
 if(!Object.hasOwn(zones,id))return;
 const [radius,height,follow]=zones[id];
 const shape=id==='spirit-guardians'?'sphere':id==='cloud-of-daggers'?'cube':undefined;
 t.spellZone={id:crypto.randomUUID(),name:a.name,floorId:floorOf(point),x:point.x,y:point.y,follow,shape,
  altitude:shape==='cube'?point.altitude:undefined,
  radius:feetToScene(scene,radius*(id==='fog-cloud'?a.level:1)),height:feetToScene(scene,height),spellLevel:a.level};
 if(pulseRule(a.id)){
  const spirit=id==='spirit-guardians';
  t.spellZone.pulse={slot:Math.max(spirit?3:2,a.level),dc:a.saveDC??12,privateTo,
   exempt:spirit?[...new Set(guardians?.exempt??[t.id])]:undefined,damageType:spirit?guardians?.damageType:undefined};
 }
 t.spellZone=positionedZone(t.spellZone,t);
}
export function elapseSpell(scene:Scene,t:Token,rounds:number){
 if(t.magicDuration!==undefined&&t.concentration&&(t.magicDuration-=rounds)<=0)clearConcentration(scene,t);
}
export function maintainSpells(state:WorldState,scene:Scene,remove:(s:WorldState,id:string)=>void){
 const generated=scene.floorZones?.filter(zone=>zone.temporary)??[];
 const objects=scene.tokens.filter(t=>t.spellZone&&t.concentration);
 if(generated.length||objects.length){
  const base=scene.floorZones?.filter(zone=>!zone.temporary)??[];
  for(const t of objects){
   const z=t.spellZone=positionedZone(t.spellZone!,t);
   const {id,name,x,y,floorId,radius,height,shape,altitude}=z;
   base.push({id,name,x,y,floorId,radius,height,shape,altitude,active:true,temporary:true,source:t.id,spellId:t.concentration??undefined,
    tone:z.pulse?.damageType==='necrotic'?'ash':undefined});
  }
  scene.floorZones=base;
 }
 const dismissed=scene.tokens.filter(v=>v.summonedBy&&(!v.hp||!scene.tokens.some(t=>t.id===v.summonedBy&&t.concentration===v.summonSpell)));
 for(const token of dismissed){
  if(state.activeScene===scene.id)remove(state,token.id);
  scene.tokens=scene.tokens.filter(t=>t!==token);
 }
}
export function magicCommand(s:WorldState,actor:Token,cmd:Command,m:Member){
 const scene=s.scenes.find(v=>v.id===s.activeScene)!;
 if(!actor.concentration||s.paused&&m.role!=='gm')throw new GameError('Эффект недоступен');
 if(cmd.type==='magic.end'){clearConcentration(scene,actor);return;}
 const target=scene.tokens.find(v=>v.id===cmd.target&&!v.reserve&&v!==actor);
 if(!target||target.hidden&&m.role!=='gm')throw new GameError('Выберите цель');
 if(cmd.type==='magic.bind'){
  if(m.role!=='gm'||target.ownerId||target.summonedBy||target.concentration)throw new GameError('Привязать можно свободное существо под управлением мастера',403);
  target.summonedBy=actor.id;target.summonSpell=actor.concentration;
  return;
 }
 if(actor.concentration!=='spell:hunters-mark'||!actor.mark||scene.tokens.some(t=>t.id===actor.mark&&t.hp>0)||target.hp<=0||
  incapacitated(actor)||s.combat.active&&(activeCombatToken(s)!==actor.id||s.combat.bonus?.[actor.id]))throw new GameError('Метка пока не переносится');
 if(spatialDistance(scene,actor,target)>feetToScene(scene,90)+.01||!spatialClear(scene,actor,target,'vision'))throw new GameError('Цель вне досягаемости');
 if(s.combat.active)(s.combat.bonus??={})[actor.id]=true;
 actor.mark=target.id;
}
