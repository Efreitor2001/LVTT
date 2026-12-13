import * as T from 'three';
import {GLTFLoader, type GLTF} from 'three/addons/loaders/GLTFLoader.js';
import {clone} from 'three/addons/utils/SkeletonUtils.js';
import {modelForToken, modelHeightForToken} from '../../lib/game/models';
import type {Token} from '../../lib/game/types';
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
  const idle = clips.find(c => /idle|standing/i.test(c.name));
  const walk = clips.find(c => /walking|walk|running|run/i.test(c.name));
  const attack = clips.find(c => /1h.*melee.*attack/i.test(c.name)) ?? clips.find(c => /attack|cast|shoot|spell/i.test(c.name));
  const death = clips.find(c => /death|dead|die/i.test(c.name));
  if (idle) {mixer.clipAction(idle).play();mixer.update(0);}
  const placement = fitCharacterToToken(rig, height);
  root.scale.setScalar(placement.scale);
  root.position.copy(placement.position);
  root.position.y -= TOKEN_MODEL_FOOT_Y;
  root.add(rig);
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
  let started = -Infinity, placementCheck = 0, attackClipStarted = false;

  function play(clip: T.AnimationClip | undefined, once = false, restart = false) {
    if (!clip) return;
    const animation = mixer.clipAction(clip);
    if (current === animation && !restart) return;
    if (current !== animation) current?.fadeOut(.13);
    animation.reset();
    animation.setLoop(once ? T.LoopOnce : T.LoopRepeat, once ? 1 : Infinity);
    animation.clampWhenFinished = once;
    animation.fadeIn(.13).play();
    current = animation;
  }

  return {
    update(delta: number, moving: boolean, down: boolean, dead: boolean) {
      const elapsed = (performance.now() - started) / 1000;
      const attacking = !down && elapsed < (attack ? Math.max(.55, Math.min(1.55, attack.duration)) : .55);
      const pulse = attacking && !attack ? Math.sin(Math.min(1, elapsed / .55) * Math.PI) : 0;
      if (dead && death) play(death, true);
      else if (attacking && attack) {
        play(attack, true, !attackClipStarted);
        attackClipStarted = true;
      } else play(moving && !down ? walk ?? idle : idle);
      const lowered = down && !(dead && death);
      motion.rotation.x = T.MathUtils.lerp(motion.rotation.x, lowered ? -Math.PI / 2 : -pulse * .22, Math.min(1, delta * 12));
      motion.position.y = TOKEN_MODEL_FOOT_Y + (lowered ? .28 : pulse * .12);
      motion.position.z = lowered ? height * .42 : pulse * .28;
      if (label) label.position.y = down ? .8 : height + .5;
      mixer.update(Math.min(.05, delta));
      placementCheck += delta;
      if (!down && !attacking && placementCheck > .35) {
        placementCheck = 0;
        keepCharacterOnToken(motion, root, rig, height, 0);
      }
    },
    attack() {started = performance.now();attackClipStarted = false;},
    dispose() {mixer.stopAllAction();mixer.uncacheRoot(rig);},
  };
}
