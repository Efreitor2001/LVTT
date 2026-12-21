import * as T from 'three';
import {GLTFLoader, type GLTF} from 'three/addons/loaders/GLTFLoader.js';
import {clone} from 'three/addons/utils/SkeletonUtils.js';
import {modelForToken, modelHeightForToken} from '../../lib/game/models';
import type {Token} from '../../lib/game/types';
import type {FinisherClass} from '../../lib/game/finishers';
import {finishers} from './finisher-art';
import {fogMaterial, type FogContext} from './scene3d';
import {fitCharacterToToken, keepCharacterOnToken, TOKEN_MODEL_FOOT_Y} from './character-placement';

const cache = new Map<string, Promise<GLTF>>();
function loadModel(url: string, builtIn: boolean) {
  if (!builtIn) return new GLTFLoader().loadAsync(url);
  const existing = cache.get(url);
  if (existing) return existing;
  const loading = new GLTFLoader().loadAsync(url).catch(error => {cache.delete(url); throw error;});
  cache.set(url, loading);
  return loading;
}

export async function attachCharacter(parent: T.Group, token: Token, fog: FogContext) {
  const id = modelForToken(token), url = token.modelAsset ?? (id ? '/models/' + id + '.glb' : null);
  if (!url) return null;
  const gltf = await loadModel(url, !token.modelAsset);
  if (parent.userData.disposed) return null;

  const rig = clone(gltf.scene), root = new T.Group(), motion = new T.Group(), height = modelHeightForToken(token);
  const mixer = new T.AnimationMixer(rig), clips = gltf.animations;
  const idle = clips.find(c => /^(idle|standing)$/i.test(c.name)) ?? clips.find(c => /idle|standing/i.test(c.name));
  const walk = clips.find(c => /^(walk|walking)(?:_a)?$/i.test(c.name)) ?? clips.find(c => /walking|walk|running|run/i.test(c.name));
  const attack = clips.find(c => /1h.*melee.*attack/i.test(c.name)) ?? clips.find(c => /attack|cast|shoot|spell/i.test(c.name));
  const death = clips.find(c => /death|dead|die/i.test(c.name));
  if (idle) {mixer.clipAction(idle).play().paused=true;mixer.update(0);}
  const placement = fitCharacterToToken(rig, height);
  root.scale.setScalar(placement.scale);
  root.position.copy(placement.position);
  root.position.y -= TOKEN_MODEL_FOOT_Y;
  const standing=root.position.clone();
  root.add(rig);
  // Track a single transform for animation root motion. Sampling the entire
  // skinned mesh on a timer made asymmetric poses slide as weapons moved.
  const bones:T.Bone[]=[];
  rig.traverse(node=>{if(node instanceof T.Bone&&!(node.parent instanceof T.Bone))bones.push(node);});
  let anchor:T.Object3D=bones[0]??rig;
  if(!bones.length)while(anchor.children.length===1&&!(anchor instanceof T.Mesh))anchor=anchor.children[0];
  const local=new T.Vector3(),inverse=new T.Matrix4();
  function anchorPosition(){
    anchor.updateWorldMatrix(true,false);
    return local.setFromMatrixPosition(anchor.matrixWorld).applyMatrix4(inverse.copy(root.matrixWorld).invert());
  }
  const origin=anchorPosition().clone();
  motion.position.y = TOKEN_MODEL_FOOT_Y;
  motion.add(root);

  root.traverse(node => {
    node.userData.tokenId = token.id;
    if (!(node instanceof T.Mesh)) return;
    node.castShadow = true;
    node.receiveShadow = true;
    node.geometry = node.geometry.clone();
    const original = Array.isArray(node.material) ? node.material : [node.material];
    const materials = original.map(material => {
      const copy = material.clone();
      if (copy instanceof T.MeshStandardMaterial) {
        copy.roughness = Math.max(.65, copy.roughness);
        fogMaterial(copy, fog);
      }
      return copy;
    });
    node.material = Array.isArray(node.material) ? materials : materials[0];
  });
  parent.add(motion);
  parent.userData.modelId = token.modelAsset ?? id;

  const portrait = parent.children.find(node => node.userData.portrait);
  if (portrait instanceof T.Mesh) {
    parent.remove(portrait);
    portrait.geometry.dispose();
    (portrait.material as T.MeshStandardMaterial).map?.dispose();
    (portrait.material as T.Material).dispose();
  }
  const label = parent.children.find(node => node instanceof T.Sprite);
  let current = idle ? mixer.clipAction(idle) : null;
  let stride = 0, phase = 0;
  let special: FinisherClass | undefined, strike = attack;
  let started = -Infinity, blend = 0, attackClipStarted = false, settledDeath=false;

  function play(clip: T.AnimationClip | undefined, once = false, restart = false, duration = clip?.duration) {
    if(!clip){
      if(current){
        mixer.stopAllAction();
        current=null;
        blend=0;
        root.position.copy(standing);
        root.scale.setScalar(placement.scale);
      }
      return;
    }
    const animation = mixer.clipAction(clip);
    if (current === animation && !restart) return;
    if (current !== animation) current?.fadeOut(.13);
    animation.reset().setEffectiveTimeScale(duration ? clip.duration / duration : 1);
    animation.setLoop(once ? T.LoopOnce : T.LoopRepeat, once ? 1 : Infinity);
    animation.clampWhenFinished = once;
    animation.fadeIn(.13).play();
    animation.paused=clip===idle;
    blend=.14;
    current = animation;
  }

  return {
    update(delta: number, moving: boolean, down: boolean, dead: boolean) {
      // A snapped drag may deliver only one position sample per step.
      // Keep the stride and the demand-driven renderer alive between samples.
      const elapsed = (performance.now() - started) / 1000;
      const style = special && finishers[special];
      const duration = style ? style.impact + .5 : attack ? T.MathUtils.clamp(attack.duration,.55,1.55) : .55;
      const attacking = !down && elapsed < duration;
      stride = down || attacking ? 0 : moving ? .24 : Math.max(0, stride - delta);
      const walking = stride > 0;
      phase = walking ? phase + delta * 10 : 0;
      const step = !walk && walking ? Math.sin(phase) * Math.min(1, stride * 10) : 0;
      const pulse = attacking ? Math.sin(Math.PI * elapsed / duration) : 0;
      const reach = special === 'monk' ? .65+.35*Math.cos((elapsed-.69)*Math.PI*2/.13)
        : special === 'rogue' ? 1.5*pulse**4 : 1;
      const lunge = style?.melee ? pulse*pulse*reach : 0;
      const lift = style && !style.melee && special!=='ranger' ? pulse : 0;
      if (dead && death) play(death, true);
      else if (attacking && strike) {
        play(strike, true, !attackClipStarted, duration);
        if (!attackClipStarted) mixer.clipAction(strike).time = Math.max(0,elapsed-delta) * strike.duration / duration;
        attackClipStarted = true;
      } else play(walking ? walk ?? idle : idle);
      const lowered = down && !(dead && death);
      const goal=lowered?-Math.PI/2:!strike?-pulse*.22:lunge*.14-lift*.1;
      motion.rotation.z=step*.08+(special==='bard'?Math.sin(elapsed*9)*pulse*.16:0);
      motion.rotation.x=T.MathUtils.damp(motion.rotation.x,goal,15,delta);
      if(Math.abs(motion.rotation.x-goal)<.001)motion.rotation.x=goal;
      const tilt=-Math.sin(motion.rotation.x);
      motion.position.y=TOKEN_MODEL_FOOT_Y+(lowered?Math.min(.28,height*.17)*tilt:Math.abs(step)*.07+lift*.22+(!strike?pulse*.12:0));
      motion.position.z=lowered?height*.5*tilt:lunge*.32+(!strike?pulse*.18:0);
      if(label)label.position.y=down?.8:height+.5;
      const dying=!!(dead&&death);
      if(!dying&&settledDeath){
        root.position.copy(standing);
        root.scale.setScalar(placement.scale);
        settledDeath=false;
      }
      if(blend>0||current&&!current.paused){
        mixer.update(Math.min(.05,delta));
        blend=Math.max(0,blend-delta);
        if(!dying){
          const point=anchorPosition();
          root.position.copy(standing);
          root.position.x+=(origin.x-point.x)*placement.scale;
          root.position.z+=(origin.z-point.z)*placement.scale;
        }
      }
      if(dying&&current?.paused&&!settledDeath&&blend===0){
        keepCharacterOnToken(motion,root,rig,height,0,true);
        settledDeath=true;
      }
      return walking||blend>0||attacking||motion.rotation.x!==goal||!!(dying&&current&&!current.paused);
    },
    attack(id?: FinisherClass, age = 0) {
      special = id;
      strike = id ? clips.find(c => c.name === finishers[id].clip) ?? attack : attack;
      started = performance.now() - age;
      attackClipStarted = false;
    },
    dispose() {mixer.stopAllAction();mixer.uncacheRoot(rig);},
  };
}
