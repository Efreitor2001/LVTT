import {test,expect} from '@playwright/test';
test('all dialogs fit a short viewport and keep the close control visible',async({page})=>{
 await page.setViewportSize({width:1366,height:650});await page.goto('/table?demo=1');await page.locator('.app-shell[data-ready="true"]').waitFor();
 for(const name of ['Правила системы','Библиотека костей','Журнал кампании','Настройки стола','Горячие клавиши','Настроить сцену']){
  await page.getByRole('button',{name,exact:true}).click();const dialog=page.locator('dialog[open]');await expect(dialog).toBeVisible();
  const box=await dialog.boundingBox();expect(box!.y).toBeGreaterThanOrEqual(8);expect(box!.y+box!.height).toBeLessThanOrEqual(642);expect(box!.x).toBeGreaterThan(0);
  await expect(dialog.getByRole('button',{name:'Закрыть окно'})).toBeInViewport();await dialog.getByRole('button',{name:'Закрыть окно'}).click();
 }
});
test('ping expands at its map location and fullscreen exit restores the scene',async({page})=>{
 await page.goto('/table?demo=1');await page.locator('.app-shell[data-ready="true"]').waitFor();
 const before=await page.locator('.board').boundingBox(),scroll=await page.evaluate(()=>({x:scrollX,y:scrollY}));
 await page.getByRole('button',{name:'Полный экран',exact:true}).click();await page.getByRole('button',{name:'Выйти из полного экрана'}).click();
 await expect.poll(async()=>Math.round((await page.locator('.board').boundingBox())!.height)).toBe(Math.round(before!.height));
 expect(await page.evaluate(()=>({x:scrollX,y:scrollY}))).toEqual(scroll);
 await page.getByRole('button',{name:'Указать на карте'}).click();
 const target={x:before!.x+before!.width*.6,y:before!.y+before!.height*.5};await page.mouse.click(target.x,target.y);
 const error=await page.evaluate(async p=>{let max=0;for(let i=0;i<12;i++){const box=document.querySelector('.map-ping')!.getBoundingClientRect();max=Math.max(max,Math.hypot(box.x+box.width/2-p.x,box.y+box.height/2-p.y));await new Promise(r=>setTimeout(r,100));}return max;},target);expect(error).toBeLessThan(2);
});

test('both side panels collapse, expand the map and restore their previous tabs', async ({page}) => {
 await page.goto('/table?demo=1');
 await page.locator('.app-shell[data-ready="true"]').waitFor();
 const board = page.locator('.board');
 const originalWidth = (await board.boundingBox())!.width;
 await page.getByRole('tab', {name:'Герои', exact:true}).click();
 await page.getByRole('button', {name:'Свернуть панель кампании'}).click();
 await expect(page.locator('#campaign-sidebar')).toBeHidden();
 const oneClosedWidth = (await board.boundingBox())!.width;
 expect(oneClosedWidth).toBeGreaterThan(originalWidth);
 await page.getByRole('button', {name:'Свернуть панель игры'}).click();
 await expect(page.locator('#table-activity')).toBeHidden();
 expect((await board.boundingBox())!.width).toBeGreaterThan(oneClosedWidth);
 await page.getByRole('button', {name:'Показать панель игры'}).click();
 await expect(page.getByRole('tab', {name:'Герои', exact:true})).toHaveAttribute('aria-selected', 'true');
 await page.getByRole('button', {name:'Показать панель кампании'}).click();
 expect((await board.boundingBox())!.width).toBe(originalWidth);
});

test('home, registration and demo fit a narrow phone', async ({page}) => {
 await page.setViewportSize({width: 320, height: 844});
 const fits = async () => {
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
 };
 await page.goto('/');
 await fits();
 await page.getByRole('link', {name: 'Войти', exact: true}).click();
 await page.getByRole('button', {name: 'Зарегистрироваться'}).click();
 await expect(page.getByLabel('Имя за столом')).toBeVisible();
 await fits();
 await page.getByRole('link', {name: 'На главную'}).click();
 await page.getByRole('link', {name: 'Открыть демо', exact: true}).click();
 await page.locator('.app-shell[data-ready="true"]').waitFor();
 await fits();
 const tools = page.locator('.map-tools');
 expect(await tools.evaluate(el => el.scrollHeight <= el.clientHeight)).toBe(true);
 await page.getByRole('button', {name: 'Редактор карт', exact: true}).click();
 await expect(page.locator('.editor-layer-name').first()).toBeInViewport();
 const inspector = page.locator('.editor-inspector');
 expect(await inspector.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
 await page.setViewportSize({width: 640, height: 360});
 for (const name of ['Отменить изменение карты', 'Повторить изменение карты']) {
  await expect(page.getByRole('button', {name})).toBeInViewport({ratio: 1});
 }
 const canvas = await page.locator('.editor-canvas-wrap').boundingBox();
 expect(canvas!.height).toBeGreaterThan(180);
 expect((await inspector.boundingBox())!.x).toBeGreaterThanOrEqual(canvas!.x + canvas!.width);
 await fits();
});
