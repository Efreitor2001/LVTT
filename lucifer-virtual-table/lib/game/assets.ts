export const assetPathPattern = /^\/api\/assets\/[a-f0-9-]{36}$/;
export const builtInSounds = {none: 'Без звука', rain: 'Дождь', wind: 'Ветер'} as const;
export type BuiltInSound = keyof typeof builtInSounds;
export type AssetKind = 'map' | 'portrait' | 'model' | 'audio' | 'handout';
export type CampaignSound = {url: string; name: string};
export const assetUploadChunkBytes = 512 * 1024;

export const assetUploads: Record<AssetKind, {accept: string; hint: string; limit: number}> = {
  map: {accept: 'image/png,image/jpeg,image/webp', hint: 'PNG, JPEG или WebP · до 10 МБ', limit: 10_000_000},
  handout: {accept: 'image/png,image/jpeg,image/webp', hint: 'PNG, JPEG или WebP · до 5 МБ', limit: 5_000_000},
  portrait: {accept: 'image/png,image/jpeg,image/webp', hint: 'PNG, JPEG или WebP · до 5 МБ', limit: 5_000_000},
  model: {accept: '.glb,model/gltf-binary', hint: 'GLB со встроенными текстурами · до 10 МБ', limit: 10_000_000},
  audio: {accept: '.mp3,.wav,.ogg,.oga,audio/mpeg,audio/wav,audio/ogg', hint: 'MP3, WAV или Ogg · до 10 МБ', limit: 10_000_000},
};

export function isBuiltInSound(value: string): value is BuiltInSound {
  return Object.hasOwn(builtInSounds, value);
}
