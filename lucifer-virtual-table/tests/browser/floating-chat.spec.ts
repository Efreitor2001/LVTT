import {expect,test,type Locator,type Page} from '@playwright/test';

async function drag(page:Page,handle:Locator,dx:number,dy:number) {
 const box=await handle.boundingBox();
 if(!box)throw new Error('Chat handle is not visible');
 const x=box.x+box.width/2,y=box.y+box.height/2;
 await page.mouse.move(x,y);
 await page.mouse.down();
 await page.mouse.move(x+dx,y+dy,{steps:10});
 await page.mouse.up();
}

test('chat detaches, moves, resizes and docks with its draft and messages',async({page})=>{
 await page.goto('/table?demo=1');
 await expect(page.locator('.app-shell')).toHaveAttribute('data-ready','true');
 const input=page.getByRole('textbox',{name:'Сообщение в чат'});
 await input.fill('Сообщение из окна');
 await page.getByRole('button',{name:'Открепить чат'}).click();
 const floating=page.getByRole('region',{name:'Плавающий чат'});
 await expect(floating).toBeVisible();
 await expect(floating.getByRole('textbox')).toHaveValue('Сообщение из окна');
 await expect(input).toHaveCount(1);

 const start=(await floating.boundingBox())!;
 await drag(page,floating.getByRole('button',{name:'Переместить чат стрелками'}),-140,-100);
 const moved=(await floating.boundingBox())!;
 expect(moved.x).toBeLessThan(start.x-130);
 expect(moved.y).toBeLessThan(start.y-90);

 await drag(page,floating.getByRole('button',{name:'Изменить размер чата'}),90,60);
 const larger=(await floating.boundingBox())!;
 expect(larger.width).toBeGreaterThan(moved.width+80);
 expect(larger.height).toBeGreaterThan(moved.height+50);
 await floating.getByRole('button',{name:'Отправить сообщение'}).click();
 await expect(floating.getByText('Сообщение из окна')).toBeVisible();

 await page.getByRole('tab',{name:'Журнал'}).click();
 await expect(page.getByRole('heading',{name:'Журнал кампании'})).toBeVisible();
 await expect(floating).toBeVisible();
 await input.fill('Черновик');
 await page.setViewportSize({width:390,height:600});
 await expect.poll(async()=>{
  const {x,y,width,height}=(await floating.boundingBox())!;
  return x>=0&&y>=0&&x+width<=390&&y+height<=600;
 }).toBe(true);
 await floating.getByRole('button',{name:'Вернуть чат в панель'}).click();
 await expect(floating).toHaveCount(0);
 await expect(input).toHaveValue('Черновик');
 await expect(page.getByText('Сообщение из окна')).toBeVisible();
});

test('keyboard controls keep the smallest chat usable and remember its position',async({page})=>{
 await page.goto('/table?demo=1');
 await page.locator('.app-shell[data-ready=true]').waitFor();
 const detach=page.getByRole('button',{name:'Открепить чат'});
 await detach.click();
 const chat=page.getByRole('region',{name:'Плавающий чат'});
 const grip=chat.getByRole('button',{name:'Переместить чат стрелками'});
 await expect(grip).toBeFocused();
 const initial=(await chat.boundingBox())!;
 await grip.press('ArrowLeft');
 await grip.press('Shift+ArrowDown');
 const resize=chat.getByRole('button',{name:'Изменить размер чата'});
 for(let i=0;i<8;i++){
  await resize.press('Shift+ArrowLeft');
  await resize.press('Shift+ArrowUp');
 }
 const compact={x:initial.x-8,y:initial.y+32,width:280,height:200};
 expect(await chat.boundingBox()).toEqual(compact);
 await expect(chat.getByRole('textbox')).toBeInViewport({ratio:1});
 await chat.getByRole('textbox').fill('Короткое сообщение');
 await chat.getByRole('button',{name:'Отправить сообщение'}).click();
 await expect(chat.getByText('Короткое сообщение')).toBeInViewport({ratio:1});
 await chat.getByRole('button',{name:'Вернуть чат в панель'}).click();
 await expect(detach).toBeFocused();
 await detach.click();
 expect(await chat.boundingBox()).toEqual(compact);
});
