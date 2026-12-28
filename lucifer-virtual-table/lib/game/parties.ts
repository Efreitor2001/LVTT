import {GameError} from './errors';
import {floorMap,groundFloor} from './floors';
import {fitSceneTokens} from './scene-map';
import type {Command,Member,WorldState} from './types';

export function sceneFor(state:WorldState,userId:string){
 return state.groups?.members.find(m=>m.userId===userId)?.sceneId??state.groups?.home??state.activeScene;
}
// Only the GM changes the campaign's focus. Player transactions temporarily load their own encounter.
export function focus(state:WorldState,id:string){
 if(id===state.activeScene)return;
 const groups=state.groups;
 if(!groups||!state.scenes.some(s=>s.id===id))throw new GameError('Локация недоступна',409);
 const target=groups.battles.find(b=>b.sceneId===id);
 groups.battles=groups.battles.filter(b=>b.sceneId!==id&&b.sceneId!==state.activeScene);
 groups.battles.push({sceneId:state.activeScene,combat:state.combat,combatUndo:state.combatUndo,interrupt:state.interrupt,shieldPrompt:state.shieldPrompt,resistancePrompt:state.resistancePrompt});
 state.activeScene=id;
 state.combat=target?.combat??{active:false,round:1,turn:0,order:[]};
 state.combatUndo=target?.combatUndo;
 state.interrupt=target?.interrupt;
 state.shieldPrompt=target?.shieldPrompt;
 state.resistancePrompt=target?.resistancePrompt;
}
export function loadParty(state:WorldState,member:Pick<Member,'userId'|'role'>){
 if(member.role!=='gm'&&state.groups)focus(state,sceneFor(state,member.userId));
}
export function splitParty(state:WorldState,command:Command){
 const from=state.scenes.find(s=>s.id===state.activeScene)!;
 const destination=state.scenes.find(s=>s.id===command.destination);
 const hero=from.tokens.find(t=>t.id===command.id);
 if(!hero?.ownerId||hero.reserve||hero.hidden||!destination||destination===from)throw new GameError('Выберите героя игрока и другую сцену');
 if(state.region?.inside)throw new GameError('Сначала завершите посещение локации на карте региона');
 if(state.combat.active||state.groups?.battles.some(b=>b.sceneId===destination.id&&b.combat.active))throw new GameError('Завершите бой в обеих локациях');
 if(destination.tokens.some(t=>t.id===hero.id))throw new GameError('В локации уже есть этот герой');
 const groups=state.groups??={home:from.id,members:[],battles:[]};
 if(groups.members.some(m=>m.userId===hero.ownerId&&m.id!==hero.id))throw new GameError('У игрока уже есть отдельная группа');
 from.tokens=from.tokens.filter(t=>t!==hero);
 delete hero.floorId;delete hero.altitude;
 destination.tokens.push(hero);
 fitSceneTokens(floorMap(destination,groundFloor));
 delete state.combatUndo;
 const next=groups.battles.find(b=>b.sceneId===destination.id);
 if(next)delete next.combatUndo;
 groups.members=groups.members.filter(m=>m.userId!==hero.ownerId);
 if(destination.id!==groups.home)groups.members.push({userId:hero.ownerId,id:hero.id,sceneId:destination.id});
 if(!groups.members.length&&!groups.battles.some(b=>b.combat.active)){
  focus(state,groups.home);delete state.groups;
 }
}
