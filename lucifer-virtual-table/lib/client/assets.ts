import {assetPathPattern,assetUploadChunkBytes,assetUploads,type AssetKind,type CampaignSound} from '../game/assets';
import type {TokenAssetKind} from '../game/personal-tokens';
import {responseJson,retryTransfer} from './http';

async function uploadAssetAt(path: string, file: File, kind: AssetKind, progress?: (percent: number) => void): Promise<CampaignSound> {
  const spec = assetUploads[kind];
  if (!file.size) throw new Error('Файл пуст');
  if (file.size > spec.limit) throw new Error('Превышен размер файла. ' + spec.hint);

  const uploadId = crypto.randomUUID();
  for (let offset = 0; offset < file.size; offset += assetUploadChunkBytes) {
    const end = Math.min(offset + assetUploadChunkBytes, file.size);
    const params = new URLSearchParams({kind, name: file.name, uploadId, size: String(file.size), offset: String(offset)});
    const result = await retryTransfer(async () => responseJson<{received: number; url?: string; name?: string}>(await fetch(
      path + '?' + params,
      {method: 'POST', headers: {'Content-Type': 'application/octet-stream'}, body: file.slice(offset, end), signal: AbortSignal.timeout(20_000)},
    )));
    if (result.received !== end) throw new Error('Не удалось подтвердить загрузку файла');
    progress?.(Math.floor(100 * end / file.size));
    if (end === file.size && result.url && assetPathPattern.test(result.url)) return {url: result.url, name: result.name ?? file.name};
  }
  throw new Error('Сервер не сохранил файл');
}

export function uploadCampaignAsset(worldId: string, file: File, kind: AssetKind, progress?: (percent: number) => void) {
  return uploadAssetAt('/api/worlds/' + worldId + '/upload', file, kind, progress);
}

export function uploadPersonalAsset(file: File, kind: TokenAssetKind, progress?: (percent: number) => void) {
  return uploadAssetAt('/api/personal-tokens/upload', file, kind, progress);
}
