import type {Scene} from '../../lib/game/types';
import {defaultSceneLighting, lightRadius, sourceLighting} from '../../lib/game/lighting';

export default function SceneLighting({scene}: {scene: Scene}) {
  const {color, intensity} = scene.lighting ?? defaultSceneLighting;
  const sources = (scene.mapData?.elements ?? []).flatMap(node => {
    const light = sourceLighting(node);
    if (!light?.intensity || !scene.mapData?.layers.some(layer => layer.id === node.layerId && layer.visible)) return [];
    const radius = lightRadius(scene, light.brightFeet + light.dimFeet);
    if (!radius) return [];
    return [{id: node.id, x: node.x + node.w / 2, y: node.y + node.h / 2, ...light, radius, bright: light.brightFeet / (light.brightFeet + light.dimFeet)}];
  });
  return <g className="scene-lighting" pointerEvents="none">
    <defs>
      {sources.map(({id, color, bright, intensity}) => <radialGradient key={id} id={'lamp-' + id}>
        <stop stopColor={color} stopOpacity={Math.min(.85, .47 * intensity)}/>
        <stop offset={bright} stopColor={color} stopOpacity={Math.min(.6, .34 * intensity)}/>
        <stop offset={Math.min(1, bright + .02)} stopColor={color} stopOpacity={Math.min(.4, .21 * intensity)}/>
        <stop offset="1" stopColor={color} stopOpacity="0"/>
      </radialGradient>)}
    </defs>
    {intensity < 1 && <rect width="1800" height="1200" fill="#070b10" opacity={(1 - intensity) * .87}/>}
    {(color !== '#ffffff' || intensity > 1) && <rect width="1800" height="1200" fill={color} opacity={color === '#ffffff' ? (intensity - 1) * .22 : Math.min(.3, intensity * .17)} style={{mixBlendMode:'screen'}}/>}
    {sources.map(({id,x,y,radius}) => <circle key={id} cx={x} cy={y} r={radius} fill={'url(#lamp-' + id + ')'} style={{mixBlendMode:'screen'}}/>)}
  </g>;
}
