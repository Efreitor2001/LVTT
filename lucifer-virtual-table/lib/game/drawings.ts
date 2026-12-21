import type {BattlePoint} from './combat-types';
import type {Drawing,Scene} from './types';

export function mapDrawings(scene:Pick<Scene,'drawings'|'mapData'>):Drawing[]{
 const regions=scene.mapData?.fogRegions;
 return regions?.length?[...regions,...scene.drawings]:scene.drawings;
}

export const drawingNames: Record<Drawing['kind'], string> = {
  line: 'Линия', circle: 'Шаблон области', fog: 'Скрытая область', reveal: 'Открытая область',
};

export function drawingContains(drawing: Drawing, point: BattlePoint, tolerance = 0) {
  const {x, y, x2, y2} = drawing;
  if (drawing.kind === 'fog') {
    return point.x >= Math.min(x, x2) - tolerance && point.x <= Math.max(x, x2) + tolerance
      && point.y >= Math.min(y, y2) - tolerance && point.y <= Math.max(y, y2) + tolerance;
  }
  if (drawing.kind !== 'line') return Math.hypot(point.x - x, point.y - y) <= Math.hypot(x2 - x, y2 - y) + tolerance;
  const dx = x2 - x, dy = y2 - y;
  const along = Math.max(0, Math.min(1, ((point.x - x) * dx + (point.y - y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(point.x - x - dx * along, point.y - y - dy * along) <= tolerance;
}
