import {test,expect,type BrowserContext,type Page} from '@playwright/test';
import {resolve} from 'node:path';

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
  await playerPage.getByRole('button',{name:'Включить звук',exact:true}).click();
  await expect(playerPage.locator('html')).toHaveAttribute('data-last-loop-duration','3');
  await expect(gmPage.locator('html')).toHaveAttribute('data-last-loop-duration','3');
  await gmPage.getByLabel('Загрузить звук').setInputFiles({name:'Музыка.wav',mimeType:'audio/wav',buffer:fixtureAudio()});
  await gmPage.getByLabel('Звук атмосферы').selectOption({label:'Музыка.wav'});
  await expect(playerPage.getByRole('region',{name:'Звук стола'})).toContainText('Музыка.wav');
  await expect(playerPage.locator('html')).toHaveAttribute('data-last-loop-duration','0.5');
  await playerPage.getByRole('button',{name:'Выключить атмосферу у себя'}).click();
  await expect(playerPage.getByRole('region',{name:'Звук стола'})).toHaveAttribute('data-audio-playing','false');
  await expect(gmPage.getByRole('region',{name:'Звук стола'})).toHaveAttribute('data-audio-playing','true');
  await playerPage.reload();
  await expect(playerPage.getByRole('region',{name:'Звук стола'})).toContainText('Музыка.wav');
  await playerPage.getByRole('button',{name:'Включить атмосферу у себя'}).click();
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
 await page.getByRole('button',{name:'Снять цель'}).click();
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
 await sheet.getByLabel('Здоровье',{exact:true}).fill('0');
 await sheet.getByRole('button',{name:'Сохранить',exact:true}).click();
 await page.getByRole('tab',{name:'Бой',exact:true}).click();
 await page.getByRole('button',{name:'Начать бой',exact:true}).click();
 const save=page.getByRole('button',{name:'Спасбросок от смерти'});
 await expect(save).toBeVisible();
 await expect(page.getByRole('button',{name:'Конец хода'})).toBeDisabled();
 await save.click();
 await expect(page.locator('.battle-log')).toContainText('Спасбросок от смерти');
 await expect(save).toHaveCount(0);
 await expect(page.getByRole('button',{name:'Конец хода'})).toBeEnabled();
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
  await expect(page.locator('.map-svg image[preserveAspectRatio="xMidYMid meet"]')).toHaveCount(1);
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
  await dialog.getByRole('button',{name:'Сохранить карту',exact:true}).click();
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
