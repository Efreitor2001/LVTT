import {test,expect,type BrowserContext,type Page} from '@playwright/test';
import {resolve} from 'node:path';
import type {PersonalToken} from '../../lib/game/personal-tokens';
import type {Member,WorldState} from '../../lib/game/types';

const portrait=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j5VQAAAAASUVORK5CYII=','base64');
const libraryPath='/api/personal-tokens';
type Snapshot={version:number;members:Member[];state:WorldState};

async function register(context:BrowserContext,name:string){
 const result=await context.request.post('/api/auth/register',{data:{
  email:'token-library-'+crypto.randomUUID()+'@example.test',name,password:'Local-token-library-test-2026',
 }});
 expect(result.status()).toBe(201);
}

async function snapshot(context:BrowserContext,id:string):Promise<Snapshot>{
 const response=await context.request.get('/api/worlds/'+id);
 expect(response.status()).toBe(200);
 return response.json();
}

async function openPicker(page:Page,id:string){
 await page.goto('/table?world='+id);
 await expect(page.locator('.app-shell')).toHaveAttribute('data-world-id',id);
 await page.getByRole('tab',{name:'Герои',exact:true}).click();
 await page.getByRole('button',{name:'Из моих токенов'}).click();
 return page.getByRole('dialog',{name:'Мои токены',exact:true});
}

test('private account token files can be reused in campaigns by a GM and by the assigned player',async({browser})=>{
 test.setTimeout(90_000);
 const owner=await browser.newContext(),gm=await browser.newContext();
 const worlds:{context:BrowserContext;id:string}[]=[];
 let personal:PersonalToken|undefined;
 async function createWorld(context:BrowserContext,title:string){
  const response=await context.request.post('/api/worlds',{data:{title}});
  expect(response.status()).toBe(201);
  const {id}=await response.json() as {id:string};
  worlds.push({context,id});
  return id;
 }
 try{
  await Promise.all([register(owner,'Владелец токена'),register(gm,'Ведущий кампании')]);
  const page=await owner.newPage();
  await page.setViewportSize({width:390,height:844});
  await page.goto('/account?view=tokens');
  await expect(page.getByRole('heading',{name:'Мои токены',exact:true})).toBeVisible();
  await expect(page.getByText('В библиотеке пока пусто.',{exact:true})).toBeVisible({timeout:20000});
  await page.getByRole('button',{name:'Новый токен',exact:true}).click();
  await page.getByLabel('Название токена').fill('Личный следопыт');
  await page.getByLabel('Загрузить портрет').setInputFiles({name:'portrait.png',mimeType:'image/png',buffer:portrait});
  await page.getByLabel('Загрузить GLB').setInputFiles(resolve('public/models/demon.glb'));
  await page.getByLabel('Высота 3D-модели').fill('2.15');
  await page.getByRole('button',{name:'Сохранить токен',exact:true}).click();
  await expect(page.getByRole('status')).toContainText('Токен сохранён');
  await expect(page.locator('.personal-token-card')).toContainText('Личный следопыт');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.reload();
  await expect(page.locator('.personal-token-card')).toContainText('Личный следопыт');
  const saved=await (await owner.request.get(libraryPath)).json() as {tokens:PersonalToken[]};
  personal=saved.tokens[0];
  expect(personal).toMatchObject({name:'Личный следопыт',modelHeight:2.15});
  expect(personal.portraitAsset).toBeTruthy();
  expect(personal.modelAsset).toBeTruthy();
  expect((await owner.request.get(personal.portraitAsset!)).status()).toBe(200);
  expect((await gm.request.get(personal.portraitAsset!)).status()).toBe(404);
  expect(await (await gm.request.get(libraryPath)).json()).toEqual({tokens:[]});
  expect((await gm.request.delete(libraryPath+'/'+personal.id)).status()).toBe(404);
  expect((await gm.request.post(libraryPath,{data:{...personal,id:crypto.randomUUID()}})).status()).toBe(404);

  await page.setViewportSize({width:1440,height:960});
  const first=await createWorld(owner,'Токен в своей кампании');
  const picker=await openPicker(page,first);
  await expect(picker.getByLabel('Личный токен')).toHaveValue(personal.id);
  await picker.getByRole('button',{name:'Добавить на сцену',exact:true}).click();
  await expect(page.getByRole('button',{name:'Персонаж Личный следопыт',exact:true})).toBeVisible();
  const firstSnapshot=await snapshot(owner,first);
  const added=firstSnapshot.state.scenes[0].tokens.find(token=>token.name===personal!.name)!;
  expect(added.modelHeight).toBe(2.15);
  expect(added.portraitAsset).not.toBe(personal.portraitAsset);

  const second=await createWorld(gm,'Токен в приглашённой кампании');
  const invite=await gm.request.post('/api/worlds/'+second+'/invite',{data:{}});
  expect((await owner.request.post('/api/join',{data:{token:(await invite.json()).token}})).status()).toBe(200);
  let state=await snapshot(gm,second);
  const ownerId=state.members.find(member=>member.role==='player')!.userId;
  const endpoint='/api/worlds/'+second+'/command';
  expect((await gm.request.post(endpoint,{data:{version:state.version,command:{type:'token.update',id:'aelin',patch:{ownerId,hp:11}}}})).status()).toBe(200);
  state=await snapshot(gm,second);
  const command={type:'token.from-library',sceneId:'ruins',libraryId:personal.id};
  expect((await owner.request.post(endpoint,{data:{version:state.version,command}})).status()).toBe(403);
  expect((await owner.request.post(endpoint,{data:{version:state.version,command:{...command,targetId:'thor'}}})).status()).toBe(403);
  expect((await gm.request.post(endpoint,{data:{version:state.version,command}})).status()).toBe(404);

  const playerPicker=await openPicker(page,second);
  await expect(playerPicker.getByLabel('Персонаж на сцене')).toHaveValue('aelin');
  await playerPicker.getByRole('button',{name:'Применить внешний вид',exact:true}).click();
  await expect(playerPicker).toHaveCount(0);
  state=await snapshot(gm,second);
  const applied=state.state.scenes[0].tokens.find(token=>token.id==='aelin')!;
  expect(applied).toMatchObject({name:'Эйлин',hp:11,ownerId,modelHeight:2.15});
  expect(applied.portraitAsset).not.toBe(added.portraitAsset);
  expect((await gm.request.get(applied.portraitAsset!)).status()).toBe(200);
  expect((await gm.request.get(applied.modelAsset!)).status()).toBe(200);
  expect((await gm.request.get(personal.modelAsset!)).status()).toBe(404);

  expect((await owner.request.post(endpoint,{data:{version:state.version,command:{...command,targetId:'aelin'}}})).status()).toBe(200);
  state=await snapshot(gm,second);
  expect(state.state.scenes[0].tokens.find(token=>token.id==='aelin')!.modelAsset).toBe(applied.modelAsset);

  await page.locator('.character-card').filter({hasText:'Торин'}).click();
  const otherSheet=page.getByRole('dialog',{name:'Торин',exact:true});
  await expect(otherSheet).toBeVisible();
  await expect(otherSheet.getByRole('button',{name:'Изменить токен',exact:true})).toHaveCount(0);
  await otherSheet.getByRole('button',{name:'Закрыть окно'}).click();

  await page.getByRole('button',{name:'Открыть лист · Эйлин',exact:true}).click();
  const sheet=page.getByRole('dialog',{name:'Эйлин',exact:true});
  await sheet.getByRole('button',{name:'Изменить токен',exact:true}).click();
  const appearance=page.getByRole('dialog',{name:'Изменить токен',exact:true});
  await expect(appearance.getByLabel('Личный токен')).toHaveValue(personal.id);
  await appearance.getByRole('button',{name:'Применить внешний вид',exact:true}).click();
  await expect(sheet).toBeVisible();

  await sheet.getByRole('button',{name:'Изменить токен',exact:true}).click();
  await appearance.getByText('Загрузить новый токен',{exact:true}).click();
  await appearance.getByLabel('Изображение токена').setInputFiles({name:'Новый облик.png',mimeType:'image/png',buffer:portrait});
  await appearance.getByRole('button',{name:'Сохранить в мои токены и применить',exact:true}).click();
  await expect(sheet).toBeVisible();
  const updated=(await snapshot(gm,second)).state.scenes[0].tokens.find(token=>token.id==='aelin')!;
  expect(updated).toMatchObject({name:'Эйлин',hp:11,ownerId,modelAsset:null,modelId:'token'});
  expect(updated.portraitAsset).toBeTruthy();
  expect((await gm.request.get(updated.portraitAsset!)).status()).toBe(200);
  const {tokens}=await (await owner.request.get(libraryPath)).json() as {tokens:PersonalToken[]};
  const newToken=tokens.find(token=>token.name==='Новый облик')!;
  expect(newToken.portraitAsset).not.toBe(updated.portraitAsset);
  expect((await owner.request.delete(libraryPath+'/'+newToken.id)).status()).toBe(200);

  await page.goto('/account?view=tokens');
  await page.getByRole('button',{name:'Удалить Личный следопыт',exact:true}).click();
  await page.getByRole('button',{name:'Удалить из библиотеки',exact:true}).click();
  await expect(page.locator('.personal-token-card')).toHaveCount(0);
  expect((await owner.request.get(personal.portraitAsset!)).status()).toBe(404);
  expect((await owner.request.get(added.portraitAsset!)).status()).toBe(200);
  expect((await gm.request.get(applied.modelAsset!)).status()).toBe(200);
  personal=undefined;
 }finally{
  if(personal)await owner.request.delete(libraryPath+'/'+personal.id);
  await Promise.all(worlds.map(({context,id})=>context.request.delete('/api/worlds/'+id)));
  await Promise.all([owner.close(),gm.close()]);
 }
});
