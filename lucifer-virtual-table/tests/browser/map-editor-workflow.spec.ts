import {test,expect,type Page} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import pg from 'pg';

async function editorDrag(page:Page,from:[number,number],to:[number,number]){
 const [a,b]=await page.locator('.editor-canvas').evaluate((node,points)=>points.map(([x,y])=>{
  const p=new DOMPoint(x,y).matrixTransform((node as SVGSVGElement).getScreenCTM()!);return {x:p.x,y:p.y};
 }),[from,to]);
 await page.mouse.move(a.x,a.y);await page.mouse.down();await page.mouse.move(b.x,b.y,{steps:6});await page.mouse.up();
}

test('the editor publishes a kingdom-sized raster and its editable layers, restores local drafts and moves a ZIP to a new campaign',async({page})=>{
 test.setTimeout(90_000);
 const email='map-editor-'+crypto.randomUUID()+'@example.test',worlds:string[]=[];
 try{
  expect((await page.request.post('/api/auth/register',{data:{email,name:'Картограф',password:'Map-editor-workflow-2026'}})).status()).toBe(201);
  async function openWorld(title:string){
   const result=await page.request.post('/api/worlds',{data:{title}});
   expect(result.status()).toBe(201);
   const id=(await result.json()).id;worlds.push(id);
   await page.goto('/table?world='+id);
   await expect(page.locator('.app-shell')).toHaveAttribute('data-world-id',id);
   return id;
  }
  const world=await openWorld('Королевство Лазурного берега');
  const open=()=>page.getByRole('button',{name:'Редактор карт',exact:true}).click();
  const modal=page.getByRole('dialog',{name:'Редактор карт'}),canvas=modal.getByLabel('Холст редактора карт');
  const tool=(name:string)=>modal.getByRole('button',{name,exact:true});
  await open();await tool('Создать карту').click();await tool('Изменить размер карты').click();
  await tool('Королевство').click();await expect(canvas).toHaveAttribute('viewBox','0 0 12000 8000');
  const width=modal.getByLabel('Ширина холста',{exact:true});await width.fill('14400');await width.press('Enter');
  const height=modal.getByLabel('Высота холста',{exact:true});await height.fill('7200');await height.press('Enter');
  await expect(canvas).toHaveAttribute('viewBox','0 0 14400 7200');
  const uri=await page.evaluate(()=>{
   const canvas=document.createElement('canvas');canvas.width=800;canvas.height=400;
   const context=canvas.getContext('2d')!;context.fillStyle='#13618a';context.fillRect(0,0,800,400);
   context.fillStyle='#87a85b';context.fillRect(200,30,460,350);
   return canvas.toDataURL('image/png').split(',')[1];
  });
  await modal.getByLabel('Файл изображения карты',{exact:true}).setInputFiles({name:'Берег.png',mimeType:'image/png',buffer:Buffer.from(uri,'base64')});
  const raster=canvas.locator('[data-map-element] image');await expect(raster).toHaveCount(1);
  await tool('Кадрировать').click();await editorDrag(page,[1200,600],[13200,6600]);
  await tool('Вырезать на новый слой').click();await editorDrag(page,[7600,1800],[10800,4400]);
  await expect(raster).toHaveCount(2);
  await tool('Ластик изображения').click();await editorDrag(page,[8200,2900],[10100,2900]);
  await expect(raster.nth(1)).toHaveAttribute('mask',/url/);
  await tool('Скрыть область').click();await editorDrag(page,[9600,4400],[12600,6500]);
  await tool('Глазами игрока').click();await expect(modal.getByText('Предпросмотр для игрока')).toBeVisible();
  await expect.poll(async()=>{const data=await (await page.request.get('/api/worlds/'+world)).json();return data.state.scenes[0].mapData??null;}).toBeNull();
  await page.screenshot({path:'outputs/map-kingdom-editor.png'});
  await tool('Закрыть окно').click();await open();
  await expect(modal.getByText('Найден локальный черновик.')).toBeVisible();await tool('Восстановить').click();
  await expect(raster).toHaveCount(2);await tool('Опубликовать').click();await expect(modal.locator('.editor-history')).toContainText('Сохранено');
  const published=await (await page.request.get('/api/worlds/'+world)).json();
  expect(published.state.scenes[0]).toMatchObject({distance:5,unit:'км',mapRevision:1,mapData:{width:14400,height:7200,fogRegions:[{kind:'fog'}]}});
  expect(published.state.scenes[0].mapData.elements.filter((n:{kind:string})=>n.kind==='image')).toHaveLength(2);
  await tool('Версии').click();await expect(modal.getByText('Версия 0')).toBeVisible();
  await tool('Файлы').click();const download=page.waitForEvent('download');await tool('Скачать ZIP').click();
  const file=await download,zip=await readFile(await file.path());
  expect(file.suggestedFilename()).toBe('lucifer-map.zip');expect(zip.subarray(0,2).toString()).toBe('PK');
  await tool('Закрыть окно').click();
  await expect(page.locator('.map-svg')).toHaveAttribute('viewBox','0 0 14400 7200');
  await page.getByRole('button',{name:'Режим 3D',exact:true}).click();
  await expect(page.locator('.map3d')).toHaveAttribute('data-status','ready',{timeout:20_000});
  await expect(page.locator('.map3d canvas')).toHaveAttribute('data-map-texture','ready',{timeout:15_000});
  await page.screenshot({path:'outputs/map-kingdom-table.png'});

  const second=await openWorld('Копия карты в другой кампании');
  await open();await tool('Файлы').click();
  await modal.getByLabel('Импорт карты ZIP или JSON').setInputFiles({name:'kingdom.zip',mimeType:'application/zip',buffer:zip});
  await expect(raster).toHaveCount(2);await tool('Опубликовать').click();await expect(modal.locator('.editor-history')).toContainText('Сохранено');
  const copied=await (await page.request.get('/api/worlds/'+second)).json();
  expect(copied.state.scenes[0].mapData).toMatchObject({width:14400,height:7200,fogRegions:[{kind:'fog'}]});
  const urls=(snapshot:typeof copied)=>snapshot.state.scenes[0].mapData.elements.filter((n:{kind:string})=>n.kind==='image').map((n:{raster:{url:string}})=>n.raster.url);
  expect(new Set(urls(copied)).size).toBe(1);expect(urls(copied)[0]).not.toBe(urls(published)[0]);
  expect((await page.request.get(urls(copied)[0])).ok()).toBe(true);
 }finally{
  for(const world of worlds)await page.request.delete('/api/worlds/'+world);
  if(process.env.DATABASE_URL){
   const db=new pg.Client({connectionString:process.env.DATABASE_URL});await db.connect();
   try{await db.query('DELETE FROM accounts WHERE email=$1',[email]);}finally{await db.end();}
  }
 }
});
