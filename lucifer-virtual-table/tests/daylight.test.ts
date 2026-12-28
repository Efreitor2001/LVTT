import assert from 'node:assert/strict';
import {test} from 'node:test';
import * as T from 'three';
import {applyCommand,playerView} from '../lib/game/commands';
import {createSeed} from '../lib/game/seed';
import {stateSchema} from '../lib/game/validation';
import {createDaylight} from '../components/table/daylight3d';

const gm={name:'Ведущий',role:'gm' as const,userId:'gm'};
const player={name:'Игрок',role:'player' as const,userId:'p'};
const night={type:'time.set',value:'night'};

test('only the GM can set day or night and old campaigns remain usable',()=>{
 const world=createSeed();
 delete world.timeOfDay;
 assert.equal(stateSchema.parse(world).timeOfDay??'day','day');
 assert.throws(()=>applyCommand(world,night,player),/ведущему/);
 assert.throws(()=>applyCommand(world,{...night,value:'dawn'},gm),/день или ночь/);
 assert.equal(stateSchema.safeParse({...world,timeOfDay:'twilight'}).success,false);
 const changed=applyCommand(world,night,gm);
 assert.deepEqual(applyCommand(changed,night,gm),changed);
 const saved=stateSchema.parse(JSON.parse(JSON.stringify(changed)));
 const next=applyCommand(saved,{type:'scene.activate',id:saved.scenes[1].id},gm);
 assert.equal(playerView(next,'p').timeOfDay,'night');
 assert.equal(applyCommand(next,{...night,value:'day'},gm).timeOfDay,'day');
});

test('changing daylight preserves the map, fog, vision, turn and undo history',()=>{
 const world=createSeed();
 world.scenes[0].lighting={color:'#a3c4ea',intensity:.72};
 world.scenes[0].fog=true;
 const before=applyCommand(world,{type:'combat.start'},gm);
 assert.ok(before.combatUndo);
 const after=applyCommand(before,night,gm);
 assert.deepEqual(after,{...before,timeOfDay:'night'});
 assert.deepEqual(playerView(after,'p').scenes,playerView(before,'p').scenes);
 assert.equal(applyCommand(after,{type:'combat.undo'},gm).timeOfDay,'night');
});

test('3D light transitions end, reverse smoothly and preserve local lights and original tint',()=>{
 const world=new T.Scene(),torch=new T.PointLight('#ff9900',9);
 world.add(torch);
 const base={color:'#d2b38f',intensity:.7};
 const update=createDaylight(world,new T.Vector3(),1,'day');
 const sun=world.children.find(item=>item instanceof T.DirectionalLight)!;
 assert.equal(update('day',base,0,false),false);
 const intensity=sun.intensity,position=sun.position.clone(),tint=sun.color.clone();
 assert.equal(update('night',base,100,false),true);
 assert.equal(update('night',base,500,false),true);
 const halfway=sun.intensity;
 assert.ok(halfway>0&&halfway<intensity);
 assert.equal(update('day',base,500,false),true);
 assert.equal(sun.intensity,halfway);
 assert.equal(update('day',base,1400,false),false);
 assert.deepEqual(sun.position,position);
 assert.deepEqual(sun.color,tint);
 assert.equal(sun.intensity,intensity);
 assert.equal(update('night',base,1500,true),false);
 assert.ok(sun.intensity<halfway);
 assert.equal(torch.intensity,9);
 assert.equal(torch.color.getHexString(),'ff9900');
 assert.equal(update('night',base,5000,false),false);
});
