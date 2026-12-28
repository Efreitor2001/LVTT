import {test,expect,request as api} from '@playwright/test';
import type {BattleAction} from '../../lib/game/combat-types';
import type {Token,WorldState} from '../../lib/game/types';

test('a 5e fight resolves the legendary and lair phases, Moonbeam and a readied attack from the table',async({page})=>{
 const map={unit:'м',distance:1.5,gridSize:60};
 const created=await page.request.post('/api/catalog',{data:{kind:'monster-token',scene:map,command:{monsterId:'adult-red-dragon'}}});
 expect(created.ok()).toBeTruthy();
 const {token:dragon}:{token:Token}=await created.json();
 const actionsResponse=await page.request.post('/api/catalog',{data:{kind:'actions',actor:dragon,scene:map}});
 expect(actionsResponse.ok()).toBeTruthy();
 const {actions}:{actions:BattleAction[]}=await actionsResponse.json();
 expect(actions.some(a=>a.sequence?.length===3&&a.automated)).toBe(true);
 expect(actions.some(a=>a.legendaryCost===1&&a.automated)).toBe(true);
 const hero:Token={id:'aelin',name:'Эйлин',x:600,y:480,color:'#75ae88',portrait:'ranger',hp:100,maxHp:100,armor:14,initiative:30,
  hidden:false,ownerId:null,attributes:{},conditions:[],notes:'',faction:'party',speed:9,attackRange:9,damage:'1d8',attackBonus:20};
 const mage:Token={...hero,id:'mira',name:'Мира',x:720,portrait:'mage',initiative:22,abilities:['moonbeam'],spellSlots:{'2':2},saveDC:14};
 Object.assign(dragon,{initiative:8,x:840,y:480,saves:{con:-50}});
 const lair={id:crypto.randomUUID(),type:'lair',name:'Каменный гул',body:'',formula:'3',allowRepeat:true,
  dc:15,skill:'Анализ',searchSkill:'Внимательность',hp:10,armor:12,initiative:0,bonus:3,reward:0,creature:'humanoid'} as const;
 const state:WorldState={system:{id:'d20',name:'D&D 5e • 2014',subtitle:'',formula:'1d20+4',attributes:[],dice:[],cancellations:[]},
  activeScene:'ruins',paused:false,ambience:'none',journal:[],macros:[],combat:{active:false,round:1,turn:0,order:[]},
  scenes:[{id:'ruins',name:'Затонувший храм',subtitle:'',grid:'square',fog:false,map:'/maps/sunken-temple.svg',
   tokens:[hero,mage,dragon],drawings:[],walls:[],lair:{actorId:dragon.id,cards:[lair.id]},...map}],
  workshop:{cards:[lair],minutes:0,watch:'',log:[]}};

 await page.goto('/table?demo=1');
 await page.locator('.app-shell[data-ready=true]').waitFor();
 await page.getByRole('button',{name:'Настройки стола',exact:true}).click();
 const settings=page.getByRole('dialog');
 await settings.locator('input[type=file][accept="application/json,.json"]').setInputFiles({name:'fight.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(state))});
 await expect(settings).toBeHidden();
 await page.getByRole('tab',{name:'Бой',exact:true}).click();
 await page.getByRole('button',{name:'Начать бой',exact:true}).click();
 await page.getByText('Дополнительно',{exact:true}).click();
 await page.getByText('Тактика и укрытия',{exact:true}).click();
 await page.getByRole('combobox',{name:'Манёвр',exact:true}).selectOption('ready');
 await page.getByLabel('Условие и действие').fill('Когда дракон раскроет пасть');
 await page.getByLabel('Подготовить атаку оружием').check();
 await page.getByRole('button',{name:'Выполнить манёвр'}).click();
 await expect(page.getByText('Когда дракон раскроет пасть',{exact:true})).toBeVisible();

 const next=page.getByRole('button',{name:'Следующий ход',exact:true});
 const close=page.getByRole('button',{name:'Закрыть окно и передать ход'});
 await next.click();
 await page.getByRole('button',{name:dragon.name+' · 3 из 3',exact:true}).click();
 await page.getByLabel('Боевое действие',{exact:true}).selectOption('legendary:0');
 await page.getByRole('button',{name:'Исполнить легендарное действие'}).click();
 await expect(page.getByRole('button',{name:'Исполнить легендарное действие'})).toBeHidden();
 await close.click();

 await page.locator('[data-token="mira"]').click();
 await page.getByLabel('Боевое действие',{exact:true}).selectOption('spell:moonbeam');
 await page.getByLabel('Цель боевого действия',{exact:true}).selectOption(dragon.id);
 await page.getByRole('button',{name:'Применить',exact:true}).click();
 await expect(page.getByRole('button',{name:'Переместить луч',exact:true})).toBeVisible();
 await next.click();
 await close.click();
 const lairTurn=page.getByRole('form',{name:'Действие логова'});
 await expect(lairTurn).toBeVisible();
 await lairTurn.getByLabel(hero.name,{exact:true}).check();
 await lairTurn.getByRole('button',{name:'Применить действие логова'}).click();
 await expect(lairTurn).toBeHidden();
 await expect(page.locator('.battle-log')).toContainText('Каменный гул');
 await expect(page.locator('.battle-log')).toContainText('Начало хода · Телосложение');

 await page.locator('[data-token="aelin"]').click();
 await page.getByLabel('Боевое действие',{exact:true}).selectOption('weapon');
 await page.getByLabel('Цель боевого действия',{exact:true}).selectOption(dragon.id);
 await page.getByRole('button',{name:'Исполнить подготовленную атаку'}).click();
 await expect(page.getByRole('button',{name:'Исполнить подготовленную атаку'})).toBeHidden();
});

test('the shared campaign resolves a readied spell on the server and rejects replay',async({request,baseURL})=>{
 const playing=await api.newContext({baseURL}),observer=await api.newContext({baseURL});
 const key=crypto.randomUUID();
 const register=async(client:typeof request,role:string)=>{
  const response=await client.post('/api/auth/register',{data:{name:role,email:`${role}-${key}@example.test`,password:'Mechanics-test-safe-2026'}});
  expect(response.status()).toBe(201);
 };
 let path:string|undefined;
 try{
  await register(request,'master');await register(playing,'caster');await register(observer,'observer');
  const created=await request.post('/api/worlds',{data:{title:'Подготовка заклинания'}});
  expect(created.status()).toBe(201);
  path='/api/worlds/'+(await created.json()).id;
  const invite=await request.post(path+'/invite',{data:{}});
  expect(invite.ok()).toBeTruthy();
  const {token}=await invite.json();
  for(const other of [playing,observer])expect((await other.post('/api/join',{data:{token}})).ok()).toBeTruthy();
  let state=await (await request.get(path)).json();
  const casterId=state.members.find((member:{name:string})=>member.name==='caster').userId;
  const send=async(command:Record<string,unknown>,client=request)=>{
   const response=await client.post(path+'/command',{data:{version:state.version,command}});
   const data=await response.json();
   expect(response.ok(),JSON.stringify(data)).toBeTruthy();
   state=data;
  };
  await send({type:'token.update',id:'mira',patch:{ownerId:casterId,initiative:30}});
  await send({type:'scene.update',patch:{walls:[]}});
  await send({type:'combat.start'});
  await send({type:'combat.prepare-spell',actorId:'mira',actionId:'spell:magic-missile',slotLevel:1,prepareText:'Когда Торин подойдёт',audience:'gm',
   resolvedAction:{id:'spell:fake',damage:[{dice:'999',type:'force'}]}},playing);
  expect(state.state.scenes[0].tokens.find((item:Token)=>item.id==='mira').readiedSpell.action.id).toBe('spell:magic-missile');
  const before:WorldState=(await (await observer.get(path)).json()).state;
  expect(before.scenes[0].tokens.find(item=>item.id==='mira')?.readiedSpell).toBeUndefined();
  await send({type:'combat.next'});
  const release={type:'combat.release-spell',actorId:'mira',targetIds:['thor'],resolvedAction:{damage:[{dice:'999',type:'force'}]}};
  await send(release,playing);
  const result:WorldState=state.state;
  const damage=result.combat.effects!.at(-1)!.results[0].amount;
  expect(damage).toBeGreaterThanOrEqual(6);
  expect(damage).toBeLessThanOrEqual(15);
  expect(result.scenes[0].tokens.find(item=>item.id==='mira')?.spellSlots?.['1']).toBe(3);
  expect((await playing.post(path+'/command',{data:{version:state.version,command:release}})).ok()).toBe(false);
  const after:WorldState=(await (await observer.get(path)).json()).state;
  expect(after.combat.effects?.some(effect=>effect.name==='Волшебная стрела')).toBe(false);
 }finally{
  if(path)await request.delete(path);
  await playing.dispose();await observer.dispose();
 }
});
