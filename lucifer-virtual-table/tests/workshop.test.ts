import test from 'node:test';
import assert from 'node:assert/strict';
import {applyCommand,playerView} from '../lib/game/commands';
import {createSeed} from '../lib/game/seed';
import {visionRadius} from '../lib/game/vision';
import {encounterEstimate} from '../lib/game/workshop';
import {advance} from '../lib/game/progression';
import {studySpells} from '../lib/game/spell-study';
import type {Member} from '../lib/game/types';

const gm:Member={role:'gm',userId:'gm',name:'Мастер'},user:Member={role:'player',userId:'p',name:'Плут'};

test('private adventure cards and enemy details are absent from the projection, darkness is optional',()=>{
 const base=createSeed();
 const [hero,,,foe]=base.scenes[0].tokens;
 foe.damage='2d8';foe.reward=150;
 hero.darkvision=0;
 const card={id:crypto.randomUUID(),type:'trap',name:'Иголка',body:'Секрет',formula:'1d4'};
 const save={type:'workshop',kind:'save',card};
 assert.throws(()=>applyCommand(base,save,user));
 let s=applyCommand(base,save,gm);
 s=applyCommand(s,{type:'workshop',kind:'visibility',darkness:true,stats:{hp:true,armor:true,abilities:true}},gm);
 const p=playerView(s,user.userId);
 const enemy=p.scenes[0].tokens.find(t=>t.id===foe.id)!;
 assert.equal(enemy.maxHp,1);assert.equal(enemy.armor,0);assert.equal(enemy.damage,undefined);
 assert.equal(p.workshop,undefined);
 const night=applyCommand(s,{type:'time.set',value:'night'},gm);
 assert.ok(visionRadius(night.scenes[0],hero)<visionRadius(base.scenes[0],hero));
 const trigger={type:'workshop',kind:'trigger',id:card.id,damage:true,target:hero.id};
 const hit=applyCommand(s,trigger,gm);
 assert.ok(hit.scenes[0].tokens[0].hp<hero.hp);assert.throws(()=>applyCommand(hit,trigger,gm));
});

test('secret search and disarming use independent checks, each with the chosen hero’s own bonus',()=>{
 const base=createSeed();
 const [hero]=base.scenes[0].tokens;
 hero.attributes.Анализ=4;hero.attributes.Ловкость=2;
 const card={id:crypto.randomUUID(),type:'trap',name:'Руны',body:'Знак',searchSkill:'Анализ',skill:'Ловкость',dc:20};
 const prepared=applyCommand(base,{type:'workshop',kind:'save',card},gm);
 const request={type:'workshop',target:hero.id,id:card.id,kind:'find',modifier:15};
 const found=applyCommand(prepared,request,gm);
 assert.equal(found.workshop?.cards[0].found,true);
 assert.match(found.workshop!.log[0],/Анализ \(\+19\)/);
 const result=applyCommand(found,{...request,kind:'use',modifier:-3},gm);
 assert.match(result.workshop!.log[0],/Ловкость \(-1\)/);
 assert.ok(!result.workshop?.cards[0].done);
 assert.equal(playerView(result,user.userId).workshop,undefined);
 assert.throws(()=>applyCommand(prepared,request,user));
});

test('four first-level characters versus two 50 XP foes keep original reward',()=>{
 const heroes=createSeed().scenes[0].tokens.map(t=>({...t,level:1}));
 const estimate=encounterEstimate(heroes,heroes.slice(0,2).map(t=>({...t,reward:50})));
 assert.equal(estimate?.reward,100);assert.equal(estimate?.adjusted,150);assert.equal(estimate?.difficulty,'Лёгкая');
});

test('wizard preparation cannot invent book entries or change cantrips after rest',()=>{
 const t=createSeed().scenes[0].tokens[2];t.classId='wizard';t.level=1;
 t.spellbook=['detect-magic'];t.abilities=['light'];t.canPrepare=true;
 const catalog={slots:{'wizard-1':{highest:1,cantrips:3}},subclasses:[],spells:['light','detect-magic','shield'].map(id=>({id,classes:['wizard'],level:id==='light'?0:1}))};
 const apply=(spells:string[],book=t.spellbook)=>studySpells(t,{type:'hero.prepare',spells,book,catalog},false);
 assert.throws(()=>apply(['light','shield'],['shield']));
 assert.throws(()=>apply(['detect-magic']));
 apply(['light','detect-magic']);
 assert.deepEqual(t.abilities,['light','detect-magic']);
 assert.throws(()=>apply(['light']));
});

test('class prerequisites, campaign rules and ability improvements apply to the chosen level',()=>{
 let s=createSeed();
 const t=s.scenes[0].tokens[0];
 t.classId='fighter';t.level=3;t.scores={str:16,con:15,dex:14,int:12,wis:14,cha:13};
 const advanceHero={type:'hero.advance',milestone:true,id:t.id,chosen:'cleric'};
 assert.throws(()=>applyCommand(s,advanceHero,gm));
 s=applyCommand(s,{type:'hero.rules',rules:{feats:true,multiclass:true}},gm);
 assert.throws(()=>applyCommand(s,{...advanceHero,chosen:'wizard'},gm));
 const cleric=applyCommand(s,advanceHero,gm).scenes[0].tokens[0];
 assert.deepEqual(cleric.levels,{fighter:3,cleric:1});
 assert.equal(cleric.maxSpellSlots?.[1],2);
 const feat=applyCommand(s,{...advanceHero,chosen:'fighter',feat:'Атлет'},gm).scenes[0].tokens[0];
 assert.deepEqual(feat.feats,['Атлет']);
 const increase=applyCommand(s,{...advanceHero,chosen:'fighter',increases:['str','str']},gm).scenes[0].tokens[0];
 assert.equal(increase.scores?.str,18);
 assert.equal(increase.attributes['Сила'],t.attributes['Сила']+1);
});

test('ability improvements keep the starting attack in sync without rewriting custom damage',()=>{
 const t=createSeed().scenes[0].tokens[0];
 t.classId='ranger';t.level=3;t.scores={dex:14};t.attackBonus=4;t.damage='1d8+2';
 const changed=advance(t,'ranger','',['dex','dex']).next;
 assert.equal(changed.attackBonus,5);
 assert.equal(changed.damage,'1d8+3');
 assert.equal(changed.initiative,t.initiative+1);
 assert.equal(advance({...t,damage:'2d6+5'},'ranger','',['dex','dex']).next.damage,'2d6+5');
});

test('racial skills advance with proficiency and respect expertise without stacking training twice',()=>{
 const t=createSeed().scenes[0].tokens[0];
 t.classId='ranger';t.level=4;t.species='elf';
 t.origin={method:'manual',trained:[],expertise:[],languages:'',background:'',gear:[],proficiencies:''};
 assert.equal(advance(t).next.attributes.Внимательность,t.attributes.Мудрость+3);
 t.origin.trained=['Внимательность'];t.origin.expertise=['Внимательность'];
 assert.equal(advance(t).next.attributes.Внимательность,t.attributes.Мудрость+6);
});

test('readied action is private, cover is GM-only, and surprise ends with the first turn',()=>{
 const base=createSeed();
 const [t]=base.scenes[0].tokens;
 t.initiative=99;t.ownerId=user.userId;
 const start=applyCommand(base,{type:'combat.start',surprised:['thor']},gm);
 const cover={type:'combat.tactic',kind:'cover',actorId:t.id,value:5};
 assert.throws(()=>applyCommand(start,cover,user));
 const shielded=applyCommand(start,cover,gm);
 assert.equal(shielded.combat.tactics?.cover?.aelin,5);
 const ready=applyCommand(shielded,{type:'combat.tactic',actorId:t.id,kind:'ready',text:'Схватить знамя'},user);
 assert.equal(JSON.stringify(playerView(ready,'other')).includes('Схватить знамя'),false);
 assert.ok(JSON.stringify(playerView(ready,user.userId)).includes('Схватить знамя'));
 let next=applyCommand(ready,{type:'combat.next'},gm);
 while(next.combat.round<2)next=applyCommand(next,{type:'combat.next'},gm);
 assert.equal(next.combat.tactics?.surprised?.length,0);
});

test('multiclass rest spends only the chosen hit die and maintains separate spell lists',()=>{
 let s=createSeed();
 const hero=s.scenes[0].tokens[0];
 Object.assign(hero,{classId:'wizard',level:3,levels:{wizard:2,cleric:1},hp:1,maxHp:40,spentHitDice:0,abilities:['shield'],spellbook:['shield']});
 const rest={type:'hero.rest',id:hero.id,kind:'short',spend:false};
 s=applyCommand(s,rest,gm);
 const clericDie={...rest,kind:'die',classId:'cleric'};
 s=applyCommand(s,clericDie,gm);
 assert.equal(s.scenes[0].tokens[0].spentDiceByClass?.cleric,1);
 assert.throws(()=>applyCommand(s,clericDie,gm));
 assert.match(s.scenes[0].tokens[0].lastRecovery!.roll!.formula,/1d8/);
 const catalog={slots:{'cleric-1':{highest:1,cantrips:3}},subclasses:[],spells:[{id:'bless',level:1,classes:['cleric']}]};
 s=applyCommand(s,{type:'hero.prepare',id:hero.id,classId:'cleric',catalog,spells:['bless']},gm);
 assert.deepEqual(s.scenes[0].tokens[0].abilities,['shield','bless']);
 assert.deepEqual(s.scenes[0].tokens[0].spellbook,['shield']);
});

test('exhaustion halves hit point maximum once and a supplied rest removes one level',()=>{
 let s=createSeed();const t=s.scenes[0].tokens[0];
 const exhaust={type:'workshop',kind:'travel',target:t.id,exhaustion:4,darkvision:18};
 s=applyCommand(applyCommand(s,exhaust,gm),exhaust,gm);
 assert.equal(s.scenes[0].tokens[0].maxHp,Math.floor(t.maxHp/2));
 s=applyCommand(s,{type:'hero.rest',id:t.id,kind:'long',foodAndWater:true},gm);
 assert.equal(s.scenes[0].tokens[0].maxHp,t.maxHp);assert.equal(s.scenes[0].tokens[0].exhaustion,3);
});

test('all twelve classes can advance through level twenty, with no additional level',()=>{
 for(const id of ['barbarian','bard','cleric','druid','fighter','monk','paladin','ranger','rogue','sorcerer','warlock','wizard']){
  let t=createSeed().scenes[0].tokens[0];t.classId=id;t.level=1;
  for(let level=2;level<=20;level++){
   const p=advance(t);
   assert.equal(p.next.level,level);assert.ok(p.next.maxHp>t.maxHp);t=p.next;
  }
  assert.throws(()=>advance(t));
 }
});
