import {expect,test,type Browser,type BrowserContext,type Page} from '@playwright/test';
import pg from 'pg';
import {blankMap} from '../../lib/game/map-document';

async function moveToken(page:Page,id:string,x:number,y:number) {
 const map=page.locator('.map-svg');
 const token=map.locator('[data-token="'+id+'"]');
 const origin=await token.evaluate(element=>{
  const point=new DOMPoint().matrixTransform((element as SVGGraphicsElement).getScreenCTM()!);
  return {x:point.x,y:point.y};
 });
 const destination=await map.evaluate((element,point)=>{
  const screen=new DOMPoint(point.x,point.y).matrixTransform((element as SVGSVGElement).getScreenCTM()!);
  return {x:screen.x,y:screen.y};
 },{x,y});
 await page.mouse.move(origin.x,origin.y);
 await page.mouse.down();
 await page.mouse.move(destination.x,destination.y,{steps:10});
 await page.mouse.up();
}

test('travel from the region to a multi-floor location and back',async({page},testInfo)=>{
 await page.goto('/table?demo=1');
 await expect(page.locator('.app-shell')).toHaveAttribute('data-ready','true');
 await page.getByRole('button',{name:'Карта региона',exact:true}).click();
 await page.getByRole('button',{name:'Добавить пример с башней'}).click();
 await page.getByRole('button',{name:'Дозорный холм',exact:true}).click();
 await page.getByRole('button',{name:'Перейти в гекс'}).click();
 await expect(page.getByText('В пути 2 ч')).toBeVisible();
 await expect(page.locator('.road-event')).toContainText('свежие следы');
 await page.screenshot({path:testInfo.outputPath('hex-region.png')});
 await page.getByRole('button',{name:'Войти в локацию'}).click();
 await expect(page.getByRole('combobox',{name:'Этаж карты'})).toHaveValue('ground');
 await expect(page.locator('[data-token]')).toHaveCount(3);
 await page.getByRole('button',{name:'Настроить этажи'}).click();
 await page.getByText('Объёмные зоны',{exact:true}).click();
 await page.getByRole('combobox',{name:'Зона',exact:true}).selectOption('cistern-gas');
 await page.getByRole('checkbox',{name:'Активна',exact:true}).check();
 await page.getByRole('button',{name:'Сохранить зону'}).click();
 await expect(page.getByText('В зоне: никого.')).toBeVisible();
 await page.getByRole('button',{name:'Закрыть окно'}).click();
 const gas=page.locator('path[data-zone="cistern-gas"]');
 await expect(gas).toHaveCount(1);
 expect(await gas.evaluate(element=>{
  const path=element as SVGPathElement;
  const opening=path.parentElement?.querySelector('circle[cx="450"][cy="360"][r="50"]');
  return {
   paintsShaft:path.isPointInFill(new DOMPoint(450,360)),
   paintsProtectedFloor:path.isPointInFill(new DOMPoint(540,360)),
   paintedAboveShaft:!!(opening&&(opening.compareDocumentPosition(path)&Node.DOCUMENT_POSITION_FOLLOWING)),
  };
 })).toEqual({paintsShaft:true,paintsProtectedFloor:false,paintedAboveShaft:true});
 await page.locator('[data-token="aelin"]').click();
 await page.getByRole('button',{name:/Лестница на площадку/}).click();
 await expect(page.getByRole('combobox',{name:'Этаж карты'})).toHaveValue('upper');
 await expect(page.locator('[data-token]')).toHaveCount(1);
 await page.getByRole('button',{name:'Редактор карт',exact:true}).click();
 await page.getByText('Рисунок локации',{exact:true}).click();
 const reference=page.getByRole('img',{name:'Рисунок локации для разметки этажей'});
 await expect(reference).toBeVisible();
 await expect.poll(()=>reference.evaluate(image=>(image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
 await page.getByRole('button',{name:'Закрыть окно',exact:true}).click();
 await page.getByRole('button',{name:'Режим Изометрия'}).click();
 await expect(page.locator('.map3d')).toHaveAttribute('data-status','ready',{timeout:15000});
 await page.getByRole('button',{name:'Показать все этажи'}).click();
 await expect(page.locator('.map3d')).toHaveAttribute('data-status','ready');
 await expect(page.locator('.map3d')).toHaveAttribute('data-models-ready','true');
 await page.getByRole('button',{name:'Повернуть карту по часовой стрелке',exact:true}).click();
 await page.screenshot({path:testInfo.outputPath('tower-isometric.png')});
 await page.getByRole('button',{name:'Разрез до выбранного этажа'}).click();
 await expect(page.locator('.map3d')).toHaveAttribute('data-layers','cut');
 await expect(page.locator('.map3d')).toHaveAttribute('data-status','ready');
 await page.getByRole('button',{name:'Настроить этажи'}).click();
 const editor=page.getByRole('dialog',{name:'Этажи и переходы'});
 const plan=editor.locator('.transition-plan').first();
 await expect(plan).toBeVisible();
 const input=editor.locator('input[name="xFrom"]');
 const before=await input.inputValue();
 await plan.click({position:{x:120,y:80}});
 await expect(input).not.toHaveValue(before);
 await editor.getByRole('button',{name:'Закрыть окно'}).click();
 await page.getByRole('button',{name:'Режим 3D',exact:true}).click();
 await expect(page.locator('canvas[aria-label="Трёхмерная карта"]')).toBeVisible();
 await expect(page.locator('.map3d')).toHaveAttribute('data-status','ready');
 await page.getByRole('button',{name:'Режим 2D',exact:true}).click();
 await page.getByRole('button',{name:/Лестница на площадку/}).click();
 await expect(page.getByRole('combobox',{name:'Этаж карты'})).toHaveValue('ground');
 await page.getByRole('button',{name:'Карта региона',exact:true}).click();
 await expect(page.getByRole('button',{name:'Выход — Водосброс',exact:true})).toHaveCount(0);
 await page.getByRole('button',{name:'Выход — Дозорный холм',exact:true}).click();
 await expect(page.getByText('В пути 2 ч')).toBeVisible();
 await page.getByText('Походные припасы',{exact:true}).click();
 await page.getByLabel('Общий запас').fill('3');
 await page.getByRole('button',{name:'Включить учёт'}).click();
 await page.getByRole('button',{name:/Стоянка/}).click();
 await expect(page.getByText('В пути 10 ч')).toBeVisible();
 await expect(page.getByText('Припасы · 0')).toBeVisible();
});

type SendCommand=(command:Record<string,unknown>)=>Promise<void>;
async function campaign(browser:Browser,playerCount:number,run:(gm:BrowserContext,players:BrowserContext[],path:string,send:SendCommand)=>Promise<void>){
 const gm=await browser.newContext(),players:BrowserContext[]=[];
 for(let i=0;i<playerCount;i++)players.push(await browser.newContext());
 const suffix=crypto.randomUUID(),contexts=[gm,...players],emails=contexts.map((_,index)=>'floors-'+index+'-'+suffix+'@example.test');
 let worldId='';
 try{
  for(const [index,context] of contexts.entries()){
   const response=await context.request.post('/api/auth/register',{data:{email:emails[index],name:'Этажи '+index,password:'Lvt-floors-test-password'}});
   expect(response.status()).toBe(201);
  }
  const created=await gm.request.post('/api/worlds',{data:{title:'Проверка многоэтажной комнаты'}});
  expect(created.status()).toBe(201);
  worldId=(await created.json()).id;
  const path='/api/worlds/'+worldId;
  for(const player of players){
   const invitation=await gm.request.post(path+'/invite',{data:{}});
   expect((await player.request.post('/api/join',{data:{token:(await invitation.json()).token}})).ok()).toBe(true);
  }
  const send:SendCommand=async command=>{
   const {version}=await (await gm.request.get(path)).json();
   const response=await gm.request.post(path+'/command',{data:{version,command}});
   expect(response.ok(),await response.text()).toBe(true);
  };
  await run(gm,players,path,send);
 }finally{
  if(worldId)await gm.request.delete('/api/worlds/'+worldId);
  await Promise.all(contexts.map(context=>context.close()));
  if(process.env.DATABASE_URL){
   const db=new pg.Client({connectionString:process.env.DATABASE_URL});await db.connect();
   try{await db.query('DELETE FROM accounts WHERE email=ANY($1::text[])',[emails]);}finally{await db.end();}
  }
 }
}

test('private notebooks survive rollback and never enter archives or shared updates',async({browser},info)=>{
 await campaign(browser,2,async(gm,[a,b],path,send)=>{
  const memo=path+'/notebook';
  const read=async(ctx:BrowserContext)=>(await (await ctx.request.get(memo)).json());
  await send({type:'checkpoint.save',name:'Исходная',previous:null});
  const initial=(await (await gm.request.get(path+'/checkpoint')).json()).checkpoint;
  const body='Знак тайного ордена на кольце посла';
  const change={body,revision:0};
  expect((await a.request.post(memo,{data:change})).ok()).toBe(true);
  expect((await a.request.post(memo,{data:change})).status()).toBe(409);
  for(const other of [gm,b])expect((await read(other)).body).toBe('');
  await send({type:'checkpoint.save',name:'Глава вторая',previous:initial.id});
  await send({type:'checkpoint.restore',id:initial.id});
  expect((await read(a)).body).toBe(body);
  const archive=await gm.request.get(path+'/archive');
  expect(archive.ok()).toBe(true);
  expect((await archive.body()).includes(Buffer.from(body))).toBe(false);
  expect((await archive.body()).includes(Buffer.from('Исходная'))).toBe(true);
  const page=await gm.newPage();
  await page.goto('/table?world='+path.split('/').at(-1));
  await expect(page.locator('.app-shell')).toHaveAttribute('data-room-online','true',{timeout:15000});
  await page.getByRole('button',{name:'Мастерская ведущего',exact:true}).click();
  const panel=page.getByRole('dialog',{name:'Мастерская ведущего'});
  await panel.getByLabel('Название',{exact:true}).fill('Тайная игла Круга');
  await panel.getByLabel('Формула урона или эффекта').fill('1d4');
  await panel.getByLabel('Навык или характеристика для поиска').fill('Анализ');
  await panel.getByRole('button',{name:'Сохранить материал'}).click();
  await expect(panel.getByRole('button',{name:'Обезвредить'})).toBeVisible();
  const bonus=panel.getByLabel('Разовая поправка для цели');
  await bonus.fill('3');
  await panel.getByRole('button',{name:'Искать · Анализ'}).click();
  await expect(panel.getByRole('status')).toContainText('Анализ (+4)');
  await expect(bonus).toHaveValue('0');
  await panel.screenshot({path:info.outputPath('workshop.png')});
  await panel.getByRole('button',{name:'Нанести урон цели'}).click();
  await expect(panel.getByRole('status')).toContainText('урон применён');
  expect(await (await b.request.get(path)).text()).not.toContain('Тайная игла Круга');
  await page.getByRole('button',{name:'Встреча',exact:true}).click();
  await panel.getByLabel('Скрыть хиты противников').check();
  await panel.getByRole('button',{name:'Сохранить видимость'}).click();
  await expect.poll(async()=>((await (await b.request.get(path)).json()).state.scenes[0].tokens.find((t:{id:string})=>t.id==='sentinel')?.maxHp)).toBe(1);
 });
});

test('two sessions with a GM and four players isolate encounters, reactions, secrets and recovery',async({browser})=>{
 test.setTimeout(125000);
 await campaign(browser,4,async(gm,players,path,send)=>{
  const [a,b,c,d]=players;
  const read=async(ctx:BrowserContext)=>(await (await ctx.request.get(path)).json());
  const post=async(ctx:BrowserContext,command:object)=>{
   const {version}=await read(ctx);
   const response=await ctx.request.post(path+'/command',{data:{command,version}});
   expect(response.ok(),await response.text()).toBe(true);
  };
  const members=(await read(gm)).members;
  const owner=(i:number)=>members.find((m:{name:string})=>m.name==='Этажи '+i).userId;
  for(const [i,id] of ['aelin','thor','mira'].entries())await send({type:'token.update',id,patch:{ownerId:owner(i+1)}});
  await send({type:'catalog.character',name:'Лада',classId:'fighter',species:'human',level:1,scores:{str:15,dex:14,con:13,int:12,wis:10,cha:8},ownerId:owner(4)});
  const fourth=(await read(gm)).state.scenes[0].tokens.at(-1).id;
  await send({type:'token.update',id:'mira',patch:{classId:'wizard',abilities:['counterspell'],spellbook:['detect-magic','counterspell'],faction:'hostile'}});
  await send({type:'token.update',id:'aelin',patch:{abilities:['magic-missile'],initiative:30}});
  await post(c,{type:'combat.act',actorId:'mira',actionId:'spell:detect-magic',ritual:true,slotLevel:1,targetIds:[]});
  await send({type:'check.request',check:{mode:'secret',attribute:'Тайна посла',formula:'1d20',targets:[{sceneId:'ruins',tokenId:'thor',modifier:8}]}});
  for(const person of players)expect(JSON.stringify(await read(person))).not.toContain('Тайна посла');
  const id=crypto.randomUUID(),title='Сорвать переговоры с послом';
  await post(a,{type:'ruling.propose',id,actor:'aelin',title});
  await send({type:'ruling.apply',id,decision:{title,actor:'aelin',target:'thor',health:-2,verdict:{outcome:'cost',audience:'owner',note:'Звон цепей'}}});
  expect(JSON.stringify(await read(b))).not.toContain('Звон цепей');
  await send({type:'ruling.undo',id});
  await send({type:'party.send',id:'thor',destination:'forest'});
  await send({type:'party.send',id:fourth,destination:'forest'});
  const outside=await read(b);
  expect(outside.state.scenes.map((s:{id:string})=>s.id)).toEqual(['forest']);
  expect(outside.state.groups).toBeUndefined();
  expect((await read(d)).state.activeScene).toBe('forest');
  await send({type:'move',id:'mira',x:630,y:570});
  await send({type:'combat.start'});
  await post(a,{type:'combat.act',actorId:'aelin',actionId:'spell:magic-missile',targetIds:['mira'],slotLevel:1});
  const prompt=(await read(c)).state.interrupt;
  expect(prompt).toBeTruthy();
  expect((await read(d)).state.interrupt).toBeUndefined();
  await send({type:'scene.activate',id:'forest'});
  await send({type:'combat.start'});
  const separate=(await read(b)).state.combat;
  expect(separate.order).toContain('thor');
  expect(separate.order).not.toContain('mira');
  const answer={type:'combat.react',id:prompt.id,accept:true,slot:3};
  await post(c,answer);
  expect((await c.request.post(path+'/command',{data:{version:(await read(c)).version,command:answer}})).ok()).toBe(false);
  expect((await read(gm)).state.activeScene).toBe('forest');
  expect((await read(b)).state.combat.encounterId).toBe(separate.encounterId);
  await send({type:'combat.stop'});
  await send({type:'scene.activate',id:'ruins'});
  expect((await read(gm)).state.scenes[0].tokens.find((t:{id:string})=>t.id==='mira').spellSlots[3]).toBe(1);
  await send({type:'combat.stop'});
  await send({type:'token.update',id:'mira',patch:{faction:'party'}});
  await send({type:'scene.activate',id:'forest'});
  await send({type:'party.send',id:fourth,destination:'ruins'});
  await send({type:'party.send',id:'thor',destination:'ruins'});
  await send({type:'checkpoint.save',previous:null,name:'Первая сессия'});
  const point=(await (await gm.request.get(path+'/checkpoint')).json()).checkpoint;
  await send({type:'hero.xp',id:fourth,amount:300});
  await send({type:'checkpoint.restore',id:point.id});
  const page=await d.newPage();
  await page.goto('/table?world='+path.split('/').at(-1));
  await expect(page.locator('.app-shell')).toHaveAttribute('data-room-online','true',{timeout:15000});
  await page.reload();
  await expect(page.locator('.app-shell')).toHaveAttribute('data-room-online','true',{timeout:15000});
  const hero=async()=>(await read(d)).state.scenes[0].tokens.find((t:{id:string})=>t.id===fourth);
  expect((await hero()).xp).toBe(0);
  await send({type:'economy',kind:'balance',to:'party',amount:401});
  await send({type:'economy',kind:'divide'});
  await send({type:'hero.rest',id:fourth,kind:'long'});
  await send({type:'hero.xp',id:fourth,amount:300});
  await send({type:'hero.advance',id:fourth});
  expect((await hero()).level).toBe(2);
  expect((await hero()).purse).toBe(100);
  expect((await read(a)).state.treasury.coins).toBe(1);
 });
});

test('hero library is private, progression and checkpoint history are campaign-specific',async({browser},info)=>{
 await campaign(browser,2,async(gm,[a,b],path,send)=>{
  const read=async(c:BrowserContext)=>(await (await c.request.get(path)).json());
  const page=await a.newPage();
  await page.goto('/account?view=heroes');
  await page.getByRole('button',{name:'Создать героя',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Создать личного героя'});
  await dialog.getByLabel('Имя',{exact:true}).fill('Кира');
  await dialog.getByRole('button',{name:'Создать персонажа'}).click();
  await expect(page.locator('.treasure-row')).toContainText('Кира');
  await page.reload();
  await expect(page.locator('.treasure-row')).toContainText('Кира');
  await page.screenshot({path:info.outputPath('library.png')});
  const library=async(c:BrowserContext)=>(await (await c.request.get('/api/heroes')).json()).heroes;
  const [template]=await library(a);
  expect(await library(b)).toEqual([]);
  expect((await b.request.post(path+'/command',{data:{version:(await read(b)).version,command:{type:'hero.propose',libraryId:template.id}}})).status()).toBe(404);
  await page.goto('/table?world='+path.split('/').at(-1));
  await expect(page.locator('.app-shell')).toHaveAttribute('data-room-online','true',{timeout:15000});
  await page.getByRole('tab',{name:'Герои'}).click();
  await page.getByRole('button',{name:/Мои герои и предложения/}).click();
  await page.getByRole('button',{name:'Предложить мастеру'}).click();
  await expect(page.locator('article.treasure-row')).toContainText('Кира');
  expect((await read(b)).state.candidates??[]).toEqual([]);
  const [{id}]=(await read(gm)).state.candidates;
  await send({type:'hero.decide',id,accept:true});
  const hero=async()=>(await read(a)).state.scenes[0].tokens.find((t:{id:string})=>t.id===id);
  const before=await hero();
  expect(before.level).toBe(1);
  const points=async()=>(await (await gm.request.get(path+'/checkpoint')).json());
  await send({type:'checkpoint.save',name:'У ворот',previous:null});
  const first=(await points()).checkpoint;
  await send({type:'hero.xp',id,amount:300});
  await send({type:'hero.advance',id});
  await page.reload();
  expect((await hero()).level).toBe(2);
  expect((await hero()).maxHp).toBeGreaterThan(before.maxHp);
  expect((await library(a))[0].creation.level).toBe(1);
  await send({type:'checkpoint.save',name:'Возвращение',previous:first.id});
  expect((await points()).history[0]).toEqual(first);
  expect(first.tokens.some((t:{name:string})=>t.name==='Кира')).toBe(true);
  expect((await a.request.get(path+'/checkpoint')).status()).toBe(403);
  await send({type:'checkpoint.restore',id:first.id});
  expect((await hero()).level).toBe(1);
  expect((await points()).checkpoint.name).toBe('Возвращение');
 });
});

test('the last potion is sold only once in a concurrent campaign and survives reconnect',async({browser},info)=>{
 await campaign(browser,2,async(gm,[one,two],path,send)=>{
  const read=async(c:BrowserContext)=>(await (await c.request.get(path)).json());
  const members=(await read(gm)).members;
  for(const [i,id] of ['aelin','thor'].entries()){
   const ownerId=members.find((m:{name:string})=>m.name==='Этажи '+(i+1)).userId;
   await send({type:'token.update',id,patch:{ownerId}});
   await send({type:'economy',kind:'balance',id,to:'hero',amount:100});
  }
  await send({type:'economy',kind:'create',merchant:true,name:'Лавка зелий'});
  const store=(await read(gm)).state.treasury.stores[0].id;
  await send({type:'economy',kind:'stock',store,item:{name:'Зелье',quantity:1,kind:'consumable',potion:'healing',price:100}});
  await send({type:'economy',kind:'open',store});
  const page=await one.newPage();
  await page.goto('/table?world='+path.split('/').at(-1));
  await expect(page.locator('.app-shell')).toHaveAttribute('data-room-online','true',{timeout:15000});
  await page.getByRole('button',{name:'Добыча и торговля'}).click();
  await expect(page.getByRole('button',{name:'Купить',exact:true})).toBeVisible();
  await page.getByRole('dialog').screenshot({path:info.outputPath('loot.png')});
  const {version,state}=await read(one);
  const itemId=state.treasury.stores[0].items[0].id;
  const results=await Promise.all([one,two].map((c,i)=>c.request.post(path+'/command',{data:{version,command:{
   type:'economy',kind:'take',store,itemId,quantity:1,id:i?'thor':'aelin'
  }}})));
  expect(results.map(r=>r.status()).sort()).toEqual([200,409]);
  const after=(await read(gm)).state;
  expect(after.treasury.stores[0].items).toHaveLength(0);
  expect(after.treasury.stores[0].coins).toBe(100);
  expect(after.scenes[0].tokens.slice(0,2).map((t:{purse:number})=>t.purse).sort()).toEqual([0,100]);
  await page.reload();
  await page.getByRole('button',{name:'Добыча и торговля'}).click();
  await expect(page.getByRole('dialog')).toContainText('Лавка зелий');
  await expect(page.getByRole('button',{name:'Купить',exact:true})).toHaveCount(0);
 });
});

test('counterspell and opportunity attacks survive reconnect, skip and undo',async({browser},info)=>{
 test.setTimeout(80000);
 await campaign(browser,2,async(gm,[a,b],path,send)=>{
  const read=async(c:BrowserContext)=>(await (await c.request.get(path)).json());
  const first=await read(gm);
  const ownerId=first.members.find((m:{name:string})=>m.name==='Этажи 1').userId;
  const second=first.members.find((m:{name:string})=>m.name==='Этажи 2').userId;
  await send({type:'token.update',id:'mira',patch:{ownerId,abilities:['counterspell'],faction:'hostile'}});
  await send({type:'token.update',id:'aelin',patch:{ownerId:second,abilities:['magic-missile'],initiative:30}});
  await send({type:'move',id:'mira',x:630,y:570});
  await send({type:'combat.start'});
  const p=await a.newPage();
  await p.goto('/table?world='+path.split('/').at(-1));
  await expect(p.locator('.app-shell')).toHaveAttribute('data-room-online','true',{timeout:15000});
  await p.getByRole('button',{name:'Полный экран',exact:true}).click();
  const cast={type:'combat.act',actorId:'aelin',actionId:'spell:magic-missile',targetIds:['mira'],slotLevel:1};
  await send(cast);
  const q=p.getByRole('region',{name:'Контрзаклинание'});
  await expect(q).toBeVisible({timeout:15000});
  expect((await read(b)).state.interrupt).toBeUndefined();
  expect((await read(a)).state.interrupt.cast).toBeUndefined();
  await p.reload();
  await expect(q).toBeVisible();
  await q.screenshot({path:info.outputPath('counter.png')});
  await q.getByRole('button',{name:'Прервать · 3 ур.'}).click();
  await expect(q).toHaveCount(0);
  const after=await read(gm);
  expect(after.state.scenes[0].tokens[2].hp).toBe(22);
  expect(after.state.scenes[0].tokens[2].spellSlots[3]).toBe(1);
  await send({type:'combat.undo'});
  await send(cast);
  await q.getByRole('button',{name:'Пропустить'}).click({timeout:15000});
  await expect.poll(async()=>(await read(gm)).state.scenes[0].tokens[2].hp).toBeLessThan(22);
  await send({type:'combat.undo'});
  const version=(await read(b)).version;
  const move=await b.request.post(path+'/command',{data:{version,command:{type:'move',id:'aelin',x:390,y:570}}});
  expect(move.ok()).toBe(true);
  const strike=p.getByRole('region',{name:'Провоцированная атака'});
  await expect(strike).toBeVisible({timeout:15000});
  await strike.getByRole('button',{name:'Ударить'}).click();
  await expect.poll(async()=>(await read(gm)).state.scenes[0].tokens[0].x).toBe(390);
  expect((await read(gm)).state.combat.reactions.mira).toBe(true);
 });
});

test('fighter spends Second Wind in a sheet, reconnects and recovers only after rest',async({browser},info)=>{
 test.setTimeout(95000);
 await campaign(browser,1,async(gm,[a],path,send)=>{
  const read=async(context:BrowserContext)=>(await (await context.request.get(path)).json()).state;
  const members=(await (await gm.request.get(path)).json()).members as {userId:string;role:string}[];
  const ownerId=members.find(m=>m.role==='player')!.userId;
  await send({type:'token.update',id:'thor',patch:{ownerId,hp:5}});
  const page=await a.newPage();
  const open=async()=>{
   await page.goto('/table?world='+path.split('/').at(-1));
   await expect(page.locator('.app-shell')).toHaveAttribute('data-room-online','true',{timeout:15000});
   await page.getByRole('tab',{name:'Герои',exact:true}).click();
   await page.getByRole('button',{name:'Открыть лист · Торин',exact:true}).click();
   await page.getByRole('button',{name:'Класс',exact:true}).click();
  };
  await open();
  await page.getByLabel('Видимость броска героя').selectOption('blind');
  const wind=page.locator('.class-actions form').filter({hasText:'Второе дыхание'});
  await wind.getByRole('button',{name:'Применить'}).click();
  await expect(wind.getByText('0 / 1')).toBeVisible();
  const state=await read(gm);
  expect(state.scenes[0].tokens[1].hp).toBeGreaterThan(5);
  expect(state.combat.effects.at(-1).results[0].rolls[0].formula).toBe('1d10+3');
  expect((await read(a)).combat.effects).toHaveLength(0);
  await open();
  await expect(wind.getByRole('button',{name:'Запас исчерпан'})).toBeDisabled();
  await page.locator('.class-actions').screenshot({path:info.outputPath('fighter.png')});
  await send({type:'hero.rest',id:'thor',kind:'short',spend:false});
  await expect(wind.getByRole('button',{name:'Применить'})).toBeEnabled({timeout:15000});
  await expect(wind.getByText('1 / 1')).toBeVisible();
 });
});

test('exploration ritual, split darts and a reconnecting player choosing Shield',async({browser},info)=>{
 test.setTimeout(60000);
 await campaign(browser,2,async(gm,[one,two],path,send)=>{
  const read=async(ctx:BrowserContext)=>(await ctx.request.get(path)).json();
  const start=await read(gm);
  const ownerId=start.members.find((m:{name:string})=>m.name==='Этажи 1').userId;
  await send({type:'token.update',id:'mira',patch:{ownerId,abilities:['shield','detect-magic']}});
  await send({type:'token.update',id:'aelin',patch:{abilities:['magic-missile']}});
  const [host,wizard]=await Promise.all([gm,one].map(async c=>{
   const p=await c.newPage();
   await p.goto('/table?world='+path.split('/').at(-1));
   await expect(p.locator('.app-shell')).toHaveAttribute('data-room-online','true',{timeout:15000});
   await p.getByRole('tab',{name:'Бой',exact:true}).click();
   return p;
  }));
  await wizard.getByText('Магия вне боя',{exact:true}).click();
  await wizard.getByLabel('Боевое действие',{exact:true}).selectOption('spell:detect-magic');
  await wizard.getByRole('checkbox',{name:/Ритуал/}).check();
  await wizard.getByRole('button',{name:'Применить',exact:true}).click();
  await expect(wizard.locator('.battle-log')).toContainText('ритуал');
  await expect.poll(async()=>(await read(gm)).state.scenes[0].tokens[2].concentration).toBe('spell:detect-magic');
  await expect(host.locator('.battle-log')).toContainText('ритуал');
  await host.locator('.battle-log summary').filter({hasText:'ритуал'}).click();
  await host.getByRole('button',{name:'Учесть время накладывания · 10 мин'}).click();
  await expect(host.getByRole('button',{name:'Время учтено · 10 мин'})).toBeDisabled();
  expect((await read(gm)).state.workshop.minutes).toBe(10);
  await host.getByRole('button',{name:'Начать бой',exact:true}).click();
  await host.getByLabel('Боевое действие',{exact:true}).selectOption('spell:magic-missile');
  await host.getByText('Дополнительно',{exact:true}).click();
  await host.getByRole('button',{name:'Решение мастера для действия'}).click();
  const ruling=host.getByRole('dialog',{name:'Решение мастера'});
  await expect(ruling.getByLabel('Действие',{exact:true})).toHaveValue(/Волшебная стрела/);
  await expect(ruling.getByRole('combobox',{name:'Ячейка',exact:true})).toHaveValue('1');
  await host.keyboard.press('Escape');
  await expect(ruling).toHaveCount(0);
  await host.getByRole('checkbox',{name:/Распределить снаряды/}).check();
  for(const [i,target] of ['mira','thor','mira'].entries())await host.getByLabel('Цель снаряда '+(i+1)).selectOption(target);
  await host.getByRole('button',{name:'Применить',exact:true}).click();
  await expect(wizard.getByRole('region',{name:'Реакция Щит'})).toBeVisible();
  const {state}=await read(one);
  expect(state.shieldPrompt.pending).toBeUndefined();
  expect((await read(two)).state.shieldPrompt).toBeUndefined();
  await wizard.reload();
  await expect(wizard.getByRole('button',{name:'Щит · 1 ур.'})).toBeVisible();
  await wizard.screenshot({path:info.outputPath('shield.png')});
  await wizard.getByRole('button',{name:'Щит · 1 ур.'}).click();
  await expect(host.getByRole('region',{name:'Реакция Щит'})).toHaveCount(0);
  const result=await read(gm),tokens=result.state.scenes[0].tokens;
  expect(tokens[2].hp).toBe(start.state.scenes[0].tokens[2].hp);
  expect(tokens[2].spellSlots['1']).toBe(3);
  expect(tokens[1].hp).toBeLessThan(start.state.scenes[0].tokens[1].hp);
  expect(tokens[0].spellSlots['1']).toBe(2);
  const retry=await one.request.post(path+'/command',{data:{version:result.version,command:{type:'combat.shield',id:state.shieldPrompt.id,slot:1}}});
  expect(retry.status()).toBe(409);
 });
});

test('personal chat, blind rolls, later disclosure and GM decisions isolate the third client',async({browser},info)=>{
 test.setTimeout(95000);
 await campaign(browser,2,async(gm,[a,b],path,send)=>{
  const snapshot=async(context:BrowserContext)=>(await context.request.get(path)).json();
  const members=(await snapshot(gm)).members as {userId:string;name:string}[];
  const alice=members.find(m=>m.name==='Этажи 1')!.userId;
  await send({type:'token.update',id:'aelin',patch:{ownerId:alice}});
  const pages=await Promise.all([gm,a,b].map(async ctx=>{
   const p=await ctx.newPage();await p.goto('/table?world='+path.split('/').at(-1));
   await expect(p.locator('.app-shell')).toHaveAttribute('data-room-online','true',{timeout:15000});return p;
  }));
  const [host,hero,other]=pages;
  const textbox=(page:Page)=>page.getByRole('textbox',{name:'Сообщение в чат'});
  await hero.getByRole('button',{name:'Открепить чат'}).click();
  await hero.getByRole('button',{name:'Полный экран',exact:true}).click();
  await host.getByLabel('Адресат сообщения').selectOption(alice);
  await textbox(host).fill('Северная стена пустая');
  await textbox(host).press('Enter');
  const area=hero.locator(':fullscreen');
  await expect(area.getByText('Северная стена пустая')).toBeVisible({timeout:15000});
  await area.getByRole('button',{name:'Ответить',exact:true}).click();
  await expect(area.getByLabel('Адресат сообщения')).toHaveValue('gm');
  await textbox(hero).fill('Проверяю тайник');
  await textbox(hero).press('Enter');
  await expect(host.getByText('Проверяю тайник')).toBeVisible({timeout:15000});
  await area.getByLabel('Видимость броска в чате').selectOption('blind');
  await textbox(hero).fill('/r 1d20+137');
  const sent=hero.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/events'));
  await textbox(hero).press('Enter');
  const reply=await (await sent).json();
  expect(reply.event.data).toEqual({blind:true});
  await expect(area.getByText(/Бросок принят/).first()).toBeVisible();
  const first=await snapshot(a),outsider=await snapshot(b),full=await snapshot(gm);
  expect(first.events.at(-1).data).toEqual({blind:true});
  expect(full.events.at(-1).data.roll.total).toBeGreaterThan(137);
  expect(outsider.events).toHaveLength(0);
  await expect(other.locator('.event')).toHaveCount(0);
  const forged=await a.request.post(path+'/events',{data:{id:crypto.randomUUID(),kind:'chat',text:'x',recipientId:alice}});
  expect(forged.status()).toBe(403);
  const secret=await gm.request.post(path+'/events',{data:{id:crypto.randomUUID(),kind:'roll',formula:'1d20+321',visibility:'gm'}});
  expect(secret.status()).toBe(201);
  const reveal=await gm.request.post(path+'/events',{data:{id:crypto.randomUUID(),kind:'reveal',sourceId:reply.event.id,recipientId:alice}});
  expect((await reveal.json()).event.data.roll).toEqual(full.events.at(-1).data.roll);
  expect((await snapshot(b)).events).toHaveLength(0);
  expect(JSON.stringify((await snapshot(a)).events)).not.toContain('1d20+321');
  await hero.reload();
  await expect(hero.getByText('Проверяю тайник')).toBeVisible();
  await hero.getByRole('button',{name:'Предложить действие'}).click();
  await hero.getByLabel('Что хотите сделать?').fill('Срезать люстру');
  await hero.getByRole('button',{name:'Отправить мастеру'}).click();
  await expect(host.getByText('Срезать люстру')).toBeVisible({timeout:15000});
  await host.getByRole('button',{name:'Рассмотреть',exact:true}).click();
  const dialog=host.getByRole('dialog',{name:'Решение мастера'});
  await dialog.getByRole('button',{name:'Решить',exact:true}).click();
  await dialog.getByLabel('Изменение хитов цели').fill('-3');
  await dialog.getByLabel('Пояснение',{exact:true}).fill('Осколки');
  await dialog.getByRole('button',{name:'Проверить последствия'}).click();
  const hp=(await snapshot(gm)).state.scenes[0].tokens[0].hp;
  await dialog.screenshot({path:info.outputPath('decision.png')});
  await dialog.getByRole('button',{name:'Применить решение'}).click();
  await expect(hero.getByText('Осколки')).toBeVisible({timeout:15000});
  expect((await snapshot(a)).state.scenes[0].tokens[0].hp).toBe(hp-3);
  expect(JSON.stringify(await snapshot(b))).not.toMatch(/Осколки|люстру|тайник|Северная стена/);
  await host.getByRole('button',{name:'Решение мастера',exact:true}).click();
  await host.getByRole('button',{name:'Отменить решение'}).click();
  await expect.poll(async()=>(await snapshot(a)).state.scenes[0].tokens[0].hp).toBe(hp);
  await dialog.getByRole('button',{name:'Закрыть окно'}).click();
  await send({type:'check.request',check:{mode:'secret',attribute:'Тайник у западной стены',formula:'1d20',
   targets:[{sceneId:'ruins',tokenId:'aelin',modifier:8}]}});
  expect((await snapshot(gm)).state.checks.at(-1).participants[0].result.total).toBeGreaterThan(8);
  for(const player of [a,b])expect(JSON.stringify(await snapshot(player))).not.toContain('Тайник у западной стены');
  await host.getByRole('button',{name:'Запросить бросок',exact:true}).click();
  const check=host.getByRole('dialog',{name:'Запрос броска'});
  await check.getByLabel('Навык или характеристика',{exact:true}).fill('Скрытность');
  await check.getByText('Особые условия и бонусы',{exact:true}).click();
  await check.getByLabel('Пассивная проверка без броска').check();
  await check.getByRole('checkbox',{name:/Эйлин/}).check();
  await check.getByLabel('Бонус Эйлин').fill('4');
  await check.getByLabel('Условия Эйлин').selectOption('advantage');
  await check.getByRole('button',{name:'Рассчитать тайно'}).click();
  await expect(host.getByRole('region',{name:'Проверка Скрытность'}).getByLabel('Итог Эйлин')).toHaveText('19');
  for(const player of [a,b])expect((await snapshot(player)).state.checks).toHaveLength(0);
  const zip=await gm.request.get(path+'/archive');
  expect(zip.status()).toBe(200);
  const restored=await gm.request.post('/api/archives',{data:await zip.body()});
  expect(restored.status()).toBe(201);
  const copy='/api/worlds/'+(await restored.json()).id;
  try{
   const master=(await (await gm.request.get(copy)).json());
   expect(master.events).toHaveLength(5);
   expect(master.events.every((event:{data:{archived:boolean;recipientId?:string}})=>event.data.archived&&!event.data.recipientId)).toBe(true);
   for(const context of [a,b]){
    const invitation=await gm.request.post(copy+'/invite',{data:{}});
    expect((await context.request.post('/api/join',{data:{token:(await invitation.json()).token}})).ok()).toBe(true);
    const player=await (await context.request.get(copy)).json();
    expect(player.events).toHaveLength(0);
    expect(JSON.stringify(player)).not.toMatch(/Северная стена|Проверяю тайник|Тайник у западной стены|1d20\+321/);
    const history=await (await context.request.get(copy+'/events?before='+master.events.at(-1).id)).json();
    expect(history.events).toHaveLength(0);
   }
  }finally{await gm.request.delete(copy);}
 });
});

test('the GM switches daylight in fullscreen for 2D and isometric players, including reconnects',async({browser},info)=>{
 test.setTimeout(120000);
 await campaign(browser,2,async(gm,[one,two],path,send)=>{
  const table='/table?world='+path.split('/').at(-1);
  await send({type:'region.example'});
  await send({type:'scene.update',patch:{mapData:{...blankMap(),useSceneImage:true}}});
  const [host,flat,iso]=await Promise.all([gm,one,two].map(context=>context.newPage()));
  await Promise.all([host,flat,iso].map(async page=>{
   await page.goto(table);
   await expect(page.locator('.app-shell')).toHaveAttribute('data-room-online','true',{timeout:20000});
  }));
  for(const page of [flat,iso]){
   await expect(page.locator('.time-switch')).toHaveCount(0);
   await expect(page.locator('.time-indicator')).toHaveText('День');
  }
  const {version}=await (await one.request.get(path)).json();
  const denied=await one.request.post(path+'/command',{data:{version,command:{type:'time.set',value:'night'}}});
  expect(denied.status()).toBe(403);
  const mode=(page:Page,label:string)=>page.getByRole('button',{name:'Режим '+label,exact:true});
  await flat.getByRole('button',{name:'Увеличить карту',exact:true}).click();
  const flatView=flat.locator('.map-svg > g[transform]').first();
  const zoomed=await flatView.getAttribute('transform');
  expect(zoomed).toContain('scale(1.3)');
  await mode(iso,'Изометрия').click();
  const canvas=iso.locator('.map3d canvas');
  await expect(iso.locator('.map3d')).toHaveAttribute('data-models-ready','true',{timeout:20000});
  await expect(canvas).toHaveAttribute('data-map-texture','ready',{timeout:20000});
  await iso.getByRole('button',{name:'Повернуть карту по часовой стрелке',exact:true}).click();
  await canvas.evaluate(el=>el.setAttribute('data-camera-test','kept'));
  async function brightness(file:string){
   const image=await canvas.screenshot({path:info.outputPath(file+'.png')});
   return iso.evaluate(async png=>{
    const bitmap=await createImageBitmap(await (await fetch('data:image/png;base64,'+png)).blob());
    const ctx=document.createElement('canvas').getContext('2d')!;
    ctx.drawImage(bitmap,0,0,80,60);
    bitmap.close();
    const data=ctx.getImageData(0,0,80,60).data;
    let total=0;
    for(let i=0;i<data.length;i+=4)total+=data[i]+data[i+1]+data[i+2];
    return total/(80*60*3);
   },image.toString('base64'));
  }
  const day=await brightness('iso-day');
  await expect(mode(host,'2D')).toHaveAttribute('aria-pressed','true');
  await expect(mode(flat,'2D')).toHaveAttribute('aria-pressed','true');
  expect((await (await gm.request.get(path)).json()).version).toBe(version);
  await host.getByRole('button',{name:'Полный экран',exact:true}).click();
  const full=host.locator(':fullscreen');
  await full.getByRole('button',{name:'Ночь',exact:true}).click();
  await expect(full.getByRole('button',{name:'Ночь',exact:true})).toHaveAttribute('aria-pressed','true');
  await expect(iso.locator('.time-indicator')).toHaveText('Ночь',{timeout:15000});
  await expect(flat.locator('.scene-lighting .moon-shadow')).toHaveCSS('opacity','0.87',{timeout:15000});
  await expect(canvas).toHaveAttribute('data-camera-test','kept');
  await expect.poll(()=>brightness('iso-night'),{timeout:10000}).toBeLessThan(day*.75);
  await expect(mode(iso,'Изометрия')).toHaveAttribute('aria-pressed','true');
  await expect(mode(flat,'2D')).toHaveAttribute('aria-pressed','true');
  await expect(flatView).toHaveAttribute('transform',zoomed!);
  await flat.reload();
  await expect(flat.locator('.time-indicator')).toHaveText('Ночь',{timeout:15000});
  await flat.getByRole('button',{name:'Карта региона',exact:true}).click();
  await expect(flat.locator('.region-hexes')).toHaveAttribute('data-time','night');
  await full.getByRole('button',{name:'День',exact:true}).click();
  await expect(flat.locator('.region-hexes')).toHaveAttribute('data-time','day',{timeout:15000});
  await expect(iso.locator('.time-indicator')).toHaveText('День',{timeout:15000});
  await expect.poll(()=>brightness('iso-restored'),{timeout:10000}).toBeGreaterThan(day*.95);
  await expect(canvas).toHaveAttribute('data-camera-test','kept');
  await expect(mode(iso,'Изометрия')).toHaveAttribute('aria-pressed','true');
  await mode(iso,'3D').click();
  await expect(iso.locator('.map3d canvas')).toHaveAttribute('aria-label','Трёхмерная карта');
  await expect(mode(host,'2D')).toHaveAttribute('aria-pressed','true');
  await expect(flat.locator('.board-view-switch [aria-pressed="true"]')).toHaveText('2D');
  await iso.reload();
  await expect(iso.locator('.app-shell')).toHaveAttribute('data-room-online','true',{timeout:20000});
  await expect(mode(iso,'3D')).toHaveAttribute('aria-pressed','true');
  await expect(iso.locator('.map3d canvas')).toHaveAttribute('data-map-texture','ready',{timeout:20000});
  const state=(await (await gm.request.get(path)).json()).state;
  expect(state.timeOfDay).toBe('day');
  await iso.close();
  await host.bringToFront();
  await mode(host,'Изометрия').click();
  const gmCanvas=host.locator('.map3d canvas');
  await expect(gmCanvas).toHaveAttribute('data-map-texture','ready',{timeout:20000});
  await gmCanvas.evaluate(el=>el.setAttribute('data-camera-test','gm-authored-map'));
  await full.getByRole('button',{name:'Ночь',exact:true}).click();
  await expect(host.locator('.board')).toHaveAttribute('data-time','night');
  await expect(gmCanvas).toHaveAttribute('data-camera-test','gm-authored-map');
 });
});

test('two clients keep different floor views and share the same battle after a transition',async({browser})=>{
 await campaign(browser,1,async(gm,[player],path,send)=>{
  const worldId=path.split('/').at(-1);
  await send({type:'region.example'});
  await send({type:'region.travel',id:'1,0,0'});
  await send({type:'region.enter'});
  const {state:entered}=await (await gm.request.get(path)).json();
  const location=entered.scenes.find((scene:{id:string})=>scene.id===entered.activeScene),upper=location.floors.find((floor:{id:string})=>floor.id==='upper');
  await send({type:'map.save',sceneId:location.id,floorId:'upper',mapRevision:0,map:{...upper.mapData,background:'#283f32'}});
  const upperHistory=await gm.request.get(path+'/map-versions?scene='+location.id+'&floor=upper');
  const groundHistory=await gm.request.get(path+'/map-versions?scene='+location.id);
  expect((await upperHistory.json()).versions.map((entry:{revision:number})=>entry.revision)).toEqual([1,0]);
  expect((await groundHistory.json()).versions).toEqual([]);
  const {members}=await (await gm.request.get(path)).json();
  const member=members.find((entry:{role:string})=>entry.role==='player');
  await send({type:'token.update',id:'aelin',patch:{ownerId:member.userId}});
  await send({type:'combat.start'});
  const [g,p]=await Promise.all([gm.newPage(),player.newPage()]);
  await Promise.all([g,p].map(page=>page.goto('/table?world='+worldId)));
  await Promise.all([g,p].map(page=>expect(page.locator('.app-shell')).toHaveAttribute('data-room-online','true')));
  await p.locator('[data-token="aelin"]').click();
  await p.getByRole('button',{name:/Лестница на площадку/}).click();
  await expect(p.getByRole('combobox',{name:'Этаж карты'})).toHaveValue('upper');
  await expect(g.getByRole('combobox',{name:'Этаж карты'})).toHaveValue('ground');
  await expect(g.locator('[data-token="aelin"]')).toHaveCount(0);
  const {state}=await (await gm.request.get(path)).json();
  expect(state.combat.active).toBe(true);
  expect(state.combat.movement.aelin).toBe(4);
  await p.reload();
  await expect(p.locator('.app-shell')).toHaveAttribute('data-room-online','true');
  await p.getByRole('combobox',{name:'Этаж карты'}).selectOption('upper');
  await expect(p.locator('[data-token="aelin"]')).toBeVisible();
 });
});

test('two owners cross entrances and exits and chat inside fullscreen',async({browser},testInfo)=>{
 test.setTimeout(120000);
 await campaign(browser,2,async(gm,[first,second],path,send)=>{
  await send({type:'region.example'});
  const snapshot=async()=>(await (await gm.request.get(path)).json()).state as import('../../lib/game/types').WorldState;
  const {members}=await (await gm.request.get(path)).json();
  const owner=(name:string)=>members.find((entry:{name:string})=>entry.name===name).userId;
  await send({type:'token.update',id:'aelin',patch:{ownerId:owner('Этажи 1')}});
  await send({type:'token.update',id:'thor',patch:{ownerId:owner('Этажи 2')}});
  const drain=(await snapshot()).region!.cells.find(cell=>cell.name==='Водосброс')!;
  await send({type:'region.cell',cell:{...drain,hidden:false}});

  const [g,a,b]=await Promise.all([gm,first,second].map(context=>context.newPage()));
  const table='/table?world='+path.split('/').at(-1);
  await Promise.all([g,a,b].map(async page=>{
   await page.goto(table);
   await expect(page.locator('.app-shell')).toHaveAttribute('data-room-online','true',{timeout:15000});
  }));

  await a.getByRole('button',{name:'Карта региона',exact:true}).click();
  await b.getByRole('button',{name:'Карта региона',exact:true}).click();
  await a.getByRole('button',{name:'Дозорный холм',exact:true}).click();
  await a.getByRole('button',{name:'Перейти в гекс'}).click();
  await a.getByRole('button',{name:'Войти в локацию'}).click();
  await expect(a.getByRole('combobox',{name:'Этаж карты'})).toHaveValue('ground');
  await expect(a.locator('[data-token="aelin"]')).toBeVisible();
  const entered=await snapshot();
  expect(entered.scenes.find(scene=>scene.id===entered.activeScene)?.tokens.map(token=>token.id)).toEqual(['aelin']);
  expect(entered.scenes[0].tokens.map(token=>token.id)).toContain('mira');

  await send({type:'combat.start'});
  const encounter=(await snapshot()).combat.encounterId;
  const bRegion=b.getByRole('dialog');
  await bRegion.getByRole('combobox',{name:'Ярус региона',exact:true}).selectOption('-1');
  await bRegion.getByRole('button',{name:'Водосброс',exact:true}).click();
  await bRegion.getByRole('button',{name:'Следующий шаг'}).click();
  await bRegion.getByRole('button',{name:'Перейти в гекс'}).click();
  await bRegion.getByRole('button',{name:'Войти в локацию'}).click();
  await expect(b.getByRole('combobox',{name:'Этаж карты'})).toHaveValue('lower');
  await expect(b.locator('[data-token="thor"]')).toBeVisible();
  await expect(a.getByRole('combobox',{name:'Этаж карты'})).toHaveValue('ground');
  const assembled=await snapshot();
  expect(assembled.combat.encounterId).toBe(encounter);
  expect(assembled.region?.inside?.roster?.map(entry=>[entry.id,entry.from])).toEqual([
   ['aelin','1,0,0'],['thor','2,-1,-1'],
  ]);

  await a.getByRole('button',{name:'Открепить чат'}).click();
  const floating=a.getByRole('region',{name:'Плавающий чат'});
  await floating.getByRole('textbox').fill('Пишу с карты в полном экране');
  await a.getByRole('button',{name:'Полный экран',exact:true}).click();
  await expect(a.locator(':fullscreen')).toHaveClass(/board/);
  await expect(a.locator(':fullscreen').getByRole('region',{name:'Плавающий чат'})).toBeVisible();
  await floating.getByRole('button',{name:'Отправить сообщение'}).click();
  await expect(floating.getByText('Пишу с карты в полном экране',{exact:true})).toBeVisible({timeout:20000});
  await expect(b.getByText('Пишу с карты в полном экране',{exact:true})).toBeVisible({timeout:20000});
  await b.getByRole('textbox',{name:'Сообщение в чат'}).fill('Ответ со второго этажа');
  await b.getByRole('button',{name:'Отправить сообщение'}).click();
  await expect(floating.getByText('Ответ со второго этажа',{exact:true})).toBeVisible({timeout:20000});
  await a.screenshot({path:testInfo.outputPath('fullscreen-shared-chat.png')});
  await floating.getByRole('button',{name:'Вернуть чат в панель'}).click();
  await a.locator(':fullscreen').getByRole('button',{name:'Открыть чат',exact:true}).click();
  await expect(floating.getByText('Ответ со второго этажа',{exact:true})).toBeVisible();
  await a.getByRole('button',{name:'Выйти из полного экрана',exact:true}).click();
  await expect(a.locator(':fullscreen')).toHaveCount(0);
  await floating.getByRole('button',{name:'Вернуть чат в панель'}).click();

  await send({type:'combat.stop'});
  await expect.poll(async()=> (await snapshot()).combat.active).toBe(false);
  await expect(b.locator('.map-svg').getByText(/^Осталось:/)).toHaveCount(0,{timeout:15000});
  await b.getByRole('button',{name:/Спуск в цистерну → Галерея/}).click();
  await expect(b.getByRole('combobox',{name:'Этаж карты'})).toHaveValue('ground');
  await moveToken(b,'thor',270,330);
  await expect.poll(async()=>{
   const room=await snapshot();
   return room.scenes.find(scene=>scene.id===room.activeScene)?.tokens.find(token=>token.id==='thor')?.x;
  },{timeout:15000}).toBe(270);
  await moveToken(a,'aelin',450,330);
  await a.getByRole('button',{name:/Спуск в цистерну → Цистерна/}).click();
  await expect(a.getByRole('combobox',{name:'Этаж карты'})).toHaveValue('lower');
  await send({type:'combat.start'});
  const withdrawal=(await snapshot()).combat.encounterId;

  await a.getByRole('button',{name:'Карта региона',exact:true}).click();
  await expect(a.getByRole('button',{name:'Выход — Дозорный холм',exact:true})).toHaveCount(0);
  await a.getByRole('button',{name:'Выход — Водосброс',exact:true}).click();
  await expect.poll(async()=> (await snapshot()).region?.inside?.roster?.map(entry=>entry.id)).toEqual(['thor']);
  await expect(b.locator('[data-token="thor"]')).toBeVisible();
  expect((await snapshot()).combat.encounterId).toBe(withdrawal);
  await b.getByRole('button',{name:'Карта региона',exact:true}).click();
  await b.getByRole('button',{name:'Выход — Дозорный холм',exact:true}).click();
  await expect.poll(async()=> (await snapshot()).region?.split?.journeys.map(entry=>[entry.id,entry.current])).toEqual([
   ['aelin','2,-1,-1'],['thor','1,0,0'],
  ]);
  await Promise.all([a,b].map(page=>page.reload()));
  await Promise.all([a,b].map(page=>expect(page.locator('.app-shell')).toHaveAttribute('data-room-online','true')));
  await Promise.all([a,b].map(page=>page.getByRole('button',{name:'Карта региона',exact:true}).click()));
  await expect(a.getByRole('button',{name:'Водосброс',exact:true})).toHaveAttribute('aria-pressed','true');
  await expect(b.getByRole('button',{name:'Дозорный холм',exact:true})).toHaveAttribute('aria-pressed','true');
 });
});


test('the GM switches daylight without replacing the canvas when JSON keys are reordered',async({browser})=>{
 test.setTimeout(90000);
 await campaign(browser,0,async(gm,[],path)=>{
  const host=await gm.newPage();
  await host.goto('/table?world='+path.split('/').at(-1));
  await expect(host.locator('.app-shell')).toHaveAttribute('data-room-online','true',{timeout:20000});
  await host.getByRole('button',{name:'Режим 3D',exact:true}).click();
  const canvas=host.locator('.map3d canvas');
  await expect(host.locator('.map3d')).toHaveAttribute('data-models-ready','true',{timeout:20000});
  await expect(canvas).toHaveAttribute('data-map-texture','ready',{timeout:20000});
  await host.getByRole('button',{name:'Повернуть карту по часовой стрелке',exact:true}).click();
  await canvas.evaluate(el=>el.setAttribute('data-daylight-canvas','original'));
  const reverseKeys=(v:unknown):unknown=>{
   if(Array.isArray(v))return v.map(reverseKeys);
   if(v&&typeof v==='object')return Object.fromEntries(Object.entries(v).reverse().map(([key,value])=>[key,reverseKeys(value)]));
   return v;
  };
  let reordered=false;
  await host.route('**'+path+'/command',async route=>{
   const response=await route.fetch();
   if(route.request().postDataJSON()?.command?.type!=='time.set'||!response.ok()){
    await route.fulfill({response});return;
   }
   const result=await response.json();
   for(const scene of result.state.scenes){
    for(const key of ['mapData','walls','floorLinks']){
     if(!scene[key])continue;
     const previous=JSON.stringify(scene[key]);
     scene[key]=reverseKeys(scene[key]);
     if(previous!==JSON.stringify(scene[key]))reordered=true;
    }
   }
   await route.fulfill({response,json:result});
  });
  await host.getByRole('button',{name:'Ночь',exact:true}).click();
  await expect(host.getByRole('button',{name:'Ночь',exact:true})).toHaveAttribute('aria-pressed','true');
  expect(reordered).toBeTruthy();
  await expect(canvas).toHaveAttribute('data-daylight-canvas','original',{timeout:5000});
  await host.getByRole('button',{name:'День',exact:true}).click();
  await expect(host.getByRole('button',{name:'День',exact:true})).toHaveAttribute('aria-pressed','true');
  await expect(canvas).toHaveAttribute('data-daylight-canvas','original',{timeout:5000});
 });
});
