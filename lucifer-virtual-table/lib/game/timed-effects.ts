import type {Scene,Token} from './types';

export const effectKinds=['bless','bane','guided','mocked','frost','shocked','faerie-fire','shield-of-faith','barkskin'] as const;
export type TimedEffectKind=typeof effectKinds[number];
export type TimedEffect={
 id:string;kind:TimedEffectKind;name:string;sourceId:string;concentration:boolean;privateTo?:string;speedPenalty?:number;
 spellId?:string;spellLevel?:number;
 expires?:{at:'start'|'end';tokenId:string;skip?:boolean};
};

export const spellEffects:Record<string,TimedEffectKind>={
 'spell:bless':'bless','spell:bane':'bane','spell:guiding-bolt':'guided','spell:vicious-mockery':'mocked',
 'spell:ray-of-frost':'frost','spell:shocking-grasp':'shocked','spell:faerie-fire':'faerie-fire',
 'spell:shield-of-faith':'shield-of-faith','spell:barkskin':'barkskin',
};
const expiry:Partial<Record<TimedEffectKind,{at:'start'|'end';on:'source'|'target'}>>={
 guided:{at:'end',on:'source'},mocked:{at:'end',on:'target'},frost:{at:'start',on:'source'},shocked:{at:'start',on:'target'},
};

export function addSpellEffect(target:Token,source:Token,spell:{id:string;name:string;level?:number;concentration?:boolean},turn:string|null,privateTo?:string,speedPenalty?:number){
 const kind=spellEffects[spell.id];
 if(!kind)return;
 const rule=expiry[kind];
 const tokenId=rule?.on==='target'?target.id:source.id;
 const expires=rule?{at:rule.at,tokenId,skip:rule.at==='end'&&turn===tokenId||undefined}:undefined;
 const remaining=(target.timedEffects??[]).filter(effect=>effect.kind!==kind||effect.sourceId!==source.id);
 target.timedEffects=[...remaining.slice(-99),{id:crypto.randomUUID(),kind,name:spell.name,sourceId:source.id,
  concentration:!!spell.concentration,privateTo,expires,speedPenalty:kind==='frost'?speedPenalty:undefined,spellId:spell.id,spellLevel:spell.level}];
}

export function hasTimedEffect(token:Token,kind:TimedEffectKind){
 return !!token.timedEffects?.some(effect=>effect.kind===kind);
}

export function consumeTimedEffect(token:Token,kind:TimedEffectKind){
 if(!hasTimedEffect(token,kind))return false;
 token.timedEffects=token.timedEffects!.filter(effect=>effect.kind!==kind);
 return true;
}

export function activeRollEffects(token:Token){
 return (hasTimedEffect(token,'bless')?'+1d4':'')+(hasTimedEffect(token,'bane')?'-1d4':'');
}

export function expireTimedEffects(scene:Scene,tokenId:string,phase?:'start'|'end'){
 for(const token of scene.tokens)if(token.timedEffects){
  token.timedEffects=token.timedEffects.filter(effect=>{
   const expires=effect.expires;
   if(expires?.tokenId!==tokenId||phase&&expires.at!==phase)return true;
   if(phase&&expires.skip){delete expires.skip;return true;}
   return false;
  });
 }
}
