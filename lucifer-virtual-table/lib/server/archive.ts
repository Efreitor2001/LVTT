import 'server-only';
import {crc32} from 'node:zlib';
import {zipSync,unzipSync} from 'three/addons/libs/fflate.module.js';
import {z} from 'zod';
import {assetUploads,type AssetKind} from '../game/assets';
import {GameError} from '../game/errors';
import type {WorldState} from '../game/types';
import {rollSchema,stateSchema} from '../game/validation';
import {getPool} from './postgres';
import {assetStorageLimit,lockAccountAssets,resolvedAssetType,saveAsset,stateAssets} from './assets';
import {readRequestBytes} from './request-body';

const manifestLimit=32_000_000,archiveLimit=assetStorageLimit+manifestLimit+2_000_000;
const maxFiles=5000;
const title=z.string().trim().min(1).max(100);
const timestamp=z.number().int().nonnegative().max(8640000000000000);
const manifestSchema=z.object({
 format:z.literal('lucifer-vtt-archive'),version:z.literal(1),title,state:stateSchema,
 history:z.array(z.object({name:title,createdAt:timestamp,state:stateSchema})).default([]),
 checkpoint:z.object({name:title,createdAt:timestamp,state:stateSchema}).optional(),
 assets:z.array(z.object({
  id:z.string().uuid(),kind:z.enum(['map','portrait','model','handout','audio']),name:z.string().max(100),
  crc:z.number().int().nonnegative(),
 })).max(maxFiles),
 events:z.array(z.object({
  name:title,kind:z.enum(['chat','roll','system']),visibility:z.enum(['all','gm']),createdAt:timestamp,
  data:z.object({actorTokenId:z.string().max(100).optional(),sceneId:z.string().max(100).optional(),recipientName:title.optional(),blind:z.boolean().optional(),revealed:z.boolean().optional(),text:z.string().max(4000).optional(),label:z.string().max(240).optional(),roll:rollSchema.optional()}),
 }).refine(e=>e.kind==='roll'?!!e.data.roll:e.data.text!==undefined)),
});

function references(state:WorldState,checkpoint?:{state:WorldState},history:{state:WorldState}[]=[]){
 // Undo is transient. The checkpoint is the persistent recovery mechanism.
 delete state.combatUndo;
 if(checkpoint)delete checkpoint.state.combatUndo;
 for(const h of history)delete h.state.combatUndo;
 return [...stateAssets(state),...(checkpoint?stateAssets(checkpoint.state):[]),...history.flatMap(h=>stateAssets(h.state))];
}

export async function downloadCampaign(worldId:string,userId:string){
 const client=await getPool().connect();
 try{
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const {rows:[world]}=await client.query<{title:string;state:WorldState}>(
   "SELECT w.title,w.state FROM worlds w JOIN members m ON w.id=m.world_id WHERE w.id=$1 AND m.user_id=$2 AND m.role='gm'",[worldId,userId]);
  if(!world)throw new GameError('Архив доступен только ведущему',403);
  const {rows:[checkpoint]}=await client.query(
   'SELECT name,created_at AS "createdAt",state FROM campaign_checkpoints WHERE world_id=$1',[worldId]);
  const {rows:history}=await client.query('SELECT name,created_at AS "createdAt",state FROM checkpoint_history WHERE world_id=$1 ORDER BY created_at DESC',[worldId]);
  const refs=references(world.state,checkpoint,history);
  const {rows:media}=await client.query<{id:string;kind:AssetKind;name:string;data:Buffer}>(
   "SELECT id,kind,name,data FROM assets WHERE world_id=$1 AND (kind='audio' OR id=ANY($2::text[])) ORDER BY id",
   [worldId,refs.map(ref=>ref.url.split('/').at(-1))]);
  if(media.length>maxFiles)throw new GameError('В архив помещается до 5000 файлов',413);
  const files:Record<string,Uint8Array>={};
  const assets=media.map(({id,kind,name,data})=>{
   files['assets/'+id]=data;
   return {id,kind,name,crc:crc32(data)};
  });
  if(refs.some(ref=>!files['assets/'+ref.url.split('/').at(-1)]))throw new GameError('Не удалось собрать все файлы кампании',409);
  const {rows:events}=await client.query(
   `SELECT name,kind,visibility,data,created_at AS "createdAt" FROM events
    WHERE world_id=$1 AND kind<>'ping' ORDER BY created_at,id`,[worldId]);
  files['campaign.json']=Buffer.from(JSON.stringify({format:'lucifer-vtt-archive',version:1,...world,checkpoint,history,assets,events}));
  if(files['campaign.json'].length>manifestLimit)throw new GameError('История и состояние кампании превышают 32 МБ',413);
  await client.query('COMMIT');
  const archive=zipSync(files,{level:0});
  return new Response(archive as Uint8Array<ArrayBuffer>,{headers:{
   'Content-Type':'application/zip','Content-Disposition':'attachment; filename="lucifer-'+worldId+'.zip"',
   'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff',
  }});
 }catch(error){await client.query('ROLLBACK');throw error;}
 finally{client.release();}
}

function unpack(bytes:Uint8Array){
 const seen=new Set<string>();
 let total=0;
 try{
  // Only the flat, uncompressed entries written above are accepted. Never extract to disk.
  if(bytes.length<22)throw new Error();
  const files=unzipSync(bytes,{filter:entry=>{
   const {name,size,compression,originalSize}=entry;
   if(compression!==0||size!==originalSize||size<=0||seen.has(name)||seen.size>maxFiles)throw new Error();
   if(name==='campaign.json'){
    if(size>manifestLimit)throw new Error();
   }else{
    total+=size;
    if(!/^assets\/[a-f0-9-]{36}$/.test(name)||size>10_000_000||total>assetStorageLimit)throw new Error();
   }
   seen.add(name);
   return true;
  }});
  const manifest=manifestSchema.parse(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(files['campaign.json'])));
  const {assets,state,checkpoint}=manifest;
  if(new Set(assets.map(a=>a.id)).size!==assets.length||seen.size!==assets.length+1)throw new Error();
  const links=new Map<string,string>();
  const media=assets.map(asset=>{
   const file=files['assets/'+asset.id];
   if(!file||file.length>assetUploads[asset.kind].limit||crc32(file)!==asset.crc)throw new Error();
   const buffer=Buffer.from(file.buffer,file.byteOffset,file.length);
   const id=crypto.randomUUID();
   links.set(asset.kind+':/api/assets/'+asset.id,'/api/assets/'+id);
   return {...asset,id,buffer,type:resolvedAssetType(buffer,asset.kind,'')};
  });
  for(const ref of references(state,checkpoint,manifest.history)){
   const replacement=links.get(ref.kind+':'+ref.url);
   if(!replacement)throw new Error();
   ref.replace(replacement);
  }
  return {...manifest,media};
 }catch{throw new GameError('Повреждённый или неподдерживаемый архив. Выберите исходный ZIP стола.',400);}
}

export async function restoreCampaign(request:Request,userId:string,actorName:string){
 const {title,state,checkpoint,history,events,media}=unpack(await readRequestBytes(request,archiveLimit));
 const client=await getPool().connect();
 const worldId=crypto.randomUUID(),now=Date.now();
 try{
  await client.query('BEGIN');
  await lockAccountAssets(client,userId);
  const {rows:[count]}=await client.query('SELECT count(*) AS n FROM worlds WHERE owner=$1',[userId]);
  if(count.n>=30)throw new GameError('Лимит в 30 кампаний на аккаунт',429);
  await client.query('INSERT INTO worlds(id,owner,title,state,created_at) VALUES ($1,$2,$3,$4,$5)',
   [worldId,userId,('Копия · '+title).slice(0,100),JSON.stringify(state),now]);
  await client.query("INSERT INTO members(world_id,user_id,name,role,last_seen) VALUES ($1,$2,$3,'gm',$4)",[worldId,userId,actorName,now]);
  for(const asset of media)await saveAsset(client,asset.id,{worldId,accountId:null},asset.type,asset.buffer,asset.kind,asset.name);
  if(checkpoint)await client.query(
   'INSERT INTO campaign_checkpoints(world_id,id,name,created_at,state) VALUES ($1,$2,$3,$4,$5)',
   [worldId,crypto.randomUUID(),checkpoint.name,checkpoint.createdAt,JSON.stringify(checkpoint.state)]);
  for(const point of history)await client.query(
   'INSERT INTO checkpoint_history(world_id,id,name,created_at,state) VALUES ($1,$2,$3,$4,$5)',
   [worldId,crypto.randomUUID(),point.name,point.createdAt,JSON.stringify(point.state)]);
  // Old invitations never grant access to the copy. Preserve the displayed author,
  // but do not post imported messages or rolls on behalf of another account.
  for(let index=0;index<events.length;index+=250){
   const page=events.slice(index,index+250).map(event=>({...event,id:crypto.randomUUID(),data:{...event.data,archived:true}}));
   await client.query(`INSERT INTO events(id,world_id,user_id,name,kind,visibility,data,created_at)
    SELECT id,$1,$2,name,kind,visibility,data,"createdAt" FROM jsonb_to_recordset($3::jsonb)
    AS e(id text,name text,kind text,visibility text,data jsonb,"createdAt" bigint)`,[worldId,userId,JSON.stringify(page)]);
  }
  await client.query('COMMIT');
  return {id:worldId};
 }catch(error){await client.query('ROLLBACK');throw error;}
 finally{client.release();}
}
