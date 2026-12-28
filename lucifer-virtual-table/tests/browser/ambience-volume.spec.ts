import {expect,test,type BrowserContext} from '@playwright/test';

async function register(context:BrowserContext,name:string){
 const response=await context.request.post('/api/auth/register',{data:{
  name,email:crypto.randomUUID()+'@example.test',password:'Local-ambience-volume-test-2026!',
 }});
 expect(response.status()).toBe(201);
}

test('players can adjust ambience independently without restarting playback',async({browser})=>{
 const master=await browser.newContext(),player=await browser.newContext();
 try{
  await Promise.all([register(master,'Ведущий'),register(player,'Игрок')]);
  const created=await master.request.post('/api/worlds',{data:{title:'Проверка громкости'}});
  expect(created.status()).toBe(201);
  const {id}=await created.json();
  const invitation=await master.request.post('/api/worlds/'+id+'/invite',{data:{}});
  const joined=await player.request.post('/api/join',{data:{token:(await invitation.json()).token}});
  expect(joined.ok()).toBeTruthy();

  const guest=await player.newPage(),host=await master.newPage();
  await guest.addInitScript(()=>{
   const records={sources:0,gain:1};
   Object.assign(window,{testAmbience:records});
   const start=AudioBufferSourceNode.prototype.start;
   AudioBufferSourceNode.prototype.start=function(...args:Parameters<AudioBufferSourceNode['start']>){
    records.sources++;
    return start.apply(this,args);
   };
   const target=AudioParam.prototype.setTargetAtTime;
   AudioParam.prototype.setTargetAtTime=function(value,time,constant){
    records.gain=value;
    return target.call(this,value,time,constant);
   };
  });
  await Promise.all([host,guest].map(async page=>{
   await page.goto('/table?world='+id);
   await expect(page.locator('.app-shell')).toHaveAttribute('data-room-online','true',{timeout:25000});
  }));
  await host.getByLabel('Звук атмосферы',{exact:true}).selectOption('rain');
  await expect(guest.locator('.sidebar-audio')).toContainText('Дождь');
  const knob=guest.getByRole('button',{name:'Настроить громкость'});
  await knob.hover();
  const slider=guest.getByRole('slider',{name:'Громкость атмосферы'});
  await expect(slider).toHaveValue('100');
  await expect(guest.locator('[data-room-audio-toggle]')).toHaveCount(0);
  await expect(guest.getByLabel('Звук атмосферы',{exact:true})).toHaveCount(0);
  await knob.click();
  await expect(guest.locator('.sidebar-audio')).toHaveAttribute('data-audio-playing','true');
  const readAudio=()=>guest.evaluate(()=>(window as unknown as Window&{testAmbience:{sources:number;gain:number}}).testAmbience);
  const starts=(await readAudio()).sources;
  expect(starts).toBeGreaterThan(0);

  await slider.fill('35');
  await expect.poll(readAudio).toEqual({sources:starts,gain:.35});
  await host.getByRole('button',{name:'Настроить громкость'}).click();
  await expect(host.getByRole('slider',{name:'Громкость атмосферы'})).toHaveValue('100');
  await expect(host.locator('.sidebar-audio')).toHaveAttribute('data-audio-playing','true');
  await slider.fill('0');
  await expect.poll(readAudio).toEqual({sources:starts,gain:0});
  await expect(guest.locator('.sidebar-audio')).toHaveAttribute('data-audio-playing','false');
  await expect(host.locator('.sidebar-audio')).toHaveAttribute('data-audio-playing','true');
  await slider.fill('35');
  await expect.poll(readAudio).toEqual({sources:starts,gain:.35});
  await host.getByRole('button',{name:'Выключить звук стола'}).click();
  await expect(guest.locator('.sidebar-audio')).toContainText('Без звука');
  await expect(guest.locator('.sidebar-audio')).toHaveAttribute('data-audio-playing','false');
  await expect(host.locator('.sidebar-audio')).toHaveAttribute('data-audio-playing','false');
  await host.getByRole('button',{name:'Включить звук стола'}).click();
  await expect(guest.locator('.sidebar-audio')).toContainText('Дождь');
  await expect(guest.locator('.sidebar-audio')).toHaveAttribute('data-audio-playing','true');
  await expect(slider).toHaveValue('35');
  await slider.press('Escape');
  await expect(slider).toBeHidden();
  await guest.reload();
  await expect(guest.locator('.app-shell')).toHaveAttribute('data-room-online','true',{timeout:25000});
  await knob.hover();
  await expect(slider).toHaveValue('35');
 }finally{
  await Promise.all([master.close(),player.close()]);
 }
});

test('the volume control opens by tapping on a phone',async({browser})=>{
 const context=await browser.newContext({hasTouch:true,isMobile:true,viewport:{width:390,height:844}});
 try{
  const page=await context.newPage();
  await page.goto('/table?demo=1');
  await expect(page.locator('.app-shell')).toHaveAttribute('data-ready','true');
  await page.getByRole('button',{name:'Показать панель кампании'}).tap();
  const knob=page.getByRole('button',{name:'Настроить громкость'});
  await knob.tap();
  const slider=page.getByRole('slider',{name:'Громкость атмосферы'});
  await expect(slider).toBeVisible();
  const box=await slider.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x+box!.width).toBeLessThanOrEqual(390);
  await slider.fill('20');
  await expect(slider).toHaveValue('20');
  await knob.tap();
  await expect(slider).toBeHidden();
 }finally{
  await context.close();
 }
});
