import type {GameEvent,WorldState,Token} from './types';

type ChatState=Pick<WorldState,'scenes'|'activeScene'>;
const visible=(token:Pick<Token,'hidden'|'reserve'>)=>!token.hidden&&!token.reserve;

// A selected token takes precedence, but only its owner or the GM can speak through it.
export function chatActorForSender(state:ChatState,userId:string,gm:boolean,selectedId?:string,sceneId=state.activeScene){
 const scene=state.scenes.find(s=>s.id===sceneId);
 if(!scene)return undefined;
 const selected=selectedId?scene.tokens.find(token=>token.id===selectedId&&visible(token)&&(gm||token.ownerId===userId)):undefined;
 if(selectedId)return selected?{token:selected,sceneId:scene.id}:undefined;
 const owned=scene.tokens.filter(token=>visible(token)&&token.ownerId===userId);
 return owned.length===1?{token:owned[0],sceneId:scene.id}:undefined;
}

// Resolve against the recipient's already-filtered campaign state instead of transmitting portrait URLs.
export function chatAvatarForEvent(state:ChatState,event:GameEvent){
 if(event.kind!=='chat'&&event.kind!=='roll')return undefined;
 if(event.data.actorTokenId){
  const preferred=state.scenes.find(s=>s.id===event.data.sceneId)?.tokens.find(token=>token.id===event.data.actorTokenId&&visible(token));
  if(preferred)return preferred;
  const matches=state.scenes.flatMap(scene=>scene.tokens.filter(token=>token.id===event.data.actorTokenId&&visible(token)));
  return matches.length===1?matches[0]:undefined;
 }
 if(event.data.archived)return undefined;
 const owned=state.scenes.flatMap(scene=>scene.tokens.filter(token=>visible(token)&&token.ownerId===event.userId));
 return owned.length===1?owned[0]:undefined;
}
