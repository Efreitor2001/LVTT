import {test,expect,type Browser,type BrowserContext,type Page} from '@playwright/test';
import pg from 'pg';

async function withRoom(browser:Browser,exercise:(gm:BrowserContext,player:BrowserContext,worldId:string)=>Promise<void>){
 const gm=await browser.newContext(),player=await browser.newContext(),suffix=crypto.randomUUID();
 const emails=['gm','player'].map(role=>'reliable-'+role+'-'+suffix+'@example.test');
 let worldId='';
 try{
  for(const [i,context] of [gm,player].entries()){
   const account=await context.request.post('/api/auth/register',{data:{email:emails[i],name:'Связь '+i,password:'Lvt-reliable-test-password'}});
   expect(account.status()).toBe(201);
  }
  const created=await gm.request.post('/api/worlds',{data:{title:'Проверка потери связи'}});
  expect(created.status()).toBe(201);worldId=(await created.json()).id;
  const invitation=await gm.request.post('/api/worlds/'+worldId+'/invite',{data:{}});
  expect((await player.request.post('/api/join',{data:{token:(await invitation.json()).token}})).ok()).toBe(true);
  await exercise(gm,player,worldId);
 }finally{
  if(worldId)await gm.request.delete('/api/worlds/'+worldId);
  await Promise.all([gm.close(),player.close()]);
  if(process.env.DATABASE_URL){
   const db=new pg.Client({connectionString:process.env.DATABASE_URL});await db.connect();
   try{await db.query('DELETE FROM accounts WHERE email=ANY($1::text[])',[emails]);}finally{await db.end();}
  }
 }
}

async function enter(context:BrowserContext,worldId:string){
 const page=await context.newPage();await page.goto('/table?world='+worldId);
 await expect(page.locator('.app-shell')).toHaveAttribute('data-room-online','true',{timeout:15_000});
 return page;
}

function waveFile(){
 const rate=48_000,channels=2,frames=rate*4,size=frames*channels*2;
 const bytes=Buffer.alloc(44+size);
 bytes.write('RIFF');bytes.writeUInt32LE(bytes.length-8,4);bytes.write('WAVEfmt ',8);
 bytes.writeUInt32LE(16,16);bytes.writeUInt16LE(1,20);bytes.writeUInt16LE(channels,22);
 bytes.writeUInt32LE(rate,24);bytes.writeUInt32LE(rate*channels*2,28);bytes.writeUInt16LE(channels*2,32);bytes.writeUInt16LE(16,34);
 bytes.write('data',36);bytes.writeUInt32LE(size,40);
 for(let i=0;i<frames;i++){
  const sample=Math.round(Math.sin(i*2*Math.PI*220/rate)*1000);
  bytes.writeInt16LE(sample,44+i*4);bytes.writeInt16LE(sample,46+i*4);
 }
 return bytes;
}

test('custom audio survives request loss and plays in both browsers',async({browser})=>{
 await withRoom(browser,async(gm,player,world)=>{
  const [g,p]=await Promise.all([enter(gm,world),enter(player,world)]),bytes=waveFile();
  await g.getByRole('button',{name:'Настроить громкость'}).click();
  await g.getByRole('button',{name:'Включить у себя'}).click();
  await g.getByRole('slider',{name:'Громкость атмосферы'}).press('Escape');
  const attempts=new Map<string,number>();
  await g.route('**/api/worlds/'+world+'/upload?*',async route=>{
   const offset=new URL(route.request().url()).searchParams.get('offset')!;
   const attempt=(attempts.get(offset)??0)+1;attempts.set(offset,attempt);
   if(attempt!==1){await route.continue();return;}
   if(offset==='0'){await route.abort('connectionreset');return;}
   const accepted=await route.fetch();expect(accepted.status()).toBe(201);
   await route.abort('connectionreset');
  });
  await g.getByLabel('Загрузить звук').setInputFiles({name:'Проверка.wav',mimeType:'audio/wav',buffer:bytes});
  await expect(g.getByRole('option',{name:'Проверка.wav'})).toHaveCount(1);
  expect([...attempts.values()]).toEqual([2,2]);
  const {sounds}=await (await gm.request.get('/api/worlds/'+world+'/sounds')).json();
  expect(sounds).toHaveLength(1);
  expect((await (await player.request.get(sounds[0].url)).body()).equals(bytes)).toBe(true);
  await p.getByRole('button',{name:'Настроить громкость'}).click();
  await p.getByRole('button',{name:'Включить у себя'}).click();
  await p.getByRole('slider',{name:'Громкость атмосферы'}).press('Escape');
  let downloadAttempts=0;
  await p.route('**'+sounds[0].url,async route=>{if(++downloadAttempts===1)await route.abort('connectionreset');else await route.continue();});
  await g.getByLabel('Звук атмосферы').selectOption(sounds[0].url);
  await expect(g.locator('.sidebar-audio')).toHaveAttribute('data-audio-playing','true');
  await expect(p.locator('.sidebar-audio')).toHaveAttribute('data-audio-playing','true');
  expect(downloadAttempts).toBeGreaterThanOrEqual(2);
 });
});

async function boardPoint(page:Page,x:number,y:number){
 return page.locator('.map-svg').evaluate((svg,p)=>{
  const at=new DOMPoint(p.x,p.y).matrixTransform((svg as SVGSVGElement).getScreenCTM()!);return {x:at.x,y:at.y};
 },{x,y});
}

test('the release point wins after missing pointer events and a retried move spends once',async({browser})=>{
 await withRoom(browser,async(gm,player,world)=>{
  const snapshot=async()=>await (await gm.request.get('/api/worlds/'+world)).json();
  const endpoint='/api/worlds/'+world+'/command';
  const initial=await snapshot(),ownerId=initial.members.find((m:{role:string})=>m.role==='player').userId;
  const changed=await gm.request.post(endpoint,{data:{version:initial.version,command:{type:'token.update',id:'aelin',patch:{ownerId,speed:3}}}});
  expect(changed.ok()).toBe(true);
  const started=await gm.request.post(endpoint,{data:{version:(await changed.json()).version,command:{type:'combat.start'}}});
  expect(started.ok()).toBe(true);
  const before=await snapshot(),p=await enter(player,world),posted:{gestureId:string;x:number}[]=[];
  await p.route('**'+endpoint,async route=>{
   const {command}=route.request().postDataJSON();
   if(command.type!=='move'){await route.continue();return;}
   posted.push(command);
   if(posted.length!==1){await route.continue();return;}
   const accepted=await route.fetch();expect(accepted.status()).toBe(200);
   await route.abort('connectionreset');
  });
  const svg=p.locator('.map-svg');
  await svg.evaluate(node=>document.addEventListener('pointermove',event=>{if(node.getAttribute('data-test-drop-motion')==='yes')event.stopImmediatePropagation();},true));
  async function moveWithMissingEvents(destination:number){
   const start=await boardPoint(p,570,570),early=await boardPoint(p,630,570),end=await boardPoint(p,destination,570);
   await svg.evaluate(node=>node.removeAttribute('data-test-drop-motion'));
   await p.mouse.move(start.x,start.y);await p.mouse.down();await p.mouse.move(early.x,early.y);
   await svg.evaluate(node=>node.setAttribute('data-test-drop-motion','yes'));
   await p.mouse.move(end.x,end.y);await p.mouse.up();
  }
  await moveWithMissingEvents(870);
  await expect(p.locator('.toast[role="status"]')).toContainText('Недостаточно движения');
  expect(await snapshot()).toMatchObject({version:before.version});
  expect(posted).toHaveLength(0);

  await moveWithMissingEvents(690);
  await expect.poll(()=>posted.length).toBe(2);
  expect(posted[0].gestureId).toBe(posted[1].gestureId);expect(posted[0].x).toBe(690);
  let after=await snapshot();
  expect(after.version).toBe(before.version+1);
  expect(after.state.combat.movement.aelin).toBe(3);
  expect(after.state.scenes[0].tokens.find((t:{id:string})=>t.id==='aelin').x).toBe(690);
  const duplicate=await player.request.post(endpoint,{data:{version:before.version,command:{type:'move',id:'aelin',sceneId:'ruins',...posted[0],y:570}}});
  expect(duplicate.ok()).toBe(true);
  after=await snapshot();
  expect(after.version).toBe(before.version+1);expect(after.state.combat.movement.aelin).toBe(3);
 });
});
