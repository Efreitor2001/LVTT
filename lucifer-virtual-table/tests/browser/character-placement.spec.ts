import {expect,test} from '@playwright/test';

test('isometric lighting falls back to standard WebGL attributes and sleeps after sunset',async({page},info)=>{
 await page.addInitScript(()=>{
  const original=HTMLCanvasElement.prototype.getContext;
  Object.defineProperty(HTMLCanvasElement.prototype,'getContext',{
   configurable:true,
   value:function(this:HTMLCanvasElement,type:string,options?:WebGLContextAttributes){
    if(type==='webgl2'&&options?.powerPreference==='high-performance'){
     this.dataset.preferredRejected='true';
     return null;
    }
    return Reflect.apply(original,this,[type,options]);
   }
  });
  const clear=WebGL2RenderingContext.prototype.clear;
  WebGL2RenderingContext.prototype.clear=function(mask){
   if(this.canvas instanceof HTMLCanvasElement){
    this.canvas.dataset.clears=String(Number(this.canvas.dataset.clears??0)+1);
   }
   return clear.call(this,mask);
  };
 });
 await page.goto('/table?demo=1');
 await page.locator('.app-shell[data-ready=true]').waitFor();
 await page.getByRole('button',{name:'Режим Изометрия',exact:true}).click();
 const canvas=page.locator('.map3d canvas');
 await expect(canvas).toHaveAttribute('data-preferred-rejected','true',{timeout:15000});
 await expect(canvas).toHaveAttribute('data-map-texture','ready',{timeout:15000});
 await expect(page.locator('.map3d')).toHaveAttribute('data-models-ready','true',{timeout:15000});
 const before=Number(await canvas.getAttribute('data-clears'));
 await page.getByRole('button',{name:'Ночь',exact:true}).click();
 await expect.poll(async()=>Number(await canvas.getAttribute('data-clears'))).toBeGreaterThan(before+1);
 await expect.poll(async()=>{
  const current=await canvas.getAttribute('data-clears');
  await page.waitForTimeout(1100);
  return current===await canvas.getAttribute('data-clears');
 },{timeout:10000}).toBe(true);
 await page.locator('.board').screenshot({path:info.outputPath('moonlight.png')});
});

test('3D and isometric boards sleep when idle, redraw on input and keep the camera on token edits',async({page},info)=>{
 test.setTimeout(90000);
 await page.addInitScript(()=>{
  const original=WebGL2RenderingContext.prototype.clear;
  WebGL2RenderingContext.prototype.clear=function(mask:number){
   const canvas=this.canvas;
   if(canvas instanceof HTMLCanvasElement&&canvas.closest('.map3d')){
    canvas.dataset.clears=String(Number(canvas.dataset.clears??0)+1);
   }
   return original.call(this,mask);
  };
 });
 await page.goto('/table?demo=1');
 await page.locator('.app-shell[data-ready=true]').waitFor();
 const board=page.locator('.map3d'),canvas=board.locator('canvas');
 const count=async()=>Number(await canvas.getAttribute('data-clears'));
 async function settled(){
  await expect.poll(async()=>{
   const before=await count();
   await page.waitForTimeout(650);
   return before>0&&await count()===before;
  },{timeout:12000}).toBe(true);
 }
 for(const [mode,id] of [['Изометрия','iso'],['3D','3d']]){
  await page.getByRole('button',{name:'Режим '+mode,exact:true}).click();
  await expect(board).toHaveAttribute('data-models-ready','true',{timeout:20000});
  await expect(canvas).toHaveAttribute('data-map-texture','ready',{timeout:20000});
  await settled();
  if(id==='iso'){
   const last=await count();
   const supported=await canvas.evaluate(el=>{
    const gl=(el as HTMLCanvasElement).getContext('webgl2');
    const extension=gl?.getExtension('WEBGL_lose_context');
    if(!extension)return false;
    el.addEventListener('webglcontextlost',()=>setTimeout(()=>extension.restoreContext(),120),{once:true});
    extension.loseContext();
    return true;
   });
   if(supported){
    await expect.poll(count,{timeout:15000}).toBeGreaterThan(last);
    await settled();
   }
  }
  const before=await count();
  await page.getByRole('button',{name:'Повернуть карту по часовой стрелке',exact:true}).click();
  await expect.poll(count).toBeGreaterThan(before);
  await settled();
  await canvas.screenshot({path:info.outputPath('models-'+id+'.png')});
  const box=(await canvas.boundingBox())!;
  // Feet of Aelin on the demo map after the quarter turn, in canvas units.
  const x=box.x+box.width/2-box.height*(id==='iso'?.159:.15),y=box.y+box.height*.598;
  const start=await page.locator('[data-token="aelin"]').getAttribute('transform');
  await page.mouse.move(x,y);
  await page.mouse.down();
  await page.mouse.move(x+72,y+5);
  const step=await count();
  // One snapped position must sustain the stride without further pointer events.
  await expect.poll(count,{timeout:6000}).toBeGreaterThan(step+5);
  await settled();
  await page.mouse.move(x,y);
  await page.mouse.up();
  await settled();
  await expect(page.locator('[data-token="aelin"]')).toHaveAttribute('transform',start!);
  const rotated=await count();
  await canvas.hover();
  await page.mouse.wheel(0,id==='iso'?-1680:-1850);
  await expect.poll(count).toBeGreaterThan(rotated);
  await settled();
  const afterRotation=await count();
  await page.waitForTimeout(2100);
  expect(await count()).toBe(afterRotation);
  await canvas.screenshot({path:info.outputPath('models-'+id+'-close.png')});
  await page.keyboard.down('w');
  await expect.poll(count).toBeGreaterThan(afterRotation);
  await page.keyboard.up('w');
  await settled();
  await canvas.evaluate(el=>el.setAttribute('data-camera-test','original'));
  await page.getByRole('tab',{name:'Герои',exact:true}).click();
  await page.locator('.character-card').filter({hasText:'Эйлин'}).click();
  const sheet=page.getByRole('dialog',{name:'Эйлин'});
  await sheet.getByRole('button',{name:'Изменить лист'}).click();
  await sheet.getByRole('combobox',{name:'3D-модель',exact:true}).selectOption(id==='iso'?'knight':'archer');
  await sheet.getByRole('button',{name:'Сохранить',exact:true}).click();
  await expect(sheet).toHaveCount(0);
  await expect(canvas).toHaveAttribute('data-camera-test','original');
  await expect(board).toHaveAttribute('data-models-ready','true');
  await settled();
  await expect(canvas).toHaveAttribute('data-camera-test','original');
 }
});
