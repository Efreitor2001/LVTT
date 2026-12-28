import {test,expect} from '@playwright/test';
test('all dialogs fit a short viewport and keep the close control visible',async({page})=>{
 await page.setViewportSize({width:1366,height:650});await page.goto('/table?demo=1');await page.locator('.app-shell[data-ready="true"]').waitFor();
 for(const name of ['Правила системы','Библиотека костей','Журнал кампании','Настройки стола','Как играть','Настроить сцену']){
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

test('table controls keep separate hit areas and the mobile menu preserves the board position', async ({page}) => {
 await page.goto('/table?demo=1');
 await page.locator('.app-shell[data-ready=true]').waitFor();
 for (const width of [1440, 1060, 390, 320]) {
  await page.setViewportSize({width, height: 844});
  for (const selector of ['.map-tools', '.drawing-tools', '.quick-dice', '.scene-controls', '.board-view-switch', width<=800?'.mobile-actions':'.activity-tabs']) {
   const mobilePanel=width<=800&&selector==='.quick-dice'?'Бросок':null;
   const action=mobilePanel?page.getByRole('navigation',{name:'Действия за столом'}).getByRole('button',{name:mobilePanel,exact:true}):null;
   if(action)await action.click();
   const distance = await page.locator(selector).evaluate(group => {
    const rects = Array.from(group.querySelectorAll('button'), b => b.getBoundingClientRect());
    return Math.min(...rects.slice(1).map((rect,i) => Math.max(rect.left-rects[i].right, rect.top-rects[i].bottom)));
   });
   expect(distance, selector + ' at ' + width).toBeGreaterThanOrEqual(5);
   if(action)await action.click();
  }
 }
 await page.setViewportSize({width:320,height:720});
 const undo=page.getByRole('button',{name:'Убрать последний рисунок'});
 await expect(undo).toBeInViewport({ratio:1});
 await undo.click({trial:true});
 const board = page.locator('.board');
 const before = await board.boundingBox();
 await page.getByRole('button', {name: 'Показать панель кампании'}).click();
 await expect(page.getByRole('button', {name: 'Каталог SRD'})).toBeInViewport();
 expect(await board.boundingBox()).toEqual(before);
 await page.getByRole('button', {name: 'Свернуть панель кампании'}).click();
 await page.getByRole('navigation',{name:'Действия за столом'}).getByRole('button',{name:'Герой',exact:true}).click();
 await page.locator('.character-card').first().click();
 const sheet = page.getByRole('dialog');
 await expect(sheet.getByRole('heading',{name:'Быстрая проверка'})).toBeInViewport();
 await sheet.getByRole('button',{name:'Решение мастера'}).click({trial:true});
 await sheet.getByRole('button',{name:'Закрыть окно'}).click();
 const actions=page.getByRole('navigation',{name:'Действия за столом'});
 await actions.getByRole('button',{name:'Журнал',exact:true}).click();
 await page.getByRole('button',{name:'Открыть',exact:true}).click();
 const journal=page.getByRole('dialog',{name:'Журнал кампании'});
 await expect(journal.getByRole('combobox',{name:'Запись',exact:true})).toBeInViewport();
 await expect(journal.getByRole('heading',{name:'Там, где гаснут маяки'})).toBeInViewport();
});

test('the home invitation form accepts a code or a full link and keeps the destination local', async ({page}) => {
 const code = '01234567-89ab-cdef-0123-456789abcdef';
 for (const input of [code, 'https://example.test/join?invite=' + code]) {
  await page.goto('/');
  await page.getByLabel('Присоединиться к игре').fill(input);
  await page.getByRole('button', {name: 'Войти по приглашению'}).click();
  await expect(page).toHaveURL(/\/login\?returnTo=/);
  expect(new URL(page.url()).searchParams.get('returnTo')).toBe('/join?invite=' + code);
 }
});
