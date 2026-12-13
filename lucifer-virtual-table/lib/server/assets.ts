import 'server-only';
import type {PoolClient} from 'pg';
import {assetPathPattern, assetUploads, type AssetKind} from '../game/assets';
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

export async function uploadAsset(request: Request, worldId: string, kind: AssetKind, name: string) {
  const spec = assetUploads[kind];
  const bytes = Buffer.from(await readRequestBytes(request, spec.limit, 'Превышен размер файла. ' + spec.hint));
  const type = kind === 'audio' ? audioType(bytes) : kind === 'model' ? glbType(bytes) : imageType(bytes);
  const declared = (request.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
  const expected = declared === 'audio/x-wav' || declared === 'audio/wave' ? 'audio/wav' : declared === 'application/ogg' ? 'audio/ogg' : declared;
  if (!type || expected && expected !== 'application/octet-stream' && expected !== type) {
    throw new GameError('Формат файла не подходит. ' + spec.hint);
  }
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const campaign = await client.query('SELECT id FROM worlds WHERE id=$1 FOR UPDATE', [worldId]);
    if (!campaign.rowCount) throw new GameError('Кампания не найдена', 404);
    const {rows: [used]} = await client.query<{bytes: string}>('SELECT COALESCE(SUM(size),0) AS bytes FROM assets WHERE world_id=$1', [worldId]);
    if (Number(used.bytes) + bytes.length > 200_000_000) throw new GameError('Лимит файлов кампании: 200 МБ');
    const id = crypto.randomUUID();
    await client.query('INSERT INTO assets(id, world_id, type, size, data, kind, name) VALUES($1,$2,$3,$4,$5,$6,$7)',
      [id, worldId, type, bytes.length, bytes, kind, name]);
    await client.query('COMMIT');
    return {url: '/api/assets/' + id, name};
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

type Reference = {kind: AssetKind; url: string; detach: () => void};
function stateAssets(state: WorldState): Reference[] {
  const references: Reference[] = [];
  for (const scene of state.scenes) {
    if (assetPathPattern.test(scene.map)) references.push({kind: 'map', url: scene.map, detach: () => {scene.map = '';}});
    for (const token of scene.tokens) {
      if (token.portraitAsset) references.push({kind: 'portrait', url: token.portraitAsset, detach: () => {delete token.portraitAsset;}});
      if (token.modelAsset) references.push({kind: 'model', url: token.modelAsset, detach: () => {delete token.modelAsset;}});
    }
  }
  if (assetPathPattern.test(state.ambience)) references.push({kind: 'audio', url: state.ambience, detach: () => {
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
