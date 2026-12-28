import type {Scene} from '../../lib/game/types';
import {defaultSceneLighting, lightRadius, sourceLighting, type TimeOfDay} from '../../lib/game/lighting';
import torches from '../../lib/game/builtin-torches.json';
import {mapSize} from '../../lib/game/map-space';

export default function SceneLighting({scene,prefix='board',timeOfDay}: {scene: Scene;prefix?:string;timeOfDay?:TimeOfDay}) {
  const {color, intensity} = scene.lighting ?? defaultSceneLighting;
  const {width,height}=mapSize(scene.mapData);
  const builtIn=timeOfDay&&!scene.mapData&&Object.hasOwn(torches,scene.map)?torches[scene.map as keyof typeof torches]:[];
  const sources = (scene.mapData?.elements ?? []).flatMap(node => {
    const light = sourceLighting(node);
    if (!light?.intensity || !scene.mapData?.layers.some(layer => layer.id === node.layerId && layer.visible)) return [];
    const radius = lightRadius(scene, light.brightFeet + light.dimFeet);
    if (!radius) return [];
    return [{id: node.id, x: node.x + node.w / 2, y: node.y + node.h / 2, ...light, radius, bright: light.brightFeet / (light.brightFeet + light.dimFeet)}];
  });
  return <g className="scene-lighting" data-time={timeOfDay} pointerEvents="none">
    <defs>
      {builtIn.length>0&&<radialGradient id={prefix+'-firelight'}>
        <stop stopColor="#fff6bf"/>
        <stop offset=".14" stopColor="#ffbd54" stopOpacity=".94"/>
        <stop offset=".43" stopColor="#ff932e" stopOpacity=".5"/>
        <stop offset=".78" stopColor="#fb7031" stopOpacity=".12"/>
        <stop offset="1" stopColor="#f26329" stopOpacity="0"/>
      </radialGradient>}
      {sources.map(({id, color, bright, intensity},index) => <radialGradient key={id} id={prefix+'-lamp-'+index}>
        <stop stopColor={color} stopOpacity={Math.min(.85, .47 * intensity)}/>
        <stop offset={bright} stopColor={color} stopOpacity={Math.min(.6, .34 * intensity)}/>
        <stop offset={Math.min(1, bright + .02)} stopColor={color} stopOpacity={Math.min(.4, .21 * intensity)}/>
        <stop offset="1" stopColor={color} stopOpacity="0"/>
      </radialGradient>)}
    </defs>
    {intensity < 1 && <rect width={width} height={height} fill="#070b10" opacity={(1 - intensity) * .87}/>}
    {(color !== '#ffffff' || intensity > 1) && <rect width={width} height={height} fill={color} opacity={color === '#ffffff' ? (intensity - 1) * .22 : Math.min(.3, intensity * .17)} style={{mixBlendMode:'screen'}}/>}
    {/* The editor previews the authored lighting independently of the campaign clock. */}
    {timeOfDay&&<>
      <rect className="moon-shadow" width={width} height={height} fill="#22386f" style={{mixBlendMode:'multiply'}}/>
      <rect className="moon-haze" width={width} height={height} fill="#234b88"/>
      {builtIn.map(([x,y])=><circle key={x+'-'+y} className="night-torch" cx={x} cy={y} r={195}
        fill={'url(#'+prefix+'-firelight)'} style={{mixBlendMode:'screen'}}/>)}
    </>}
    {sources.map(({id,x,y,radius},index) => <circle key={id} cx={x} cy={y} r={radius} fill={'url(#'+prefix+'-lamp-'+index+')'} style={{mixBlendMode:'screen'}}/>)}
  </g>;
}
