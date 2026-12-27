import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createSeed} from '../lib/game/seed';
import {chatActorForSender,chatAvatarForEvent} from '../lib/game/chat-avatar';
import type {GameEvent} from '../lib/game/types';

test('chat avatar respects selected actor ownership and hides unavailable tokens',()=>{
 const state=createSeed(),scene=state.scenes[0];
 const [a,b]=scene.tokens;
 a.ownerId='p';b.ownerId='other';
 assert.equal(chatActorForSender(state,'p',false,a.id)?.token.id,a.id);
 assert.equal(chatActorForSender(state,'p',false,b.id),undefined);
 assert.equal(chatActorForSender(state,'gm',true,b.id)?.token.id,b.id);
 assert.equal(chatActorForSender(state,'p',false)?.token.id,a.id);
 const event:GameEvent={id:'msg',kind:'chat',userId:'p',name:'Игрок',visibility:'all',createdAt:0,data:{actorTokenId:a.id,sceneId:scene.id,text:'Привет'}};
 assert.equal(chatAvatarForEvent(state,event)?.id,a.id);
 a.hidden=true;
 assert.equal(chatActorForSender(state,'gm',true,a.id),undefined);
 assert.equal(chatAvatarForEvent(state,event),undefined);
 a.hidden=false;b.ownerId='p';
 assert.equal(chatActorForSender(state,'p',false),undefined);
 assert.equal(chatAvatarForEvent(state,{...event,data:{text:'Старое сообщение'}}),undefined);
 assert.equal(chatAvatarForEvent(state,event)?.id,a.id);
});
