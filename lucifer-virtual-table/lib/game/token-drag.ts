import {floorOf} from './floors';
import {mapSize,snapToScene,type Point} from './map-space';
import {movementProblem,movementTurn} from './movement';
import type {Command,Scene,Token,WorldState} from './types';

export type TokenDrag = {
  id: string; sceneId: string; floorId?: string; pointerId: number; gestureId: string; seq: number;
  start: Point; origin: Point; tokenOrigin: Point; current: Point; path: Point[];
  turn: string | null; error?: string;
};

export function startTokenDrag(scene: Scene, token: Token, pointerId: number, start: Point, origin: Point, combat?: WorldState['combat']): TokenDrag {
  return {id: token.id, sceneId: scene.id, floorId: scene.viewFloorId, pointerId, gestureId: crypto.randomUUID(), seq: 0, start, origin, tokenOrigin: {x: token.x, y: token.y}, current: origin, path: [], turn: movementTurn(combat)};
}

function samePoint(a: Point, b: Point) {
  return Math.hypot(a.x - b.x, a.y - b.y) < .01;
}

function onSegment(point: Point, a: Point, b: Point) {
  return Math.hypot(point.x - a.x, point.y - a.y) + Math.hypot(point.x - b.x, point.y - b.y) < Math.hypot(b.x - a.x, b.y - a.y) + .01;
}

export function updateTokenDrag(drag: TokenDrag, pointer: Point, context: Parameters<typeof movementProblem>[0]): TokenDrag {
  const offset = {x: pointer.x - drag.start.x, y: pointer.y - drag.start.y};
  const destination={x:drag.origin.x+offset.x,y:drag.origin.y+offset.y};
  const {width,height}=mapSize(context.scene.mapData);
  if(destination.x<0||destination.x>width||destination.y<0||destination.y>height)return {...drag,error:'Точка вне карты'};
  const current = Math.hypot(offset.x, offset.y) <= 2 ? drag.origin : snapToScene(destination, context.scene);
  if (drag.sceneId !== context.scene.id || context.token && (drag.floorId ?? 'ground') !== floorOf(context.token) || !context.gm && (drag.turn !== movementTurn(context.combat) || context.token && !samePoint(context.token, drag.tokenOrigin))) {
    return {...drag, error: 'Положение токена или ход изменились. Начните перемещение заново.'};
  }
  if (samePoint(current, drag.current)) return {...drag, error: undefined};

  const points = [drag.origin, ...drag.path, drag.current];
  const retraced = points.findIndex((point, i) => i + 1 < points.length && onSegment(current, point, points[i + 1]));
  const path = retraced !== -1 ? points.slice(1, retraced + 1) : points.slice(1);
  const last = path.at(-1);
  if (last && (samePoint(last, current) || onSegment(last, path.at(-2) ?? drag.origin, current))) path.pop();
  while (path[0] && samePoint(path[0], drag.origin)) path.shift();
  if (path.length > 200) return {...drag, error: 'Слишком длинный маршрут. Разбейте перемещение на несколько отрезков.'};
  const problem = movementProblem(context, current, path);
  return problem ? {...drag, error: problem.message} : {...drag, seq: drag.seq + 1, current, path, error: undefined};
}

export function finalTokenMove(drag: TokenDrag): Command | null {
  if (drag.error || samePoint(drag.current, drag.origin)) return null;
  return {type: 'move', id: drag.id, sceneId: drag.sceneId, floorId: drag.floorId, gestureId: drag.gestureId, origin: drag.tokenOrigin, turn: drag.turn, ...drag.current, path: drag.path};
}
