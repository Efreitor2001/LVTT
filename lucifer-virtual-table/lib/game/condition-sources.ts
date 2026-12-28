import {spatialClear} from './floor-geometry';
import {conditionKey} from './srd-ru';
import type {Scene,Token} from './types';

export function conditionSources(scene:Scene,token:Token,kind:'charmed'|'frightened'){
 const ids=new Set(token.statusEffects?.filter(effect=>conditionKey(effect.condition)===kind).map(effect=>effect.sourceId));
 if(!ids.size)return [];
 return scene.tokens.filter(source=>source.id!==token.id&&ids.has(source.id)&&!source.reserve);
}

export function visibleFear(scene:Scene,token:Token){
 return !token.conditions.some(condition=>['blinded','unconscious'].includes(conditionKey(condition)))&&
  conditionSources(scene,token,'frightened').some(source=>!source.hidden&&spatialClear(scene,token,source,'vision'));
}

export function charmedBy(token:Token,targetId:string){
 return !!token.statusEffects?.some(effect=>effect.sourceId===targetId&&conditionKey(effect.condition)==='charmed');
}
