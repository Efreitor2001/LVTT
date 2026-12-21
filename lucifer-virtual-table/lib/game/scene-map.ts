import {floorOf,groundFloor} from './floors';
import {feetToScene} from './area';
import {clampToMap,mapSize,snapToScene} from './map-space';
import {blankMap,compileMapWalls,type MapDocument,type MapSnapshot} from './map-document';
import type {Scene,WorldState} from './types';

export function snapshotSceneMap(scene:Scene):MapSnapshot {
 const document:MapDocument={
  ...(scene.mapData?structuredClone(scene.mapData):{...blankMap(scene.gridSize),useSceneImage:!!scene.map}),
  grid:scene.grid,gridSize:scene.gridSize,distance:scene.distance,unit:scene.unit,mapFit:scene.mapFit,
  fog:scene.fog,visionMode:scene.visionMode??'shared',lighting:scene.lighting,
 };
 const layer=document.layers.find(l=>l.id==='rooms')??document.layers[0];
 const ids=new Set(document.elements.map(n=>n.id));
 for(const wall of scene.walls??[]){
  if(wall.source==='map'||ids.has(wall.id)||document.elements.length>=1500)continue;
  const w=Math.max(1,Math.hypot(wall.x2-wall.x1,wall.y2-wall.y1)),h=14;
  document.elements.push({id:wall.id,layerId:layer.id,kind:wall.kind??'wall',x:(wall.x1+wall.x2-w)/2,y:(wall.y1+wall.y2-h)/2,w,h,rotation:Math.atan2(wall.y2-wall.y1,wall.x2-wall.x1)*180/Math.PI,material:'stone',label:'',color:'#b9b18c',solid:true,open:wall.open,shape:'rect'});
 }
 return {document,image:scene.map};
}

export function sceneWithMap(scene:Scene,map:MapDocument,image:string,walls=compileMapWalls(map)):Scene {
 return {...scene,mapData:map,map:image,mapFit:map.mapFit??scene.mapFit,grid:map.grid??scene.grid,gridSize:map.gridSize,
  distance:map.distance??scene.distance,unit:map.unit??scene.unit,walls,fog:map.fog??scene.fog,visionMode:map.visionMode??scene.visionMode,lighting:map.lighting??scene.lighting};
}

export function fitSceneTokens(scene:Scene) {
 const {width,height}=mapSize(scene.mapData);
 for(const token of scene.tokens.filter(t=>floorOf(t)===(scene.viewFloorId??groundFloor))){
  if(token.x>width||token.y>height)Object.assign(token,snapToScene(clampToMap(token,scene.mapData),scene));
 }
}

export function rescaleSceneDistances(before:Pick<Scene,'unit'|'distance'>,after:Scene,combat?:WorldState['combat']) {
 const ratio=feetToScene(after,5)/feetToScene(before,5);
 if(ratio===1)return;
 const tokens=after.tokens.filter(t=>floorOf(t)===(after.viewFloorId??groundFloor));
 for(const token of tokens){
  for(const key of ['speed','vision','attackRange'] as const){
   const value=token[key];if(value!==undefined)token[key]=Math.min(10000,value*ratio);
  }
 }
 for(const values of [combat?.movement,combat?.dash]){
  if(values)for(const token of tokens)if(values[token.id]!==undefined)values[token.id]*=ratio;
 }
}
