import assert from 'node:assert/strict';
import {test} from 'node:test';
import spells from '../data/srd2014/spells.json';
import {actionVisual,spellVisual} from '../lib/game/combat-visuals';
import {createSeed} from '../lib/game/seed';
import {playerView} from '../lib/game/commands';
import {tokenHealth} from '../components/table/token-health';
import {tokenBadges} from '../components/table/token-status';
import {paintCue,type FxBrush,type FxCue} from '../components/table/battle-fx-art';

test('the whole spell catalog has a visual profile selected by the spell semantics',()=>{
 assert.deepEqual(spells.filter(spell=>!spellVisual(spell.index)),[]);
 assert.equal(spellVisual('magic-missile')?.style,'missiles');
 assert.equal(spellVisual('shield')?.style,'ward');
 assert.equal(spellVisual('moonbeam')?.style,'moonbeam');
 assert.equal(spellVisual('cloud-of-daggers')?.style,'daggers');
 assert.equal(spellVisual('spirit-guardians')?.style,'guardians');
 assert.equal(actionVisual({id:'power:custom',name:'Замах дракона',description:'Выдыхает конус огня',kind:'save',cost:'action',
  range:0,radius:9,level:0,effect:'fire',damage:[{dice:'2d6',type:'fire'}],automated:true}).style,'fan');
});

test('token health distinguishes current health, zero, death, and hidden health',()=>{
 const token=createSeed().scenes[0].tokens[0];
 assert.equal(tokenHealth(token,true,true).status,'green');
 token.hp=16;assert.equal(tokenHealth(token,true,true).status,'yellow');
 token.hp=3;assert.equal(tokenHealth(token,true,true).status,'red');
 assert.equal(tokenHealth(token,false,true).label,'Хиты скрыты');
 token.hp=0;token.deathSaves={status:'stable',successes:0,failures:0};
 assert.equal(tokenHealth(token,true,true).status,'gray');
 token.deathSaves.status='dead';
 assert.equal(tokenHealth(token,true,true).status,'black');
 token.conditions=['Ослеплён'];
 token.timedEffects=[{id:'holy',name:'Благословение',kind:'bless',sourceId:'mira',concentration:true}];
 assert.deepEqual(tokenBadges(token).map(badge=>badge.kind),['harm','buff']);
});

test('a mirrored effect retains its mood but masks hidden target positions and missile routing',()=>{
 const state=createSeed(),target=state.scenes[0].tokens.find(t=>t.id==='sentinel')!;
 target.hidden=true;
 state.combat.effects=[{id:'test',kind:'force',name:'Волшебная стрела',actorId:'mira',targetIds:[target.id],
  from:{x:510,y:690},to:{x:target.x,y:target.y},radius:0,color:'#ab8eee',createdAt:100,results:[],
  visual:{style:'missiles',tone:'arcane',count:3,routes:[target.id,target.id,target.id],toZ:12}}];
 const effect=playerView(state,'player').combat.effects?.[0];
 assert.deepEqual(effect?.to,effect?.from);
 assert.deepEqual(effect?.visual?.routes,[]);
 assert.equal(effect?.visual?.toZ,undefined);
});

test('normal and reduced motion keep a distinct impact without moving a spell across the map',()=>{
 const strokes:{start:number;end:number;width:number}[]=[];
 const brush:FxBrush={line(a,b,width){strokes.push({start:a[0],end:b[0],width});},glow(){}};
 const cue:FxCue={from:[200,150,0],to:[600,150,0],targets:[],radius:110,profile:spellVisual('fireball')!,count:1,seed:7};
 paintCue(brush,cue,390,false);
 assert.ok(strokes.some(s=>s.start>215&&s.start<570&&s.width>3));
 strokes.length=0;
 paintCue(brush,cue,390,true);
 assert.ok(strokes.length>12);
 assert.ok(strokes.every(s=>s.start>540&&s.end>540));
});
