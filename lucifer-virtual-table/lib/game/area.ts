import type {AreaTemplate, BattleAction, BattlePoint} from './combat-types';
import {mapSize} from './map-space';
import {gridStepPixels} from './grid';
import type {Scene} from './types';
import {segmentClear} from './vision';

export function feetToScene(scene: Pick<Scene, 'unit' | 'distance'>, feet: number) {
  if (/^(ft\.?|feet|foot|фут\p{L}*)$/iu.test(scene.unit)) return feet;
  if (/^(km|км)$/iu.test(scene.unit)) return feet * .0003;
  if (/^(mi\.?|mile\p{L}*|мил\p{L}*)$/iu.test(scene.unit)) return feet / 5280;
  if (/^(кл\.?|клет\p{L}*)$/iu.test(scene.unit)) return feet / 5 * scene.distance;
  return feet * .3;
}

export function sceneDistanceScale(scene: Scene) {
  return gridStepPixels(scene.grid,scene.gridSize) / scene.distance;
}

export function needsAreaPoint(action: Pick<BattleAction, 'range' | 'shape'>) {
  return action.range > 0 || action.shape === 'cone' || action.shape === 'line' || action.shape === 'cube';
}

export function areaTemplate(scene: Scene, actor: BattlePoint, aim: BattlePoint | null | undefined,
  action: Pick<BattleAction, 'range' | 'radius' | 'shape' | 'width' | 'centered' | 'spreadsAroundCorners'> & {id?:string}): AreaTemplate | null {
  if (!action.radius || !aim && needsAreaPoint(action)) return null;
  const origin = action.range === 0 ? {x: actor.x, y: actor.y} : aim!;
  const scale = sceneDistanceScale(scene), size = action.radius * scale, shape = action.shape ?? 'sphere';
  if (shape === 'sphere' || shape === 'cylinder') return {shape, origin, size, spreadsAroundCorners: action.spreadsAroundCorners};

  const dx = (aim?.x ?? actor.x) - actor.x, dy = (aim?.y ?? actor.y) - actor.y;
  const length = Math.hypot(dx, dy);
  if (action.range === 0 && length < .01) return null;
  const alignToGrid=action.id==='spell:cloud-of-daggers';
  const ux = length&&!alignToGrid ? dx / length : 1, uy = length&&!alignToGrid ? dy / length : 0;
  const position = (forward: number, sideways: number): BattlePoint => ({
    x: origin.x + ux * forward - uy * sideways,
    y: origin.y + uy * forward + ux * sideways,
  });
  if (shape === 'cone') return {shape, origin, size, points: [origin, position(size, -size / 2), position(size, size / 2)]};

  const halfWidth = shape === 'cube' ? size / 2 : (action.width ?? feetToScene(scene, 5)) * scale / 2;
  const start = action.centered ? -size / 2 : 0, end = start + size;
  return {shape, origin, size, points: [position(start, -halfWidth), position(end, -halfWidth), position(end, halfWidth), position(start, halfWidth)]};
}

export function areaContains(area: AreaTemplate, point: BattlePoint) {
  const distance = Math.hypot(point.x - area.origin.x, point.y - area.origin.y);
  if (!area.points) return distance <= area.size + .01;
  return area.points.every((start, index, points) => {
    const end = points[(index + 1) % points.length];
    const dx = end.x - start.x, dy = end.y - start.y;
    const cross = dx * (point.y - start.y) - dy * (point.x - start.x);
    return distance < .01 ? cross > .01 : cross >= -.01;
  });
}

export function areaCoverage(scene: Scene, area: AreaTemplate) {
  const {width,height}=mapSize(scene.mapData);
  const {origin,size} = area;
  const clear = (from: BattlePoint, to: BattlePoint) => segmentClear(scene, from, to, 'movement');
  if (!area.spreadsAroundCorners) return (point: BattlePoint) => areaContains(area,point) && clear(origin,point);

  // Corners can carry a spread around a wall if the route stays within the radius.
  // Offset each endpoint so touching walls still provide cover at their joint.
  let paths: {point: BattlePoint; distance: number}[] | undefined;
  function reachableCorners() {
    if (paths) return paths;
    const pending = new Map<string, {point: BattlePoint; distance: number}>();
    for (const wall of scene.walls ?? []) {
      if (wall.open || wall.blocksMovement === false) continue;
      for (const endpoint of [{x:wall.x1,y:wall.y1},{x:wall.x2,y:wall.y2}]) {
        if (Math.hypot(endpoint.x - origin.x,endpoint.y - origin.y) > size + 1) continue;
        for (const dx of [-.1,.1]) for (const dy of [-.1,.1]) {
          const point = {x:endpoint.x+dx,y:endpoint.y+dy};
          if (point.x < 0 || point.x > width || point.y < 0 || point.y > height || !areaContains(area,point)) continue;
          pending.set(point.x+','+point.y,{point,distance:Infinity});
        }
      }
    }
    const found: {point: BattlePoint; distance: number}[] = [];
    let previous = {point:origin,distance:0};
    while (pending.size) {
      let nearestKey = '', nearestDistance = Infinity;
      for (const [key, node] of pending) {
        const distance = previous.distance + Math.hypot(node.point.x - previous.point.x,node.point.y - previous.point.y);
        if (distance < node.distance && distance <= size && clear(previous.point,node.point)) node.distance = distance;
        if (node.distance < nearestDistance) {nearestDistance = node.distance;nearestKey = key;}
      }
      if (!nearestKey) break;
      previous = pending.get(nearestKey)!;
      pending.delete(nearestKey);
      found.push(previous);
    }
    paths = found;
    return found;
  }
  return (point: BattlePoint) => areaContains(area,point) && (clear(origin,point) || reachableCorners().some(path =>
    path.distance + Math.hypot(point.x - path.point.x,point.y - path.point.y) <= size && clear(path.point,point)));
}
