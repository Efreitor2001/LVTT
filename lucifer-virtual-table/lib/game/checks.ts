import {rollDice} from './dice';
import {GameError} from './errors';
import {abilityFormula} from './equipment';
import {attributeModifier} from './tokens';
import {visibleFear} from './condition-sources';
import type {CheckParticipant,CheckRequest,Command,Member,Token,WorldState} from './types';
import {checkRequestSchema,maxCheckRequests,newCheckSchema,verdictSchema} from './validation';

export function canAnswerCheck(participant:CheckParticipant,member:Pick<Member,'userId'|'role'>) {
 return participant.ownerId===member.userId||participant.ownerId===null&&member.role==='gm';
}

export function answered(target:CheckParticipant){
 return !!(target.result||target.submitted||target.verdict);
}
export function checkPassed(target:CheckParticipant,check:CheckRequest){
 if(target.verdict)return target.verdict.outcome!=='failure';
 if(!target.result||!check.difficulty)return undefined;
 return check.difficulty.comparison==='gte'?target.result.total>=check.difficulty.value:target.result.total<=check.difficulty.value;
}
export function contestOutcome(check:CheckRequest){
 if(!check.contest||check.participants.length!==2)return;
 const [a,b]=check.participants;
 if(a.verdict||b.verdict){
  const wins=check.participants.filter(p=>p.verdict?checkPassed(p,check):undefined);
  if(wins.length===1)return {winner:wins[0].name};
  if(a.verdict&&b.verdict)return {winner:null};
  return {winner:a.verdict?b.name:a.name};
 }
 if(!a.result||!b.result)return;
 return {winner:a.result.total===b.result.total?null:a.result.total>b.result.total?a.name:b.name};
}
export function groupOutcome(check:CheckRequest){
 const votes=check.participants.map(target=>checkPassed(target,check));
 if(!check.group||votes.includes(undefined))return;
 const passed=votes.filter(Boolean).length;
 return {passed,success:passed*2>=votes.length};
}
function rollParticipant(request:CheckRequest,participant:CheckParticipant){
 const roll=rollDice(participant.formula??request.formula,request.dice,request.cancellations);
 const total=roll.total+participant.modifier;
 if(!Number.isFinite(total)||Math.abs(total)>Number.MAX_SAFE_INTEGER)throw new GameError('Результат выходит за допустимый диапазон');
 participant.result={roll,total};
}

function checkFormula(token:Token,attribute:string,formula:string,passive?:boolean,condition?:CheckParticipant['circumstance'],fear=false){
 const base=passive?'1d20':formula;
 const selected=condition&&/^1?d20$/i.test(base)?(condition==='advantage'?'2d20kh1':'2d20kl1'):base;
 const effective=abilityFormula(token,attribute,selected,fear);
 if(!passive)return effective;
 return effective==='2d20kh1'?'15':effective==='2d20kl1'?'5':'10';
}

function checksForRequest(state:WorldState,command:Command) {
 const data=newCheckSchema.parse(command.check);
 if(data.contest){
  if(state.system.id!=='d20'||data.targets.length!==2)throw new GameError('Для состязания нужны два участника');
  data.group=false;data.difficulty=undefined;
 }
 if(data.passive){
  if(state.system.id!=='d20')throw new GameError('Пассивные проверки доступны в D&D');
  data.mode='secret';
  data.formula='10';
 }
 if(data.id&&state.checks?.some(check=>check.id===data.id))return;
 const seen=new Set<string>();
 const participants=data.targets.map(target=>{
  const key=JSON.stringify([target.sceneId,target.tokenId]);
  if(seen.has(key))throw new GameError('Этот персонаж уже добавлен в проверку');
  seen.add(key);
  const scene=state.scenes.find(scene=>scene.id===target.sceneId);
  const token=scene?.tokens.find(token=>token.id===target.tokenId);
  if(!scene||!token)throw new GameError('Персонаж для проверки больше не доступен',404);
  const skill=data.contest&&target.attribute?target.attribute:data.attribute;
  return {
   attribute:data.contest?skill:undefined,id:crypto.randomUUID(),name:token.name,ownerId:token.ownerId,sceneId:target.sceneId,tokenId:token.id,
   modifier:target.modifier??attributeModifier(token,skill),
   circumstance:target.circumstance,
   formula:state.system.id==='d20'?checkFormula(token,skill,data.formula,data.passive,target.circumstance,visibleFear(scene,token)):undefined,
  };
 });
 const usedDice=new Set([...data.formula.matchAll(/d\[([^\]]+)\]/gi)].map(match=>match[1]));
 const dice=state.system.dice.filter(die=>usedDice.has(die.id)),cancellations=state.system.cancellations;
 if(!data.passive&&!rollDice(data.formula,dice,cancellations).groups.length)throw new GameError('Добавьте кость в формулу проверки');

 const checks=state.checks??=[];
 if(checks.length>=maxCheckRequests){
  const finished=checks.findIndex(check=>check.closed||check.participants.every(answered));
  if(finished<0)throw new GameError('Закройте одну из незавершённых проверок');
  checks.splice(finished,1);
 }
 const request:CheckRequest={
  contest:data.contest,passive:data.passive,mode:data.mode,group:data.group,
  id:data.id??crypto.randomUUID(),createdAt:Date.now(),attribute:data.attribute,formula:data.formula,
  difficulty:data.difficulty,participants,
  ...(dice.length?{dice,cancellations}:{}),
 };
 if(data.mode==='secret')for(const participant of participants)rollParticipant(request,participant);
 checks.push(request);
}

export function applyCheckCommand(state:WorldState,command:Command,member:Member) {
 if(command.type==='check.request'||command.type==='check.close'){
  if(member.role!=='gm')throw new GameError('Доступно только ведущему',403);
  if(command.type==='check.request'){checksForRequest(state,command);return;}
 }
 const request=state.checks?.find(check=>check.id===command.id);
 if(!request)throw new GameError('Проверка не найдена',404);
 if(command.type==='check.close'){request.closed=true;return;}

 if(command.type==='check.adjust'){
  if(member.role!=='gm')throw new GameError('Доступно только ведущему',403);
  const attribute=checkRequestSchema.shape.attribute.parse(command.attribute);
  request.difficulty=checkRequestSchema.shape.difficulty.parse(command.difficulty);
  for(const participant of request.participants){
   const scene=state.scenes.find(s=>s.id===participant.sceneId);
   const token=scene?.tokens.find(t=>t.id===participant.tokenId);
   if(attribute!==request.attribute&&scene&&token){
    if(request.contest)participant.attribute=attribute;
    participant.modifier=attributeModifier(token,attribute);
    if(!participant.result||request.passive){
     participant.formula=state.system.id==='d20'?checkFormula(token,attribute,request.formula,request.passive,participant.circumstance,visibleFear(scene,token)):undefined;
     if(request.passive)rollParticipant(request,participant);
    }
   }
   if(participant.id===command.participantId&&command.modifier!==undefined)
    participant.modifier=checkRequestSchema.shape.participants.element.shape.modifier.parse(command.modifier);
   if(participant.result){
    const total=participant.result.roll.total+participant.modifier;
    if(!Number.isFinite(total)||Math.abs(total)>Number.MAX_SAFE_INTEGER)throw new GameError('Результат выходит за допустимый диапазон');
    participant.result.total=total;
   }
  }
  request.attribute=attribute;
  return;
 }
 const participant=request.participants.find(target=>target.id===command.participantId);
 if(!participant)throw new GameError('Участник проверки не найден',404);
 if(command.type==='check.reveal'||command.type==='check.verdict'){
  if(member.role!=='gm')throw new GameError('Доступно только ведущему',403);
  if(command.type==='check.verdict'){
   if(command.verdict===null)delete participant.verdict;
   else participant.verdict=verdictSchema.parse(command.verdict);
  }else{
   if(!participant.result||typeof command.to!=='string'||!command.to)throw new GameError('Выберите результат и получателя');
   participant.revealedTo=command.to;
  }
  return;
 }
 if(!canAnswerCheck(participant,member)||request.mode==='secret')throw new GameError('Проверка назначена другому участнику',403);
 if(answered(participant))return;
 if(request.closed)throw new GameError('Ведущий закрыл проверку',409);
 rollParticipant(request,participant);
}

// Include the former audience when a GM withdraws a published verdict.
export function checkRecipients(...cards:(CheckRequest|undefined)[]){
 const ids=new Set<string>();
 for(const card of cards){
  if(!card)continue;
  if(card.mode==='all')return;
  for(const p of card.participants){
   if(p.revealedTo==='all'||p.verdict?.audience==='all')return;
   if(p.revealedTo)ids.add(p.revealedTo);
   if(p.ownerId&&(card.mode!=='secret'||p.verdict?.audience==='owner'))ids.add(p.ownerId);
  }
 }
 return [...ids];
}

export function visibleChecks(checks:CheckRequest[]|undefined,userId:string) {
 return checks?.flatMap(check=>{
  const participants=check.participants.flatMap(target=>{
   const owner=target.ownerId===userId;
   const revealed=target.revealedTo==='all'||target.revealedTo===userId;
   const verdict=target.verdict?.audience==='all'||owner&&target.verdict?.audience==='owner'?target.verdict:undefined;
   const assigned=owner&&check.mode!=='secret';
   const showDice=revealed||check.mode==='all'||assigned&&check.mode!=='blind';
   if(!assigned&&!verdict&&!revealed&&check.mode!=='all')return [];
   return [{id:target.id,attribute:target.attribute,ownerId:owner?target.ownerId:null,name:target.name,modifier:target.modifier,formula:target.formula,
    result:showDice?target.result:undefined,submitted:answered(target)||undefined,verdict}];
  });
  if(!participants.length)return [];
  return [{
   contest:check.mode==='all'?check.contest:undefined,passive:check.passive,mode:check.mode,group:check.mode==='all'?check.group:undefined,id:check.id,attribute:check.attribute,formula:check.formula,createdAt:check.createdAt,closed:check.closed,
   difficulty:check.difficulty?.public?check.difficulty:undefined,participants,
  }];
 });
}
