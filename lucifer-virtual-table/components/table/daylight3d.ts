import * as T from 'three';
import {defaultSceneLighting,type TimeOfDay} from '../../lib/game/lighting';
import type {Scene} from '../../lib/game/types';

// One set of lights per WebGL scene, including the stacked floors. Only
// ambient and directional light follow the clock. Local fires stay warm.
export function createDaylight(world:T.Scene,center:T.Vector3,scale:number,initial:TimeOfDay){
  const sky=new T.HemisphereLight(),sun=new T.DirectionalLight();
  world.add(sky,sun,sun.target);
  sun.target.position.copy(center);
  sun.castShadow=true;
  sun.shadow.mapSize.set(2048,2048);
  Object.assign(sun.shadow.camera,{left:-23*scale,right:23*scale,top:23*scale,bottom:-23*scale});
  sun.shadow.bias=-.0003;
  sun.shadow.normalBias=.03;

  const day={sky:new T.Color('#e4edff'),ground:new T.Color('#35435e'),sun:new T.Color('#ffe6b5'),
    position:new T.Vector3(-12,30,8),background:new T.Color('#0f1523')};
  const night={sky:new T.Color('#84a4ff'),ground:new T.Color('#526ea8'),sun:new T.Color('#90b8ff'),
    position:new T.Vector3(14,23,-10),background:new T.Color('#060b1d')};
  const tint=new T.Color();
  const backdrop=new T.Color();
  world.background=backdrop;
  world.fog=new T.Fog(backdrop,65*scale,120*scale);
  let target=initial==='night'?1:0,from=target,amount=target,started=0;
  let previousColor='',previousIntensity=-1;

  return function update(time:TimeOfDay,base:Scene['lighting']=defaultSceneLighting,now:number,reduced:boolean){
    const next=time==='night'?1:0;
    if(next!==target){
      from=amount;
      target=next;
      started=now;
    }
    if(amount===target&&previousColor===base.color&&previousIntensity===base.intensity)return false;
    const t=reduced?1:T.MathUtils.smoothstep(now-started,0,850);
    amount=t===1?target:T.MathUtils.lerp(from,target,t);
    previousColor=base.color;
    previousIntensity=base.intensity;
    tint.set(base.color);
    sky.color.copy(day.sky).lerp(night.sky,amount).multiply(tint);
    sky.groundColor.copy(day.ground).lerp(night.ground,amount).multiply(tint);
    sky.intensity=base.intensity*T.MathUtils.lerp(2.7,.9,amount);
    sun.color.copy(day.sun).lerp(night.sun,amount).multiply(tint);
    sun.intensity=base.intensity*T.MathUtils.lerp(3,.76,amount);
    sun.position.lerpVectors(day.position,night.position,amount).multiplyScalar(scale).add(center);
    backdrop.copy(day.background).lerp(night.background,amount);
    world.fog?.color.copy(backdrop);
    return amount!==target;
  };
}
