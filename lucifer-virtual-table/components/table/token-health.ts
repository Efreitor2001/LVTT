import {deathSaves} from '../../lib/game/vitality';
import type {Token} from '../../lib/game/types';

const colors={green:'#78d294',yellow:'#f2cd65',red:'#f06e66',gray:'#a8aab4',black:'#080a0e'} as const;
export type PresentedHealth={hp:number;max:number;dead:boolean};

export function readTokenHealth(token:Token,d20:boolean):PresentedHealth{
 return {hp:token.wildShape?.hp??token.hp,max:token.wildShape?.maxHp??token.maxHp,
  dead:d20&&deathSaves(token)?.status==='dead'};
}

export function tokenHealth(token:Token,visible:boolean,d20:boolean,presentation?:PresentedHealth){
 const {hp,max,dead}=presentation??readTokenHealth(token,d20);
 const ratio=visible?Math.max(0,Math.min(1,hp/Math.max(1,max))):1;
 const status=dead?'black':hp<=0?'gray':!visible?'hidden':
  ratio>2/3?'green':ratio>1/3?'yellow':'red';
 return {status,ratio:status==='gray'||status==='black'?1:ratio,
  color:status==='hidden'?'#a3a9b0':colors[status],
  label:status==='black'?'Мёртв':status==='gray'?'0 хитов':visible?hp+' из '+max+' хитов':'Хиты скрыты'};
}
