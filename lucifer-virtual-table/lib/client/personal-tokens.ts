import type {PersonalToken} from '../game/personal-tokens';
import {responseJson,retryTransfer} from './http';

const path='/api/personal-tokens';

export async function getPersonalTokens(signal?:AbortSignal){
 return (await responseJson<{tokens:PersonalToken[]}>(await fetch(path,{signal}))).tokens;
}

export async function savePersonalToken(token:PersonalToken){
 const response=await retryTransfer(async()=>responseJson<{token:PersonalToken}>(await fetch(path,{
  method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(token),signal:AbortSignal.timeout(20_000),
 })));
 return response.token;
}

export async function deletePersonalToken(id:string){
 return responseJson<{ok:boolean}>(await fetch(path+'/'+encodeURIComponent(id),{method:'DELETE'}));
}
