import 'server-only';
import type {PoolClient} from 'pg';
import {assetPathPattern, assetUploadChunkBytes, assetUploads, type AssetKind} from '../game/assets';
import {GameError} from '../game/errors';
import type {WorldState} from '../game/types';
import {getPool} from './postgres';
import {readRequestBytes} from './request-body';

function imageType(data: Buffer) {
  if (data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png';
  if (data[0] === 255 && data[1] === 216 && data[2] === 255) return 'image/jpeg';
  if (data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return '';
}

function audioType(data: Buffer) {
  if (data.toString('ascii', 0, 4) === 'OggS' && data.length > 32) return 'audio/ogg';
  if (data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WAVE' && data.length >= 44) return 'audio/wav';
  if (data.length > 10 && (data.toString('ascii', 0, 3) === 'ID3' || data[0] === 255 && (data[1] & 0xe0) === 0xe0)) return 'audio/mpeg';
  return '';
}

function glbType(data: Buffer) {
  if (data.length < 24 || data.toString('ascii', 0, 4) !== 'glTF' || data.readUInt32LE(4) !== 2 || data.readUInt32LE(8) !== data.length) return '';
  const jsonLength = data.readUInt32LE(12);
  if (data.toString('ascii', 16, 20) !== 'JSON' || jsonLength > 2_000_000 || 20 + jsonLength > data.length || jsonLength % 4 !== 0) return '';
  try {
    const model = JSON.parse(data.toString('utf8', 20, 20 + jsonLength)) as {
      asset?: {version?: string}; scenes?: unknown[]; buffers?: {uri?: unknown}[];
      images?: {uri?: unknown; mimeType?: string; bufferView?: unknown}[]; extensionsRequired?: string[];
    };
    if (model.asset?.version !== '2.0' || !model.scenes?.length || model.buffers?.some(buffer => buffer.uri !== undefined)) return '';
    if (model.images?.some(img => img.uri !== undefined || typeof img.bufferView !== 'number'
      || !['image/jpeg', 'image/png', 'image/webp', 'image/avif'].includes(img.mimeType ?? ''))) return '';
    if (model.extensionsRequired?.some(ext => ['KHR_draco_mesh_compression', 'EXT_meshopt_compression', 'KHR_texture_basisu'].includes(ext))) return '';
    return 'model/gltf-binary';
  } catch {
    return '';
  }
}

const audioAliases: Record<string, string> = {
  'audio/x-wav': 'audio/wav', 'audio/vnd.wave': 'audio/wav', 'audio/wave': 'audio/wav',
  'audio/mp3': 'audio/mpeg', 'audio/x-mp3': 'audio/mpeg', 'application/ogg': 'audio/ogg',
};
export const assetStorageLimit = 200_000_000;
const uploadLifetime = 60 * 60 * 1000;

export function resolvedAssetType(bytes: Buffer, kind: AssetKind, contentType: string) {
  const type = kind === 'audio' ? audioType(bytes) : kind === 'model' ? glbType(bytes) : imageType(bytes);
  const declared = contentType.split(';')[0].trim().toLowerCase();
  const expected = audioAliases[declared] ?? declared;
  if (!type || expected && expected !== 'application/octet-stream' && expected !== type) {
    throw new GameError('Формат файла не подходит. ' + assetUploads[kind].hint);
  }
  return type;
}

async function lockAssets(client: PoolClient, worldId: string) {
  const campaign = await client.query('SELECT id FROM worlds WHERE id=$1 FOR NO KEY UPDATE', [worldId]);
  if (!campaign.rowCount) throw new GameError('Кампания не найдена', 404);
}

export async function lockAccountAssets(client: PoolClient, accountId: string) {
  const account = await client.query('SELECT id FROM accounts WHERE id=$1 FOR NO KEY UPDATE', [accountId]);
  if (!account.rowCount) throw new GameError('Аккаунт не найден', 404);
}

type AssetScope = {worldId: string | null; accountId: string | null};

async function checkAssetQuota(client: PoolClient, scope: AssetScope, size: number) {
  const {rows: [used]} = await client.query<{bytes: number}>(`
    SELECT (SELECT COALESCE(SUM(size),0) FROM assets
              WHERE (world_id=$1 OR account_id=$2) AND (expires_at IS NULL OR expires_at>$3))
         + (SELECT COALESCE(SUM(size),0) FROM asset_uploads
              WHERE (world_id=$1 OR world_id IS NULL AND user_id=$2) AND expires_at>$3) AS bytes
  `, [scope.worldId, scope.accountId, Date.now()]);
  if (Number(used.bytes) + size > assetStorageLimit) {
    throw new GameError(scope.accountId ? 'Лимит файлов аккаунта: 200 МБ' : 'Лимит файлов кампании: 200 МБ');
  }
}

export async function saveAsset(client: PoolClient, id: string, scope: AssetScope, type: string, bytes: Buffer, kind: AssetKind, name: string) {
  await client.query('INSERT INTO assets(id,world_id,account_id,type,size,data,kind,name,expires_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
    [id, scope.worldId, scope.accountId, type, bytes.length, bytes, kind, name, scope.accountId ? Date.now()+uploadLifetime : null]);
  return {url: '/api/assets/' + id, name};
}

export async function uploadAsset(request: Request, worldId: string, kind: AssetKind, name: string) {
  const spec = assetUploads[kind];
  const bytes = Buffer.from(await readRequestBytes(request, spec.limit, 'Превышен размер файла. ' + spec.hint));
  const type = resolvedAssetType(bytes, kind, request.headers.get('content-type') ?? '');
  const client = await getPool().connect();
  try {
    const scope = {worldId, accountId: null};
    await client.query('BEGIN');
    await lockAssets(client, worldId);
    await checkAssetQuota(client, scope, bytes.length);
    const asset = await saveAsset(client, crypto.randomUUID(), scope, type, bytes, kind, name);
    await client.query('COMMIT');
    return asset;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function uploadAssetPart(request: Request, worldId: string | null, userId: string, kind: AssetKind, name: string,
  part: {id: string; size: number; offset: number}) {
  const {id, size, offset} = part, spec = assetUploads[kind];
  if (size < 1 || size > spec.limit) throw new GameError('Некорректный размер файла. ' + spec.hint, 413);
  if (offset >= size || offset % assetUploadChunkBytes !== 0) throw new GameError('Некорректная часть файла');
  const length = Math.min(assetUploadChunkBytes, size - offset);
  const bytes = Buffer.from(await readRequestBytes(request, length));
  if (bytes.length !== length) throw new GameError('Часть файла получена не полностью', 408);

  const client = await getPool().connect();
  try {
    const scope = {worldId, accountId: worldId===null ? userId : null}, now = Date.now();
    await client.query('BEGIN');
    if (worldId===null) await lockAccountAssets(client, userId);
    else await lockAssets(client, worldId);
    if (offset === 0) {
      await client.query('DELETE FROM asset_uploads WHERE (world_id=$1 OR world_id IS NULL AND user_id=$2) AND expires_at<=$3',
        [worldId, scope.accountId, now]);
      if (scope.accountId) await client.query('DELETE FROM assets WHERE account_id=$1 AND expires_at<=$2', [scope.accountId, now]);
    }
    const {rows: [saved]} = await client.query<{size: number; name: string; kind: string}>(
      'SELECT size,name,kind FROM assets WHERE id=$1 AND (world_id=$2 OR account_id=$3) AND (expires_at IS NULL OR expires_at>$4)',
      [id, worldId, scope.accountId, now]);
    if (saved) {
      if (saved.size !== size || saved.name !== name || saved.kind !== kind) throw new GameError('Параметры загрузки изменились', 409);
      await client.query('COMMIT');
      return {received: size, url: '/api/assets/' + id, name};
    }
    const {rows: [upload]} = await client.query<{world_id: string | null; user_id: string; size: number; received: number; kind: string; name: string}>(
      'SELECT world_id,user_id,size,received,kind,name FROM asset_uploads WHERE id=$1 AND expires_at>$2', [id, now]);
    if (upload && (upload.world_id !== worldId || upload.user_id !== userId || upload.kind !== kind
      || upload.size !== size || upload.name !== name)) throw new GameError('Параметры загрузки изменились', 409);
    const received = upload?.received ?? 0;
    if (offset > received) throw new GameError('Загрузка прервалась. Выберите файл ещё раз.', 409);
    const expiresAt = now + uploadLifetime;
    if (!upload) {
      await checkAssetQuota(client, scope, size);
      await client.query('INSERT INTO asset_uploads(id,world_id,user_id,kind,name,size,expires_at) VALUES($1,$2,$3,$4,$5,$6,$7)',
        [id, worldId, userId, kind, name, size, expiresAt]);
    }
    if (offset < received) {
      const {rows: [previous]} = await client.query<{data: Buffer}>('SELECT data FROM asset_upload_parts WHERE upload_id=$1 AND part_offset=$2', [id, offset]);
      if (!previous?.data.equals(bytes)) throw new GameError('Содержимое части файла изменилось', 409);
      await client.query('COMMIT');
      return {received};
    }
    await client.query('INSERT INTO asset_upload_parts(upload_id,part_offset,data) VALUES($1,$2,$3)', [id, offset, bytes]);
    const next = received + bytes.length;
    if (next === size) {
      const {rows} = await client.query<{data: Buffer}>('SELECT data FROM asset_upload_parts WHERE upload_id=$1 ORDER BY part_offset', [id]);
      const binary = Buffer.concat(rows.map(row => row.data));
      const type = resolvedAssetType(binary, kind, '');
      const asset = await saveAsset(client, id, scope, type, binary, kind, name);
      await client.query('DELETE FROM asset_uploads WHERE id=$1', [id]);
      await client.query('COMMIT');
      return {received: next, ...asset};
    }
    await client.query('UPDATE asset_uploads SET received=$2,expires_at=$3 WHERE id=$1', [id, next, expiresAt]);
    await client.query('COMMIT');
    return {received: next};
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function copyAccountAssets(client: PoolClient, worldId: string, accountId: string, assetIds: string[]) {
  const copies = new Map<string, string>();
  if (!assetIds.length) return copies;
  const {rows} = await client.query<{id: string; size: number; copy_id: string | null}>(`
    SELECT a.id,a.size,c.id AS copy_id FROM assets a
    LEFT JOIN assets c ON c.world_id=$1 AND c.source_asset_id=a.id
    WHERE a.account_id=$2 AND a.id=ANY($3) AND a.expires_at IS NULL
  `, [worldId, accountId, assetIds]);
  if (rows.length!==assetIds.length) throw new GameError('Файл токена недоступен', 404);
  const bytes = rows.reduce((size, row) => size + (row.copy_id ? 0 : row.size), 0);
  if (bytes) await checkAssetQuota(client, {worldId, accountId: null}, bytes);
  for (const row of rows) {
    const copyId = row.copy_id ?? crypto.randomUUID();
    if (!row.copy_id) {
      await client.query(`INSERT INTO assets(id,world_id,type,size,data,kind,name,source_asset_id)
        SELECT $1,$2,type,size,data,kind,name,id FROM assets WHERE id=$3 AND account_id=$4`,
        [copyId, worldId, row.id, accountId]);
    }
    copies.set(row.id, '/api/assets/' + copyId);
  }
  return copies;
}

type Reference = {kind: AssetKind; url: string; replace: (url:string) => void; detach: () => void};
export function stateAssets(state: WorldState): Reference[] {
  const references: Reference[] = [];
  for (const note of state.journal) {
    if (note.image) references.push({kind:'handout',url:note.image,replace:url=>{note.image=url;},detach:()=>{delete note.image;}});
  }
  for (const scene of state.scenes) {
    if (scene.referenceImage&&assetPathPattern.test(scene.referenceImage))references.push({kind:'map',url:scene.referenceImage,replace:url=>{scene.referenceImage=url;},detach:()=>{delete scene.referenceImage;}});
    for (const map of [scene,...(scene.floors??[])]) {
    if (assetPathPattern.test(map.map)) references.push({kind: 'map', url: map.map, replace:url=>{map.map=url;}, detach: () => {map.map = '';}});
    for (const node of map.mapData?.elements ?? []) {
      if (node.raster && assetPathPattern.test(node.raster.url)) references.push({kind: 'map', url: node.raster.url, replace:url=>{node.raster!.url=url;}, detach: () => {
        if (map.mapData) map.mapData.elements = map.mapData.elements.filter(element => element.id !== node.id);
      }});
    }
    }
    for (const token of scene.tokens) {
      if (token.portraitAsset) references.push({kind: 'portrait', url: token.portraitAsset, replace:url=>{token.portraitAsset=url;}, detach: () => {delete token.portraitAsset;}});
      if (token.modelAsset) references.push({kind: 'model', url: token.modelAsset, replace:url=>{token.modelAsset=url;}, detach: () => {delete token.modelAsset;}});
    }
  }
  if (assetPathPattern.test(state.ambience)) references.push({kind: 'audio', url: state.ambience, replace:url=>{state.ambience=url;}, detach: () => {
    state.ambience = 'none'; delete state.ambienceName; delete state.ambienceStartedAt;
  }});
  return references;
}

export function detachCampaignMedia(state: WorldState) {
  for (const reference of stateAssets(state)) reference.detach();
}

export async function reconcileCampaignMedia(client: PoolClient, worldId: string, state: WorldState, previous?: WorldState) {
  const before = new Set(previous && stateAssets(previous).map(ref => ref.kind + ':' + ref.url));
  const changed = stateAssets(state).filter(ref => !before.has(ref.kind + ':' + ref.url));
  if (!changed.length) return;
  const {rows} = await client.query<{id: string; kind: AssetKind; name: string}>(
    'SELECT id, kind, name FROM assets WHERE world_id=$1 AND id=ANY($2)', [worldId, changed.map(ref => ref.url.split('/').at(-1))],
  );
  const available = new Map(rows.map(row => [row.kind + ':/api/assets/' + row.id, row.name]));
  for (const reference of changed) {
    const name = available.get(reference.kind + ':' + reference.url);
    if (name === undefined) {
      if (previous) throw new GameError('Файл недоступен в этой кампании', 404);
      reference.detach();
    } else if (reference.kind === 'audio') {
      state.ambienceName = name || 'Загруженный звук';
    }
  }
}
