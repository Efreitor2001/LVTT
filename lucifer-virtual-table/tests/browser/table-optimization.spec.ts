import {test,expect,type BrowserContext,type Page} from '@playwright/test';
import type {Command,GameEvent,World} from '../../lib/game/types';

const roomReady=(page:Page)=>expect(page.locator('.app-shell')).toHaveAttribute('data-ready','true');
const read=async(context:BrowserContext,path:string)=>(await context.request.get(path)).json() as Promise<World&{events:GameEvent[]}>;

test('mobile panels keep the camera, token and target through a touch zoom and a roll',async({browser})=>{
 const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
 try{
  const page=await context.newPage();
  await page.goto('/table?demo=1');await roomReady(page);
  const actions=page.getByRole('navigation',{name:'Действия за столом'});
  const map=page.locator('.map-svg'),camera=map.locator(':scope > g').first(),token=map.locator('[data-token="aelin"]');
  const position=await token.getAttribute('transform');
  const center=await token.evaluate(el=>{
   const matrix=(el as SVGGraphicsElement).getScreenCTM()!;
   return {x:matrix.e,y:matrix.f};
  });
  const cdp=await context.newCDPSession(page);
  const first={...center,id:1},second={x:center.x+48,y:center.y,id:2};
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[first]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[first,second]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{...first,x:first.x-28},{...second,x:second.x+28}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await expect(page.locator('.zoom-controls span')).toHaveText('217%');
  await expect(token).toHaveAttribute('transform',position!);
  const transformed=await camera.getAttribute('transform'),board=await map.boundingBox();
  await actions.getByRole('button',{name:'Герой',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Герои',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Закрыть панель игры'}).click();
  await actions.getByRole('button',{name:'Бой',exact:true}).click();
  await page.getByRole('button',{name:'Начать бой',exact:true}).click();
  await page.getByRole('button',{name:'Закрыть панель игры'}).click();
  await page.getByRole('button',{name:'Ваш ход',exact:true}).click();
  await expect(page.locator('.battle-actor h3')).toHaveText('Эйлин');
  await expect(page.getByRole('button',{name:'Атаковать',exact:true})).toBeInViewport({ratio:1});
  await expect(page.getByRole('button',{name:'Следующий ход',exact:true})).toBeInViewport({ratio:1});
  await expect(page.locator('.combatant').first()).toBeHidden();
  await page.getByRole('button',{name:'Очередь',exact:true}).click();
  await expect(page.locator('.combatant.active')).toBeVisible();
  await page.getByRole('button',{name:'Действие',exact:true}).click();
  await page.getByRole('button',{name:'Указать цель на карте'}).click();
  await expect(page.locator('#table-activity')).toBeHidden();
  const emptyPoint=await map.evaluate(svg=>{
   const rect=svg.getBoundingClientRect();
   for(const [x,y] of [[.5,.5],[.65,.5],[.68,.58],[.5,.63]]){
    const at={x:rect.x+rect.width*x,y:rect.y+rect.height*y},hit=document.elementFromPoint(at.x,at.y);
    if(hit&&svg.contains(hit)&&!hit.closest('[data-token]'))return at;
   }
   throw new Error('No empty map point available');
  });
  await page.touchscreen.tap(emptyPoint.x,emptyPoint.y);
  await expect(page.getByText('Выберите фишку на карте',{exact:true})).toBeVisible();
  await expect(page.locator('#table-activity')).toBeHidden();
  await map.locator('[data-token="thor"]').tap();
  await expect(page.locator('#table-activity')).toBeVisible();
  await page.getByRole('button',{name:'Закрыть панель игры'}).click();
  await actions.getByRole('button',{name:'Бросок',exact:true}).click();
  await page.getByRole('button',{name:'Бросить',exact:true}).click();
  await page.getByRole('button',{name:'Закрыть бросок'}).click();
  await expect(camera).toHaveAttribute('transform',transformed!);
  await expect(token).toHaveAttribute('transform',position!);
  expect(await map.boundingBox()).toEqual(board);
  await page.getByRole('button',{name:'Ваш ход',exact:true}).click();
  await expect(page.getByRole('combobox',{name:'Цель боевого действия'})).toHaveValue('thor');
  await page.getByRole('button',{name:'Атаковать',exact:true}).click();
  await expect(page.getByRole('button',{name:'Атаковать',exact:true})).toBeDisabled();
  await page.getByRole('button',{name:'Журнал боя',exact:true}).click();
  await expect(page.locator('.battle-log')).toBeVisible();
  await page.getByRole('button',{name:'Следующий ход',exact:true}).click();
  await expect(page.locator('.battle-actor h3')).toHaveText('Торин');
  await page.getByRole('button',{name:'Следующий ход',exact:true}).click();
  await expect(page.locator('.battle-actor h3')).toHaveText('Мира');
  await page.getByLabel('Боевое действие',{exact:true}).selectOption('spell:fireball');
  await page.getByRole('button',{name:'Указать цель на карте'}).click();
  await expect(page.locator('.map-aim-instruction')).toContainText('Укажите точку на карте');
  await page.touchscreen.tap(emptyPoint.x,emptyPoint.y);
  await expect(page.locator('#table-activity')).toBeVisible();
  await expect(map.locator('.ability-area[data-area-shape="sphere"]')).toHaveCount(1);
 }finally{await context.close();}
});

test('a new player joins, then search, preview and reaction prompts respect player visibility',async({browser},info)=>{
 const [gm,one,two]=await Promise.all([browser.newContext(),browser.newContext(),browser.newContext()]);
 let path='';
 try{
  for(const [index,ctx] of [gm,one,two].entries()){
   const response=await ctx.request.post('/api/auth/register',{data:{
    name:'Оптимизация '+index,email:crypto.randomUUID()+'@example.test',password:'Table-optimization-local-test-2026',
   }});
   expect(response.status()).toBe(201);
  }
  const created=await gm.request.post('/api/worlds',{data:{title:'Проверка оптимизации'}});
  expect(created.status()).toBe(201);
  const id=(await created.json()).id;path='/api/worlds/'+id;
  const invite=await gm.request.post(path+'/invite',{data:{}});
  const {token}=await invite.json();
  for(const player of [one,two])expect((await player.request.post('/api/join',{data:{token}})).ok()).toBe(true);
  const {members}=await read(gm,path);
  const mira=members.find(m=>m.name==='Оптимизация 1')!.userId;
  const thor=members.find(m=>m.name==='Оптимизация 2')!.userId;
  const first=await one.newPage();
  await first.setViewportSize({width:390,height:844});
  await first.goto('/table?world='+id);await roomReady(first);
  await first.getByRole('button',{name:'Как играть'}).click();
  await first.getByRole('button',{name:'Открыть героев'}).click();
  await first.screenshot({path:info.outputPath('choose-hero.png')});
  await first.getByRole('button',{name:'Выбрать героя «Мира»',exact:true}).click();
  await expect(first.getByRole('dialog',{name:'Мира',exact:true})).toBeVisible();
  await first.getByRole('button',{name:'Закрыть окно'}).click();
  await first.setViewportSize({width:1440,height:960});
  async function send(command:Command,actionId?:string,version?:number){
   const response=await gm.request.post(path+'/command',{data:{version:version??(await read(gm,path)).version,command,actionId}});
   expect(response.ok(),await response.text()).toBe(true);
   return response.json();
  }
  await send({type:'token.update',id:'mira',patch:{ownerId:mira,abilities:['counterspell'],faction:'hostile',initiative:25}});
  await send({type:'token.update',id:'thor',patch:{ownerId:thor}});
  await send({type:'token.update',id:'aelin',patch:{abilities:['magic-missile'],initiative:30}});
  await send({type:'token.update',id:'sentinel',patch:{hidden:true}});
  await send({type:'move',id:'mira',x:630,y:570});
  const [host,second]=await Promise.all([gm,two].map(async ctx=>{
   const page=await ctx.newPage();await page.goto('/table?world='+id);await roomReady(page);return page;
  }));
  const find=async(page:Page,query:string)=>{
   await page.getByRole('button',{name:'Поиск по кампании'}).click();
   await page.getByRole('textbox',{name:'Поиск',exact:true}).fill(query);
   return page.locator('.search-results');
  };
  await expect((await find(host,'Тихий лес')).getByRole('button',{name:/Тихий лес/})).toBeVisible();
  await host.getByRole('button',{name:'Закрыть окно'}).click();
  await expect(await find(first,'Тихий лес')).toHaveText('Совпадений нет.');
  await first.getByRole('textbox',{name:'Поиск',exact:true}).fill('Страж храма');
  await expect(first.locator('.search-results')).toHaveText('Совпадений нет.');
  await first.getByRole('button',{name:'Закрыть окно'}).click();
  await host.getByRole('button',{name:'Предпросмотр игрока'}).click();
  await host.getByRole('combobox',{name:'Предпросмотр для'}).selectOption(mira);
  const visible=async(page:Page)=>page.locator('.map-svg [data-token]').evaluateAll(tokens=>tokens.map(t=>t.getAttribute('data-token')));
  expect(await visible(host)).toEqual(await visible(first));
  await host.getByRole('button',{name:'Выйти из предпросмотра'}).click();
  await send({type:'combat.start'});
  await first.keyboard.press('Escape');
  await first.getByRole('tab',{name:'Бой',exact:true}).click();
  await expect(first.getByRole('heading',{name:'Вы следующий',exact:true})).toBeVisible();
  await first.getByRole('button',{name:'Действия моего героя'}).click();
  await expect(first.locator('.battle-actor h3')).toHaveText('Мира');
  await first.getByRole('button',{name:'Вы следующий',exact:true}).click();
  await expect(first.getByRole('button',{name:'Очередь',exact:true})).toHaveAttribute('aria-pressed','true');
  const cast={type:'combat.act',actorId:'aelin',actionId:'spell:magic-missile',targetIds:['mira'],slotLevel:1};
  const version=(await read(gm,path)).version,actionId=crypto.randomUUID();
  const accepted=await send({...cast,audience:'gm'},actionId,version);
  const replay=await send({...cast,audience:'gm'},actionId,version);
  expect(replay.acceptedVersion).toBe(accepted.version);
  expect(replay.state.scenes[0].tokens.find((t:{id:string})=>t.id==='aelin').spellSlots[1]).toBe(2);
  await expect(host.getByRole('button',{name:'Ожидается реакция'})).toBeVisible();
  await expect(first.getByRole('button',{name:'Ожидается реакция'})).toHaveCount(0);
  await expect(second.getByRole('button',{name:'Ожидается реакция'})).toHaveCount(0);
  await send({type:'combat.undo'});
  await send(cast);
  const prompt=first.getByRole('button',{name:'Ожидается реакция'});
  await prompt.click();
  await expect(first.getByRole('button',{name:'Прервать · 3 ур.'})).toBeFocused();
  await expect(second.getByRole('button',{name:'Ожидается реакция'})).toHaveCount(0);
  await first.getByRole('button',{name:'Пропустить',exact:true}).click();
  await expect(prompt).toHaveCount(0);

  let attempts=0,originalId:string|undefined;
  await first.route('**'+path+'/events',async route=>{
   if(route.request().method()!=='POST'){await route.continue();return;}
   const data=route.request().postDataJSON();
   if(data.kind!=='roll'){await route.continue();return;}
   originalId??=data.id;
   expect(data.id).toBe(originalId);
   const response=await route.fetch();
   expect(response.ok()).toBe(true);
   if(++attempts<=3)await route.abort('connectionreset');else await route.fulfill({response});
  });
  await first.getByLabel('Формула броска').fill('1d6+5');
  await first.getByRole('button',{name:'Бросить',exact:true}).click();
  await expect(first.locator('.action-confirmation')).toHaveAttribute('data-phase','unconfirmed');
  await first.getByRole('button',{name:'Повторить отправку'}).click();
  await expect(first.locator('.action-confirmation')).toHaveAttribute('data-phase','accepted');
  expect((await read(gm,path)).events.filter(event=>event.kind==='roll').map(event=>event.id)).toEqual([originalId]);
  let ended=0;
  await host.route('**'+path+'/command',async route=>{
   if(route.request().postDataJSON().command.type!=='combat.next'){await route.continue();return;}
   if(++ended!==1){await route.continue();return;}
   const accepted=await route.fetch();
   expect(accepted.ok()).toBe(true);
   await route.abort('connectionreset');
  });
  await host.getByRole('tab',{name:'Бой',exact:true}).click();
  await host.getByRole('button',{name:'Следующий ход',exact:true}).click();
  await expect(host.locator('.action-confirmation')).toHaveAttribute('data-phase','accepted');
  await expect(first.getByRole('button',{name:'Ваш ход',exact:true})).toBeVisible();
  expect(ended).toBe(2);
  await send({type:'combat.stop'});
  await send({type:'party.send',id:'thor',destination:'forest'});
  await expect(second.locator('.map-svg')).toHaveAttribute('aria-label','Карта: Тихий лес');
  await host.getByRole('button',{name:'Предпросмотр игрока'}).click();
  await host.getByRole('combobox',{name:'Предпросмотр для'}).selectOption('group:'+thor);
  await expect(host.locator('.map-svg')).toHaveAttribute('aria-label','Карта: Тихий лес');
  expect(await visible(host)).toEqual(await visible(second));
  await host.getByRole('button',{name:'Выйти из предпросмотра'}).click();
  await (await find(host,'Торин')).getByRole('button',{name:/Торин/}).click();
  await expect(host.locator('.map-svg [data-token="thor"]')).toHaveClass(/selected/);
  await (await find(host,'Секрет ведущего')).getByRole('button',{name:/Секрет ведущего/}).click();
  await expect(host.getByRole('dialog').getByRole('heading',{name:'Секрет ведущего',exact:true})).toBeVisible();
 }finally{
  if(path)await gm.request.delete(path);
  await Promise.all([gm.close(),one.close(),two.close()]);
 }
});
