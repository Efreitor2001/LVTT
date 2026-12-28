import {readEvents,writeEvent} from './events';
import {database as db,getPool} from './postgres';
import { getCurrentUser } from './auth';
import { createSeed } from '../game/seed';
import { stateSchema,originSchema } from '../game/validation';
import { GameError, playerView } from '../game/commands';
import { DiceError } from '../game/dice';
import type { Command, WorldState, Member } from '../game/types';
import { z } from 'zod';
import { sameOrigin } from './origin';
import { readRequestJson, RequestBodyTooLarge } from './request-body';
import {downloadCampaign,restoreCampaign} from './archive';
import {mutateWorld} from './world-mutation';
import {liveMove} from './live-move';
import {publishRoom} from './room-bus';
import {loadParty} from '../game/parties';
import {actorActions,translateDefaults,characterToken} from './catalog';
import {detachCampaignMedia,uploadAsset,uploadAssetPart} from './assets';
import {tokenAssetKinds} from '../game/personal-tokens';
import type {AssetKind} from '../game/assets';
import {deletePersonalToken,listPersonalTokens,savePersonalToken} from './personal-tokens';
import {mapHistoryKey,mapVersion,mapVersions} from './maps';
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const uuid=()=>crypto.randomUUID();
async function hash(v:string){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v)))].map(x=>x.toString(16).padStart(2,'0')).join('');}
async function receiveAsset(request:Request,worldId:string|null,userId:string,kind:AssetKind,params:URLSearchParams){
 const name=(params.get('name')??'').replace(/[\u0000-\u001f\u007f]/g,'').trim().slice(0,100);
 const filename=name||(kind==='audio'?'Загруженный звук':'');
 if(worldId===null||params.has('uploadId')){
  const part=z.object({id:z.string().uuid(),size:z.coerce.number().int().positive(),offset:z.coerce.number().int().nonnegative()})
   .parse({id:params.get('uploadId'),size:params.get('size'),offset:params.get('offset')});
  const result=await uploadAssetPart(request,worldId,userId,kind,filename,part);
  return json(result,'url' in result?201:200);
 }
 return json(await uploadAsset(request,worldId,kind,filename),201);
}
export async function api(request:Request,parts:string[]) {
 try {
  const user=await getCurrentUser();if(!user)throw new GameError('Войдите, чтобы сохранить кампанию и играть вместе',401);
  
  if(request.method!=='GET'&&!sameOrigin(request))throw new GameError('Источник запроса не разрешён',403);
  const [resource,id,action]=parts;
  const accountName=await db.prepare('SELECT name FROM profiles WHERE user_id=?').bind(user.userId).first<{name:string}>();const actorName=(accountName?.name??user.displayName).slice(0,60);
  const body=()=>readRequestJson(request,4_000_000);
  if(resource==='archives'&&!id&&request.method==='POST')return json(await restoreCampaign(request,user.userId,actorName),201);
  if(resource==='worlds'&&id&&action==='live'&&request.method==='POST'){await liveMove(id,user.userId,await body());return json({ok:true});}
  if(resource==='heroes'&&!action){
   const pool=getPool();
   if(!id&&request.method==='GET'){
    const {rows:heroes}=await pool.query('SELECT id,name,creation FROM account_heroes WHERE user_id=$1 ORDER BY created_at DESC',[user.userId]);
    return json({heroes});
   }
   if(!id&&request.method==='POST'){
    const input=z.object({name:z.string().trim().min(1).max(100),species:z.string().max(100),subraceId:z.string().max(100).optional(),
     classId:z.string().max(100),subclassId:z.string().max(100).optional(),level:z.number().int().min(1).max(20),
     scores:z.record(z.string().max(12),z.number().int()),abilities:z.array(z.string().max(100)).max(50),origin:originSchema.optional()}).parse(await body());
    const token=characterToken({type:'catalog.character',...input},createSeed().scenes[0]);
    const {rows}=await pool.query(`INSERT INTO account_heroes(id,user_id,name,creation,created_at)
     SELECT $1,$2,$3,$4,$5 WHERE (SELECT count(*) FROM account_heroes WHERE user_id=$2)<100 RETURNING id,name,creation`,
     [token.id,user.userId,input.name,JSON.stringify(input),Date.now()]);
    if(!rows.length)throw new GameError('В библиотеке уже 100 героев');
    return json({hero:rows[0]},201);
   }
   if(id&&request.method==='DELETE'){
    const gone=await pool.query('DELETE FROM account_heroes WHERE id=$1 AND user_id=$2',[z.string().uuid().parse(id),user.userId]);
    if(!gone.rowCount)throw new GameError('Герой не найден',404);
    return json({ok:true});
   }
  }
  if(resource==='personal-tokens'&&!action){
   if(!id&&request.method==='GET')return json({tokens:await listPersonalTokens(user.userId)});
   if(!id&&request.method==='POST')return json({token:await savePersonalToken(user.userId,await body())});
   if(id==='upload'&&request.method==='POST'){
    const params=new URL(request.url).searchParams;
    const kind=z.enum(tokenAssetKinds).parse(params.get('kind'));
    return await receiveAsset(request,null,user.userId,kind,params);
   }
   if(id&&request.method==='DELETE'){await deletePersonalToken(user.userId,id);return json({ok:true});}
  }
  if(resource==='profile'){
   if(request.method==='GET'){
    const profile=await db.prepare('SELECT name,bio,color,reduced,created_at as createdAt FROM profiles WHERE user_id=?').bind(user.userId).first();
    const stats=await db.prepare("SELECT COUNT(*) as campaigns,SUM(CASE WHEN role='gm' THEN 1 ELSE 0 END) as hosted FROM members WHERE user_id=?").bind(user.userId).first();
    const rolls=await db.prepare("SELECT COUNT(*) as rolls FROM events WHERE user_id=? AND kind='roll' AND data->>'archived' IS DISTINCT FROM 'true'").bind(user.userId).first();
    return json({profile:profile??{name:user.displayName,bio:'',color:'#ad6142',reduced:false,createdAt:null},email:user.email,stats:{...stats,...rolls}});
   }
   if(request.method==='POST'){
    const p=z.object({name:z.string().trim().min(1).max(60),bio:z.string().trim().max(500),color:z.string().regex(/^#[0-9a-fA-F]{6}$/),reduced:z.boolean()}).parse(await body());
    await db.batch([db.prepare('INSERT INTO profiles(user_id,name,bio,color,reduced,created_at) VALUES(?,?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET name=excluded.name,bio=excluded.bio,color=excluded.color,reduced=excluded.reduced').bind(user.userId,p.name,p.bio,p.color,Number(p.reduced),Date.now()),db.prepare('UPDATE members SET name=? WHERE user_id=?').bind(p.name,user.userId)]);
    return json({profile:p});
   }
  }
  if(resource==='worlds'&&!id){
   if(request.method==='GET'){const rows=await db.prepare('SELECT w.id,w.title,w.version,m.role FROM worlds w JOIN members m ON m.world_id=w.id WHERE m.user_id=? ORDER BY w.created_at DESC').bind(user.userId).all();return json({worlds:rows.results});}
   if(request.method==='POST') {const data=await body();const title=z.string().trim().min(1).max(100).parse(data.title);const count=await db.prepare('SELECT COUNT(*) as n FROM worlds WHERE owner=?').bind(user.userId).first<{n:number}>();if((count?.n??0)>=30)throw new GameError('Лимит: 30 кампаний на аккаунт',429);const worldId=uuid(),state=stateSchema.parse(data.state??createSeed());detachCampaignMedia(state);await db.batch([db.prepare('INSERT INTO worlds(id,owner,title,state,created_at) VALUES(?,?,?,?,?)').bind(worldId,user.userId,title,JSON.stringify(state),Date.now()),db.prepare('INSERT INTO members(world_id,user_id,name,role,last_seen) VALUES(?,?,?,?,?)').bind(worldId,user.userId,actorName,'gm',Date.now())]);return json({id:worldId},201);}
  }
  if(resource==='join'&&request.method==='POST'){
   const {token}=z.object({token:z.string().min(32).max(100)}).parse(await body());const client=await getPool().connect();let worldId='';
   try{await client.query('BEGIN');const result=await client.query('SELECT world_id,remaining,expires_at FROM invites WHERE hash=$1 FOR UPDATE',[await hash(token)]);const invite=result.rows[0];if(!invite||Number(invite.expires_at)<Date.now())throw new GameError('Приглашение истекло',404);worldId=invite.world_id;const existing=await client.query('SELECT user_id FROM members WHERE world_id=$1 AND user_id=$2',[worldId,user.userId]);if(!existing.rows.length){if(invite.remaining<1)throw new GameError('Приглашение исчерпано',409);await client.query('INSERT INTO members(world_id,user_id,name,role,last_seen) VALUES($1,$2,$3,$4,$5)',[worldId,user.userId,actorName,'player',Date.now()]);await client.query('UPDATE invites SET remaining=remaining-1 WHERE hash=$1',[await hash(token)]);}await client.query('COMMIT');}catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}await publishRoom({worldId,type:'invalidate',version:0});return json({id:worldId});
  }
  if(resource==='assets'&&id&&request.method==='GET'){
   const row=await db.prepare(`SELECT a.data,a.type,a.account_id,a.kind FROM assets a WHERE a.id=?
    AND (a.account_id=? AND (a.expires_at IS NULL OR a.expires_at>?)
     OR EXISTS(SELECT 1 FROM members m JOIN worlds w ON w.id=m.world_id WHERE m.world_id=a.world_id AND m.user_id=?
      AND (a.kind<>'handout' OR m.role='gm' OR EXISTS(
       SELECT 1 FROM jsonb_array_elements(w.state->'journal') AS n
        WHERE n->>'image'='/api/assets/'||a.id AND (n->>'public'='true' OR n->>'recipientId'=m.user_id)
      ))))`)
    .bind(id,user.userId,Date.now(),user.userId).first<{data:Buffer;type:string;account_id:string|null;kind:string}>();
   if(!row)throw new GameError('Файл не найден',404);
   return new Response(new Uint8Array(row.data),{headers:{'Content-Type':row.type,'Cache-Control':row.account_id||row.kind==='handout'?'private, no-store':'private, max-age=3600','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox"}});
  }
  if(resource!=='worlds'||!id)throw new GameError('Маршрут не найден',404);
  const member=await db.prepare('SELECT user_id as userId,name,role FROM members WHERE world_id=? AND user_id=?').bind(id,user.userId).first<Member>();if(!member)throw new GameError('У вас нет доступа к кампании',403);
  const row=await db.prepare('SELECT title,state,version FROM worlds WHERE id=?').bind(id).first<{title:string;state:string;version:number}>();if(!row)throw new GameError('Кампания не найдена',404);
  const state=(typeof row.state==='string'?JSON.parse(row.state):row.state) as WorldState,gm=member.role==='gm';const mustGM=()=>{if(!gm)throw new GameError('Доступно только ведущему',403);};
  translateDefaults(state);
  loadParty(state,member);
  if(action==='notebook'){
   const pool=getPool();
   if(request.method==='GET'){
    const {rows}=await pool.query('SELECT revision,body FROM private_notebooks WHERE world_id=$1 AND user_id=$2',[id,user.userId]);
    return json(rows[0]??{revision:0,body:''});
   }
   if(request.method==='POST'){
    const input=z.object({body:z.string().max(30000),revision:z.number().int().min(0)}).parse(await body());
    const {rows}=await pool.query(`INSERT INTO private_notebooks AS n(world_id,user_id,body) VALUES($1,$2,$3)
     ON CONFLICT (world_id,user_id) DO UPDATE SET body=EXCLUDED.body,revision=n.revision+1 WHERE n.revision=$4 RETURNING revision`,
     [id,user.userId,input.body,input.revision]);
    if(!rows.length)throw new GameError('Запись изменена в другом окне. Скопируйте черновик и откройте журнал снова.',409);
    return json(rows[0]);
   }
  }
  if(request.method==='GET'&&action==='archive'){
   mustGM();
   return await downloadCampaign(id,user.userId);
  }
  if(request.method==='GET'&&action==='checkpoint'){
   mustGM();
   const {rows}=await getPool().query(`SELECT id,name,created_at AS "createdAt",s->>'name' AS scene,
    CASE WHEN state->'combat'->>'active'='true' THEN state->'combat'->>'round' END AS round,
    (SELECT jsonb_agg(jsonb_build_object('name',t->>'name','hp',t->'hp','maxHp',t->'maxHp'))
     FROM jsonb_array_elements(s->'tokens') t) AS tokens
    FROM (SELECT id,name,created_at,state,true AS latest FROM campaign_checkpoints WHERE world_id=$1
     UNION ALL SELECT id,name,created_at,state,false FROM checkpoint_history WHERE world_id=$1) points
    LEFT JOIN LATERAL (SELECT x AS s FROM jsonb_array_elements(state->'scenes') x WHERE x->>'id'=state->>'activeScene' LIMIT 1) sc ON true
    ORDER BY latest DESC,created_at DESC`,[id]);
   const [checkpoint,...history]=rows;
   return json({checkpoint:checkpoint??null,history});
  }
  if(request.method==='GET'&&action==='map-versions'){
   mustGM();
   const params=new URL(request.url).searchParams,sceneId=params.get('scene');
   const scene=state.scenes.find(s=>s.id===sceneId),floor=params.get('floor');
   if(!scene||floor&&floor!=='ground'&&!scene.floors?.some(f=>f.id===floor))throw new GameError('Сцена не найдена',404);
   const historyKey=mapHistoryKey(scene.id,floor??undefined);
   if(!params.has('revision'))return json({versions:await mapVersions(id,historyKey)});
   const revision=z.coerce.number().int().min(0).max(2_147_483_647).parse(params.get('revision'));
   const snapshot=await mapVersion(id,historyKey,revision);
   if(!snapshot)throw new GameError('Версия карты не найдена',404);
   return json({snapshot});
  }
  if(request.method==='GET'&&action==='actions'){const token=state.scenes.find(s=>s.id===state.activeScene)!.tokens.find(t=>t.id===new URL(request.url).searchParams.get('token'));if(!token||(!gm&&token.ownerId!==user.userId))throw new GameError('Нет доступа к действиям персонажа',403);return json({actions:actorActions(token,state.scenes.find(s=>s.id===state.activeScene)!)});}
  if(request.method==='GET'&&action==='sounds'){
   mustGM();
   const {rows}=await getPool().query<{id:string;name:string}>("SELECT id,name FROM assets WHERE world_id=$1 AND kind='audio' ORDER BY name,id",[id]);
   return json({sounds:rows.map(row=>({url:'/api/assets/'+row.id,name:row.name}))});
  }
  if(request.method==='GET'&&!action){
   const last=Number(new URL(request.url).searchParams.get('after')??0);const after=Number.isFinite(last)?Math.max(0,last):0;
   const [people,logs]=await Promise.all([
    db.prepare('SELECT user_id as userId,name,role,last_seen as lastSeen FROM members WHERE world_id=?').bind(id).all(),
    readEvents(id,member,after)
   ]);
   await db.prepare('UPDATE members SET last_seen=? WHERE world_id=? AND user_id=? AND last_seen<?').bind(Date.now(),id,user.userId,Date.now()-20000).run();
   return json({id,title:row.title,version:row.version,state:gm?state:playerView(state,user.userId),role:member.role,members:people.results,events:logs.filter(event=>gm||event.kind!=='ping'||event.data.sceneId===state.activeScene)});
  }
  if(request.method==='GET'&&action==='events'){
   const before=z.string().uuid().parse(new URL(request.url).searchParams.get('before'));
   return json({events:await readEvents(id,member,0,before)});
  }
  if(request.method==='POST'&&action==='command'){const data=await body();const version=z.number().int().min(1).parse(data.version);const command=z.object({type:z.string()}).passthrough().parse(data.command) as Command;const actionId=z.string().uuid().optional().parse(data.actionId);return json(await mutateWorld(id,user.userId,version,command,actionId));}
  if(request.method==='POST'&&action==='events'){
   const result=await writeEvent(id,member,state,row.version,await body());
   return result.replayed?json({ok:true,event:result.event}):json({event:result.event},201);
  }
  if(request.method==='POST'&&action==='invite'){mustGM();const token=uuid()+uuid().replaceAll('-','');await db.prepare('INSERT INTO invites(hash,world_id,expires_at,remaining) VALUES(?,?,?,?)').bind(await hash(token),id,Date.now()+86400000,8).run();return json({token,expiresAt:Date.now()+86400000});}
  if(request.method==='POST'&&action==='upload'){
   mustGM();
   const params=new URL(request.url).searchParams;
   const kind=z.enum(['map','portrait','model','audio','handout']).parse(params.get('kind')??'map');
   return await receiveAsset(request,id,user.userId,kind,params);
  }
  if(request.method==='DELETE'&&!action){mustGM();await db.prepare('DELETE FROM worlds WHERE id=?').bind(id).run();await publishRoom({worldId:id,type:'deleted'});return json({ok:true});}
  throw new GameError('Маршрут не найден',404);
 }catch(e){if(e instanceof RequestBodyTooLarge)return json({error:e.message},413);if(e instanceof SyntaxError)return json({error:'Некорректный JSON'},400);if(e instanceof GameError)return json({error:e.message},e.status);if(e instanceof z.ZodError)return json({error:e.issues.map(i=>i.message).join('; ')},400);if(e instanceof DiceError)return json({error:e.message},400);if(request.signal.aborted||(e as {code?:string}|null)?.code==='ECONNRESET'){console.warn('VTT request interrupted',parts[2]??parts[0]);return json({error:'Соединение прервалось при передаче запроса'},408);}console.error('VTT API error',e instanceof Error?e.message:'unknown');return json({error:'Не удалось выполнить запрос. Попробуйте ещё раз.'},500);}
}
