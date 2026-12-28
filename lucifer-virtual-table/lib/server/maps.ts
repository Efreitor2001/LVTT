import 'server-only';
import type {PoolClient} from 'pg';
import {groundFloor} from '../game/floors';
import {snapshotSceneMap} from '../game/scene-map';
import type {Scene} from '../game/types';
import {getPool} from './postgres';

export function mapHistoryKey(sceneId:string,floorId=groundFloor) {
 return floorId===groundFloor?sceneId:JSON.stringify([sceneId,floorId]);
}

export async function recordMapVersions(client:PoolClient,worldId:string,before:Scene,after:Scene) {
 const now=Date.now(),key=mapHistoryKey(before.id,before.viewFloorId);
 await client.query(`INSERT INTO map_revisions(world_id,scene_id,revision,snapshot,created_at)
  VALUES($1,$2,$3,$4,$7),($1,$2,$5,$6,$7) ON CONFLICT DO NOTHING`,
 [worldId,key,before.mapRevision??0,JSON.stringify(snapshotSceneMap(before)),after.mapRevision,JSON.stringify(snapshotSceneMap(after)),now]);
 await client.query(`DELETE FROM map_revisions WHERE world_id=$1 AND scene_id=$2 AND revision IN (
   SELECT revision FROM map_revisions WHERE world_id=$1 AND scene_id=$2 ORDER BY revision DESC OFFSET 20
 )`,[worldId,key]);
}

export async function mapVersions(worldId:string,sceneId:string) {
 const {rows}=await getPool().query<{revision:number;createdAt:string}>('SELECT revision,created_at AS "createdAt" FROM map_revisions WHERE world_id=$1 AND scene_id=$2 ORDER BY revision DESC',[worldId,sceneId]);
 return rows.map(row=>({revision:row.revision,createdAt:Number(row.createdAt)}));
}

export async function mapVersion(worldId:string,sceneId:string,revision:number) {
 const {rows}=await getPool().query('SELECT snapshot FROM map_revisions WHERE world_id=$1 AND scene_id=$2 AND revision=$3',[worldId,sceneId,revision]);
 return rows[0]?.snapshot;
}
