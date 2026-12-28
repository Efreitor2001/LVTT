import {rank,invocationNames,invocationLimit} from './class-levels';
import {magicCommand,maintainSpells,elapseSpell} from './magic-effects';
import {workshop} from './workshop';
import {focus,loadParty,splitParty} from './parties';
import {advance,thresholds} from './progression';
import {applyEconomy,itemView} from './treasury';
import {tactic,maintainGrapples} from './tactics';
import {answerReaction,startTravel,afterDefense} from './reactions';
import {applyClassAction} from './class-actions';
import {applyRuling,visibleRulings} from './rulings';
import {updateExploration,personalExploration} from './exploration';
import {availableHero,beginEncounter,prepareEncounter,releaseEncounter,rememberAction,inventoryAction} from './session';
import {armorClass} from './equipment';
import {timeOfDaySchema} from './lighting';
import {elapsedTime,rest} from './rest';
import {rollDice} from './dice';
import {feetToScene} from './area';
import {worldPoint,floorBelow,spatialClear,spatialDistance} from './floor-geometry';
import {mapDrawings,drawingContains} from './drawings';
import {regionCommand,visibleRegion} from './region';
import {applyCheckCommand,visibleChecks} from './checks';
import {mapDocumentSchema} from './map-document';
import {fitSceneTokens,rescaleSceneDistances,sceneWithMap} from './scene-map';
import {z} from 'zod';
import {combatRulesSchema} from './validation';
import type { WorldState, Command, Member, Token } from './types';
import { stateSchema, tokenSchema, sceneSchema, journalSchema, macroSchema, systemSchema, floorMetadataSchema, floorLinkSchema, floorZoneSchema, groundFloorSchema } from './validation';
import {GameError} from './errors';
export {GameError} from './errors';
import {approachesFear,movementCost,movementLeft,movementProblem,movementTurn,nextCombatToken} from './movement';
import {floorMap,floorMapFields,floorOf,groundFloor,hasFloor,inFloorBounds,linkEnds} from './floors';
import {isProne} from './vitality';
import {sightDistance,visibleOnMap,visionSources} from './vision';
import {resolveShield,environmentalDamage,executeBattle,nextTurn,performBasicAction,removeCombatant,resolveZonePulses,moveMoonbeam,resolveLair,readySpell,resolveResistance} from './battle';
import {setExhaustion,prone,deathSaves,healToken,incapacitated,clearConcentration} from './vitality';
import {assetPathPattern,isBuiltInSound} from './assets';
import {studySpells} from './spell-study';
import {conditionKey} from './srd-ru';
import {macrosForToken,maxMacros} from './macros';
export function applyCommand(original:WorldState,command:Command,member:Member):WorldState {
 const state=structuredClone(original), gm=member.role==='gm';
 const root=state.scenes.find(s=>s.id===state.activeScene)!;
 const token=root.tokens.find(t=>t.id===command.id);
 const floorId=typeof command.floorId==='string'?command.floorId:groundFloor;
 if(command.sceneId!==undefined&&command.floorId!==undefined&&command.sceneId!==root.id)throw new GameError('Сцена уже сменилась',409);
 if(!hasFloor(root,floorId))throw new GameError('Этаж не найден',404);
 const scene=floorId===groundFloor?root:floorMap(root,floorId);

 const mustGM=()=>{if(!gm)throw new GameError('Доступно только ведущему',403);};
 const ownToken=()=>{if(!token)throw new GameError('Токен не найден',404);if(!gm&&token.ownerId!==member.userId)throw new GameError('Это чужой персонаж',403);};
 const reviseMap=()=>{scene.mapRevision=(scene.mapRevision??0)+1;};
 if(gm&&state.groups&&command.type==='scene.activate'){
  focus(state,String(command.id));
  return stateSchema.parse(state);
 }
 if(state.groups&&['region.enter','region.leave','region.travel','region.example','scene.delete'].includes(command.type))throw new GameError('Сначала верните героев в основную группу');
 if(state.combat.lair?.window&&(command.type.startsWith('combat.')||!gm&&['move','token.altitude','floor.travel','item.use'].includes(command.type))
    &&!['combat.lair','combat.undo','combat.reveal','combat.stop'].includes(command.type))
  throw new GameError('Сначала разрешите действие логова',409);
 if(state.combat.legendary?.window&&(command.type.startsWith('combat.')||!gm&&['move','token.altitude','floor.travel','item.use'].includes(command.type))
    &&!['combat.act','combat.release-spell','combat.next','combat.shield','combat.resistance','combat.undo','combat.reveal','combat.stop'].includes(command.type))
  throw new GameError('Ведущий завершает окно легендарных действий',409);
 if(state.interrupt&&!['combat.react','combat.shield','combat.undo','import','pause','ambience','time.set'].includes(command.type)
    &&!command.type.startsWith('check.')&&!command.type.startsWith('journal.'))
  throw new GameError('Сначала разрешите реакцию',409);
 if(state.combat.active&&state.combat.tactics?.surprised?.includes(String(command.actorId??command.id))
  &&(command.type.startsWith('combat.')||['move','token.altitude','floor.travel','item.use'].includes(command.type))
  &&!['combat.end-turn','combat.death-save'].includes(command.type)&&!(gm&&(command.type==='move'||command.override===true)))
   throw new GameError('Застигнутый врасплох пропускает свой первый ход',403);
 if(state.shieldPrompt&&!['combat.shield','combat.undo','combat.stop','import','pause','ambience','time.set'].includes(command.type)
    &&!command.type.startsWith('check.')&&!command.type.startsWith('journal.'))
  throw new GameError('Сначала разрешите реакцию «Щит»',409);
 if(state.resistancePrompt&&!['combat.resistance','combat.undo','import','pause','ambience','time.set'].includes(command.type)
    &&!command.type.startsWith('check.')&&!command.type.startsWith('journal.'))throw new GameError('Ведущий разрешает легендарное сопротивление',409);
 switch(command.type){
 case 'rules.combat':{
  mustGM();
  if(state.system.id!=='d20')throw new GameError('Настройки доступны в кампании D&D 5e');
  state.combatRules={...state.combatRules,...combatRulesSchema.parse(command.rules)};
  break;
 }
 case 'ruling.propose':case 'ruling.apply':case 'ruling.undo':case 'ruling.remove':case 'ruling.endSession':
  applyRuling(state,command,member);break;
 case 'check.request':case 'check.roll':case 'check.close':case 'check.reveal':case 'check.verdict':case 'check.adjust':
  applyCheckCommand(state,command,member);break;
 case 'region.supplies':case 'region.camp':case 'region.example':case 'region.cell':case 'region.link':case 'region.start':case 'region.travel':case 'region.enter':case 'region.leave':
  regionCommand(state,command,member);break;
 case 'floor.ground':mustGM();Object.assign(root,groundFloorSchema.parse(command.floor));break;
 case 'floor.reference':
  mustGM();root.referenceImage=sceneSchema.shape.referenceImage.parse(command.image);break;
 case 'floor.save': {
  mustGM();
  const metadata=floorMetadataSchema.parse(command.floor),floors=root.floors??=[];
  const existing=floors.find(f=>f.id===metadata.id);
  if(existing)Object.assign(existing,metadata);
  else floors.push({map:'',grid:root.grid,gridSize:root.gridSize,distance:root.distance,unit:root.unit,fog:root.fog,drawings:[],...metadata});
  break;
 }
 case 'floor.delete': {
  mustGM();
  if(typeof command.id!=='string'||command.id===groundFloor||!hasFloor(root,command.id))throw new GameError('Этаж не найден',404);
  if(root.tokens.some(t=>floorOf(t)===command.id))throw new GameError('Сначала выведите персонажей с этажа');
  if(state.region?.cells.some(cell=>cell.entrance?.sceneId===root.id&&cell.entrance.floorId===command.id))throw new GameError('Сначала перенесите входы региона на другой этаж');
  for(const note of state.journal)if(note.marker?.sceneId===root.id&&note.marker.floorId===command.id)delete note.marker;
  root.floors=root.floors?.filter(f=>f.id!==command.id);
  root.floorLinks=root.floorLinks?.filter(link=>link.from.floorId!==command.id&&link.to.floorId!==command.id);
  root.floorZones=root.floorZones?.filter(zone=>zone.floorId!==command.id);
  break;
 }
 case 'floor.link': {
  mustGM();
  const link=floorLinkSchema.parse(command.link);
  if(link.from.floorId===link.to.floorId||![link.from,link.to].every(p=>inFloorBounds(root,p)))throw new GameError('Укажите точки на двух разных этажах внутри их карт');
  root.floorLinks=[...(root.floorLinks??[]).filter(item=>item.id!==link.id),link];
  break;
 }
 case 'floor.zone': {
  mustGM();const zone=floorZoneSchema.parse(command.zone);
  if(!inFloorBounds(root,zone))throw new GameError('Центр зоны должен находиться на карте этажа');
  root.floorZones=[...(root.floorZones??[]).filter(old=>old.id!==zone.id),zone];break;
 }
 case 'floor.zone.delete':
  mustGM();root.floorZones=root.floorZones?.filter(zone=>zone.id!==command.id);break;
 case 'floor.unlink':
  mustGM();root.floorLinks=root.floorLinks?.filter(link=>link.id!==command.id);break;
 case 'floor.travel': {
  ownToken();
  const link=root.floorLinks?.find(item=>item.id===command.linkId);
  const ends=link&&linkEnds(link,token!);
  if(!link||!ends||token!.altitude||!inFloorBounds(root,ends.end))throw new GameError('Переход недоступен',409);
  const current=floorMap(root,ends.start.floorId);
  if(Math.hypot(token!.x-ends.start.x,token!.y-ends.start.y)>current.gridSize*.65)throw new GameError('Подойдите ближе ко входу в переход');
  const problem=movementProblem({scene:current,location:root,token,gm,userId:member.userId,paused:state.paused,combat:state.combat,systemId:state.system.id,zoneTriggers:state.combatRules?.zoneTriggers},ends.start,[]);
  if(problem)throw new GameError(problem.message,problem.status);
  if(!gm&&state.system.id==='d20'&&approachesFear(root,token!,[ends.start,ends.end]))throw new GameError('Переход приближает к источнику страха',403);
  if(!gm&&state.combat.active){
   const cost=movementCost(current,token!,ends.start,[],state.system.id==='d20',state.combatRules?.zoneTriggers===false?undefined:root,state.combat)+link.cost*(state.system.id==='d20'&&isProne(token!)?2:1);
   if(cost>movementLeft(state,token!)+.001)throw new GameError('Недостаточно движения для перехода',403);
   state.combat.movement={...state.combat.movement,[token!.id]:(state.combat.movement?.[token!.id]??0)+cost};
  }
  Object.assign(token!,ends.end,{altitude:undefined});
  break;
 }
 case 'token.fall': {
  ownToken();
  const current={...floorMap(root,floorOf(token!)),surfaceOnly:false};
  const problem=movementProblem({scene:current,token,gm,userId:member.userId,paused:state.paused,combat:state.combat,systemId:state.system.id},token!,[]);
  if(problem)throw new GameError(problem.message,problem.status);
  const landing=floorBelow(root,token!);
  if(!landing)throw new GameError('Под этой точкой нет поверхности');
  const drop=worldPoint(root,token!).z-worldPoint(root,landing).z;
  Object.assign(token!,landing,{altitude:undefined});
  const dice=Math.min(20,Math.floor((drop+.00001)/feetToScene(root,10)));
  if(dice>0&&state.system.id==='d20'&&!(gm&&command.safe===true)){
   const fall=rollDice(dice+'d6');
   environmentalDamage(state,token!,fall.total,{fall});
   if(!isProne(token!))token!.conditions.push(prone);
  }
  break;
 }
 case 'token.altitude': {
  ownToken();
  const current=floorMap(root,floorOf(token!));
  const altitude=tokenSchema.shape.altitude.unwrap().parse(command.altitude);
  if(!gm&&!token!.canFly)throw new GameError('Персонажу недоступен полёт',403);
  if(!gm&&state.system.id==='d20'&&approachesFear(root,token!,[{...token!,altitude}]))throw new GameError('Полёт приближает к источнику страха',403);
  const problem=movementProblem({scene:current,token,gm,userId:member.userId,paused:state.paused,combat:state.combat,systemId:state.system.id},token!,[]);
  if(problem)throw new GameError(problem.message,problem.status);
  if(!spatialClear(root,token!,{...token!,altitude},'movement',false))throw new GameError('Над персонажем перекрытие');
  if(!gm&&state.combat.active){
   const cost=Math.abs(altitude-(token!.altitude??0));
   if(cost>movementLeft(state,token!))throw new GameError('Недостаточно движения для смены высоты');
   state.combat.movement={...state.combat.movement,[token!.id]:(state.combat.movement?.[token!.id]??0)+cost};
  }
  token!.altitude=altitude||undefined;break;
 }
 case 'move': {
  if(command.sceneId!==undefined&&command.sceneId!==scene.id)throw new GameError('Сцена уже сменилась',409);
  const moveFloor=token?floorOf(token):groundFloor;
  if(command.floorId!==undefined&&moveFloor!==floorId||command.gestureId!==undefined&&command.floorId===undefined&&moveFloor!==groundFloor)throw new GameError('Этаж персонажа изменился',409);
  const moveScene=floorMap(root,moveFloor);
  const point=tokenSchema.pick({x:true,y:true}),to=point.parse(command),path=point.array().max(200).parse(command.path??[]);
  const spellScene=state.combatRules?.zoneTriggers===false?undefined:root;
  const problem=movementProblem({scene:moveScene,location:root,token,gm,userId:member.userId,paused:state.paused,combat:state.combat,systemId:state.system.id,zoneTriggers:state.combatRules?.zoneTriggers},to,path);
  if(problem)throw new GameError(problem.message,problem.status);
  if(!gm&&command.origin!==undefined){
   const origin=point.parse(command.origin);
   if(origin.x!==token!.x||origin.y!==token!.y)throw new GameError('Положение токена изменилось. Начните перемещение заново.',409);
  }
  if(!gm&&command.turn!==undefined&&command.turn!==movementTurn(state.combat))throw new GameError('Ход изменился. Начните перемещение заново.',409);
  const counted=state.combat.active&&(!gm||command.voluntary===true);
  const wholeCost=counted?movementCost(moveScene,token!,to,path,state.system.id==='d20',spellScene,state.combat):0;
  if(counted&&startTravel(state,token!,[...path,to],wholeCost,resolveZonePulses))break;
  const start={...token!};
  Object.assign(token!,to);
  const stopped=resolveZonePulses(state,token!,[start,...path.map(p=>({...start,...p})),token!]);
  if(counted){
   const cost=stopped?movementCost(moveScene,start,token!,stopped,state.system.id==='d20',spellScene,state.combat):wholeCost;
   (state.combat.movement??={})[token!.id]=(state.combat.movement?.[token!.id]??0)+cost;
  }
  break;
 }
 case 'hero.prepare':
  ownToken();
  if(state.combat.active||state.paused&&!gm||state.system.id!=='d20')throw new GameError('Подготовка сейчас недоступна');
  studySpells(token!,command,gm);
  break;
 case 'hero.propose':{
  const hero=tokenSchema.parse(command.hero);
  if(hero.ownerId!==member.userId||state.combat.active||state.paused&&!gm)throw new GameError('Предложение сейчас недоступно',403);
  if(state.candidates?.some(h=>h.ownerId===member.userId&&h.name===hero.name))throw new GameError('Герой уже предложен',409);
  if((state.candidates??[]).filter(h=>h.ownerId===member.userId).length>=5)throw new GameError('Дождитесь решения мастера');
  (state.candidates??=[]).push(hero);
  break;
 }
 case 'hero.decide':{
  mustGM();
  const hero=state.candidates?.find(h=>h.id===command.id);
  if(!hero||state.combat.active)throw new GameError('Предложение недоступно',409);
  if(command.accept===true){
   hero.floorId=floorId===groundFloor?undefined:floorId;
   root.tokens.push(hero);fitSceneTokens(floorMap(root,floorId));
  }
  state.candidates=state.candidates!.filter(h=>h.id!==hero.id);
  break;
 }
 case 'hero.specialize':{
  mustGM();ownToken();if(state.combat.active)throw new GameError('Сначала завершите бой');
  const warlock=rank(token!,'warlock'),ranger=rank(token!,'ranger');
  if(warlock>=2){
   const boon=z.enum(['Цепь','Клинок','Гримуар']).optional().parse(command.boon);
   if(boon&&warlock<3)throw new GameError('Дар договора доступен с 3-го уровня');
   const list=[...new Set(z.array(z.string()).max(invocationLimit(warlock)).parse(command.invocations))];
   if(list.some(id=>!Object.hasOwn(invocationNames,id)))throw new GameError('Воззвание не найдено');
   if(list.some(id=>['agonizing','spear'].includes(id))&&!token!.abilities?.includes('eldritch-blast'))throw new GameError('Требуется заговор «Мистический заряд»');
   if(list.includes('chain')&&boon!=='Цепь')throw new GameError('Требуется договор Цепи');
   token!.invocations=list;token!.boon=boon;
  }
  if(ranger)token!.favored=z.array(z.string().trim().min(1).max(100)).max(ranger>=14?3:ranger>=6?2:1).parse(command.favored);
  break;
 }
 case 'hero.rules':mustGM();
  state.optionalRules=z.object({feats:z.boolean(),multiclass:z.boolean()}).parse(command.rules);
  break;
 case 'hero.xp':case 'hero.advance':{
  mustGM();ownToken();
  if(state.system.id!=='d20'||state.combat.active)throw new GameError('Развитие доступно вне боя в D&D');
  if(command.type==='hero.xp')token!.xp=(token!.xp??thresholds[(token!.level??1)-1]??0)+z.number().int().min(1).max(1000000).parse(command.amount);
  else{
   if(!command.milestone&&(token!.xp??0)<thresholds[token!.level??1])throw new GameError('Недостаточно опыта');
   const feat=z.string().trim().max(100).optional().parse(command.feat);
   const increases=z.array(z.string().min(3).max(3)).max(2).optional().parse(command.increases);
   const chosen=z.string().min(1).max(20).optional().parse(command.chosen);
   if(feat&&!state.optionalRules?.feats||chosen&&chosen!==token!.classId&&!state.optionalRules?.multiclass)throw new GameError('Включите дополнительное правило кампании');
   Object.assign(token!,advance(token!,chosen,feat,increases).next);
   token!.xp=Math.max(token!.xp??0,thresholds[token!.level!-1]);
  }
  break;
 }
 case 'hero.claim':{
  if(gm||!token||!availableHero(token)||scene.id!==command.sceneId||!tokenVisible(token,state,member.userId))
   throw new GameError('Этот герой недоступен для выбора',403);
  if(state.combat.active||state.paused)throw new GameError('Выбор героя временно приостановлен',403);
  if(state.scenes.some(location=>location.tokens.some(t=>t.ownerId===member.userId)))throw new GameError('У вас уже есть персонаж',409);
  token.ownerId=member.userId;
  delete token.claimable;
  break;
 }
 case 'economy':applyEconomy(state,member,command);break;
 case 'item.give':case 'item.remove':case 'item.equip':case 'item.use':
  ownToken();
  inventoryAction(state,token!,member,command);
  break;
 case 'magic.end':case 'magic.bind':case 'magic.mark':
  ownToken();
  if(command.type==='magic.mark'&&!gm&&!root.tokens.some(v=>v.id===command.target&&tokenVisible(v,state,member.userId)))throw new GameError('Цель не видна');
  magicCommand(state,token!,command,member);break;
 case 'hero.time':
  mustGM();ownToken();
  if(state.combat.active)throw new GameError('Завершите бой перед изменением времени');
  elapsedTime(token!,z.number().min(.25).max(168).parse(command.hours));elapseSpell(root,token!,Number(command.hours)*600);break;
 case 'hero.rest':
  mustGM();ownToken();
  if(command.kind==='long'&&command.foodAndWater===true&&token!.exhaustion)setExhaustion(token!,root,token!.exhaustion-1);
  rest(state,root,token!,command.kind,command.spend!==false,typeof command.classId==='string'?command.classId:undefined);
  break;
 case 'token.update': {
  ownToken();
  if(!gm&&state.combat.active)throw new GameError('Во время боя лист меняет ведущий; используйте боевые действия',403);
  const patch:Partial<Token>=gm?tokenSchema.omit({id:true,x:true,y:true,floorId:true,altitude:true,deathSaves:true,macros:true,reserve:true,inventory:true,expended:true,spentHitDice:true,maxSpellSlots:true,lastRecovery:true,shortRest:true,recoveryWait:true,hoursSinceLongRest:true}).partial().parse(command.patch):tokenSchema.pick({hp:true,conditions:true,attributes:true}).partial().strict().parse(command.patch);
  if(token!.reserve&&(patch.hidden===false||patch.ownerId))throw new GameError('Сначала выведите группу из резерва');
  if(patch.ownerId||token!.ownerId&&patch.ownerId!==null){delete token!.claimable;delete patch.claimable;}
  if('spellSlots' in patch&&patch.spellSlots){
   const maxima={...token!.maxSpellSlots??token!.spellSlots};
   for(const [level,count] of Object.entries(patch.spellSlots))maxima[level]=Math.max(count,maxima[level]??0);
   token!.maxSpellSlots=maxima;
  }
  if(state.system.id!=='d20'){Object.assign(token!,patch);break;}
  if(patch.exhaustion!==undefined)setExhaustion(token!,root,patch.exhaustion);
  const {hp,...other}=patch, actor=token!;
  const wasDead=deathSaves(actor)?.status==='dead';
  Object.assign(actor,other);
  if(other.conditions&&actor.statusEffects){
   const conditions=new Set(actor.conditions.map(conditionKey));
   actor.statusEffects=actor.statusEffects.filter(effect=>conditions.has(conditionKey(effect.condition)));
  }
  const desired=hp??Math.min(actor.hp,actor.maxHp);
  if(desired<actor.hp)environmentalDamage(state,actor,actor.hp-desired,{ignoreTemporary:true,privateTo:actor.ownerId??'gm'});
  else if(desired>actor.hp){
   if(wasDead||deathSaves(actor)?.status==='dead')throw new GameError('Сначала верните персонажа к жизни');
   healToken(actor,desired-actor.hp);
  }
  if(actor.concentration&&incapacitated(actor))clearConcentration(scene,actor);
  break;
 }
 case 'token.damage': {
  mustGM();ownToken();
  const amount=z.number().int().min(1).max(1_000_000).parse(command.amount);
  environmentalDamage(state,token!,amount,{critical:command.critical===true});break;
 }
 case 'token.revive':case 'token.recover': {
  mustGM();ownToken();
  const status=deathSaves(token!);
  if(state.system.id!=='d20'||(command.type==='token.revive'?status?.status!=='dead':status?.status!=='stable'||state.combat.active))throw new GameError('Восстановление недоступно');
  healToken(token!,1,command.type==='token.revive');break;
 }
 case 'token.add': {
  mustGM();const added=tokenSchema.parse(command.token);
  added.floorId=floorId===groundFloor?undefined:floorId;
  root.tokens.push(added);
  fitSceneTokens(floorMap(root,floorId));break;
 }
 case 'token.delete': {
  mustGM();
  if(token?.concentration)clearConcentration(root,token);
  root.tokens=root.tokens.filter(t=>t.id!==command.id);
  removeCombatant(state,String(command.id));
  const region=state.region,inside=region?.inside;
  if(region?.rations)region.rations=region.rations.filter(entry=>entry.id!==command.id);
  if(inside?.sceneId===root.id&&inside.roster?.some(entry=>entry.id===command.id)){
   inside.roster=inside.roster.filter(entry=>entry.id!==command.id);
   if(!inside.roster.length)delete region!.inside;
  }
  if(region?.split&&(region.split.originSceneId===root.id||inside?.sceneId===root.id))
   region.split.journeys=region.split.journeys.filter(entry=>entry.id!==command.id);
  break;
 }
 case 'workshop':mustGM();workshop(state,command);break;
 case 'party.send':mustGM();splitParty(state,command);break;
 case 'scene.activate': {
  mustGM();
  if(!state.scenes.some(s=>s.id===command.id))throw new GameError('Сцена не найдена');
  if(command.id===state.activeScene)break;
  if(state.region?.inside)throw new GameError('Сначала завершите посещение локации');
  state.activeScene=String(command.id);state.combat={active:false,round:1,turn:0,order:[]};break;
 }
 case 'scene.add':mustGM();state.scenes.push(sceneSchema.parse(command.scene));break;
 case 'scene.update':{
  mustGM();
  const patch=sceneSchema.omit({id:true,tokens:true,drawings:true,mapRevision:true,floors:true,floorLinks:true,floorZones:true,explored:true,groundName:true,referenceImage:true,surfaceOnly:true}).partial().parse(command.patch),{unit,distance}=scene;
  if(floorId!==groundFloor){delete patch.name;delete patch.subtitle;delete patch.unit;}
  else if(patch.unit&&root.floors?.length&&patch.unit!==root.unit)throw new GameError('Для многоэтажной карты используется одна единица измерения');
  Object.assign(scene,patch);
  if(Object.keys(patch).some(key=>key!=='name'&&key!=='subtitle'))reviseMap();
  rescaleSceneDistances({unit,distance},scene,state.combat);fitSceneTokens(scene);break;
 }
 case 'scene.delete': {
  mustGM();
  if(state.scenes.length===1)throw new GameError('Нужна хотя бы одна сцена');
  for(const note of state.journal)if(note.marker?.sceneId===command.id)delete note.marker;
  const region=state.region;
  if(region?.inside&&(region.inside.sceneId===command.id||region.inside.originSceneId===command.id))
   throw new GameError('Сначала завершите посещение локации');
  if(region){
   for(const cell of region.cells)if(cell.entrance?.sceneId===command.id)delete cell.entrance;
   if(region.split?.originSceneId===command.id)delete region.split;
  }
  state.scenes=state.scenes.filter(s=>s.id!==command.id);
  if(state.activeScene===command.id){
   state.activeScene=state.scenes[0].id;
   state.combat={active:false,round:1,turn:0,order:[]};
  }
  break;
 }
 case 'drawing.add':mustGM();scene.drawings.push(sceneSchema.shape.drawings.element.parse(command.drawing));break;
 case 'drawing.delete':{
  mustGM();if(command.sceneId!==scene.id)throw new GameError('Сцена уже сменилась',409);
  scene.drawings=scene.drawings.filter(d=>d.id!==command.id);
  const regions=scene.mapData?.fogRegions;
  if(regions?.some(d=>d.id===command.id)){scene.mapData!.fogRegions=regions.filter(d=>d.id!==command.id);reviseMap();}
  break;
 }
 case 'drawing.undo':mustGM();scene.drawings.pop();break;
 case 'drawing.clear':mustGM();scene.drawings=[];if(scene.mapData?.fogRegions?.length){scene.mapData.fogRegions=[];reviseMap();}break;
 case 'map.save':{
  mustGM();
  if(command.sceneId!==undefined&&command.sceneId!==scene.id)throw new GameError('Сцена уже сменилась',409);
  if(command.mapRevision!==undefined&&command.mapRevision!==(scene.mapRevision??0))throw new GameError('Карта уже изменилась. Откройте редактор заново и проверьте черновик.',409);
  const map=mapDocumentSchema.parse(command.map),image=command.mapImage===undefined?scene.map:sceneSchema.shape.map.parse(command.mapImage),{unit,distance}=scene;
  if(floorId!==groundFloor||root.floors?.length)map.unit=root.unit;
  Object.assign(scene,sceneWithMap(scene,map,image));
  reviseMap();rescaleSceneDistances({unit,distance},scene,state.combat);fitSceneTokens(scene);break;
 }
 case 'wall.add':mustGM();scene.walls=[...(scene.walls??[]),sceneSchema.shape.walls.unwrap().element.parse(command.wall)];reviseMap();break;
 case 'wall.toggle':mustGM();{const wall=scene.walls?.find(w=>w.id===command.id);if(wall){wall.open=!wall.open;const node=scene.mapData?.elements.find(n=>n.id===wall.id);if(node)node.open=wall.open;reviseMap();}}break;
 case 'wall.clear':mustGM();scene.walls=[];if(scene.mapData){scene.mapData.elements=scene.mapData.elements.filter(n=>n.kind!=='wall'&&n.kind!=='door'&&n.kind!=='window').map(n=>n.kind==='room'||n.kind==='corridor'?{...n,solid:false}:n);}reviseMap();break;
 case 'encounter.prepare':mustGM();prepareEncounter(state,root,command);break;
 case 'encounter.release':mustGM();releaseEncounter(state,root,command);break;
 case 'combat.reveal':{
  mustGM();
  const effect=state.combat.effects?.find(e=>e.id===command.id);
  if(!effect?.privateTo||typeof command.to!=='string'||!command.to)throw new GameError('Скрытый бросок не найден');
  if(command.to==='all')delete effect.privateTo;
  else effect.privateTo=command.to;
  break;
 }
 case 'combat.start':
  mustGM();beginEncounter(state,root,command.rollInitiative===true,Array.isArray(command.surprised)?command.surprised.filter(id=>typeof id==='string'):undefined);
  break;
 case 'combat.undo':{
  mustGM();
  const undo=state.combatUndo;
  if(undo?.rulingId){applyRuling(state,{type:'ruling.undo',id:undo.rulingId},member);break;}
  if(!undo||undo.sceneId!==root.id)throw new GameError('Это действие уже нельзя отменить',409);
  delete state.shieldPrompt;
  delete state.interrupt;
  delete state.resistancePrompt;
  root.tokens=undo.tokens;
  state.combat=undo.combat;
  delete state.combatUndo;
  break;
 }
 case 'combat.next':mustGM();if(!state.combat.active||!state.combat.order.length)throw new GameError('Бой не начат');nextTurn(state);break;
 case 'combat.initiative':{
  mustGM();ownToken();
  const combat=state.combat,at=combat.order.indexOf(token!.id),current=combat.order[combat.turn];
  if(!combat.active||at<0)throw new GameError('Персонаж не участвует в бою');
  if(command.value!==undefined){
   token!.initiative=z.number().int().min(-100).max(1000).parse(command.value);
   const scores=new Map(root.tokens.map(t=>[t.id,t.initiative]));
   combat.order.sort((a,b)=>(scores.get(b)??0)-(scores.get(a)??0));
  }else{
   const delta=z.union([z.literal(-1),z.literal(1)]).parse(command.delta),to=at+delta;
   if(to<0||to>=combat.order.length)throw new GameError('Участник уже на краю очереди');
   combat.order.splice(at,1);
   combat.order.splice(to,0,token!.id);
  }
  combat.turn=combat.order.indexOf(current);
  break;
 }
 case 'combat.tactic':tactic(state,member,command);break;
 case 'combat.lair':mustGM();resolveLair(state,command);break;
 case 'combat.moonbeam':moveMoonbeam(state,member,command);break;
 case 'combat.zone':{
  mustGM();ownToken();
  const zone=token!.spellZone,pulse=zone?.pulse;
  if(state.system.id!=='d20'||!token!.concentration||zone?.id!==command.zoneId||!pulse)throw new GameError('Зона уже недоступна',409);
  const patch=z.object({disabled:z.boolean(),dc:z.number().int().min(1).max(1000).optional(),
   damage:z.number().int().min(0).max(1000000).nullable(),exempt:z.string().min(1).max(100).array().max(200).optional()}).strict().parse(command.patch);
  pulse.disabled=patch.disabled;
  pulse.damage=patch.damage??undefined;
  if(patch.dc!==undefined)pulse.dc=patch.dc;
  if(token!.concentration==='spell:spirit-guardians'&&patch.exempt){
   const participants=new Set(root.tokens.map(target=>target.id));
   pulse.exempt=[...new Set(patch.exempt.filter(id=>participants.has(id)))];
  }
  break;
 }
 case 'combat.effect.remove':{
  mustGM();ownToken();
  const effects=token!.timedEffects??[];
  if(!effects.some(effect=>effect.id===command.effectId))throw new GameError('Эффект уже снят',409);
  token!.timedEffects=effects.filter(effect=>effect.id!==command.effectId);
  break;
 }
 case 'combat.feature':applyClassAction(state,member,command);break;
 case 'combat.shield':resolveShield(state,member,command);afterDefense(state,resolveZonePulses);break;
 case 'combat.resistance':mustGM();resolveResistance(state,command);break;
 case 'combat.react':{
  const referee:Member={role:'gm',userId:'gm',name:'Мастер'};
  answerReaction(state,member,command,
   (action,params)=>{
    if(params.prepareText)readySpell(state,referee,{type:'combat.prepare-spell',...params,resolvedAction:action},true);
    else executeBattle(state,referee,{type:'combat.act',...params,resolvedAction:action,override:true},undefined,true);
   },
   (action,params)=>executeBattle(state,referee,{type:'combat.act',...params,resolvedAction:action}),resolveZonePulses);
  break;
 }
 case 'combat.prepare-spell':readySpell(state,member,command);break;
 case 'combat.release-spell':executeBattle(state,member,command);break;
 case 'combat.act':
  if((command.resolvedAction as {id?:string})?.id==='spell:counterspell'&&!(gm&&command.override===true))throw new GameError('Контрзаклинание применяется в ответ на заклинание');
  if((command.resolvedAction as {id?:string})?.id==='spell:shield'&&!(gm&&command.override===true))throw new GameError('Щит применяется в ответ на попадание');
  executeBattle(state,member,command);
  break;
 case 'combat.disengage':case 'combat.dash':case 'combat.dodge':case 'combat.end-turn':case 'combat.death-save':case 'combat.stand':performBasicAction(state,member,command);break;
 case 'combat.stop':
  mustGM();
  if(state.shieldPrompt)throw new GameError('Сначала разрешите реакцию «Щит»');
  for(const t of root.tokens)if(state.combat.tactics?.grapples?.[t.id])t.conditions=t.conditions.filter(c=>c!=='Схвачен');
  state.combat={active:false,round:1,turn:0,order:[],effects:state.combat.effects};
  for(const actor of root.tokens){
   if(actor.readiedSpell)clearConcentration(root,actor);
   if(actor.timedEffects)actor.timedEffects=actor.timedEffects.filter(effect=>!effect.expires);
   delete actor.lastStrike;delete actor.reckless;delete actor.flurry;delete actor.rage;delete actor.sneakUsed;
   if(actor.stunnedBy){delete actor.stunnedBy;actor.conditions=actor.conditions.filter(c=>c!=='Ошеломлён');}
   actor.shieldUntilTurn=false;
   delete actor.shieldLevel;
   actor.conditions=actor.conditions.filter(condition=>condition!=='Уклонение');
  }
  break;
 case 'journal.save':{
  mustGM();
  const note=journalSchema.parse(command.note);
  if(note.related){
   const map=state.scenes.find(s=>s.id===note.related?.sceneId);
   if(!map||note.related.tokenId&&!map.tokens.some(t=>t.id===note.related?.tokenId))throw new GameError('Выберите существующую локацию и персонажа');
  }
  if(note.marker){
   const map=state.scenes.find(s=>s.id===note.marker?.sceneId);
   if(!map||!inFloorBounds(map,note.marker))throw new GameError('Укажите метку внутри карты');
  }
  if(note.public)delete note.recipientId;
  delete note.presentation;
  if(command.present===true){
   if(!note.public&&!note.recipientId)throw new GameError('Выберите, кому показать запись');
   for(const entry of state.journal)delete entry.presentation;
   note.presentation=crypto.randomUUID();
  }
  state.journal=state.journal.filter(n=>n.id!==note.id);
  state.journal.push(note);
  break;
 }
 case 'journal.dismiss':
  mustGM();
  for(const note of state.journal)delete note.presentation;
  break;
 case 'journal.delete':mustGM();state.journal=state.journal.filter(n=>n.id!==command.id);break;
 case 'macro.save':case 'macro.delete':{
  if(command.sceneId!==scene.id)throw new GameError('Сцена уже сменилась',409);
  const actor=scene.tokens.find(t=>t.id===command.tokenId);
  if(!actor||!gm&&actor.hidden)throw new GameError('Токен не найден',404);
  if(!gm&&actor.ownerId!==member.userId)throw new GameError('Это чужой персонаж',403);
  const personal = (actor.macros ??= []);
  if(command.type==='macro.save'){
   const macro=macroSchema.parse(command.macro),index=personal.findIndex(m=>m.id===macro.id);
   if(index===-1)personal.push(macro);
   else personal[index]=macro;
   if(macrosForToken(state,actor).length>maxMacros)throw new GameError('Слишком много макросов у персонажа');
  }else{
   const id=macroSchema.shape.id.parse(command.id);
   actor.macros=personal.filter(m=>m.id!==id);
   if(state.macros.some(m=>m.id===id))actor.macros.push({id,removed:true});
  }
  break;
 }
 case 'system':mustGM();state.system=systemSchema.parse(command.system);break;
 case 'time.set': {
  mustGM();
  const time=timeOfDaySchema.safeParse(command.value);
  if(!time.success)throw new GameError('Выберите день или ночь');
  state.timeOfDay=time.data;
  for(const map of state.scenes)if(map.darkness)map.night=time.data==='night';
  break;
 }
 case 'pause':mustGM();state.paused=!state.paused;break;
 case 'ambience': {
  mustGM();
  const sound=String(command.value);
  if(!isBuiltInSound(sound)&&!assetPathPattern.test(sound))throw new GameError('Неизвестный звук');
  if(state.ambience!==sound){
   state.ambience=sound;
   if(sound==='none')delete state.ambienceStartedAt;else state.ambienceStartedAt=Date.now();
   delete state.ambienceName;
  }
  break;
 }
 case 'import':mustGM();return stateSchema.parse(command.state);
 default:throw new GameError('Неизвестная команда');
 }
 if(state.combat.active&&['combat.tactic','floor.travel','token.altitude','token.fall'].includes(command.type)){
  const before=original.scenes.find(s=>s.id===root.id)?.tokens??[];
  for(const moved of root.tokens){
   const from=before.find(t=>t.id===moved.id);
   if(from&&(from.x!==moved.x||from.y!==moved.y||from.altitude!==moved.altitude||floorOf(from)!==floorOf(moved)))
    resolveZonePulses(state,moved,[from,moved]);
  }
 }
 if((command.type.startsWith('combat.')||command.type==='token.damage'||command.type==='token.fall')&&!['combat.shield','combat.react','combat.reveal','combat.undo'].includes(command.type)&&command.audience&&command.audience!=='all'){
  const audience=String(command.audience);
  if(!gm&&audience!=='blind'&&audience!=='gm')throw new GameError('Выберите доступную видимость',403);
  if(state.interrupt?.cast)state.interrupt.cast.privateTo=audience==='blind'?'gm':audience==='gm'&&!gm?member.userId:audience;
  const effects=[...state.combat.effects??[]];
  if(state.shieldPrompt?.pending)effects.push(state.shieldPrompt.pending.effect);
  for(const effect of effects)if(effect.kind!=='zone'&&!effect.privateTo&&!original.combat.effects?.some(e=>e.id===effect.id)){
   effect.privateTo=audience==='blind'?'gm':audience==='gm'&&!gm?member.userId:audience;
  }
 }
 if(floorId!==groundFloor&&['scene.update','drawing.add','drawing.delete','drawing.undo','drawing.clear','map.save','wall.add','wall.toggle','wall.clear'].includes(command.type)){
  const floor=root.floors!.find(item=>item.id===floorId)!;
  Object.assign(floor,floorMapFields(scene));
 }
 maintainSpells(state,root,removeCombatant);
 maintainGrapples(state);
 if(state.activeScene!==original.activeScene&&state.rulings)state.rulings=state.rulings.filter(r=>r.decision?.scope!=='scene');
 if(['ruling.apply','ruling.undo','move','combat.tactic','combat.react','combat.shield','combat.undo','floor.travel','token.fall','scene.update','scene.activate','token.add','token.update','hero.claim','hero.decide',
   'wall.toggle','wall.clear','map.save','region.enter','region.leave','drawing.delete','drawing.clear','drawing.undo','hero.rest'].includes(command.type)){
  updateExploration(state,original);
 }
 rememberAction(original,state,command);
 return stateSchema.parse(state);
}
export function tokenVisible(token:Token,state:WorldState,userId?:string):boolean {
 const scene=state.scenes.find(s=>s.id===state.activeScene)!;
 const floor=floorMap(scene,floorOf(token));
 if(visibleOnMap(floor,token,userId))return true;
 if(!floor.fog||floor.visionMode==='manual')return false;
 const manual=mapDrawings(floor).findLast(d=>(d.kind==='fog'||d.kind==='reveal')&&drawingContains(d,token));
 if(manual)return manual.kind==='reveal';
 return [groundFloor,...(scene.floors??[]).map(f=>f.id)].some(id=>visionSources(floorMap(scene,id),userId).some(source=>
  (id!==floorOf(token)||source.altitude||token.altitude)&&spatialDistance(scene,source,token)<=sightDistance(floorMap(scene,id),source)&&spatialClear(scene,source,token,'vision')));

}
export function playerView(state:WorldState,userId:string):WorldState {
 if(state.groups){
  state=structuredClone(state);
  loadParty(state,{role:'player',userId});
  delete state.groups;
 }
 const view=structuredClone(state);
 delete view.workshop;
 if(view.interrupt){
  const q=view.interrupt,scene=state.scenes.find(s=>s.id===state.activeScene)!;
  const actor=scene.tokens.find(t=>t.id===q.actorId),target=scene.tokens.find(t=>t.id===q.targetId);
  if(state.shieldPrompt||actor?.ownerId!==userId||actor.hidden||!target||target.hidden||!tokenVisible(target,state,userId)
    ||q.cast?.privateTo&&q.cast.privateTo!==userId)delete view.interrupt;
  else {delete q.cast;delete q.travel;}
 }
 if(view.shieldPrompt){
  const {targetId,pending}=view.shieldPrompt;
  const target=view.scenes.find(s=>s.id===view.activeScene)?.tokens.find(t=>t.id===targetId);
  if(target?.ownerId!==userId||pending?.effect.privateTo&&pending.effect.privateTo!==userId)delete view.shieldPrompt;
  else delete view.shieldPrompt.pending;
 }
 if(view.treasury){
  view.treasury.stores=view.treasury.stores.filter(v=>v.open);
  for(const store of view.treasury.stores)store.items.forEach(itemView);
 }
 if(view.candidates)view.candidates=view.candidates.filter(h=>h.ownerId===userId);
 view.rulings=visibleRulings(state,userId);
 view.checks=visibleChecks(view.checks,userId);
 delete view.combatUndo;
 delete view.resistancePrompt;
 delete view.combat.legendary;
 delete view.combat.lair;
 if(view.region)view.region=visibleRegion(state,userId);
 view.journal=view.journal.filter(n=>n.public||n.recipientId===userId);
 for(const note of view.journal){delete note.marker;delete note.related;}
 view.scenes=view.scenes.filter(s=>s.id===view.activeScene).map(s=>({...s,floorZones:s.floorZones?.filter(z=>z.active),tokens:s.tokens.filter(t=>!t.hidden&&!t.reserve&&(t.ownerId===userId||tokenVisible(t,state,userId))).map(t=>({...t,notes:'',expended:t.ownerId===userId?t.expended:undefined,recoveryWait:t.ownerId===userId?t.recoveryWait:undefined,armor:t.ownerId===userId?t.armor:armorClass(t,false),inventory:t.ownerId===userId?t.inventory:undefined,lastRecovery:t.ownerId===userId?t.lastRecovery:undefined,attributes:t.ownerId===userId?t.attributes:{},macros:t.ownerId===userId?t.macros:undefined}))}));
 for(const scene of view.scenes){
  if(scene.floorZones)scene.floorZones=scene.floorZones.filter(z=>!z.temporary||scene.tokens.some(t=>t.id===z.source));
  for(const hero of scene.tokens){
   if(hero.ownerId!==userId)delete hero.customPowers;
   if(hero.ownerId!==userId){delete hero.classSpells;delete hero.preparedClasses;delete hero.spentDiceByClass;delete hero.favored;delete hero.invocations;delete hero.boon;delete hero.spellZone;delete hero.magicDuration;delete hero.mark;delete hero.summonedBy;delete hero.summonSpell;delete hero.lastStrike;delete hero.stunnedBy;delete hero.purse;delete hero.origin;delete hero.scores;delete hero.baseScores;delete hero.spellbook;delete hero.xp;}
   if(hero.ownerId!==userId&&hero.faction==='hostile'){
    const config=scene.privateStats;
    delete hero.reward;
    if(config?.hp){hero.hp=hero.hp>0?1:0;hero.maxHp=1;delete hero.tempHp;delete hero.wildShape;delete hero.restedMaxHp;}
    if(config?.armor)hero.armor=0;
    if(config?.abilities){
     for(const key of ['abilities','spellSlots','maxSpellSlots','damage','attackBonus','attackRange','saves','traits','resistances','immunities','vulnerabilities','naturalAttack','saveDC','spellAttackBonus','monsterId','alwaysPrepared','legendaryResistance','magicResistance'] as const)delete hero[key];
    }
   }
   hero.inventory?.forEach(itemView);
  }
  const visibleIds=new Set(scene.tokens.map(token=>token.id));
  for(const token of scene.tokens){
   if(token.spellZone)delete token.spellZone.pulse;
   delete token.legendaryMax;
   if(token.readiedSpell&&token.ownerId!==userId){delete token.readiedSpell;token.concentration='ready';}
   if(token.timedEffects){
    token.timedEffects=token.timedEffects.filter(effect=>!effect.privateTo||effect.privateTo===userId).map(effect=>({...effect,
     sourceId:visibleIds.has(effect.sourceId)?effect.sourceId:'hidden',expires:undefined}));
   }
   if(token.statusEffects)token.statusEffects=token.statusEffects.map(effect=>({...effect,saveDC:undefined,
    sourceId:visibleIds.has(effect.sourceId)?effect.sourceId:'hidden'}));
  }
  delete scene.lair;
  delete scene.alarm;
  for(const floor of [scene,...(scene.floors??[])])floor.explored=personalExploration(floor,userId);
 }
 if(view.combat.tactics){
  const tactics=view.combat.tactics,visible=view.scenes[0].tokens;
  const own=(id:string)=>visible.some(t=>t.id===id&&t.ownerId===userId);
  const seen=(id:string)=>visible.some(t=>t.id===id);
  for(const id of Object.keys(tactics.ready??{}))if(!own(id))delete tactics.ready![id];
  for(const id of Object.keys(tactics.readyWeapon??{}))if(!own(id))delete tactics.readyWeapon![id];
  for(const id of Object.keys(tactics.hidden??{}))if(!own(id))delete tactics.hidden![id];
  if(tactics.surprised)tactics.surprised=tactics.surprised.filter(seen);
  if(tactics.weaponUsed&&!seen(tactics.weaponUsed))delete tactics.weaponUsed;
  if(tactics.disengaged&&!seen(tactics.disengaged))delete tactics.disengaged;
  for(const map of [tactics.cover,tactics.help,tactics.grapples])for(const [id,value] of Object.entries(map??{}))
   if(!seen(id)||typeof value==='string'&&!seen(value))delete map![id];
 }
 view.combat.currentTokenId=!state.combat.lair?.window&&!state.combat.legendary?.window&&view.scenes[0].tokens.some(t=>t.id===state.combat.order[state.combat.turn])?state.combat.order[state.combat.turn]:null;
 const next=nextCombatToken(state,state.scenes.find(s=>s.id===state.activeScene)!);
 view.combat.nextTokenId=view.combat.currentTokenId&&view.scenes[0].tokens.some(t=>t.id===next&&t.ownerId===userId)?next:null;
 view.combat.order=view.combat.order.filter(id=>view.scenes[0].tokens.some(t=>t.id===id));
 if(view.combat.deathSavePending!==view.combat.currentTokenId)delete view.combat.deathSavePending;
 if(view.combat.effects){
  const visibleIds=new Set(view.scenes[0].tokens.map(token=>token.id));
  view.combat.effects=view.combat.effects.filter(effect=>(!effect.privateTo||effect.privateTo===userId)&&visibleIds.has(effect.actorId)).map(effect=>{
   const targetIds=effect.targetIds.filter(id=>visibleIds.has(id));
   const masked=!effect.area&&effect.targetIds.length>0&&!visibleIds.has(effect.targetIds[0]);
   const visual=effect.visual&&{...effect.visual,routes:effect.visual.routes?.filter(id=>visibleIds.has(id)),
    toZ:masked?effect.visual.fromZ:effect.visual.toZ};
   return {...effect,visual,targetIds,to:masked?effect.from:effect.to,results:effect.results.filter(result=>visibleIds.has(result.id))};
  });
 }
 view.combat.turn=Math.max(0,view.combat.order.indexOf(state.combat.order[state.combat.turn]));
 return view;
}
