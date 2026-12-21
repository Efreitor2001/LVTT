import {floorMap,groundFloor,type FloorMap} from './floors';
import {mapSize} from './map-space';
import type {Scene,WorldState} from './types';
import {visionPolygon,visionSources} from './vision';
import {mapDrawings,drawingContains} from './drawings';

// A compact, bounded mask records explored ground, never token positions.
function layout(map:FloorMap){
 const {width,height}=mapSize(map.mapData);
 const step=Math.max(4,Math.ceil(Math.max(width,height)/256));
 const columns=Math.ceil(width/step),rows=Math.ceil(height/step);
 return {step,columns,rows,bytes:Math.ceil(columns*rows/8)};
}
function decode(value:string|undefined,bytes:number){
 if(!value)return new Uint8Array(bytes);
 const binary=atob(value);
 if(binary.length!==bytes)return new Uint8Array(bytes);
 return Uint8Array.from(binary,c=>c.charCodeAt(0));
}

function explore(map:Scene,viewer:string|null){
 const sources=visionSources(map,viewer??undefined);
 if(!sources.length)return;
 const {step,columns,rows,bytes}=layout(map);
 const prior=map.explored?.find(entry=>entry.viewer===viewer);
 const bits=decode(prior?.bitmap,bytes);
 const covers=mapDrawings(map).filter(d=>d.kind==='fog');
 for(const token of sources){
  const polygon=visionPolygon(map,token);
  for(let row=0;row<rows;row++){
   const y=(row+.5)*step,edges:number[]=[];
   let previous=polygon[polygon.length-1];
   for(const point of polygon){
    if((point.y>y)!==(previous.y>y)){
     edges.push(previous.x+(point.x-previous.x)*(y-previous.y)/(point.y-previous.y));
    }
    previous=point;
   }
   edges.sort((a,b)=>a-b);
   for(let i=0;i+1<edges.length;i+=2){
    const first=Math.max(0,Math.ceil(edges[i]/step-.5));
    const end=Math.min(columns,Math.ceil(edges[i+1]/step-.5));
    for(let column=first;column<end;column++){
     if(covers.some(d=>drawingContains(d,{x:(column+.5)*step,y})))continue;
     const index=row*columns+column;
     bits[index>>3]|=1<<(index%8);
    }
   }
  }
 }
 const bitmap=btoa(String.fromCharCode(...bits));
 if(prior)prior.bitmap=bitmap;
 else (map.explored??=[]).push({viewer,bitmap});
}

export function updateExploration(state:WorldState,original:WorldState){
 const root=state.scenes.find(scene=>scene.id===state.activeScene)!;
 const oldRoot=original.scenes.find(scene=>scene.id===root.id);
 for(const floor of [root,...(root.floors??[])]){
  const id=floor===root?groundFloor:floor.id;
  const previous=id===groundFloor?oldRoot:oldRoot?.floors?.find(f=>f.id===id);
  if(!floor.rememberFog||previous&&(previous.map!==floor.map||previous.visionMode!==floor.visionMode||
    previous.mapData?.width!==floor.mapData?.width||previous.mapData?.height!==floor.mapData?.height)){
   delete floor.explored;
  }
  if(!floor.rememberFog||!floor.fog||floor.visionMode==='manual')continue;
  const map=floorMap(root,id);
  if(map.visionMode==='owned'){
   const owners=new Set(map.tokens.flatMap(t=>t.ownerId?[t.ownerId]:[]));
   for(const owner of owners)explore(map,owner);
  }else explore(map,null);
  floor.explored=map.explored;
 }
}

export function personalExploration(floor:FloorMap,userId:string){
 const viewer=floor.visionMode==='owned'?userId:null;
 return floor.explored?.filter(entry=>entry.viewer===viewer);
}

export function exploredStrips(scene:Scene,userId:string){
 const bitmap=personalExploration(scene,userId)?.[0]?.bitmap;
 if(!bitmap||!scene.fog||!scene.rememberFog||scene.visionMode==='manual')return [];
 const {step,rows,columns,bytes}=layout(scene);
 const bits=decode(bitmap,bytes),strips=[];
 for(let row=0;row<rows;row++){
  let start=-1;
  for(let col=0;col<=columns;col++){
   const index=row*columns+col;
   if(col<columns&&(bits[index>>3]&(1<<(index%8)))){
    if(start===-1)start=col;
   }else if(start>=0){
    strips.push({x:start*step,y:row*step,width:(col-start)*step,height:step});
    start=-1;
   }
  }
 }
 return strips;
}
