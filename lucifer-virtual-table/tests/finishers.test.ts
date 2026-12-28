import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createSeed} from '../lib/game/seed';
import {applyCommand,playerView} from '../lib/game/commands';
import {executeBattle} from '../lib/game/battle';
import {finisherClasses} from '../lib/game/finishers';
import {deathSaves} from '../lib/game/vitality';
import {stateSchema} from '../lib/game/validation';
import {finishers,finisherSeconds,traceFinisher} from '../components/table/finisher-art';
import type {BattleAction} from '../lib/game/combat-types';

const gm={userId:'gm',role:'gm' as const,name:'GM'};
const attack:BattleAction={id:'weapon',name:'Удар',description:'',cost:'action',kind:'attack',range:1.5,
  attackBonus:5,damage:[{dice:'1d8+3',type:'slashing'}],effect:'slash',level:0,automated:true};

function start(classId:string) {
  const world=applyCommand(createSeed(),{type:'combat.start'},gm);
  const scene=world.scenes[0];
  scene.walls=[];
  const [actor,target,other]=scene.tokens;
  Object.assign(actor,{classId,ownerId:'p',level:1});
  Object.assign(target,{x:actor.x+60,y:actor.y,hp:1,armor:10,deathSaveMode:'monster'});
  return {world,actor,target,other};
}

test('each class tags only confirmed lethal attacks and survives validation and player projection',()=>{
  for(const id of finisherClasses){
    const {world,actor,target}=start(id);
    executeBattle(world,gm,{type:'combat.act',actorId:actor.id,targetIds:[target.id],resolvedAction:attack},()=>6);
    assert.equal(deathSaves(target)?.status,'dead');
    const state=stateSchema.parse(world);
    assert.equal(playerView(state,'p').combat.effects?.[0].results[0].finisher,id);
    target.hidden=true;
    assert.deepEqual(playerView(world,'p').combat.effects?.[0].results,[]);
  }
});

test('no finisher on a miss, injury, knockout, death saves or for a classless actor',()=>{
  for(const mode of ['miss','wound','knockout','dying','unknown']){
    const {world,actor,target}=start(mode==='unknown'?'unknown':'rogue');
    if(mode==='wound')target.hp=30;
    if(mode==='dying')target.deathSaveMode='character';
    executeBattle(world,gm,{type:'combat.act',actorId:actor.id,targetIds:[target.id],resolvedAction:attack,
      knockout:mode==='knockout'},()=>mode==='miss'?1:6);
    assert.equal(world.combat.effects?.[0].results[0].finisher,undefined,mode);
    if(mode==='knockout')assert.equal(deathSaves(target)?.status,'stable');
    if(mode==='dying')assert.equal(deathSaves(target)?.status,'dying');
  }
});

test('area kills are per target and leave survivors and the caster unmarked',()=>{
  const {world,actor,target,other}=start('wizard');
  Object.assign(other,{x:target.x+60,y:target.y,hp:1,deathSaveMode:'monster'});
  const spell:BattleAction={...attack,id:'spell:fireball',kind:'save',range:45,radius:6,shape:'sphere',
    damage:[{dice:'2d6',type:'fire'}],saveAbility:'dex',saveDC:14,halfOnSave:true};
  executeBattle(world,gm,{type:'combat.act',actorId:actor.id,point:{x:target.x,y:target.y},resolvedAction:spell},()=>4);
  const results=world.combat.effects![0].results;
  assert.deepEqual(results.filter(r=>r.finisher).map(r=>r.id),[target.id,other.id]);
});

test('twelve different finite sequences fit the dynamic mesh, then stop emitting geometry',()=>{
  const paths=new Set<string>();
  for(const id of finisherClasses){
    const samples:number[]=[];
    for(let i=0;i<150;i++){
      let count=0;
      traceFinisher(id,i/60,(a,b,width,k)=>{
        assert.ok([...a,...b,width,k].every(Number.isFinite)&&width>=0&&k>=0&&k<=1);
        count++;
      });
      assert.ok(count<=512);
      if(i/60>=finisherSeconds)assert.equal(count,0);
      samples.push(count);
    }
    assert.ok(samples[Math.round(finishers[id].impact*60)]>0);
    paths.add(samples.join(','));
  }
  assert.equal(paths.size,12);
});
