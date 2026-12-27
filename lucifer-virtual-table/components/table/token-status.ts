import {conditionKey} from '../../lib/game/srd-ru';
import type {Token} from '../../lib/game/types';

export const statusGlyphs={
 star:'M10 2v16M2 10h16M4.3 4.3l11.4 11.4M15.7 4.3 4.3 15.7',
 shield:'M10 2 3.5 5v4c0 4.2 2.7 7 6.5 9 3.8-2 6.5-4.8 6.5-9V5L10 2Z M7 10l2 2 4-4',
 bind:'M3 6h14M3 14h14M6 3v14m8-14v14',
 eye:'M2 10s3-5 8-5 8 5 8 5-3 5-8 5-8-5-8-5Zm8-2v4',
 blind:'M2 10s3-5 8-5 8 5 8 5-3 5-8 5-8-5-8-5ZM3 3l14 14',
 sound:'M2 8h3l4-4v12l-4-4H2zm11-1c2 1 2 5 0 6m2-9c4 3 4 9 0 12',
 frost:'M10 2v16M3 6l14 8M3 14l14-8M7 3l3 3 3-3m-6 14 3-3 3 3',
 bolt:'M11.5 2 4.2 11h5L8 18l7.8-9h-5L11.5 2Z',
 poison:'M7 3h6m-5 0v5l-4 6v2l1 1h10l1-1v-2l-4-6V3M6 13h8',
 curse:'M10 2 18 10 10 18 2 10 10 2Zm0 4v5m0 3v.4',
 flame:'M11 2c2 4 1 5 1 6 1 0 2-1 2-2 2 2 3 4 3 6a7 7 0 0 1-14 0c0-3 2-5 4-7 0 2 1 3 2 3 1-2 2-3 2-6Z',
 leaf:'M4 15c0-8 3-10 13-11 0 9-3 13-10 12m-4 2 9-9',
 heart:'M10 17 3.8 11.2A3.8 3.8 0 1 1 10 6a3.8 3.8 0 1 1 6.2 5.2Z',
 down:'M3 16h14M5 13l8-5m1-4 1.5 1.5',
 sleep:'M14 15A7 7 0 0 1 6 5a7 7 0 1 0 8 10Zm1-12v6m-3-3h6',
 skull:'M6 16v-3C2 12 3 3 10 3s8 9 4 10v3Zm1-7v1m6-1v1m-3 4v2',
 veil:'M2 13c4 0 4-5 8-5s4 5 8 5M3 16h14M6 5h8',
 focus:'M5 4H3v3m12-3h2v3M3 13v3h2m12-3v3h-2m-5-9v6m-3-3h6',
};
export type StatusBadge={name:string;glyph:keyof typeof statusGlyphs;kind:'buff'|'harm'|'condition';color:string};
const boon='#f2d88c',green='#9ee0a9',blue='#95d6ff',red='#ff9c9b',violet='#d6a8fa',gray='#cecad5';
type BadgeStyle=[StatusBadge['glyph'],StatusBadge['kind'],string];
const conditions:Record<string,BadgeStyle>={
 blinded:['blind','harm',violet],charmed:['heart','harm',violet],deafened:['sound','harm',gray],frightened:['eye','harm',violet],
 grappled:['bind','harm',red],incapacitated:['down','harm',gray],invisible:['veil','buff',blue],paralyzed:['bind','harm',blue],
 petrified:['shield','harm',gray],poisoned:['poison','harm',green],prone:['down','condition',gray],restrained:['bind','harm',red],
 stunned:['bolt','harm',violet],unconscious:['sleep','condition',gray],
};
const spells:Record<string,BadgeStyle>={
 bless:['star','buff',boon],bane:['curse','harm',violet],guided:['focus','harm',boon],mocked:['sound','harm',violet],
 frost:['frost','harm',blue],shocked:['bolt','harm',blue],'faerie-fire':['flame','harm',violet],
 'shield-of-faith':['shield','buff',boon],barkskin:['leaf','buff',green],
};

export function tokenBadges(token:Token){
 const badges:StatusBadge[]=[],names=new Set<string>();
 function push(name:string,[glyph,kind,color]:BadgeStyle){
  if(names.has(name))return;
  names.add(name);badges.push({name,glyph,kind,color});
 }
 const states=new Map((token.statusEffects??[]).map(effect=>[conditionKey(effect.condition),effect.condition]));
 for(const condition of token.conditions)if(!states.has(conditionKey(condition)))states.set(conditionKey(condition),condition);
 for(const [key,name] of states)push(name,conditions[key]??['focus','condition',gray]);
 for(const effect of token.timedEffects??[])push(effect.name,spells[effect.kind]??['focus','condition',gray]);
 if(token.shieldUntilTurn)push('Щит',['shield','buff',blue]);
 if(token.rage)push('Ярость',['flame','buff',red]);
 if(token.inspirationDie)push('Вдохновение барда',['star','buff',boon]);
 if(token.wildShape)push('Дикий облик',['leaf','buff',green]);
 if(token.exhaustion)push('Истощение · '+token.exhaustion,['down','harm',red]);
 if(token.concentration)push('Концентрация',['focus','buff',boon]);
 return badges;
}

export const statusBackground={buff:'#233c33',harm:'#432834',condition:'#29303d'} as const;
export const badgeLimit=4;
