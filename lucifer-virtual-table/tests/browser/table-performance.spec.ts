import {test,expect} from '@playwright/test';
import type {MapDocument,MapElement} from '../../lib/game/map-document';
import type {World} from '../../lib/game/types';

declare global {
 interface Window {
  tableDraws:number;
  measureTableFrames?:()=>number[];
 }
}

test('profiles a large 2D drag, floor switches, water modes and a 3D dice throw',async({page},info)=>{
 test.setTimeout(75_000);
 const account=await page.request.post('/api/auth/register',{data:{email:crypto.randomUUID()+'@example.test',
  name:'Замер стола',password:'Table-performance-local-test-2026'}});
 expect(account.status()).toBe(201);
 const campaign=await page.request.post('/api/worlds',{data:{title:'Большая тестовая карта'}});
 expect(campaign.status(),await campaign.text()).toBe(201);
 const {id}=await campaign.json();
 const initial=await page.request.get('/api/worlds/'+id);
 const {state,version}=await initial.json() as World;
 const scene=state.scenes[0];
 const blankMap=():MapDocument=>({version:2,background:'#242c28',useSceneImage:false,gridSize:60,
  layers:[{id:'ground',name:'Ландшафт',visible:true,locked:false}],elements:[]});
 const map=blankMap();
 Object.assign(map,{width:4800,height:3200});
 Object.assign(scene,{map:'',mapData:map,walls:[],fog:false});
 const token=scene.tokens[0];
 Object.assign(token,{x:1650,y:1290});
 const tile:MapElement={id:'water',layerId:map.layers[0].id,x:1440,y:1120,w:380,h:320,kind:'terrain',shape:'rect',
  material:'water',label:'',color:'#375d61',rotation:0,solid:false,open:false,water:{depth:2,mode:'swim',pass:'normal'}};
 map.elements.push(...Array.from({length:1100},(_,i)=>({...tile,id:'tile-'+i,x:(i%48)*100,y:Math.floor(i/48)*140,
  w:90,h:110,material:'stone' as const,water:undefined})),tile);
 scene.floors=[{id:'loft',name:'Верхний этаж',elevation:4,offsetX:0,offsetY:0,mapData:blankMap(),
  map:'',grid:'square',gridSize:60,distance:1.5,unit:'м',fog:false,drawings:[]}];
 await page.addInitScript(()=>{
  window.tableDraws=0;
  const prototype=WebGL2RenderingContext.prototype,draw=prototype.drawElements;
  prototype.drawElements=function(...args:Parameters<typeof draw>){
   if(this.canvas instanceof HTMLCanvasElement&&this.canvas.closest('.map3d'))window.tableDraws++;
   return draw.apply(this,args);
  };
 });
 const cdp=await page.context().newCDPSession(page);
 const startSampling=async()=>{
  const before=await cdp.send('Performance.getMetrics');
  await page.evaluate(()=>{
   let frame=0,previous=performance.now();
   const intervals:number[]=[];
   const tick=(at:number)=>{intervals.push(at-previous);previous=at;frame=requestAnimationFrame(tick);};
   frame=requestAnimationFrame(tick);
   window.measureTableFrames=()=>{cancelAnimationFrame(frame);return intervals;};
  });
  return before;
 };
 const finishSampling=async(before:Awaited<ReturnType<typeof startSampling>>)=>{
  const frames=(await page.evaluate(()=>window.measureTableFrames!())).sort((a,b)=>a-b);
  const after=await cdp.send('Performance.getMetrics');
  const metric=(name:string)=>Math.round(1000*((after.metrics.find(m=>m.name===name)?.value??0)-(before.metrics.find(m=>m.name===name)?.value??0)));
  return {frames:frames.length,p95FrameMs:Math.round(frames[Math.max(0,Math.ceil(frames.length*.95)-1)]??0),
   scriptMs:metric('ScriptDuration'),mainThreadMs:metric('TaskDuration')};
 };
 try{
  const imported=await page.request.post('/api/worlds/'+id+'/command',{data:{version,command:{type:'import',state}}});
  expect(imported.ok(),await imported.text()).toBe(true);
  await page.goto('/table?world='+id);
  await expect(page.locator('.app-shell')).toHaveAttribute('data-ready','true');
  const pawn=page.locator('.map-svg [data-token="aelin"]');
  await expect(pawn).toHaveAttribute('data-swimming','true');
  const ripples=page.locator('.board-water-layer').first();
  await expect(ripples).toHaveCSS('animation-name','water-current');
  await page.emulateMedia({reducedMotion:'reduce'});
  await expect(ripples).toHaveCSS('animation-name','none');
  await page.emulateMedia({reducedMotion:'no-preference'});
  await cdp.send('Emulation.setCPUThrottlingRate',{rate:4});
  await cdp.send('Performance.enable');
  const from=await pawn.evaluate(el=>{
   const matrix=(el as SVGGraphicsElement).getScreenCTM()!;
   return {x:matrix.e,y:matrix.f};
  });
  const drag=await startSampling(),position=await pawn.getAttribute('transform');
  await page.mouse.move(from.x,from.y);await page.mouse.down();
  for(let i=1;i<=36;i++){
   await page.mouse.move(from.x+i*4,from.y+Math.sin(i/7)*14);
   await page.waitForTimeout(12);
  }
  await page.mouse.up();
  await expect(pawn).not.toHaveAttribute('transform',position!);
  const dragStats=await finishSampling(drag);
  const floor=await startSampling(),switchTimes:number[]=[];
  for(const floorId of ['loft','ground','loft']){
   const start=Date.now();
   await page.getByRole('combobox',{name:'Этаж карты'}).selectOption(floorId);
   await expect(pawn).toHaveCount(floorId==='ground'?1:0);
   switchTimes.push(Date.now()-start);
  }
  const floorStats=await finishSampling(floor);

  await page.getByRole('button',{name:'Режим Изометрия',exact:true}).click();
  await expect(page.locator('.map3d')).toHaveAttribute('data-status','ready');
  await page.getByRole('combobox',{name:'Этаж карты'}).selectOption('ground');
  await expect(page.locator('.map3d')).toHaveAttribute('data-status','ready');
  await expect.poll(()=>page.evaluate(()=>window.tableDraws)).toBeGreaterThan(0);
  await page.getByRole('combobox',{name:'Этаж карты'}).selectOption('loft');
  await page.getByRole('button',{name:'Режим 3D',exact:true}).click();
  await expect(page.locator('.map3d')).toHaveAttribute('data-status','ready');
  await page.waitForTimeout(500);
  const idle=await page.evaluate(()=>window.tableDraws);
  await page.waitForTimeout(500);
  expect(await page.evaluate(()=>window.tableDraws)-idle).toBe(0);
  const dice=await startSampling();
  const started=Date.now();
  await page.getByRole('button',{name:'Бросить',exact:true}).click();
  const stage=page.getByRole('dialog',{name:'Бросок костей'});
  await expect(stage.locator('canvas')).toHaveAttribute('data-phase','settled',{timeout:20_000});
  const diceStats={...await finishSampling(dice),settledMs:Date.now()-started};
  const report={browser:'Microsoft Edge, CPU ×4',size:[4800,3200],elements:map.elements.length,
   drag2D:dragStats,floors2D:{...floorStats,switchTimes},dice3D:diceStats,idleMapDrawsIn500ms:0};
  await info.attach('table-performance',{body:JSON.stringify(report,null,2),contentType:'application/json'});
  console.log(JSON.stringify(report));
 }finally{
  await cdp.detach();
  await page.request.delete('/api/worlds/'+id);
 }
});
