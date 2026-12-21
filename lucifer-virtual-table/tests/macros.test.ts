import assert from 'node:assert/strict';
import {test} from 'node:test';
import {applyCommand,playerView} from '../lib/game/commands';
import {macrosForToken} from '../lib/game/macros';
import {createSeed} from '../lib/game/seed';
import type {WorldState} from '../lib/game/types';
import {stateSchema} from '../lib/game/validation';

const gm={userId:'gm',name:'GM',role:'gm' as const};
const player={userId:'p',name:'P',role:'player' as const};
const aelin={sceneId:'ruins',tokenId:'aelin'};

function formulas(state:WorldState,tokenId:string){
 const token=state.scenes[0].tokens.find(token=>token.id===tokenId)!;
 return Object.fromEntries(macrosForToken(state,token).map(macro=>[macro.id,macro.formula]));
}

test('unmodified d20 macros use the selected token sheet and preserve custom legacy formulas',()=>{
 const state=createSeed();
 const mira=state.scenes[0].tokens.find(token=>token.id==='mira')!;
 mira.attributes['Восприятие']=-2;
 assert.equal(formulas(state,'mira').attack,'1d20+3');
 assert.equal(formulas(state,'mira').damage,'1d6+1');
 assert.equal(formulas(state,'mira').perception,'1d20-2');
 assert.equal(formulas(state,'aelin').attack,'1d20+5');
 assert.equal(formulas(state,'aelin').damage,'1d8+3');
 assert.equal(formulas(state,'aelin').advantage,'2d20kh1');
 state.macros[0].formula='3d6+7';
 assert.equal(formulas(state,'mira').attack,'3d6+7');
});

test('personal overrides and removals survive snapshots without freezing other sheet formulas',()=>{
 const initial=createSeed();
 const custom={id:'damage',name:'Урон',formula:'2d4-1'};
 let state=applyCommand(initial,{type:'macro.save',...aelin,macro:custom},gm);
 state=applyCommand(state,{type:'macro.delete',...aelin,id:'perception'},gm);
 state=applyCommand(state,{type:'token.update',id:'aelin',patch:{attackBonus:-1,damage:'1d12+2',macros:[]}},gm);
 state=stateSchema.parse(JSON.parse(JSON.stringify(state)));
 assert.equal(formulas(state,'aelin').damage,'2d4-1');
 assert.equal(formulas(state,'aelin').attack,'1d20-1');
 assert.equal(formulas(state,'aelin').perception,undefined);
 assert.equal(formulas(state,'mira').damage,'1d6+1');
 assert.equal(formulas(state,'mira').perception,'1d20+2');
 assert.deepEqual(state.macros,initial.macros);
 for(const id of Object.keys(formulas(state,'aelin')))state=applyCommand(state,{type:'macro.delete',...aelin,id},gm);
 assert.deepEqual(formulas(state,'aelin'),{});
 assert.equal(Object.keys(formulas(state,'mira')).length,5);
});

test('an owner can configure macros during combat and other players cannot edit or read them',()=>{
 const state=createSeed();
 state.scenes[0].tokens[0].ownerId=player.userId;
 const started=applyCommand(state,{type:'combat.start'},gm);
 const save={type:'macro.save',...aelin,macro:{id:'trap',name:'Ловушка',formula:'3d6-2'}};
 const next=applyCommand(started,save,player);
 assert.throws(()=>applyCommand(started,{...save,tokenId:'mira'},player),{status:403});
 assert.throws(()=>applyCommand(started,{...save,sceneId:'forest'},gm),{status:409});
 assert.throws(()=>applyCommand(started,{type:'macro.save',macro:save.macro},gm),{status:409});
 assert.equal(formulas(playerView(next,player.userId),'aelin').trap,'3d6-2');
 assert.equal(formulas(playerView(next,'another-player'),'aelin').trap,undefined);
 assert.deepEqual(next.combat,started.combat);
});
