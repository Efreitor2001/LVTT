import {expect,request as api,test} from '@playwright/test';
import type {BattleAction} from '../../lib/game/combat-types';
import type {WorldState} from '../../lib/game/types';

test('the GM changes initiative and adjusts an attack from the table, then undoes it',async({page})=>{
 await page.goto('/table?demo=1');
 await page.locator('.app-shell[data-ready=true]').waitFor();
 await page.getByRole('tab',{name:'Бой',exact:true}).click();
 await page.getByRole('button',{name:'Начать бой',exact:true}).click();
 await page.getByRole('button',{name:'Очередь',exact:true}).click();
 await page.getByText('Изменить инициативу',{exact:true}).click();
 await page.getByRole('combobox',{name:'Участник очереди',exact:true}).selectOption('sentinel');
 await page.getByRole('spinbutton',{name:'Значение инициативы'}).fill('50');
 await page.getByRole('button',{name:'Установить инициативу'}).click();
 await expect(page.locator('.combatant').first()).toContainText('Страж храма');
 await expect(page.locator('.combatant.active')).toContainText('Эйлин');
 await page.getByRole('button',{name:'Действие',exact:true}).click();
 await page.getByLabel('Боевое действие',{exact:true}).selectOption('weapon');
 await page.getByLabel('Цель боевого действия',{exact:true}).selectOption('sentinel');
 await page.getByText('Дополнительно',{exact:true}).click();
 await page.getByText('Поправка мастера к действию',{exact:true}).click();
 await page.getByRole('combobox',{name:'Исход атаки',exact:true}).selectOption('hit');
 await page.getByRole('spinbutton',{name:'Итоговый урон за одно срабатывание'}).fill('7');
 await page.getByRole('button',{name:'Атаковать',exact:true}).click();
 const foe=page.locator('.combatant').filter({hasText:'Страж храма'});
 await expect(foe).toContainText('29 / 36');
 await expect(page.locator('.battle-log')).toContainText('Поправка мастера');
 await page.getByRole('button',{name:'Отменить последнее действие',exact:true}).click();
 await expect(foe).toContainText('36 / 36');
 await expect(foe).toContainText('50');
});

test('a custom spell uses server-side rules and the GM can resolve a failed save with legendary resistance',async({request,baseURL})=>{
 const player=await api.newContext({baseURL});
 const unique=crypto.randomUUID();
 let path:string|undefined;
 try{
  for(const [client,name] of [[request,'master'],[player,'caster']] as const){
   const joined=await client.post('/api/auth/register',{data:{name,email:`${name}-${unique}@example.test`,password:'Combat-dnd-rules-2026!'}});
   expect(joined.status()).toBe(201);
  }
  const created=await request.post('/api/worlds',{data:{title:'Авторский эффект и сопротивление'}});
  expect(created.status()).toBe(201);
  path='/api/worlds/'+(await created.json()).id;
  const invitation=await request.post(path+'/invite',{data:{}});
  const {token}=await invitation.json();
  expect((await player.post('/api/join',{data:{token}})).ok()).toBeTruthy();
  const read=async(client=request)=>await (await client.get(path!)).json();
  let world=await read();
  const ownerId=world.members.find((member:{name:string})=>member.name==='caster').userId;
  const send=async(command:Record<string,unknown>,client=request)=>{
   const response=await client.post(path+'/command',{data:{version:world.version,command}});
   const data=await response.json();
   expect(response.ok(),JSON.stringify(data)).toBeTruthy();
   world=data;
  };
  const cardId=crypto.randomUUID(),actionId='spell:custom-'+cardId;
  await send({type:'token.update',id:'mira',patch:{ownerId,initiative:30}});
  await send({type:'token.update',id:'sentinel',patch:{legendaryResistance:1,saves:{dex:-40}}});
  await send({type:'scene.update',patch:{walls:[]}});
  await send({type:'workshop',kind:'save',card:{id:cardId,type:'spell',name:'Искра испытания',body:'Авторское действие',power:{
   kind:'save',cost:'action',range:90,formula:'8',ability:'dex',dc:15,halfOnSave:true,damageType:'lightning',spellLevel:1,
  }}});
  await send({type:'workshop',kind:'power.attach',id:cardId,target:'mira'});
  const catalogue=await player.get(path+'/actions?token=mira');
  expect(catalogue.ok()).toBeTruthy();
  expect((await catalogue.json()).actions.find((action:BattleAction)=>action.id===actionId)).toMatchObject({targetLimit:1,saveDC:15,damage:[{dice:'8',type:'lightning'}]});
  await send({type:'combat.start'});
  const command={type:'combat.act',actorId:'mira',actionId,targetIds:['sentinel'],slotLevel:1};
  const forged=await player.post(path+'/command',{data:{version:world.version,command:{...command,adjudication:{damage:0}}}});
  expect(forged.status()).toBe(403);
  await send({...command,resolvedAction:{damage:[{dice:'999',type:'force'}]}},player);
  expect(world.state.resistancePrompt).toBeUndefined();
  const before:WorldState=(await read()).state;
  expect(before.scenes[0].tokens.find(t=>t.id==='sentinel')?.hp).toBe(36);
  await send({type:'combat.resistance',id:before.resistancePrompt!.id,accept:true});
  const end:WorldState=world.state;
  expect(end.scenes[0].tokens.find(t=>t.id==='sentinel')?.hp).toBe(32);
  expect(end.scenes[0].tokens.find(t=>t.id==='mira')?.spellSlots?.['1']).toBe(3);
  expect(end.combat.effects?.at(-1)?.results[0]).toMatchObject({saved:true,amount:4});
 }finally{
  if(path)await request.delete(path);
  await player.dispose();
 }
});

test('the GM casts Cloud of Daggers and changes its next pulse from the battle panel',async({page})=>{
 const client=page.request;
 const enrolled=await client.post('/api/auth/register',{data:{name:'Мастер',email:crypto.randomUUID()+'@example.test',password:'Combat-dnd-rules-2026!'}});
 expect(enrolled.status()).toBe(201);
 const created=await client.post('/api/worlds',{data:{title:'Зона с поправкой мастера'}});
 expect(created.status()).toBe(201);
 const {id}=await created.json(),path='/api/worlds/'+id;
 const read=async()=>await (await client.get(path)).json();
 try{
  let world=await read();
  for(const command of [
   {type:'scene.update',patch:{walls:[]}},
   {type:'token.update',id:'mira',patch:{x:600,y:450,initiative:50,abilities:['cloud-of-daggers'],spellSlots:{'2':1}}},
   {type:'token.update',id:'sentinel',patch:{x:780,y:450,initiative:45}},
  ]){
   const updated=await client.post(path+'/command',{data:{version:world.version,command}});
   expect(updated.ok()).toBeTruthy();
   world=await updated.json();
  }
  const catalog=await client.get('/api/catalog?kind=spells&q='+encodeURIComponent('Облако кинжалов'));
  expect(catalog.ok()).toBeTruthy();
  expect((await catalog.json()).items[0]).toMatchObject({id:'cloud-of-daggers',name:'Облако кинжалов'});
  await page.goto('/table?world='+id);
  await expect(page.locator('.app-shell')).toHaveAttribute('data-room-online','true',{timeout:15_000});
  await page.getByRole('tab',{name:'Бой',exact:true}).click();
  await page.getByRole('button',{name:'Начать бой',exact:true}).click();
  await expect(page.locator('.combatant.active')).toContainText('Мира');
  await page.locator('[data-token="mira"]').click();
  await page.getByLabel('Боевое действие',{exact:true}).selectOption('spell:cloud-of-daggers');
  await page.getByLabel('Цель боевого действия',{exact:true}).selectOption('sentinel');
  await page.getByRole('button',{name:'Применить',exact:true}).click();
  const foe=page.locator('.combatant').filter({hasText:'Страж храма'});
  await expect(foe).toContainText('36 / 36');
  await page.getByText('Дополнительно',{exact:true}).click();
  await page.getByText('Поправка мастера к зоне',{exact:true}).click();
  await page.getByRole('spinbutton',{name:'Итоговый урон за срабатывание',exact:true}).fill('5');
  await page.getByRole('button',{name:'Применить поправку к зоне',exact:true}).click();
  await expect.poll(async()=>{
   const state:WorldState=(await read()).state;
   return state.scenes[0].tokens.find(t=>t.id==='mira')?.spellZone?.pulse?.damage;
  }).toBe(5);
  await page.getByRole('button',{name:'Следующий ход',exact:true}).click();
  await expect(foe).toContainText('31 / 36');
  await expect(page.locator('.battle-log')).toContainText('Поправка мастера');
  await page.getByRole('button',{name:'Отменить последнее действие',exact:true}).click();
  await expect(foe).toContainText('36 / 36');
 }finally{
  await client.delete(path);
 }
});
