import {test,expect,type Page} from '@playwright/test';

declare global {
 interface Window {nextDiceForTest?:(faces:number[])=>void;diceAudioNotes?:DiceAudioNote[];}
}

type DiceAudioNote={type:OscillatorType;frequency:number;at:number;running:boolean};

async function captureDiceAudio(page:Page){
 await page.addInitScript(()=>{
  const notes:DiceAudioNote[]=[];
  window.diceAudioNotes=notes;
  const create=AudioContext.prototype.createOscillator;
  AudioContext.prototype.createOscillator=function(){
   const oscillator=create.call(this),start=oscillator.start.bind(oscillator);
   const setFrequency=oscillator.frequency.setValueAtTime.bind(oscillator.frequency);
   let frequency=oscillator.frequency.value;
   oscillator.frequency.setValueAtTime=(value,time)=>{frequency=value;return setFrequency(value,time);};
   oscillator.start=at=>{
    notes.push({frequency,type:oscillator.type,at:at??0,running:this.state==='running'});
    return start(at);
   };
   return oscillator;
  };
 });
 return ()=>page.evaluate(()=>window.diceAudioNotes??[]);
}

async function openDemo(page:Page){
 await page.addInitScript(()=>{
  const random=crypto.getRandomValues.bind(crypto);
  let faces:number[]=[];
  window.nextDiceForTest=next=>{faces=next;};
  Object.defineProperty(crypto,'getRandomValues',{value:(buffer:ArrayBufferView)=>{
   if(buffer instanceof Uint32Array&&buffer.length===1&&faces.length){buffer[0]=faces.shift()!-1;return buffer;}
   return random(buffer);
  }});
 });
 await page.goto('/table?demo=1');await expect(page.locator('.app-shell')).toHaveAttribute('data-ready','true');
}

async function nextDice(page:Page,faces:number[]){await page.evaluate(faces=>window.nextDiceForTest!(faces),faces);}

async function throwPair(page:Page,formula:string,faces:number[]){
 const field=page.getByLabel('Формула броска');
 if(!await field.isVisible())await page.getByRole('navigation',{name:'Действия за столом'}).getByRole('button',{name:'Бросок',exact:true}).click();
 await field.fill(formula);
 await nextDice(page,faces);await page.getByRole('button',{name:'Бросить',exact:true}).click();
 return page.getByRole('dialog',{name:'Бросок костей'});
}

test('real paired dice settle together and only the retained natural result is highlighted',async({page})=>{
 await openDemo(page);
 for(const example of [
  {formula:'2d20kh1-7',mode:'Преимущество',face:'20',total:'13',natural:'high',glow:'gold',removed:'1'},
  {formula:'2d20kl1+19',mode:'Помеха',face:'1',total:'20',natural:'low',glow:'red',removed:'20'},
 ]){
  const stage=await throwPair(page,example.formula,[20,1]),canvas=stage.locator('canvas');
  await expect(stage.getByText(example.mode,{exact:true})).toBeVisible();
  await expect(canvas).toHaveAttribute('data-phase','landed',{timeout:15_000});
  await expect(canvas).toHaveAttribute('data-visible-dice','2');
  await expect(canvas).not.toHaveAttribute('data-dice-glow');
  await expect(canvas).toHaveAttribute('data-phase','settled');
  await expect(canvas).toHaveAttribute('data-visible-dice','1');
  await expect(canvas).toHaveAttribute('data-dice-glow',example.glow);
  await expect(stage.locator('.dice-outcome.visible > strong')).toHaveText(example.total);
  await expect(stage.locator('.natural-roll-badge')).toHaveText('Натуральная '+example.face);
  await expect(stage.locator('.dice-outcome')).toHaveCSS('opacity','1');
  await page.screenshot({path:'outputs/dice-critical-'+example.natural+'.png'});
  await stage.getByRole('button',{name:'Продолжить игру'}).click();
  const last=page.locator('.roll-card').last();
  await expect(last.locator('.rolled-faces [data-natural]')).toHaveText(example.face);
  await expect(last.locator('.rolled-faces .dropped')).toHaveText(example.removed);
  await expect(last.locator('.rolled-faces .dropped[data-natural]')).toHaveCount(0);
 }
});

test('a standard single d20 lights up gold on a natural 20',async({page})=>{
 await openDemo(page);
 await page.getByRole('button',{name:'Выбрать d20',exact:true}).click();
 await nextDice(page,[20]);await page.getByRole('button',{name:'Бросить',exact:true}).click();
 const stage=page.getByRole('dialog',{name:'Бросок костей'});
 await expect(stage.locator('canvas')).toHaveAttribute('data-dice-glow','gold',{timeout:15_000});
 await expect(stage.locator('canvas')).toHaveAttribute('data-visible-dice','1');
 await expect(stage.locator('.dice-outcome.visible .natural-roll-badge')).toHaveText('Натуральная 20');
});

test('mobile fallback removes the unused die and reduced motion shows the selected critical result',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await page.addInitScript(()=>{
  const getContext=HTMLCanvasElement.prototype.getContext;
  Object.defineProperty(HTMLCanvasElement.prototype,'getContext',{value:function(this:HTMLCanvasElement,id:string,options?:unknown){
   if(id.startsWith('webgl'))return null;
   return Reflect.apply(getContext,this,[id,options]);
  }});
 });
 await openDemo(page);
 const stage=await throwPair(page,'2d20kl1',[20,7]);
 await expect(stage).toHaveAttribute('data-phase','landed');
 await expect(stage.locator('.dice-fallback-face')).toHaveCount(2);
 await expect(stage).toHaveAttribute('data-phase','settled');
 await expect(stage.locator('.dice-fallback-face')).toHaveText('7');
 await expect(stage.locator('.natural-roll-badge')).toHaveCount(0);
 await stage.getByRole('button',{name:'Продолжить игру'}).click();
 await expect(page.locator('.roll-card .natural-roll-badge')).toHaveCount(0);

 await page.evaluate(()=>localStorage.setItem('lvt-preferences',JSON.stringify({reduced:true})));
 await page.reload();await expect(page.locator('.app-shell')).toHaveAttribute('data-ready','true');
 await throwPair(page,'2d20kh1',[20,20]);
 await expect(stage).toHaveAttribute('data-phase','settled');
 await expect(stage).toHaveAttribute('data-reduced','true');
 await expect(stage).toHaveCSS('animation-name','none');
 await expect(stage.locator('canvas')).toHaveCount(0);
 await expect(stage.locator('.dice-fallback-face')).toHaveCount(1);
 await expect(stage.locator('.natural-roll-badge')).toHaveText('Натуральная 20');
 await expect(stage.locator('.dice-outcome')).toHaveCSS('opacity','1');
 await page.screenshot({path:'outputs/dice-critical-mobile.png'});
});

test('dice sound starts enabled, remembers mute, and plays each retained critical cue once',async({page})=>{
 const notes=await captureDiceAudio(page);
 const brass=async()=>(await notes()).filter(note=>note.type==='custom');
 const fanfare=[392,523.25,659.25,783.99,523.25,659.25],trombone=[233.08,220,207.65,196];
 await openDemo(page);
 const stage=await throwPair(page,'2d20kh1',[20,1]);
 const sound=stage.getByRole('button',{name:'Звук костей'});
 await expect(sound).toHaveAttribute('aria-pressed','true');
 await expect(stage.locator('canvas')).toHaveAttribute('data-phase','landed',{timeout:15_000});
 expect((await notes()).some(note=>note.type==='triangle'&&note.running)).toBe(true);
 expect(await brass()).toHaveLength(0);
 await expect.poll(async()=>(await brass()).map(note=>note.frequency)).toEqual(fanfare);
 expect((await brass()).every(note=>note.running)).toBe(true);
 await sound.click();
 await stage.getByRole('button',{name:'Продолжить игру'}).click();

 const beforeMute=await notes();
 await throwPair(page,'1d20',[1]);
 await expect(sound).toHaveAttribute('aria-pressed','false');
 await expect(stage.locator('.dice-outcome.visible')).toBeVisible({timeout:15_000});
 expect(await notes()).toEqual(beforeMute);
 await stage.getByRole('button',{name:'Продолжить игру'}).click();

 await page.evaluate(()=>localStorage.setItem('lvt-preferences',JSON.stringify({reduced:true})));
 await page.reload();await expect(page.locator('.app-shell')).toHaveAttribute('data-ready','true');
 await throwPair(page,'1d20',[1]);
 await expect(sound).toHaveAttribute('aria-pressed','false');
 await expect(stage).toHaveAttribute('data-phase','settled');
 expect(await notes()).toHaveLength(0);
 await sound.click();
 await stage.getByRole('button',{name:'Продолжить игру'}).click();

 await throwPair(page,'4d20',[20,20,1,1]);
 await expect(sound).toHaveAttribute('aria-pressed','true');
 await expect.poll(async()=>(await brass()).map(note=>note.frequency)).toEqual([...fanfare,...trombone]);
 const sounds=await brass();
 expect(sounds[6].at).toBeGreaterThan(sounds[0].at+1);
 expect(sounds.every(note=>note.running)).toBe(true);
});

test('a killing blow waits for paired dice and plays once at the defeated token',async({page},info)=>{
 await openDemo(page);
 await page.getByRole('tab',{name:'Герои',exact:true}).click();
 await page.locator('.character-card').filter({hasText:'Торин'}).click();
 const sheet=page.getByRole('dialog',{name:'Торин'});
 await sheet.getByRole('button',{name:'Изменить лист'}).click();
 await sheet.getByLabel('Здоровье',{exact:true}).fill('1');
 await sheet.getByText('Здоровье и спасброски',{exact:true}).click();
 await sheet.getByLabel('Правило для 0 хитов').selectOption('monster');
 await sheet.getByPlaceholder('Отравлен, испуган…').fill('Ошеломлён');
 await sheet.getByRole('button',{name:'Сохранить',exact:true}).click();
 await page.getByRole('tab',{name:'Бой',exact:true}).click();
 await page.getByRole('button',{name:'Начать бой',exact:true}).click();
 await page.locator('[data-token="aelin"]').click();
 await page.getByLabel('Цель боевого действия').selectOption('thor');
 await nextDice(page,[1,20,2,3]);
 await page.getByRole('button',{name:'Атаковать',exact:true}).click();
 const stage=page.getByRole('dialog',{name:'Бросок костей'});
 await stage.getByRole('button',{name:'Пропустить анимацию'}).click();
 const shot=page.locator('[data-finisher="ranger"] canvas');
 await expect(shot).toHaveCount(0);
 await stage.getByRole('button',{name:'Продолжить игру'}).click();
 await expect(shot).toBeVisible({timeout:2000});
 await expect.poll(()=>shot.evaluate(el=>(el as HTMLCanvasElement).getContext('2d')!
  .getImageData(0,0,512,512).data.some(v=>v>0))).toBe(true);
 await page.waitForTimeout(420);
 await page.locator('.board').screenshot({path:info.outputPath('ranger.png')});
 await expect(shot).toHaveCount(0);
 await expect(page.locator('.battle-log details')).toHaveCount(1);
});

test('3D combat draws a finisher and stops rendering once the victim settles',async({page},info)=>{
 test.setTimeout(90000);
 await page.addInitScript(()=>{
  const draw=WebGL2RenderingContext.prototype.drawArrays;
  const clear=WebGL2RenderingContext.prototype.clear;
  WebGL2RenderingContext.prototype.clear=function(mask){
   const el=this.canvas;
   if(el instanceof HTMLCanvasElement&&el.closest('.map3d'))el.dataset.frames=String(Number(el.dataset.frames??0)+1);
   return clear.call(this,mask);
  };
  WebGL2RenderingContext.prototype.drawArrays=function(mode,first,count){
   const el=this.canvas;
   if(el instanceof HTMLCanvasElement&&el.closest('.map3d')&&mode===this.TRIANGLES&&count>180&&count%18===0){
    const sizes=new Set((el.dataset.sizes??'').split(',').filter(Boolean));
    sizes.add(String(count));
    el.dataset.sizes=[...sizes].join(',');
   }
   return draw.call(this,mode,first,count);
  };
 });
 await openDemo(page);
 await page.getByRole('tab',{name:'Герои',exact:true}).click();
 await page.locator('.character-card').filter({hasText:'Страж храма'}).click();
 const sheet=page.getByRole('dialog',{name:'Страж храма'});
 await sheet.getByRole('button',{name:'Изменить лист'}).click();
 await sheet.getByLabel('Здоровье',{exact:true}).fill('1');
 await sheet.getByRole('button',{name:'Сохранить',exact:true}).click();
 await page.getByRole('tab',{name:'Бой',exact:true}).click();
 await page.getByRole('button',{name:'Начать бой',exact:true}).click();
 await page.locator('[data-token="aelin"]').click();
 await page.getByLabel('Цель боевого действия').selectOption('sentinel');
 await page.getByRole('button',{name:'Режим 3D',exact:true}).click();
 const canvas=page.locator('.map3d canvas');
 await expect(page.locator('.map3d')).toHaveAttribute('data-models-ready','true',{timeout:20000});
 await expect(canvas).toHaveAttribute('data-map-texture','ready',{timeout:20000});
 await canvas.hover();
 await page.mouse.wheel(0,-1150);
 const frames=()=>canvas.getAttribute('data-frames');
 async function rest(){
  await expect.poll(async()=>{
   const start=await frames();await page.waitForTimeout(650);
   return !!start&&start===await frames();
  },{timeout:15000}).toBe(true);
 }
 await rest();
 const sizes=async()=>(await canvas.getAttribute('data-sizes'))?.split(',').length??0;
 const before=await sizes();
 await nextDice(page,[18,4]);
 await page.getByRole('button',{name:'Атаковать',exact:true}).click();
 await expect.poll(sizes,{timeout:6000}).toBeGreaterThan(before+1);
 await page.screenshot({path:info.outputPath('finisher-3d.png')});
 await expect(page.locator('.battle-log')).toContainText('Мёртв');
 await expect(page.locator('.battle-log')).toContainText('Добивание «Звёздный залп»');
 await rest();
});

test('an attack with advantage animates the actual combat roll and logs the critical hit',async({page})=>{
 const notes=await captureDiceAudio(page);
 await openDemo(page);
 await page.getByRole('tab',{name:'Герои',exact:true}).click();
 await page.locator('.character-card').filter({hasText:'Торин'}).click();
 const sheet=page.getByRole('dialog',{name:'Торин'});
 await sheet.getByRole('button',{name:'Изменить лист'}).click();
 await sheet.getByPlaceholder('Отравлен, испуган…').fill('Ошеломлён');
 await sheet.getByRole('button',{name:'Сохранить',exact:true}).click();
 await page.getByRole('tab',{name:'Бой',exact:true}).click();
 await page.getByRole('button',{name:'Начать бой',exact:true}).click();
 await page.locator('[data-token="aelin"]').click();
 await page.getByLabel('Цель боевого действия').selectOption('thor');
 await nextDice(page,[1,20,2,3]);
 await page.getByRole('button',{name:'Атаковать',exact:true}).click();
 const stage=page.getByRole('dialog',{name:'Бросок костей'});
 await expect(stage.getByText('Преимущество',{exact:true})).toBeVisible();
 await expect(stage.locator('.dice-outcome.visible .natural-roll-badge')).toHaveText('Натуральная 20',{timeout:15_000});
 await expect.poll(async()=>(await notes()).filter(note=>note.type==='custom')).toHaveLength(6);
 await stage.getByRole('button',{name:'Продолжить игру'}).click();
 await page.getByRole('button',{name:'Журнал боя',exact:true}).click();
 const entry=page.locator('.battle-log details').first();
 await expect(entry.locator('summary .natural-roll-badge')).toHaveText('Натуральная 20');
 await entry.locator('summary').click();
 await expect(entry).toContainText('Критическое попадание');
 await expect(entry.locator('.rolled-faces .dropped')).toHaveText('1');
 await entry.getByRole('button',{name:/Показать бросок 2d20kh1/}).click();
 await stage.getByRole('button',{name:'Пропустить анимацию'}).click();
 await expect(stage.locator('.dice-outcome.visible .natural-roll-badge')).toHaveText('Натуральная 20');
 await expect(page.locator('.battle-log details')).toHaveCount(1);
});
