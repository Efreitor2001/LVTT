import {test,expect} from '@playwright/test';
test('day and night controls fit a phone and do not change the authored lighting in the editor',async({page})=>{
 await page.emulateMedia({reducedMotion:'reduce'});
 await page.setViewportSize({width:360,height:860});
 await page.goto('/table?demo=1');
 await page.locator('.app-shell[data-ready=true]').waitFor();
 const board=page.locator('.board');
 const tools=await board.locator('.map-tools').boundingBox();
 const modes=await board.locator('.board-display').boundingBox();
 expect(modes!.x).toBeGreaterThan(tools!.x+tools!.width);
 await board.getByRole('button',{name:'Ночь',exact:true}).click();
 await expect(board.locator('.moon-shadow')).toHaveCSS('transition-property','none');
 await expect(board.locator('.moon-shadow')).toHaveCSS('opacity','0.87');
 await page.setViewportSize({width:1440,height:960});
 await page.getByRole('button',{name:'Редактор карт',exact:true}).click();
 const editor=page.getByRole('dialog',{name:'Редактор карт'});
 await expect(editor.locator('.scene-lighting')).toBeAttached();
 await expect(editor.locator('.moon-shadow')).toHaveCount(0);
 await editor.getByRole('button',{name:'Закрыть окно'}).click();
 await page.getByRole('button',{name:'Карта региона',exact:true}).click();
 await page.getByRole('dialog').getByRole('button',{name:'День',exact:true}).click();
 await expect(board).toHaveAttribute('data-time','day');
});

test('the scene title and quick dice fit a narrow phone',async({page})=>{
 await page.setViewportSize({width:320,height:700});
 await page.goto('/table?demo=1');
 await page.locator('.app-shell[data-ready=true]').waitFor();
 const title=page.locator('.table-title h1');
 expect(await title.evaluate(el=>el.clientHeight<=Math.ceil(parseFloat(getComputedStyle(el).lineHeight)))).toBe(true);
 await page.getByRole('navigation',{name:'Действия за столом'}).getByRole('button',{name:'Бросок',exact:true}).click();
 await page.getByRole('button',{name:'Выбрать d100'}).click();
 await expect(page.getByRole('textbox',{name:'Формула броска'})).toHaveValue('1d100');
 await page.getByRole('button',{name:'Выбрать Fate'}).click();
 await expect(page.getByRole('textbox',{name:'Формула броска'})).toHaveValue('4dF');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('reduced motion keeps the selected token and ping visible without looping',async({page})=>{
 await page.emulateMedia({reducedMotion:'reduce'});
 await page.goto('/table?demo=1');
 await page.locator('.app-shell[data-ready=true]').waitFor();
 await page.locator('[data-token="aelin"]').click();
 await expect(page.locator('.selection-ring')).toHaveCSS('animation-name','none');
 await page.getByRole('button',{name:'Указать на карте'}).click();
 await page.locator('.map-svg').click();
 const ping=page.locator('.map-ping');
 await expect(ping).toHaveCSS('animation-name','none');
 await expect(ping).toHaveCSS('opacity','1');
 await expect(ping).toHaveCount(0);
});

test('selection stays centred on its token over time and zoom',async({page})=>{
 await page.goto('/table?demo=1');await page.locator('.app-shell[data-ready="true"]').waitFor();
 await page.locator('[data-token="aelin"]').click();
 const maximum=await page.evaluate(async()=>{
  let max=0;
  for(let i=0;i<15;i++){const ring=document.querySelector('.selection-ring')!.getBoundingClientRect(),token=document.querySelector('[data-token="aelin"] .token-figure>circle[r="34"]')!.getBoundingClientRect();max=Math.max(max,Math.hypot(ring.x+ring.width/2-token.x-token.width/2,ring.y+ring.height/2-token.y-token.height/2));await new Promise(r=>setTimeout(r,100));}
  return max;
 });
 expect(maximum).toBeLessThan(1);
 await page.getByRole('button',{name:'Увеличить карту',exact:true}).click();
 const offset=await page.evaluate(()=>{const a=document.querySelector('.selection-ring')!.getBoundingClientRect(),b=document.querySelector('[data-token="aelin"] .token-figure>circle[r="34"]')!.getBoundingClientRect();return Math.hypot(a.x+a.width/2-b.x-b.width/2,a.y+a.height/2-b.y-b.height/2);});
 expect(offset).toBeLessThan(1);
});
test('fullscreen expands the scene, preserves zoom and restores layout',async({page})=>{
 await page.goto('/table?demo=1');await page.locator('.app-shell[data-ready="true"]').waitFor();
 await page.getByRole('button',{name:'Увеличить карту',exact:true}).click();
 const zoom=await page.locator('.zoom-controls>span').innerText(),before=await page.locator('.board').boundingBox();
 await page.getByRole('button',{name:'Полный экран',exact:true}).click();
 await expect(page.locator('.board')).toHaveClass(/board-expanded/);
 await expect(page.locator('.zoom-controls>span')).toHaveText(zoom);
 await expect.poll(async()=>{const r=await page.locator('.board').boundingBox();return Math.round(r!.width);}).toBe(page.viewportSize()!.width);
 await page.getByRole('button',{name:'Выйти из полного экрана',exact:true}).click();
 await expect(page.locator('.board')).not.toHaveClass(/board-expanded/);
 await expect.poll(async()=>Math.round((await page.locator('.board').boundingBox())!.width)).toBe(Math.round(before!.width));
 await expect(page.locator('.zoom-controls>span')).toHaveText(zoom);
});
