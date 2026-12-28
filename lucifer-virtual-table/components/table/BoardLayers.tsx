import {memo} from 'react';
import type {Scene} from '../../lib/game/types';
import {mapDrawings} from '../../lib/game/drawings';
import {mapSize} from '../../lib/game/map-space';
import {exploredStrips} from '../../lib/game/exploration';
import {visionPolygon,visionSources} from '../../lib/game/vision';
import {elementVertices,type MapDocument} from '../../lib/game/map-document';
import {isWaterSurface} from '../../lib/game/water';
import MapArtwork from './MapArtwork';

export const BoardArtwork=memo(function BoardArtwork({scene,prefix,floorOnly=false}:{scene:Scene;prefix:string;floorOnly?:boolean}){
 const {width,height}=mapSize(scene.mapData);
 return <>
  <rect width={width} height={height} fill={scene.mapData?.background??'#252b29'}/>
  {scene.map&&(!scene.mapData||scene.mapData.useSceneImage)&&<image href={scene.map} width={width} height={height}
   preserveAspectRatio={scene.mapFit==='contain'?'xMidYMid meet':'xMidYMid slice'}/>}
  {scene.mapData&&<MapArtwork document={scene.mapData} prefix={prefix} floorOnly={floorOnly}/>}
 </>;
});

export const GridArtwork=memo(function GridArtwork({scene,id}:{scene:Pick<Scene,'grid'|'gridSize'|'mapData'>;id:string}){
 const {width,height}=mapSize(scene.mapData),size=scene.gridSize,origin=scene.mapData?.gridOrigin;
 if(scene.grid==='none')return null;
 const hex=scene.grid==='hex',span=Math.sqrt(3)*size,half=span/2;
 const path=hex?`M 0 ${size*.5} L ${half} 0 L ${span} ${size*.5} V ${size*1.5} L ${half} ${size*2} L 0 ${size*1.5} Z M 0 ${size*1.5} V ${size*2.5} L ${half} ${size*3} L ${span} ${size*2.5} V ${size*1.5}`:`M ${size} 0 H 0 V ${size}`;
 return <g pointerEvents="none"><defs><pattern id={id} x={origin?.x} y={origin?.y} width={hex?span:size} height={hex?size*3:size} patternUnits="userSpaceOnUse">
  <path d={path} fill="none" stroke="#f4dfad" strokeOpacity=".22" strokeWidth="1.2"/>
 </pattern></defs><rect width={width} height={height} fill={`url(#${id})`}/></g>;
});

export function waterOutlines(doc?:MapDocument){
 if(!doc)return [];
 const visible=new Set(doc.layers.filter(layer=>layer.visible&&layer.opacity!==0).map(layer=>layer.id));
 return doc.elements.filter(element=>visible.has(element.layerId)&&isWaterSurface(element))
  .map(element=>({id:element.id,points:elementVertices(element).map(p=>p.x+','+p.y).join(' ')}));
}

export const WaterArtwork=memo(function WaterArtwork({outlines,id,width,height,offset=0}:{
 outlines:ReturnType<typeof waterOutlines>;id:string;width:number;height:number;offset?:number;
}){
 return <>
  <defs>
   <clipPath id={id}>{outlines.map(surface=><polygon key={surface.id} points={surface.points}/>)}</clipPath>
   <pattern id={id+'-pattern'} x={offset} y={offset/4} width="60" height="60" patternUnits="userSpaceOnUse">
    <path d="M -60 15 Q -45 5 -30 15 T 0 15 T 30 15 T 60 15 T 90 15 M -60 44 Q -45 54 -30 44 T 0 44 T 30 44 T 60 44 T 90 44"
     fill="none" stroke="#a0e0e5" strokeOpacity=".45" strokeWidth="2"/>
   </pattern>
  </defs>
  <rect clipPath={'url(#'+id+')'} width={width} height={height} fill={'url(#'+id+'-pattern)'}/>
 </>;
});

export const FogArtwork=memo(function FogArtwork({scene,userId,id,gm}:{scene:Scene;userId:string;id:string;gm:boolean}){
 const {width,height}=mapSize(scene.mapData);
 return <g pointerEvents="none">
  <defs><mask id={id} x="0" y="0" width={width} height={height} maskUnits="userSpaceOnUse">
   <rect width={width} height={height} fill={scene.fog?'white':'black'}/>
   {!gm&&scene.rememberFog&&<path fill="#969696" d={exploredStrips(scene,userId).map(strip=>
    'M'+strip.x+','+strip.y+'h'+strip.width+'v'+strip.height+'h-'+strip.width+'Z').join('')}/>}
   {scene.fog&&scene.visionMode!=='manual'&&visionSources(scene,userId).map(t=><polygon key={t.id} points={visionPolygon(scene,t).map(p=>p.x+','+p.y).join(' ')} fill="black"/>)}
   {mapDrawings(scene).map(d=>d.kind==='fog'?<rect key={d.id} x={Math.min(d.x,d.x2)} y={Math.min(d.y,d.y2)} width={Math.abs(d.x2-d.x)} height={Math.abs(d.y2-d.y)} fill="white"/>
    :d.kind==='reveal'?<circle key={d.id} cx={d.x} cy={d.y} r={Math.hypot(d.x2-d.x,d.y2-d.y)} fill="black"/>:null)}
  </mask></defs>
  <rect width={width} height={height} fill="#0c1014" opacity={gm?.58:.98} mask={`url(#${id})`}/>
 </g>;
});
