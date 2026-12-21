import {z} from 'zod';
import type {MapElement} from './map-document';
import type {Scene} from './types';
import {feetToScene, sceneDistanceScale} from './area';

export const timeOfDaySchema = z.enum(['day', 'night']);
export type TimeOfDay = z.infer<typeof timeOfDaySchema>;

export const lightColor = z.string().regex(/^#[a-f\d]{6}$/i);
export const sceneLightingSchema = z.object({color: lightColor, intensity: z.number().min(0).max(2)});
export const sourceLightingSchema = z.object({
  color: lightColor, intensity: z.number().min(0).max(2),
  brightFeet: z.number().min(0).max(300), dimFeet: z.number().min(0).max(300),
});
export const defaultSceneLighting = {color: '#ffffff', intensity: 1};

export function sourceLighting(node: MapElement) {
  if (node.kind !== 'object' || node.asset !== 'torch' && node.asset !== 'campfire') return null;
  const distance = node.asset === 'torch' ? 20 : 10;
  return node.light ?? {color: '#ffbf69', intensity: 1, brightFeet: distance, dimFeet: distance};
}

export function lightRadius(scene: Scene, feet: number) {
  return feetToScene(scene, feet) * sceneDistanceScale(scene);
}
