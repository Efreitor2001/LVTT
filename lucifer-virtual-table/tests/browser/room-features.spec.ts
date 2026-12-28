import {test,expect,type BrowserContext,type Page} from '@playwright/test';
import {resolve} from 'node:path';
import {readFile} from 'node:fs/promises';
import pg from 'pg';
import type {World} from '../../lib/game/types';

const password='Local-strong-password-2026';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j5VQAAAAASUVORK5CYII=','base64');
async function register(context:BrowserContext,name:string){
 const email='check-'+crypto.randomUUID()+'@example.test';
 const response=await context.request.post('/api/auth/register',{data:{email,password,name}});
 expect(response.status()).toBe(201);
 return email;
}
async function campaign(context:BrowserContext){
 const result=await context.request.post('/api/worlds',{data:{title:'Проверочная кампания'}});
 expect(result.status()).toBe(201);return (await result.json()).id as string;
}

test('a GM requests any attribute with individual bonuses and the players answer together',async({browser,baseURL},testInfo)=>{
 test.setTimeout(90000);
 const [gm,first,second]=await Promise.all(Array.from({length:3},()=>browser.newContext({baseURL})));
 const contexts=[gm,first,second],names=['Ведущий проверки','Игрок проверки А','Игрок проверки Б'];
 const emails:string[]=[];
 let id='';
 try{
  for(const [index,context] of contexts.entries())emails.push(await register(context,names[index]));
  id=await campaign(gm);
  const path='/api/worlds/'+id;
  for(const player of [first,second]){
   const invitation=await gm.request.post(path+'/invite',{data:{}});
   expect(invitation.ok()).toBe(true);
   expect((await player.request.post('/api/join',{data:{token:(await invitation.json()).token}})).ok()).toBe(true);
  }
  for(const [index,tokenId] of ['aelin','thor'].entries()){
   const room=await (await gm.request.get(path)).json() as World;
   const ownerId=room.members.find(member=>member.name===names[index+1])!.userId;
   const response=await gm.request.post(path+'/command',{data:{version:room.version,
    command:{type:'token.update',id:tokenId,patch:{ownerId,attributes:{Выдержка:index===0?5:2}}}}});
   expect(response.ok()).toBe(true);
  }

  const [host,a,b]=await Promise.all(contexts.map(async context=>{
   const page=await context.newPage();
   await page.goto('/table?world='+id);
   await expect(page.locator('.app-shell')).toHaveAttribute('data-room-online','true',{timeout:15000});
   return page;
  }));
  await a.setViewportSize({width:390,height:844});
  const aActions=a.getByRole('navigation',{name:'Действия за столом'});
  await aActions.getByRole('button',{name:'Герой',exact:true}).click();
  await b.getByRole('button',{name:'Полный экран',exact:true}).click();
  await expect(b.locator(':fullscreen')).toHaveClass(/board/);
  await host.getByRole('button',{name:'Запросить бросок',exact:true}).click();
  const form=host.getByRole('dialog',{name:'Запрос броска'});
  await form.getByLabel('Навык или характеристика',{exact:true}).fill('Выдержка');
  await form.getByLabel('Сложность (необязательно)',{exact:true}).fill('15');
  await form.getByRole('checkbox',{name:/Эйлин/}).check();
  await form.getByRole('checkbox',{name:/Торин/}).check();
  await expect(form.getByRole('spinbutton',{name:'Бонус Эйлин'})).toBeHidden();
  await form.getByText('Особые условия и бонусы',{exact:true}).click();
  await expect(form.getByRole('spinbutton',{name:'Бонус Эйлин'})).toHaveValue('5');
  await expect(form.getByRole('spinbutton',{name:'Бонус Торин'})).toHaveValue('2');
  await form.getByRole('spinbutton',{name:'Бонус Торин'}).fill('-2');
  await form.getByRole('button',{name:'Запросить бросок',exact:true}).click();
  await expect(form).toHaveCount(0);
  for(let index=1;index<=16;index++){
   const event=await gm.request.post(path+'/events',{data:{id:crypto.randomUUID(),kind:'chat',visibility:'all',text:'Запись в чате '+index}});
   expect(event.ok()).toBe(true);
  }
  await expect(host.getByText('Запись в чате 16',{exact:true})).toBeVisible({timeout:20000});

  const aNotice=aActions.getByRole('button',{name:'События · вас ждёт проверка'});
  const bNotice=b.locator(':fullscreen').getByRole('button',{name:'Открыть чат',exact:true});
  await expect(aNotice).toBeVisible({timeout:20000});
  await expect(bNotice).toHaveClass(/check-notification/,{timeout:20000});
  await Promise.all([aNotice.click(),bNotice.click()]);
  const aCard=a.getByRole('region',{name:'Проверка Выдержка'}),bCard=b.locator(':fullscreen').getByRole('region',{name:'Проверка Выдержка'});
  await expect(aCard).toContainText('Бонус +5');
  await expect(bCard).toContainText('Бонус −2');
  await expect(aCard).not.toContainText('Торин');
  await expect(bCard).not.toContainText('Эйлин');
  await expect(aCard).not.toContainText('≥ 15');
  await expect(bCard).not.toContainText('≥ 15');

  const aRoll=aCard.getByRole('button',{name:'Бросить за Эйлин'}),bRoll=bCard.getByRole('button',{name:'Бросить за Торин'});
  await expect(aRoll).toBeInViewport();
  await expect(bRoll).toBeInViewport();
  await Promise.all([aRoll.click(),bRoll.click()]);
  const group=host.getByRole('region',{name:'Проверка Выдержка'});
  await expect(group).toContainText('2 из 2',{timeout:20000});
  await expect(group).toContainText('≥ 15');
  await expect(group).not.toContainText('Мира');
  const {state}=await (await gm.request.get(path)).json() as World;
  const [aelin,thor]=state.checks!.at(-1)!.participants;
  expect(aelin.result!.total).toBe(aelin.result!.roll.total+5);
  expect(thor.result!.total).toBe(thor.result!.roll.total-2);
  expect(state.scenes[0].tokens.find(token=>token.id==='thor')?.attributes['Выдержка']).toBe(2);
  await group.scrollIntoViewIfNeeded();
  await host.screenshot({path:testInfo.outputPath('group-check.png')});
  await a.reload();
  await aActions.getByRole('button',{name:'События',exact:true}).click();
  const answered=a.getByRole('region',{name:'Проверка Выдержка'});
  await expect(answered.getByLabel('Итог Эйлин')).toHaveText(String(aelin.result!.total));
  await expect(answered.getByRole('button',{name:'Бросить за Эйлин'})).toHaveCount(0);
 }finally{
  if(id)await gm.request.delete('/api/worlds/'+id);
  await Promise.all(contexts.map(context=>context.close()));
  if(process.env.DATABASE_URL&&emails.length){
   const db=new pg.Client({connectionString:process.env.DATABASE_URL});
   await db.connect();
   try{await db.query('DELETE FROM accounts WHERE email=ANY($1::text[])',[emails]);}finally{await db.end();}
  }
 }
});

test('party claims heroes, plays from sheets, shares a private clue and restores a checkpoint',async({browser,baseURL},info)=>{
 test.setTimeout(110000);
 const [gm,a,b]=await Promise.all(['gm','a','b'].map(()=>browser.newContext({baseURL})));
 const emails:string[]=[];
 let id='',copyId='';
 try{
  emails.push(await register(gm,'Мастер сессии'));
  emails.push(await register(a,'Лина'));
  emails.push(await register(b,'Ник'));
  id=await campaign(gm);
  const path='/api/worlds/'+id;
  const invitation=await gm.request.post(path+'/invite',{data:{}});
  const {token}=await invitation.json();
  const [host,player,other]=await Promise.all([gm.newPage(),a.newPage(),b.newPage()]);
  const errors:string[]=[];
  for(const page of [host,player,other])page.on('pageerror',error=>errors.push(error.message));
  await Promise.all([player,other].map(page=>page.goto('/join?invite='+token)));
  await host.goto('/table?world='+id);
  for(const page of [host,player,other])await expect(page.locator('.app-shell')).toHaveAttribute('data-room-online','true',{timeout:20000});
  const modal=player.getByRole('dialog',{name:'Эйлин'});
  await player.getByRole('button',{name:'Выбрать героя'}).click();
  await player.locator('.quick-heroes button').filter({hasText:'Эйлин'}).click();
  await expect(modal).toBeVisible();
  await expect(modal.getByRole('heading',{name:'Быстрая проверка'})).toBeVisible();
  await expect(modal.getByLabel('Здоровье',{exact:true})).toBeHidden();
  await player.screenshot({path:info.outputPath('hero-overview.png')});
  await modal.getByRole('button',{name:'Броски',exact:true}).click();
  await player.screenshot({path:info.outputPath('hero-skills.png')});
  await modal.getByRole('button',{name:/Скрытность/}).click();
  await expect(host.locator('.roll-label')).toHaveText('Эйлин · Скрытность',{timeout:16000});
  await expect(host.locator('.roll-card-top code')).toHaveText('1d20+2');
  for(const page of [player,host,other]){
   const dice=page.getByRole('dialog',{name:'Бросок костей'});
   if(await dice.isVisible())await dice.getByRole('button',{name:'Продолжить игру',exact:true}).click({timeout:20000});
  }
  await other.setViewportSize({width:390,height:844});
  await other.getByRole('button',{name:'Выбрать героя'}).click();
  await expect(other.locator('.quick-heroes')).not.toContainText('Эйлин');
  await other.locator('.quick-heroes button').filter({hasText:'Торин'}).click();
  await other.getByRole('button',{name:'Рюкзак и отдых'}).click();
  await expect(other.locator('.pack-row').first()).toContainText('Зелье лечения');
  await other.getByRole('button',{name:'Снять',exact:true}).click();
  await expect(other.getByRole('button',{name:'Надеть'})).toBeVisible();
  expect(await other.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await other.screenshot({path:info.outputPath('mobile-inventory.png')});
  await other.getByRole('button',{name:'Закрыть окно'}).click();

  await host.getByRole('button',{name:'Журнал кампании',exact:true}).click();
  const journal=host.getByRole('dialog',{name:'Журнал кампании'});
  await journal.getByRole('button',{name:/Записка в промокшей лодке/}).click();
  await expect(journal.locator('.note-reading')).toContainText('Элдор');
  await journal.getByRole('button',{name:'Редактировать'}).click();
  await journal.getByLabel('Кому доступно').selectOption({label:'Лина'});
  await journal.getByText('Секретная метка на карте').click();
  await journal.getByRole('button',{name:'Отметить на текущей сцене'}).click();
  await journal.locator('.transition-plan').click({position:{x:180,y:85}});
  await journal.locator('input[type=file]').setInputFiles({name:'letter.png',mimeType:'image/png',buffer:png});
  await expect(journal.locator('.handout-thumbnail')).toBeVisible();
  await journal.getByRole('button',{name:'Сохранить и показать'}).click();
  await expect(player.locator('.handout-stage')).toContainText('Элдор',{timeout:15000});
  const image=await player.locator('.handout-stage img').getAttribute('src');
  expect((await a.request.get(image!)).status()).toBe(200);
  expect((await b.request.get(image!)).status()).toBe(404);
  expect(JSON.stringify(await (await b.request.get(path)).json())).not.toContain('Элдор');
  await expect(other.locator('.handout-stage')).toHaveCount(0);
  await player.screenshot({path:info.outputPath('private-clue.png')});
  await host.getByRole('button',{name:'Завершить показ'}).click();
  await expect(player.locator('.handout-stage')).toHaveCount(0);
  expect(JSON.stringify(await (await a.request.get(path)).json())).not.toContain('"marker":');
  await host.getByRole('button',{name:/Метка ведущего · Записка/}).click();
  await expect(journal.getByRole('heading',{name:'Записка в промокшей лодке'})).toBeVisible();
  await journal.getByRole('button',{name:'Закрыть окно'}).click();
  await player.reload();
  await player.getByRole('button',{name:'Приключение'}).click();
  await expect(player.locator('.summary-notes')).toHaveCount(2);
  await player.getByRole('button',{name:/Записка в промокшей лодке/}).click();
  await expect(player.locator('.note-reading')).toContainText('Элдор');
  await player.getByRole('button',{name:'Закрыть окно'}).click();

  const settings=host.getByRole('button',{name:'Настройки стола',exact:true});
  await settings.click();
  await host.getByText('Контрольная точка',{exact:true}).click();
  await host.getByLabel('Название точки').fill('Перед засадой');
  await host.getByRole('button',{name:'Создать точку'}).click();
  await expect(host.locator('.checkpoint-panel')).toContainText('Контрольная точка сохранена');
  expect((await b.request.get(path+'/checkpoint')).status()).toBe(403);
  await host.getByRole('button',{name:'Закрыть окно'}).click();
  await host.getByRole('tab',{name:'Бой',exact:true}).click();
  await host.getByText('Подготовить засаду').click();
  await host.getByLabel('Название группы').fill('Тени храма');
  await host.getByRole('checkbox',{name:/Страж храма/}).check();
  await host.getByRole('button',{name:'Убрать в резерв'}).click();
  await expect(player.locator('[data-token="sentinel"]')).toHaveCount(0);
  await host.getByRole('button',{name:'Начать бой',exact:true}).click();
  await host.getByRole('button',{name:'Очередь',exact:true}).click();
  await expect(host.locator('.combatant')).toHaveCount(3);
  await host.getByRole('button',{name:'Ввести подкрепление'}).click();
  await expect(host.locator('.combatant')).toHaveCount(4);
  await host.getByRole('button',{name:'Отменить последнее действие'}).click();
  await expect(host.locator('.combatant')).toHaveCount(3);
  await settings.click();
  await host.getByText('Контрольная точка',{exact:true}).click();
  await expect(host.locator('.checkpoint-panel strong')).toHaveText('Перед засадой');
  await host.getByRole('button',{name:'Восстановить',exact:true}).click();
  await host.getByRole('button',{name:'Подтвердить восстановление'}).click();
  await expect(host.locator('.checkpoint-panel')).toContainText('Состояние стола восстановлено');
  await expect(player.locator('[data-token="sentinel"]')).toHaveCount(1);
  const restored=await (await gm.request.get(path)).json() as World;
  expect(restored.state.combat.active).toBe(false);
  expect(restored.state.scenes[0].tokens.find(t=>t.id==='sentinel')?.reserve).toBeUndefined();
  expect((await b.request.get(path+'/archive')).status()).toBe(403);
  const download=host.waitForEvent('download');
  await host.getByRole('link',{name:'Скачать ZIP'}).click();
  const zip=await readFile(await (await download).path());
  expect(zip.subarray(0,2).toString()).toBe('PK');
  expect((await gm.request.post('/api/archives',{data:zip.subarray(0,65)})).status()).toBe(400);
  const restoreResponse=host.waitForResponse(r=>r.url().endsWith('/api/archives'));
  await host.getByLabel('Архив кампании').setInputFiles({name:'campaign.zip',mimeType:'application/zip',buffer:zip});
  const response=await restoreResponse;
  expect(response.status(),await response.text()).toBe(201);
  copyId=(await response.json()).id;
  expect(copyId).not.toBe(id);
  await expect(host).toHaveURL(new RegExp(copyId));
  const copyPath='/api/worlds/'+copyId;
  const copy=await (await gm.request.get(copyPath)).json();
  expect(copy.members).toHaveLength(1);
  expect(copy.events[0].data.archived).toBe(true);
  expect(copy.events[0].data.label).toBe('Эйлин · Скрытность');
  const newImage=(copy as World).state.journal.find(note=>note.image)!.image!;
  expect(newImage).not.toBe(image);
  expect(await (await gm.request.get(newImage)).body()).toEqual(png);
  expect((await a.request.get(newImage)).status()).toBe(404);
  expect((await a.request.get(copyPath)).status()).toBe(403);
  expect((await (await gm.request.get(copyPath+'/checkpoint')).json()).checkpoint.name).toBe('Перед засадой');
  expect((await a.request.get(image!)).status()).toBe(200);
  expect(errors).toEqual([]);
 }finally{
  if(copyId)await gm.request.delete('/api/worlds/'+copyId);
  if(id)await gm.request.delete('/api/worlds/'+id);
  await Promise.all([gm.close(),a.close(),b.close()]);
  if(process.env.DATABASE_URL&&emails.length){
   const db=new pg.Client({connectionString:process.env.DATABASE_URL});
   await db.connect();
   try{await db.query('DELETE FROM accounts WHERE email=ANY($1::text[])',[emails]);}finally{await db.end();}
  }
 }
});

function fixtureAudio(){
 const rate=8000,samples=4000,wave=Buffer.alloc(44+samples*2);
 wave.write('RIFF',0);wave.writeUInt32LE(wave.length-8,4);wave.write('WAVEfmt ',8);
 wave.writeUInt32LE(16,16);wave.writeUInt16LE(1,20);wave.writeUInt16LE(1,22);
 wave.writeUInt32LE(rate,24);wave.writeUInt32LE(rate*2,28);wave.writeUInt16LE(2,32);wave.writeUInt16LE(16,34);
 wave.write('data',36);wave.writeUInt32LE(samples*2,40);
 for(let i=0;i<samples;i++)wave.writeInt16LE(Math.round(Math.sin(i*Math.PI*2*440/rate)*1100),44+i*2);
 return wave;
}
async function watchPlayback(page:Page){
 await page.addInitScript(()=>{
  const start=AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start=function(...args:Parameters<typeof start>){
   const result=start.apply(this,args);
   if(this.loop&&this.buffer)document.documentElement.dataset.lastLoopDuration=String(this.buffer.duration);
   return result;
  };
 });
}

test('public home and both invitation paths lead to the campaign with synchronized room sound',async({browser,baseURL})=>{
 const gm=await browser.newContext({baseURL}),player=await browser.newContext({baseURL});
 const gmPage=await gm.newPage(),playerPage=await player.newPage();
 await watchPlayback(gmPage);await watchPlayback(playerPage);
 await playerPage.goto('/');
 await expect(playerPage.getByRole('heading',{name:'Новости стола'})).toBeVisible();
 await playerPage.screenshot({path:'outputs/home-desktop.png',fullPage:true});
 await playerPage.setViewportSize({width:390,height:844});
 await expect(playerPage.getByRole('link',{name:'Открыть демо'})).toBeVisible();
 expect(await playerPage.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);
 await playerPage.screenshot({path:'outputs/home-mobile.png',fullPage:true});
 await playerPage.getByRole('link',{name:'Открыть демо'}).click();
 await expect(playerPage.locator('.app-shell')).toHaveAttribute('data-world-id','demo');
 await playerPage.setViewportSize({width:1440,height:960});
 await register(gm,'Ведущий');
 const email=await register(player,'Игрок');
 await player.clearCookies();
 const id=await campaign(gm);
 try{
  const response=await gm.request.post('/api/worlds/'+id+'/invite',{data:{}});
  const {token}=await response.json() as {token:string};
  await gmPage.goto('/join?invite='+token);
  await expect(gmPage.locator('.app-shell')).toHaveAttribute('data-world-id',id);
  await playerPage.goto('/?invite='+token);
  await expect(playerPage).toHaveURL(/\/login\?returnTo=/);
  await expect(playerPage.locator('.app-shell')).toHaveCount(0);
  await playerPage.getByLabel('Электронная почта').fill(email);
  await playerPage.getByLabel('Пароль',{exact:true}).fill(password);
  await playerPage.getByRole('button',{name:'Войти',exact:true}).click();
  await expect(playerPage.locator('.app-shell')).toHaveAttribute('data-world-id',id);
  await expect(playerPage).toHaveURL(/\/table\?world=/);
  const snapshot=await gm.request.get('/api/worlds/'+id);
  expect((await snapshot.json()).members.map((member:{name:string;role:string})=>[member.name,member.role]).sort()).toEqual([['Ведущий','gm'],['Игрок','player']]);
  await expect(playerPage.locator('.app-shell')).toHaveAttribute('data-room-online','true');
  await gmPage.getByRole('tab',{name:'Герои',exact:true}).click();
  await gmPage.getByLabel('Звук атмосферы').selectOption('rain');
  await expect(playerPage.getByRole('region',{name:'Звук стола'})).toContainText('Дождь');
  await playerPage.getByRole('button',{name:'Настроить громкость'}).click();
  await playerPage.getByRole('slider',{name:'Громкость атмосферы'}).press('Escape');
  await expect(playerPage.locator('html')).toHaveAttribute('data-last-loop-duration','3');
  await expect(gmPage.locator('html')).toHaveAttribute('data-last-loop-duration','3');
  await gmPage.getByLabel('Загрузить звук').setInputFiles({name:'Музыка.wav',mimeType:'audio/wav',buffer:fixtureAudio()});
  await gmPage.getByLabel('Звук атмосферы').selectOption({label:'Музыка.wav'});
  await expect(playerPage.getByRole('region',{name:'Звук стола'})).toContainText('Музыка.wav');
  await expect(playerPage.locator('html')).toHaveAttribute('data-last-loop-duration','0.5');
  await playerPage.getByRole('button',{name:'Настроить громкость'}).click();
  await playerPage.getByRole('slider',{name:'Громкость атмосферы'}).fill('0');
  await playerPage.getByRole('slider',{name:'Громкость атмосферы'}).press('Escape');
  await expect(playerPage.getByRole('region',{name:'Звук стола'})).toHaveAttribute('data-audio-playing','false');
  await expect(gmPage.getByRole('region',{name:'Звук стола'})).toHaveAttribute('data-audio-playing','true');
  await playerPage.reload();
  await expect(playerPage.getByRole('region',{name:'Звук стола'})).toContainText('Музыка.wav');
  await playerPage.getByRole('button',{name:'Настроить громкость'}).click();
  await expect(playerPage.getByRole('slider',{name:'Громкость атмосферы'})).toHaveValue('0');
  await playerPage.getByRole('slider',{name:'Громкость атмосферы'}).fill('100');
  await playerPage.getByRole('slider',{name:'Громкость атмосферы'}).press('Escape');
  await expect(playerPage.locator('html')).toHaveAttribute('data-last-loop-duration','0.5');
 }finally{await gm.request.delete('/api/worlds/'+id);await gm.close();await player.close();}
});

test('the battle panel keeps each token’s aim and previews the spell footprint',async({page})=>{
 await page.goto('/table?demo=1');
 await page.getByRole('tab',{name:'Бой',exact:true}).click();
 await page.getByRole('button',{name:'Начать бой',exact:true}).click();
 const target=page.getByLabel('Цель боевого действия');
 await target.selectOption('mira');
 await page.locator('[data-token="thor"]').click();
 await expect(target).toHaveValue('');
 await target.selectOption('sentinel');
 await page.locator('[data-token="aelin"]').click();
 await expect(target).toHaveValue('mira');
 await page.locator('[data-token="mira"]').click();
 await expect(target).toHaveValue('');
 await page.getByLabel('Боевое действие').selectOption('spell:fireball');
 await target.selectOption('sentinel');
 await expect(page.locator('.map-svg .ability-area[data-area-shape="sphere"] circle').first()).toHaveAttribute('r','240');
 await expect(page.locator('.battle-panel')).toContainText('радиус 6 м');
 await target.selectOption('');
 await expect(page.locator('.map-svg .ability-area')).toHaveCount(0);
 await page.locator('[data-token="thor"]').click();
 await expect(target).toHaveValue('sentinel');
});

test('a combatant at 0 HP can roll exactly one death save on its turn',async({page})=>{
 await page.goto('/table?demo=1');
 await page.locator('.app-shell[data-ready="true"]').waitFor();
 await page.locator('[data-token="aelin"]').dblclick();
 const sheet=page.getByRole('dialog',{name:'Эйлин'});
 await expect(sheet).toBeVisible();
 await sheet.getByRole('button',{name:'Изменить лист'}).click();
 await sheet.getByLabel('Здоровье',{exact:true}).fill('0');
 await sheet.getByRole('button',{name:'Сохранить',exact:true}).click();
 await page.getByRole('tab',{name:'Бой',exact:true}).click();
 await page.getByRole('button',{name:'Начать бой',exact:true}).click();
 const save=page.getByRole('button',{name:'Спасбросок от смерти'});
 await expect(save).toBeVisible();
 await expect(page.getByRole('button',{name:'Следующий ход',exact:true})).toBeDisabled();
 await save.click();
 await expect(page.locator('.battle-log')).toContainText('Спасбросок от смерти');
 await expect(save).toHaveCount(0);
 await expect(page.getByRole('button',{name:'Следующий ход',exact:true})).toBeEnabled();
});

test('erase one fog mark and save personal maps, light settings, portraits and GLB',async({browser,baseURL})=>{
 const context=await browser.newContext({baseURL}),page=await context.newPage();
 await register(context,'Картограф');
 const id=await campaign(context);
 const url='/api/worlds/'+id;
 try{
  let {version}=await (await context.request.get(url)).json() as {version:number};
  for(const drawing of [
   {id:'fog-test',kind:'fog',x:950,y:620,x2:1300,y2:900,color:'#303030'},
   {id:'area-test',kind:'circle',x:850,y:650,x2:930,y2:650,color:'#ffccbb'},
  ]){
   const response=await context.request.post(url+'/command',{data:{version,command:{type:'drawing.add',drawing}}});
   expect(response.ok()).toBeTruthy();({version}=await response.json());
  }
  await page.goto('/table?world='+id);
  await page.getByRole('button',{name:'Ластик областей и тумана'}).click();
  await page.getByRole('button',{name:/Удалить.*Скрытая область 1/}).click();
  await expect(page.getByRole('region',{name:'Области и туман на карте'})).toContainText('Шаблон области 1');
  await expect(page.getByRole('region',{name:'Области и туман на карте'})).not.toContainText('Скрытая область');
  await page.getByRole('button',{name:'Настроить сцену'}).click();
  const dialog=page.locator('dialog[open]');
  await dialog.getByLabel('Загрузить карту').setInputFiles({name:'Карта.png',mimeType:'image/png',buffer:png});
  await expect(dialog.getByLabel('Вписывание карты')).toHaveValue('contain');
  await dialog.getByLabel('Цвет общего света').fill('#a3c4ea');
  await dialog.getByRole('button',{name:'Сохранить сцену'}).click();
  await expect(page.locator('.board-art-layer image[preserveAspectRatio="xMidYMid meet"]')).toHaveCount(1);
  await page.getByRole('button',{name:'Редактор карт',exact:true}).click();
  await dialog.getByRole('button',{name:'Объекты',exact:true}).click();
  await dialog.getByRole('button',{name:'Факел',exact:true}).click();
  const cell=await dialog.locator('.editor-canvas').evaluate(canvas=>{
   const point=new DOMPoint(1020,720).matrixTransform((canvas as SVGSVGElement).getScreenCTM()!);
   return {x:point.x,y:point.y};
  });
  await page.mouse.click(cell.x,cell.y);
  await expect(dialog.getByLabel('Яркий свет (футы)')).toHaveValue('20');
  await expect(dialog.getByLabel('Тусклый свет ещё (футы)')).toHaveValue('20');
  await dialog.getByLabel('Цвет источника').fill('#e58361');
  await dialog.getByRole('button',{name:'Опубликовать',exact:true}).click();
  await expect(dialog.locator('.editor-history')).toContainText('Сохранено');
  await dialog.getByRole('button',{name:'Закрыть окно'}).click();
  await page.getByRole('tab',{name:'Герои',exact:true}).click();
  await page.getByRole('button',{name:'Добавить персонажа'}).click();
  await dialog.getByLabel('Загрузить портрет').setInputFiles({name:'Портрет.png',mimeType:'image/png',buffer:png});
  await expect(dialog.getByRole('combobox',{name:'Портрет',exact:true})).toHaveValue('uploaded');
  await dialog.getByLabel('Загрузить GLB').setInputFiles(resolve('public/models/rat.glb'));
  await expect(dialog.getByRole('combobox',{name:'3D-модель',exact:true})).toHaveValue('uploaded');
  await dialog.getByLabel('Высота 3D-модели').fill('2.25');
  await dialog.getByRole('button',{name:'Сохранить',exact:true}).click();
  await expect(dialog).toHaveCount(0);
  const saved=await (await context.request.get(url)).json();
  const scene=saved.state.scenes[0],token=scene.tokens.find((candidate:{name:string})=>candidate.name==='Новый персонаж');
  expect(scene.drawings.map((drawing:{id:string})=>drawing.id)).toEqual(['area-test']);
  expect(scene.lighting.color).toBe('#a3c4ea');
  expect(scene.mapData.elements.find((node:{asset?:string})=>node.asset==='torch').light.color).toBe('#e58361');
  expect(token.modelHeight).toBe(2.25);
  expect(token.modelAsset).toMatch(/^\/api\/assets\//);
  await expect(page.locator('.map-svg image[href="'+token.portraitAsset+'"]')).toBeVisible();
  const request=page.waitForResponse(response=>response.url().endsWith(token.modelAsset)&&response.ok());
  await page.getByRole('button',{name:'Режим 3D'}).click();
  await expect(page.locator('.map3d')).toHaveAttribute('data-models-ready','true',{timeout:20000});
  await request;
 }finally{await context.request.delete(url);await context.close();}
});

test('chat messages display the selected character token portrait for other members',async({browser,baseURL})=>{
 const gm=await browser.newContext({baseURL}),player=await browser.newContext({baseURL});
 let id='';
 try{
  await register(gm,'Ведущий аватаров');await register(player,'Игрок аватаров');
  id=await campaign(gm);const path='/api/worlds/'+id;
  const invitation=await gm.request.post(path+'/invite',{data:{}});
  expect((await player.request.post('/api/join',{data:{token:(await invitation.json()).token}})).ok()).toBeTruthy();
  for(const tokenId of ['aelin','thor']){
   const room=await (await gm.request.get(path)).json() as World;
   const ownerId=room.members.find(member=>member.name==='Игрок аватаров')!.userId;
   expect((await gm.request.post(path+'/command',{data:{version:room.version,command:{type:'token.update',id:tokenId,patch:{ownerId}}}})).ok()).toBeTruthy();
  }
  const host=await gm.newPage(),guest=await player.newPage();
  for(const page of [host,guest]){
   await page.goto('/table?world='+id);
   await expect(page.locator('.app-shell')).toHaveAttribute('data-room-online','true',{timeout:20000});
   await page.locator('#activity-tab-chat').click();
  }
  for(const [tokenId,message] of [['aelin','Первый персонаж'],['thor','Второй персонаж']]){
   const token=guest.locator('[data-token="'+tokenId+'"]').first();
   const source=await token.locator('image').getAttribute('href');
   expect(source).toBeTruthy();
   await token.click();
   await guest.getByLabel('Сообщение в чат').fill(message);
   await guest.getByRole('button',{name:'Отправить сообщение'}).click();
   const event=host.locator('.event').filter({hasText:message});
   await expect(event.locator('.event-avatar img')).toHaveAttribute('src',source!);
  }
  // Old message must retain the first portrait after selection of the second.
  const first=host.locator('.event').filter({hasText:'Первый персонаж'}).locator('.event-avatar img');
  const second=host.locator('.event').filter({hasText:'Второй персонаж'}).locator('.event-avatar img');
  expect(await first.getAttribute('src')).not.toBe(await second.getAttribute('src'));
  await host.reload();
  await expect(host.locator('.app-shell')).toHaveAttribute('data-room-online','true',{timeout:20000});
  await host.locator('#activity-tab-chat').click();
  await expect(first).toBeVisible();await expect(second).toBeVisible();
 }finally{if(id)await gm.request.delete('/api/worlds/'+id);await gm.close();await player.close();}
});
