import 'server-only';
import {z} from 'zod';
import {getPool} from './postgres';
import {publishRoom} from './room-bus';
import {acquireDrag} from './drag-lease';
import {loadParty,focus} from '../game/parties';
import {characterOptions,translateDefaults,resolveAction,monsterToken,characterToken} from './catalog';
import {checkRecipients} from '../game/checks';
import {applyCommand,GameError,playerView} from '../game/commands';
import type {Command,Member,WorldState} from '../game/types';
import {reconcileCampaignMedia} from './assets';
import {floorMap,groundFloor} from '../game/floors';
import {mapHistoryKey,recordMapVersions} from './maps';
import {applyPersonalToken} from './personal-tokens';
import {isIndividualRegionAction} from '../game/region';
export async function mutateWorld(worldId:string,userId:string,version:number,command:Command,actionId?:string){
 const client=await getPool().connect();
 try{
  await client.query('BEGIN');
  const {rows}=await client.query('SELECT w.state,w.version,m.role,m.name FROM worlds w JOIN members m ON m.world_id=w.id WHERE w.id=$1 AND m.user_id=$2 FOR UPDATE OF w',[worldId,userId]);
  const row=rows[0];if(!row)throw new GameError('Нет доступа к кампании',403);
  const originalCommand=actionId?JSON.stringify(command):null;
  const state=row.state as WorldState,member:Member={userId,name:row.name,role:row.role};
  translateDefaults(state);
  if(actionId){
   const {rows:[receipt]}=await client.query(
    'SELECT version, command=$4::jsonb AS matches FROM action_receipts WHERE world_id=$1 AND user_id=$2 AND id=$3',
    [worldId,userId,actionId,originalCommand]);
   if(receipt){
    if(!receipt.matches)throw new GameError('Этим номером уже подтверждено другое действие',409);
    await client.query('COMMIT');
    return {version:row.version,acceptedVersion:receipt.version,state:member.role==='gm'?state:playerView(state,userId)};
   }
  }
  // Independent token moves merge against the latest state instead of
  // rejecting a different player's concurrent move as a stale whole-world edit.
  const checksCharacterPosition=isIndividualRegionAction(command)&&typeof command.from==='string';
  const independentAction=['hero.claim','ruling.propose','check.request','check.roll','check.close','time.set'].includes(command.type);
  if(command.type!=='move'&&!checksCharacterPosition&&!independentAction&&!(command.type==='map.save'&&command.mapRevision!==undefined)&&version!==row.version)throw new GameError('Стол уже изменился. Повторите действие.',409);
  const gmScene=state.activeScene;
  loadParty(state,member);
  const restoringCheckpoint=command.type==='checkpoint.restore';
  if(command.type==='checkpoint.save'||restoringCheckpoint){
   if(member.role!=='gm')throw new GameError('Доступно только ведущему',403);
   if(command.type==='checkpoint.save'){
    const name=z.string().trim().min(1).max(100).parse(command.name);
    const previous=z.string().uuid().nullable().parse(command.previous);
    if(previous)await client.query(`INSERT INTO checkpoint_history(world_id,id,name,created_at,state)
     SELECT world_id,id,name,created_at,state FROM campaign_checkpoints WHERE world_id=$1 AND id=$2`,[worldId,previous]);
    const saved=await client.query(`INSERT INTO campaign_checkpoints AS c(world_id,id,name,created_at,state)
     VALUES($1,$2,$3,$4,$5)
     ON CONFLICT(world_id) DO UPDATE SET id=excluded.id,name=excluded.name,created_at=excluded.created_at,state=excluded.state
     WHERE c.id=$6`,[worldId,crypto.randomUUID(),name,Date.now(),JSON.stringify(state),previous]);
    if(!saved.rowCount)throw new GameError('Контрольная точка уже изменилась. Откройте настройки заново.',409);
    await client.query('COMMIT');
    return {version:row.version,state};
   }
   const {rows:[checkpoint]}=await client.query('SELECT state FROM campaign_checkpoints WHERE world_id=$1 AND id=$2 UNION ALL SELECT state FROM checkpoint_history WHERE world_id=$1 AND id=$2',[worldId,z.string().uuid().parse(command.id)]);
   if(!checkpoint)throw new GameError('Контрольная точка уже изменилась. Откройте настройки заново.',409);
   const restored=checkpoint.state as WorldState;
   // A draft opened before the restore must never match an old revision by accident.
   for(const scene of restored.scenes){
    const current=state.scenes.find(s=>s.id===scene.id);
    for(const floor of [scene,...(scene.floors??[])]){
     const before=floor===scene?current:current?.floors?.find(item=>item.id===floor.id);
     floor.mapRevision=Math.max(before?.mapRevision??0,floor.mapRevision??0,row.version)+1;
    }
   }
   await client.query('DELETE FROM token_drags WHERE world_id=$1',[worldId]);
   command={type:'import',state:restored};
  }
  const gestureId=command.type==='move'?z.string().uuid().optional().parse(command.gestureId):undefined;
  if(gestureId){
   const receipt=(await client.query('SELECT user_id,scene_id,token_id FROM token_move_receipts WHERE world_id=$1 AND gesture_id=$2',[worldId,gestureId])).rows[0];
   if(receipt){
    if(receipt.user_id!==userId||receipt.token_id!==command.id||command.sceneId!==undefined&&receipt.scene_id!==command.sceneId)throw new GameError('Это перемещение уже подтверждено',409);
    await client.query('COMMIT');
    return {version:row.version,state:member.role==='gm'?state:playerView(state,userId)};
   }
  }
  const recipient=command.type==='combat.reveal'||command.type==='check.reveal'?command.to:command.type.startsWith('combat.')?command.audience:undefined;
  if(recipient!==undefined&&!['gm','all','blind'].includes(String(recipient))){
   if(member.role!=='gm'||typeof recipient!=='string'||!(await client.query("SELECT 1 FROM members WHERE world_id=$1 AND user_id=$2 AND role='player'",[worldId,recipient])).rowCount)throw new GameError('Получатель недоступен',403);
  }
  if(command.type==='combat.act'||command.type==='combat.prepare-spell')command={...command,resolvedAction:resolveAction(state,command,member.role==='gm')};
  if(command.type==='hero.prepare')command={...command,catalog:characterOptions()};
  if(command.type==='hero.propose'){
   const {rows:[entry]}=await client.query('SELECT creation FROM account_heroes WHERE id=$1 AND user_id=$2',[z.string().uuid().parse(command.libraryId),userId]);
   if(!entry)throw new GameError('Личный герой не найден',404);
   const hero=characterToken({...entry.creation,type:'catalog.character',ownerId:userId},state.scenes.find(s=>s.id===state.activeScene)!);
   command={type:'hero.propose',hero};
  }
  if(command.type==='catalog.monster'){if(member.role!=='gm')throw new GameError('Доступно только ведущему',403);command={...command,type:'token.add',token:monsterToken(String(command.monsterId),state.scenes.find(s=>s.id===state.activeScene)!)};}
  if(command.type==='catalog.character'){if(member.role!=='gm')throw new GameError('Доступно только ведущему',403);command={...command,type:'token.add',token:characterToken(command,state.scenes.find(s=>s.id===state.activeScene)!)};}
  const next=command.type==='token.from-library'
   ? await applyPersonalToken(client,worldId,state,member,command)
   : applyCommand(state,command,member);
  const nextVersion=row.version+1;
  if(command.type==='import'){
   translateDefaults(next);
   await reconcileCampaignMedia(client,worldId,next);
  }
  if(['ambience','scene.add','scene.update','map.save','floor.reference','floor.delete','token.add','token.update','journal.save'].includes(command.type))await reconcileCampaignMedia(client,worldId,next,state);
  if(command.type==='map.save'){
   const floorId=typeof command.floorId==='string'?command.floorId:groundFloor;
   await recordMapVersions(client,worldId,floorMap(state.scenes.find(s=>s.id===state.activeScene)!,floorId),floorMap(next.scenes.find(s=>s.id===next.activeScene)!,floorId));
  }
  if(command.type==='scene.delete'){
   const deleted=state.scenes.find(s=>s.id===command.id);
   if(deleted)await client.query('DELETE FROM map_revisions WHERE world_id=$1 AND scene_id=ANY($2::text[])',
    [worldId,[deleted.id,...(deleted.floors??[]).map(f=>mapHistoryKey(deleted.id,f.id))]]);
  }
  if(command.type==='floor.delete'&&typeof command.id==='string'&&command.id!==groundFloor)
   await client.query('DELETE FROM map_revisions WHERE world_id=$1 AND scene_id=$2',[worldId,mapHistoryKey(state.activeScene,command.id)]);
  if(command.type==='import'&&!restoringCheckpoint)await client.query('DELETE FROM map_revisions WHERE world_id=$1',[worldId]);
  if(command.type==='move'){
   if(gestureId){
    await acquireDrag(client,worldId,state.activeScene,String(command.id),gestureId,member);
    const now=Date.now();
    await client.query('DELETE FROM token_move_receipts WHERE world_id=$1 AND expires_at<$2',[worldId,now]);
    await client.query('INSERT INTO token_move_receipts(world_id,gesture_id,user_id,scene_id,token_id,expires_at) VALUES($1,$2,$3,$4,$5,$6)',[worldId,gestureId,userId,state.activeScene,command.id,now+3600000]);
    await client.query('INSERT INTO token_drags(world_id,scene_id,token_id,user_id,gesture_id,seq,x,y,updated_at) VALUES($1,$2,$3,$4,$5,1000001,$6,$7,$8) ON CONFLICT(world_id,scene_id,token_id) DO UPDATE SET user_id=excluded.user_id,gesture_id=excluded.gesture_id,seq=excluded.seq,x=excluded.x,y=excluded.y,updated_at=excluded.updated_at',[worldId,state.activeScene,command.id,userId,gestureId,command.x,command.y,now]);
   }else{
    const lease=(await client.query('SELECT d.user_id,m.role FROM token_drags d JOIN members m ON m.world_id=d.world_id AND m.user_id=d.user_id WHERE d.world_id=$1 AND d.scene_id=$2 AND d.token_id=$3 AND d.updated_at>$4',[worldId,state.activeScene,command.id,Date.now()-3000])).rows[0];
    if(lease&&lease.user_id!==userId){if(member.role==='player')throw new GameError('Фишкой сейчас управляет ведущий',409);await acquireDrag(client,worldId,state.activeScene,String(command.id),crypto.randomUUID(),member);}
   }
  }
  if(member.role!=='gm'&&next.groups)focus(next,gmScene);
  await client.query('UPDATE worlds SET state=$1,version=$2 WHERE id=$3',[JSON.stringify(next),nextVersion,worldId]);
  if(actionId)await client.query(
   'INSERT INTO action_receipts(world_id,user_id,id,command,version) VALUES($1,$2,$3,$4,$5)',
   [worldId,userId,actionId,originalCommand,nextVersion]);
  let players:string[]|undefined;
  if(command.type==='ruling.propose'||command.type==='hero.propose')players=[userId];
  if(command.type.startsWith('check.')){
   const card=command.type==='check.request'?next.checks?.at(-1):next.checks?.find(check=>check.id===command.id);
   const before=state.checks?.find(check=>check.id===card?.id);
   const evicted=command.type==='check.request'?state.checks?.find(check=>!next.checks?.some(c=>c.id===check.id)):undefined;
   players=checkRecipients(before,card,evicted);
  }
  await publishRoom({worldId,type:'invalidate',version:nextVersion,players},client);
  await client.query('COMMIT');
  return {version:nextVersion,acceptedVersion:actionId?nextVersion:undefined,state:member.role==='gm'?next:playerView(next,userId)};
 }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}
