import 'server-only';
import type {PoolClient} from 'pg';
import {z} from 'zod';
import {assetPathPattern} from '../game/assets';
import {applyCommand} from '../game/commands';
import {GameError} from '../game/errors';
import type {PersonalToken} from '../game/personal-tokens';
import {createToken} from '../game/tokens';
import type {Command,Member,WorldState} from '../game/types';
import {stateSchema} from '../game/validation';
import {copyAccountAssets,lockAccountAssets} from './assets';
import {getPool} from './postgres';

const uuid=z.string().uuid();
const assetReference=z.string().regex(assetPathPattern).nullable();
const personalTokenSchema=z.object({
 id:uuid,
 name:z.string().trim().min(1).max(100),
 portraitAsset:assetReference,
 modelAsset:assetReference,
 modelHeight:z.number().min(.1).max(20).nullable(),
});
const useTokenSchema=z.object({
 libraryId:uuid,
 sceneId:z.string().min(1).max(100),
 targetId:z.string().min(1).max(100).optional(),
});
type TokenRow={id:string;name:string;portrait_id:string|null;model_id:string|null;model_height:number|null};

function record(row:TokenRow):PersonalToken{
 return {
  id:row.id,name:row.name,
  portraitAsset:row.portrait_id?'/api/assets/'+row.portrait_id:null,
  modelAsset:row.model_id?'/api/assets/'+row.model_id:null,
  modelHeight:row.model_height,
 };
}

async function editLibrary<T>(userId:string,change:(client:PoolClient)=>Promise<T>){
 const client=await getPool().connect();
 try{
  await client.query('BEGIN');
  await lockAccountAssets(client,userId);
  const result=await change(client);
  await client.query('COMMIT');
  return result;
 }catch(error){
  await client.query('ROLLBACK');
  throw error;
 }finally{
  client.release();
 }
}

async function removeUnusedAssets(client:PoolClient,userId:string,row:TokenRow){
 await client.query(`
  DELETE FROM assets a WHERE a.account_id=$1 AND a.id=ANY($2)
    AND NOT EXISTS(SELECT 1 FROM personal_tokens t WHERE t.portrait_id=a.id OR t.model_id=a.id)
 `,[userId,[row.portrait_id,row.model_id]]);
}

export async function listPersonalTokens(userId:string){
 const {rows}=await getPool().query<TokenRow>(
  'SELECT id,name,portrait_id,model_id,model_height FROM personal_tokens WHERE user_id=$1 ORDER BY updated_at DESC,id',[userId]);
 return rows.map(record);
}

export async function savePersonalToken(userId:string,input:unknown){
 const token=personalTokenSchema.parse(input);
 const portraitId=token.portraitAsset?.split('/').at(-1)??null,modelId=token.modelAsset?.split('/').at(-1)??null;
 return editLibrary(userId,async client=>{
  const {rows:attachments}=await client.query<{id:string;kind:string}>(
   'SELECT id,kind FROM assets WHERE account_id=$1 AND id=ANY($2) AND (expires_at IS NULL OR expires_at>$3)',
   [userId,[portraitId,modelId],Date.now()]);
  const invalidPortrait=portraitId&&!attachments.some(a=>a.id===portraitId&&a.kind==='portrait');
  const invalidModel=modelId&&!attachments.some(a=>a.id===modelId&&a.kind==='model');
  if(invalidPortrait||invalidModel){
   throw new GameError('Файл токена недоступен. Загрузите его снова.',404);
  }
  const {rows:[previous]}=await client.query<TokenRow>('SELECT id,name,portrait_id,model_id,model_height FROM personal_tokens WHERE id=$1 AND user_id=$2',[token.id,userId]);
  const {rows:[saved]}=await client.query<TokenRow>(`
   INSERT INTO personal_tokens AS t(id,user_id,name,portrait_id,model_id,model_height,updated_at)
   VALUES($1,$2,$3,$4,$5,$6,$7)
   ON CONFLICT(id) DO UPDATE SET name=excluded.name,portrait_id=excluded.portrait_id,model_id=excluded.model_id,
      model_height=excluded.model_height,updated_at=excluded.updated_at
   WHERE t.user_id=excluded.user_id
   RETURNING id,name,portrait_id,model_id,model_height
  `,[token.id,userId,token.name,portraitId,modelId,modelId?token.modelHeight:null,Date.now()]);
  if(!saved)throw new GameError('Личный токен не найден',404);
  await client.query('UPDATE assets SET expires_at=NULL WHERE account_id=$1 AND id=ANY($2)',[userId,[portraitId,modelId]]);
  if(previous)await removeUnusedAssets(client,userId,previous);
  return record(saved);
 });
}

export async function deletePersonalToken(userId:string,tokenId:string){
 const id=uuid.parse(tokenId);
 await editLibrary(userId,async client=>{
  const {rows:[removed]}=await client.query<TokenRow>(
   'DELETE FROM personal_tokens WHERE id=$1 AND user_id=$2 RETURNING id,name,portrait_id,model_id,model_height',[id,userId]);
  if(!removed)throw new GameError('Личный токен не найден',404);
  await removeUnusedAssets(client,userId,removed);
 });
}

export async function applyPersonalToken(client:PoolClient,worldId:string,state:WorldState,member:Member,command:Command){
 const {libraryId,sceneId,targetId}=useTokenSchema.parse(command);
 if(state.activeScene!==sceneId)throw new GameError('Сцена уже сменилась',409);
 const scene=state.scenes.find(scene=>scene.id===sceneId)!;
 const target=scene.tokens.find(token=>token.id===targetId),gm=member.role==='gm';
 if(targetId&&(!target||!gm&&target.hidden))throw new GameError('Токен не найден',404);
 if(!gm&&target?.ownerId!==member.userId)throw new GameError('Выберите своего персонажа',403);

 const {rows:[personal]}=await client.query<TokenRow>(
  'SELECT id,name,portrait_id,model_id,model_height FROM personal_tokens WHERE id=$1 AND user_id=$2 FOR SHARE',[libraryId,member.userId]);
 if(!personal)throw new GameError('Личный токен не найден',404);
 const assets=await copyAccountAssets(client,worldId,member.userId,[personal.portrait_id,personal.model_id].filter(id=>id!==null));
 const portraitAsset=personal.portrait_id?assets.get(personal.portrait_id)??null:null;
 const modelAsset=personal.model_id?assets.get(personal.model_id)??null:null;
 const appearance={portraitAsset,modelAsset,modelId:portraitAsset&&!modelAsset?'token':'auto',modelHeight:personal.model_height};
 if(!target)return applyCommand(state,{type:'token.add',floorId:command.floorId,token:{...createToken(personal.name),...appearance}},member);
 return stateSchema.parse({
  ...state,combatUndo:undefined,
  scenes:state.scenes.map(current=>current===scene
   ? {...scene,tokens:scene.tokens.map(token=>token===target?{...token,...appearance}:token)}
   : current),
 });
}
