import {mapSize, type Point} from './map-space';
import {gridStepPixels} from './grid';
import type {Scene, Token} from './types';

export const groundFloor = 'ground';

export type FloorPosition = Point & {floorId: string};
export type FloorLink = {
 id: string; name: string; from: FloorPosition; to: FloorPosition; cost: number; oneWay: boolean; openRadius?:number;
};
export type FloorZone = FloorPosition & {source?:string;spellId?:string;tone?:import('./combat-visuals').VisualTone;temporary?:boolean;difficult?:boolean;shape?:'sphere'|'cube';altitude?:number;id:string;name:string;radius:number;height:number;active:boolean};
export type FloorMap = Pick<Scene, 'rememberFog' | 'explored' | 'surfaceOnly' | 'map' | 'mapData' | 'mapFit' | 'mapRevision' | 'grid' | 'gridSize' | 'distance' | 'unit' | 'fog' | 'visionMode' | 'lighting' | 'walls' | 'drawings'>;
export type SceneFloor = FloorMap & {id: string; name: string; elevation: number; offsetX: number; offsetY: number};

export function floorOf(point: {floorId?: string}): string {
 return point.floorId ?? groundFloor;
}

export function hasFloor(scene: Scene, id: string): boolean {
 return id === groundFloor || !!scene.floors?.some(floor => floor.id === id);
}

export function floorMap(scene: Scene, id: string): Scene {
 if (scene.viewFloorId === id) return scene;
 const tokens = scene.tokens.filter(token => floorOf(token) === id);
 const floor = scene.floors?.find(item => item.id === id);
 if (!floor) return {...scene, tokens, viewFloorId: groundFloor};
 return {...scene,...floorMapFields(floor),tokens,viewFloorId:id};
}

export function floorMapFields(scene: FloorMap): FloorMap {
 const {rememberFog,explored,surfaceOnly,map, mapData, mapFit, mapRevision, grid, gridSize, distance, unit, fog, visionMode, lighting, walls, drawings} = scene;
 return {rememberFog,explored,surfaceOnly,map, mapData, mapFit, mapRevision, grid, gridSize, distance, unit, fog, visionMode, lighting, walls, drawings};
}

export function inFloorBounds(scene: Scene, position: FloorPosition): boolean {
 if (!hasFloor(scene, position.floorId)) return false;
 const {width, height} = mapSize(floorMap(scene, position.floorId).mapData);
 return position.x >= 0 && position.x <= width && position.y >= 0 && position.y <= height;
}

export function linkEnds(link: FloorLink, token: Token) {
 if (link.from.floorId === floorOf(token)) return {start: link.from, end: link.to};
 if (!link.oneWay && link.to.floorId === floorOf(token)) return {start: link.to, end: link.from};
 return null;
}

export function floorFrame(scene: Scene, id: string) {
 const floor=scene.floors?.find(item=>item.id===id);
 const map=floor??scene;
 return {x:floor?.offsetX??0,y:floor?.offsetY??0,z:floor?.elevation??0,scale:map.distance/gridStepPixels(map.grid,map.gridSize)};
}
