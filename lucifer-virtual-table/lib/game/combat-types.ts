import type {FinisherClass} from './finishers';
import type {RollResult} from './types';
export type Wall={id:string;x1:number;y1:number;x2:number;y2:number;open:boolean;kind?:'wall'|'door'|'window';blocksVision?:boolean;blocksMovement?:boolean;source?:'map'};
export type DamagePart={dice:string;type:string};
export type BattlePoint={x:number;y:number};
export type AreaShape='sphere'|'cylinder'|'cone'|'line'|'cube';
export type AreaTemplate={shape:AreaShape;origin:BattlePoint;size:number;spreadsAroundCorners?:boolean;points?:BattlePoint[]};
export type BattleAction={castMinutes?:number;verbal?:boolean;touch?:boolean;ritualOnly?:boolean;longCast?:boolean;ritual?:boolean;id:string;name:string;description:string;originalDescription?:string;cost:'action'|'bonus'|'reaction';kind:'attack'|'save'|'heal'|'utility';range:number;normalRange?:number;heavy?:boolean;loading?:boolean;radius?:number;radiusPerSlot?:number;shape?:AreaShape;width?:number;centered?:boolean;spreadsAroundCorners?:boolean;melee?:boolean;attackBonus?:number;saveAbility?:string;saveDC?:number;halfOnSave?:boolean;damage:DamagePart[];condition?:string;effect:string;level:number;innate?:boolean;uses?:number;recharge?:number|'rest';concentration?:boolean;durationRounds?:number;automated:boolean;sequence?:BattleAction[]};
export type CombatEffect={castMinutes?:number;clockApplied?:boolean;privateTo?:string;floorId?:string;id:string;name:string;kind:string;actorId:string;targetIds:string[];from:BattlePoint;to:BattlePoint;radius:number;area?:AreaTemplate;color:string;createdAt:number;results:{id:string;hit:boolean;amount:number;finisher?:FinisherClass;saved?:boolean;critical?:boolean;detail?:string;rolls:RollResult[]}[]};
