import 'server-only';
import {z} from 'zod';
import {getPool} from './postgres';
import {publishRoom} from './room-bus';
import type {GameEvent,Member,WorldState} from '../game/types';
import {rollDice} from '../game/dice';
import {GameError} from '../game/errors';
import {maxMapSide} from '../game/map-space';
import {groundFloor,inFloorBounds} from '../game/floors';
import {chatActorForSender} from '../game/chat-avatar';

const eventInput=z.object({
 id:z.string().uuid(),kind:z.enum(['chat','roll','ping','reveal']),
 visibility:z.enum(['all','gm']).default('all'),recipientId:z.string().uuid().optional(),
 blind:z.boolean().optional(),sourceId:z.string().uuid().optional(),actorTokenId:z.string().max(100).optional(),
 text:z.string().trim().min(1).max(4000).optional(),label:z.string().trim().max(240).optional(),
 formula:z.string().max(300).optional(),x:z.number().min(0).max(maxMapSide).optional(),
 y:z.number().min(0).max(maxMapSide).optional(),sceneId:z.string().max(100).optional(),floorId:z.string().max(100).optional(),
});

function forSender(event:GameEvent,member:Member):GameEvent {
 if(event.data.blind&&member.role!=='gm')return {...event,data:{blind:true}};
 return event;
}

export async function readEvents(worldId:string,member:Member,after:number,before?:string|null){
 const {rows}=await getPool().query<GameEvent>(`
  SELECT id,user_id AS "userId",name,kind,visibility,data,created_at AS "createdAt"
  FROM events
  WHERE world_id=$1 AND created_at>$2
   AND (visibility='all' OR user_id=$3 OR $4='gm' OR (data->>'recipientId'=$3 AND data->>'blind' IS DISTINCT FROM 'true'))
   AND ($5::text IS NULL OR kind<>'ping')
   AND ($5::text IS NULL OR (created_at,id)<(SELECT created_at,id FROM events WHERE world_id=$1 AND id=$5
     AND (visibility='all' OR user_id=$3 OR $4='gm' OR data->>'recipientId'=$3)))
  ORDER BY created_at DESC,id DESC LIMIT 100`,[worldId,after,member.userId,member.role,before??null]);
 return rows.reverse().map(row=>forSender(row,member));
}

export async function writeEvent(worldId:string,member:Member,state:WorldState,version:number,input:unknown){
 const data=eventInput.parse(input),gm=member.role==='gm',db=getPool();
 const {userId}=member;
 const accepted=async()=>{
  const {rows:[event]}=await db.query<GameEvent>(
   'SELECT id,user_id AS "userId",name,kind,visibility,data,created_at AS "createdAt" FROM events WHERE id=$1 AND world_id=$2 AND user_id=$3',
   [data.id,worldId,userId]);
  return event&&{event:forSender(event,member),replayed:true};
 };
 const existing=await accepted();
 if(existing)return existing;
 const {rows:[count]}=await db.query('SELECT count(*) AS n FROM events WHERE world_id=$1 AND user_id=$2 AND created_at>$3',[worldId,userId,Date.now()-60000]);
 if(count.n>=60)throw new GameError('Слишком много событий. Подождите минуту.',429);
 if((data.recipientId||data.kind==='reveal')&&!gm)throw new GameError('Доступно только ведущему',403);
 if(data.blind&&(data.kind!=='roll'||data.recipientId))throw new GameError('Проверьте режим броска');
 const visibility=data.recipientId||data.blind?'gm':data.visibility;
 const payload:GameEvent['data']={};
 if(data.kind==='chat'||data.kind==='roll'){
  const actor=chatActorForSender(state,userId,gm,data.actorTokenId,data.sceneId);
  if(actor){payload.actorTokenId=actor.token.id;payload.sceneId=actor.sceneId;}
 }
 if(data.recipientId){
  const {rows:[player]}=await db.query("SELECT name FROM members WHERE world_id=$1 AND user_id=$2 AND role='player'",[worldId,data.recipientId]);
  if(!player)throw new GameError('Игрок покинул кампанию. Выберите другого адресата.',409);
  payload.recipientId=data.recipientId;
  payload.recipientName=player.name;
 }
 switch(data.kind){
  case 'chat':
   if(!data.text)throw new GameError('Сообщение пустое');
   payload.text=data.text;
   break;
  case 'roll':
   payload.label=data.label;
   if(data.blind)payload.blind=true;
   payload.roll=rollDice(data.formula??state.system.formula,state.system.dice,state.system.cancellations);
   break;
  case 'reveal': {
   const {rows:[source]}=await db.query("SELECT data FROM events WHERE world_id=$1 AND id=$2 AND kind='roll' AND visibility='gm'",[worldId,data.sourceId]);
   if(!source?.data.roll)throw new GameError('Бросок не найден',404);
   payload.roll=source.data.roll;
   payload.revealed=true;
   break;
  }
  case 'ping':{
   const point={x:data.x??0,y:data.y??0,floorId:data.floorId??groundFloor};
   if(data.sceneId&&data.sceneId!==state.activeScene||!inFloorBounds(state.scenes.find(s=>s.id===state.activeScene)!,point))throw new GameError('Точка вне карты');
   Object.assign(payload,point,{sceneId:state.activeScene});
  }
 }
 const event:GameEvent={id:data.id,userId,name:member.name,kind:data.kind==='reveal'?'roll':data.kind,visibility,data:payload,createdAt:Date.now()};
 const saved=await db.query('INSERT INTO events(id,world_id,user_id,name,kind,visibility,data,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(id) DO NOTHING',
  [event.id,worldId,userId,event.name,event.kind,event.visibility,JSON.stringify(payload),event.createdAt]);
 if(!saved.rowCount){
  const existing=await accepted();
  if(existing)return existing;
  throw new GameError('Этот номер события уже использован',409);
 }
 const players=visibility==='all'?undefined:gm?(data.recipientId?[data.recipientId]:[]):[userId];
 await publishRoom({worldId,type:'invalidate',version,players});
 return {event:forSender(event,member),replayed:false};
}
