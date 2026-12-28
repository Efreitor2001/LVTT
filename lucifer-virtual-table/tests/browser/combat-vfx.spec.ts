import {expect,test} from '@playwright/test';
import type {Command,World} from '../../lib/game/types';

test('combat art, auras and token health work across all map modes',async({page},info)=>{
 test.setTimeout(160_000);
 const client=page.request;
 const account=await client.post('/api/auth/register',{data:{
  name:'Мастер эффектов',email:crypto.randomUUID()+'@example.test',password:'Visual-DnD-2026!',
 }});
 expect(account.status()).toBe(201);
 const campaign=await client.post('/api/worlds',{data:{title:'Проверка боевых эффектов'}});
 expect(campaign.status()).toBe(201);
 const {id}=await campaign.json(),path='/api/worlds/'+id;
 async function read(){return await (await client.get(path)).json() as World;}
 async function send(command:Command){
  const {version}=await read();
  const response=await client.post(path+'/command',{data:{version,command}});
  const result=await response.json();
  expect(response.ok(),JSON.stringify(result)).toBeTruthy();
  return result as World;
 }
 const issues:string[]=[];
 page.on('pageerror',error=>issues.push(error.message));
 page.on('console',message=>{
  if(message.type()==='error'&&/WebGLProgram|Shader Error|INVALID_OPERATION/i.test(message.text()))issues.push(message.text());
 });
 try{
  const state=(await read()).state,scene=state.scenes[0];
  const caster=scene.tokens.find(token=>token.id==='mira')!,opponent=scene.tokens.find(token=>token.id==='sentinel')!;
  const ally=scene.tokens.find(token=>token.id==='thor')!,scout=scene.tokens.find(token=>token.id==='aelin')!;
  scene.walls=[];
  Object.assign(caster,{name:'Кассиан',x:630,y:620,initiative:40,abilities:[...caster.abilities!,'spirit-guardians','cloud-of-daggers'],
   timedEffects:[{id:'bless-vfx',kind:'bless',name:'Благословение',sourceId:'mira',concentration:false}]});
  Object.assign(ally,{x:845,y:470,hp:25,conditions:['Отравлен']});
  Object.assign(scout,{x:733,y:752,hp:5});
  Object.assign(opponent,{x:1020,y:607,hp:70,maxHp:100,initiative:30});
  scene.tokens.push({...opponent,id:'down',name:'Без сознания',x:860,y:758,hp:0,
   conditions:['Без сознания','Сбит с ног'],deathSaves:{status:'stable',successes:0,failures:0}});
  scene.tokens.push({...opponent,id:'dead',name:'Павший',x:1055,y:758,hp:0,
   conditions:['Сбит с ног'],deathSaves:{status:'dead',successes:0,failures:0}});
  await send({type:'import',state});
  await send({type:'combat.start'});
  await page.addInitScript(()=>{
   const original=CanvasRenderingContext2D.prototype.fillText;
   CanvasRenderingContext2D.prototype.fillText=function(text,x,y,maxWidth){
    if(text==='Кассиан')Object.assign(window,{testPawnBillboard:this.canvas});
    if(maxWidth===undefined)original.call(this,text,x,y);
    else original.call(this,text,x,y,maxWidth);
   };
  });
  await page.goto('/table?world='+id);
  await expect(page.locator('.app-shell')).toHaveAttribute('data-room-online','true',{timeout:32_000});
  const board=page.locator('.board');
  async function captureAt(createdAt:number,age:number,name:string,expectedHealth?:string){
   const clock=await page.evaluateHandle(({createdAt,age})=>{
    const native=Date.now;
    Date.now=()=>createdAt+age;
    return ()=>{Date.now=native;};
   },{createdAt,age});
   try{
    await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
    if(expectedHealth)await expect(board.locator('[data-token="sentinel"] [data-hp-state]')).toHaveAttribute('data-hp-state',expectedHealth);
    await board.screenshot({path:info.outputPath(name)});
   }finally{
    await clock.evaluate(restore=>restore());
    await clock.dispose();
   }
  }
  for(const [token,color] of [['mira','green'],['thor','yellow'],['aelin','red'],['down','gray'],['dead','black']]){
   await expect(board.locator('[data-token="'+token+'"] [data-hp-state]')).toHaveAttribute('data-hp-state',color);
  }
  await expect(board.locator('[data-token="mira"] [data-status-kind="buff"] title')).toHaveText('Благословение');
  await expect(board.locator('[data-token="thor"] [data-status-kind="harm"] title')).toHaveText('Отравлен');
  const cast=(actionId:string,extra:Partial<Command>={})=>send({type:'combat.act',actorId:'mira',actionId,override:true,
   targetIds:[],adjudication:{free:true,damage:4},...extra});
  const fireball=()=>cast('spell:fireball',{slotLevel:3,point:{x:1020,y:607}});
  await board.screenshot({path:info.outputPath('01-before.png')});
  const surface=board.locator('.board-fx');
  const flightClock=await page.evaluateHandle(()=>{
   const native=Date.now,start=Date.now();
   Date.now=()=>start;
   return ()=>{Date.now=native;};
  });
  try{
   const first=await fireball();
   expect(first.state.combat.effects?.at(-1)?.visual?.style).toBe('fireball');
   await expect(surface).toHaveAttribute('data-active-styles',/fireball/);
   await captureAt(first.state.combat.effects!.at(-1)!.createdAt,195,'02-flight-health.png','green');
   await captureAt(first.state.combat.effects!.at(-1)!.createdAt,830,'02-fireball-2d.png','yellow');
  }finally{
   await flightClock.evaluate(restore=>restore());
   await flightClock.dispose();
  }
  await expect(surface).toHaveAttribute('data-active-styles','',{timeout:5000});
  const missiles=await cast('spell:magic-missile',{slotLevel:1,targetIds:['sentinel','thor','sentinel']});
  expect(missiles.state.combat.effects?.at(-1)?.visual?.routes).toEqual(['sentinel','thor','sentinel']);
  await expect(surface).toHaveAttribute('data-active-styles',/missiles/);
  await board.screenshot({path:info.outputPath('03-missiles-2d.png')});
  await expect(surface).toHaveAttribute('data-active-styles','',{timeout:5000});
  const aura=await cast('spell:spirit-guardians',{slotLevel:3,guardians:{exempt:['mira','aelin']}});
  expect(aura.state.scenes[0].floorZones?.[0].spellId).toBe('spell:spirit-guardians');
  await expect(board.locator('[data-zone]')).toHaveCount(1);
  await expect(surface).toHaveAttribute('data-active-styles',/guardians/);
  await board.screenshot({path:info.outputPath('04-guardians-2d.png')});
  for(const [mode,index] of [['Изометрия','05'],['3D','06']]){
   await page.getByRole('button',{name:'Режим '+mode,exact:true}).click();
   await expect(board.locator('.map3d')).toHaveAttribute('data-status','ready',{timeout:25_000});
   const world=board.locator('.map3d canvas');
   await expect(world).toHaveAttribute('data-motion','full');
   const separated=await page.evaluate(()=>{
    const canvas=(window as Window&{testPawnBillboard?:HTMLCanvasElement}).testPawnBillboard;
    if(!canvas)return false;
    const {width,height}=canvas,{data}=canvas.getContext('2d')!.getImageData(0,0,width,height);
    let nameBottom=-1,healthTop=height;
    for(let i=0;i<data.length;i+=4){
     const [r,g,b,a]=data.subarray(i,i+4);
     if(a<160)continue;
     const row=Math.floor(i/4/width);
     if(r>220&&g>210&&b>195)nameBottom=Math.max(nameBottom,row);
     if(g>155&&g-r>35&&g-b>25)healthTop=Math.min(healthTop,row);
    }
    return nameBottom>=0&&healthTop<height&&healthTop>nameBottom+6;
   });
   expect(separated).toBe(true);
   const cast=await fireball();
   await expect(world).toHaveAttribute('data-fx-styles',/fireball/);
   await captureAt(cast.state.combat.effects!.at(-1)!.createdAt,830,index+'-fireball.png');
  }
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.getByRole('button',{name:'Режим 2D',exact:true}).click();
  await expect(surface).toHaveAttribute('data-motion','reduced');
  const quiet=await fireball();
  await expect(surface).toHaveAttribute('data-active-styles',/fireball/);
  await captureAt(quiet.state.combat.effects!.at(-1)!.createdAt,440,'07-fireball-reduced.png');
  await expect(surface).toHaveAttribute('data-active-styles','');
  expect(issues).toEqual([]);
 }finally{
  await client.delete(path);
 }
});
