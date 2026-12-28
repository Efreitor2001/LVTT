import {snapPoint} from './grid';

export type Point = {x: number; y: number};
export const defaultMapWidth = 1800;
export const defaultMapHeight = 1200;
export const minMapSide = 240;
export const maxMapSide = 24_000;

export type MapSpace = {width?: number; height?: number; gridOrigin?: Point};
type SceneSpace = {grid: Parameters<typeof snapPoint>[3]; gridSize: number; mapData?: MapSpace & {gridSize: number}};

export function mapSize(map?: MapSpace) {
  return {width: map?.width ?? defaultMapWidth, height: map?.height ?? defaultMapHeight};
}

export function mapMagnification(map?:MapSpace) {
  const {width,height}=mapSize(map);
  return Math.max(1,width/defaultMapWidth,height/defaultMapHeight);
}

export function zoomPan(pan:Point,oldZoom:number,newZoom:number,anchor:Point):Point {
  const factor=newZoom/oldZoom;
  return {x:anchor.x-(anchor.x-pan.x)*factor,y:anchor.y-(anchor.y-pan.y)*factor};
}

export function clampToMap(point: Point, map?: MapSpace): Point {
  const {width, height} = mapSize(map);
  return {x: Math.max(0, Math.min(width, point.x)), y: Math.max(0, Math.min(height, point.y))};
}

export function snapToScene(point: Point, scene: SceneSpace): Point {
  const bounded = clampToMap(point, scene.mapData);
  const {width, height} = mapSize(scene.mapData);
  return snapPoint(bounded.x, bounded.y, scene.gridSize, scene.grid, scene.mapData?.gridOrigin, {x: width, y: height});
}
