import {finisherClasses} from './finishers';
import {regionSchema} from './region';
import {sceneLightingSchema,timeOfDaySchema} from './lighting';
import {assetPathPattern,isBuiltInSound} from './assets';
import {mapDocumentSchema,mapImagePath} from './map-document';
import {maxMapSide} from './map-space';
import {maxMacros} from './macros';
import { z } from 'zod';
import {effectKinds} from './timed-effects';
import {visualStyles,visualTones} from './combat-visuals';
const name=z.string().trim().min(1).max(100);
const number=z.number().finite().min(-1_000_000).max(1_000_000);
const safeKey=z.string().regex(/^[\p{L}\p{N}_ -]{1,40}$/u).refine(k=>!['__proto__','constructor','prototype'].includes(k));
const dictionary=z.record(safeKey,number).refine(v=>Object.keys(v).length<=40,'Не более 40 характеристик');
const face=z.object({label:z.string().min(1).max(24),value:number,symbols:dictionary.optional()});
export const systemSchema=z.object({id:name,name,subtitle:z.string().max(200),formula:z.string().min(1).max(300),attributes:z.array(name).max(40),dice:z.array(z.object({id:z.string().regex(/^[a-zA-Z0-9_-]{1,32}$/),name,faces:z.array(face).min(2).max(1000)})).max(30).refine(d=>new Set(d.map(x=>x.id)).size===d.length,'Идентификаторы костей должны различаться'),cancellations:z.array(z.tuple([safeKey,safeKey])).max(30)});
const deathSavesSchema=z.object({status:z.enum(['dying','stable','dead']),successes:z.number().int().min(0).max(2),failures:z.number().int().min(0).max(2),recoveryHours:z.number().int().min(1).max(4).optional()});
export const macroSchema=z.object({id:name,name,formula:z.string().min(1).max(300)});
const tokenMacrosSchema=z.array(z.union([z.object({id:name,removed:z.literal(true)}),macroSchema])).max(maxMacros*2)
 .refine(macros=>new Set(macros.map(macro=>macro.id)).size===macros.length,'Повторяющиеся идентификаторы макросов');
export const inventoryItemSchema=z.object({
 description:z.string().max(1000).optional(),
 id:z.string().uuid(),name,quantity:z.number().int().min(1).max(9999),
 weight:z.number().min(0).max(100000).optional(),price:z.number().int().min(0).max(100000000).optional(),
 magic:z.object({secret:z.string().max(1000).optional(),identified:z.boolean(),requiresBond:z.boolean(),bonded:z.boolean(),charges:z.number().int().min(0).max(100),max:z.number().int().min(0).max(100),refresh:z.enum(['short','long','none'])}).optional(),
 equipmentId:name.optional(),kind:z.enum(['item','gear','consumable']),equipped:z.boolean().optional(),
 healing:z.number().int().min(0).max(1_000_000).optional(),potion:z.enum(['healing','greater','superior','supreme']).optional(),
});
const coins=z.number().int().min(0).max(1_000_000_000);
export const treasurySchema=z.object({
 coins,ammunition:z.boolean(),stores:z.array(z.object({id:z.string().uuid(),name,merchant:z.boolean(),open:z.boolean(),coins,items:inventoryItemSchema.array().max(100)})).max(40)
});
const slotsSchema=z.record(z.string(),z.number().int().min(0).max(100));
export const originSchema=z.object({
 method:z.enum(['manual','standard','points','rolled']).default('manual'),background:z.string().trim().max(160).default(''),
 languages:z.string().trim().max(350).default(''),proficiencies:z.string().trim().max(600).default(''),
 trained:z.array(name).max(18).default([]),expertise:z.array(name).max(18).default([]),
 gear:z.array(name).max(25).default([]),
});
export const guardianChoicesSchema=z.object({exempt:name.array().max(200).optional(),damageType:z.enum(['radiant','necrotic']).optional()}).strict();
const zoneShape=z.enum(['sphere','cube']).optional();
const zoneAltitude=z.number().min(-1000).max(1000).optional();
export const magicZoneSchema=z.object({id:name,name,floorId:name,x:number,y:number,follow:z.boolean(),radius:z.number().positive().max(1000),height:z.number().positive().max(1000),spellLevel:z.number().int().min(0).max(9).optional(),
 shape:zoneShape,altitude:zoneAltitude,
 pulse:z.object({slot:z.number().int().min(2).max(9),dc:z.number().int().min(1).max(1000),privateTo:name.optional(),
  disabled:z.boolean().optional(),exempt:guardianChoicesSchema.shape.exempt,damageType:guardianChoicesSchema.shape.damageType,damage:z.number().int().min(0).max(1000000).optional(),
  castTurn:z.string().max(160).optional(),entryTurn:z.string().max(160).optional(),entered:name.array().max(200).optional()}).optional()});
const damageTypeSchema=z.enum(['acid','bludgeoning','cold','fire','force','lightning','necrotic','piercing','poison','psychic','radiant','slashing','thunder']);
export const customPowerSchema=z.object({
 id:z.string().uuid(),name,description:z.string().max(6000),
 kind:z.enum(['attack','save','heal','utility']),cost:z.enum(['action','bonus','reaction']),
 formula:z.string().trim().max(100),damageType:damageTypeSchema.default('force'),range:z.number().min(0).max(100000),
 shape:z.enum(['sphere','cone','line','cube']).optional(),size:z.number().min(1).max(2000).optional(),
 ability:z.enum(['str','dex','con','int','wis','cha']).optional(),dc:z.number().int().min(1).max(100).default(15),
 attackBonus:z.number().int().min(-100).max(100).optional(),melee:z.boolean().optional(),halfOnSave:z.boolean().optional(),
 condition:z.string().trim().max(40).optional(),rounds:z.number().int().min(1).max(10000).optional(),repeatSave:z.boolean().optional(),
 spellLevel:z.number().int().min(0).max(9).optional(),concentration:z.boolean().optional(),verbal:z.boolean().optional(),
 uses:z.number().int().min(1).max(100).optional(),recharge:z.enum(['long','short']).optional(),
});
const frozenAction=z.object({
 id:name,name,description:z.string().max(20000),originalDescription:z.string().max(20000).optional(),
 cost:z.enum(['action','bonus','reaction']),kind:z.enum(['attack','save','heal','utility']),
 range:number,normalRange:number.optional(),radius:number.optional(),shape:z.enum(['sphere','cube','cone','line','cylinder']).optional(),
 width:number.optional(),centered:z.boolean().optional(),spreadsAroundCorners:z.boolean().optional(),melee:z.boolean().optional(),
 attackBonus:number.optional(),saveAbility:name.optional(),saveDC:number.optional(),checkBonus:number.optional(),halfOnSave:z.boolean().optional(),repeatSave:z.boolean().optional(),
 targetLimit:z.number().int().min(1).max(12).optional(),targetsPerSlot:z.number().int().min(1).max(5).optional(),
 damage:z.array(z.object({dice:z.string().max(300),type:name})).max(20),condition:name.optional(),effect:name,
 verbal:z.boolean().optional(),castMinutes:z.number().int().nonnegative().optional(),level:z.number().int().min(0).max(9),concentration:z.boolean().optional(),durationRounds:number.optional(),automated:z.boolean(),
});
const frozenCast=frozenAction.extend({sequence:frozenAction.array().max(15).optional()});
export const tokenSchema=z.object({
 legendaryMax:z.number().int().min(1).max(10).optional(),
 customPowers:customPowerSchema.array().max(30).optional(),
 shieldLevel:z.number().int().min(1).max(9).optional(),
 legendaryResistance:z.number().int().min(0).max(10).optional(),magicResistance:z.boolean().optional(),
 timedEffects:z.array(z.object({id:name,kind:z.enum(effectKinds),name,sourceId:name,concentration:z.boolean(),privateTo:name.optional(),speedPenalty:z.number().min(0).max(1000).optional(),
  spellId:name.optional(),spellLevel:z.number().int().min(0).max(9).optional(),
  expires:z.object({at:z.enum(['start','end']),tokenId:name,skip:z.boolean().optional()}).optional()})).max(100).optional(),
 readiedSpell:z.object({action:frozenCast,trigger:z.string().max(200),privateTo:name.optional()}).optional(),
 spellZone:magicZoneSchema.optional(),magicDuration:z.number().min(0).max(1000000).optional(),mark:name.optional(),summonedBy:name.optional(),summonSpell:name.optional(),
 invocations:name.array().max(8).optional(),boon:name.optional(),favored:name.array().max(3).optional(),
 classSpells:z.record(safeKey,name.array().max(100)).optional(),preparedClasses:name.array().max(12).optional(),spentDiceByClass:z.record(safeKey,z.number().int().min(0).max(20)).optional(),
 levels:z.record(z.string().regex(/^(barbarian|bard|cleric|druid|fighter|monk|paladin|ranger|rogue|sorcerer|warlock|wizard)$/),z.number().int().min(1).max(20)).optional(),
 pact:z.object({level:z.number().int().min(1).max(5),max:z.number().int().min(1).max(4),spent:z.number().int().min(0).max(4)}).optional(),
 restedMaxHp:z.number().int().positive().optional(),reward:z.number().int().min(0).max(1000000).optional(),exhaustion:z.number().int().min(0).max(6).optional(),
 torch:z.number().min(0).max(60).optional(),darkvision:z.number().min(0).max(1000).optional(),
 inspirationMinutes:z.number().min(0).max(10).optional(),
 origin:originSchema.optional(),scores:z.record(safeKey,z.number().int().min(1).max(30)).optional(),baseScores:z.record(safeKey,z.number().int().min(1).max(30)).optional(),
 rage:z.object({rounds:z.number().int().min(1).max(10),active:z.boolean()}).optional(),
 reckless:z.boolean().optional(),flurry:z.number().int().min(0).max(2).optional(),inspirationDie:z.union([z.literal(6),z.literal(8),z.literal(10),z.literal(12)]).optional(),
 wildShape:z.object({name,hp:z.number().int().min(0).max(1000),maxHp:z.number().int().min(1).max(1000),hours:z.number().min(0).max(10)}).optional(),
 lastStrike:z.object({target:name,critical:z.boolean(),melee:z.boolean(),sneak:z.boolean(),damageType:name}).optional(),
 sneakUsed:z.boolean().optional(),stunnedBy:name.optional(),turned:z.number().int().min(1).max(10).optional(),
 xp:z.number().int().min(0).max(100000000).optional(),canPrepare:z.boolean().optional(),spellbook:name.array().max(400).optional(),alwaysPrepared:name.array().max(50).optional(),
 feats:name.array().max(30).optional(),
 purse:coins.optional(),
 naturalAttack:z.object({name,reach:number,attack:number,damage:z.array(z.object({dice:z.string().max(300),type:name})).max(10)}).optional(),
 claimable:z.boolean().optional(),reserve:name.optional(),
 expended:z.record(z.string().regex(/^(?:legendary-resistance|monster:\d+|(?:spell|class|custom):[a-z0-9-]+)$/),z.object({
  spent:z.number().int().min(1).max(100),recharge:z.union([z.literal('rest'),z.number().int().min(1).max(6)]).optional(),
 })).optional(),
 inventory:inventoryItemSchema.array().max(100).refine(items=>new Set(items.map(item=>item.id)).size===items.length,'Повторяющийся предмет').optional(),
 spentHitDice:z.number().int().min(0).max(30).optional(),
 recoveryWait:z.number().min(0).max(24).optional(),hoursSinceLongRest:z.number().min(0).max(24).optional(),shortRest:z.boolean().optional(),
 lastRecovery:z.object({name,roll:z.lazy(()=>rollSchema).optional(),healed:z.number().nonnegative()}).optional(),
 creatureType:name.optional(),conditionImmunities:name.array().max(40).optional(),
 maxSpellSlots:slotsSchema.optional(),
 floorId:name.optional(),altitude:z.number().min(0).max(1000).optional(),canFly:z.boolean().optional(),macros:tokenMacrosSchema.optional(),deathSaves:deathSavesSchema.optional(),deathSaveMode:z.enum(['auto','character','monster']).optional(),medicineBonus:number.nullish(),portraitAsset:z.string().regex(assetPathPattern).nullish(),modelAsset:z.string().regex(assetPathPattern).nullish(),modelHeight:z.number().min(.1).max(20).nullish(),creatureSize:z.enum(['tiny','small','medium','large','huge','gargantuan']).optional(),modelId:z.string().max(60).optional(),id:name,name,x:z.number().min(0).max(maxMapSide),y:z.number().min(0).max(maxMapSide),color:z.string().regex(/^#[0-9a-fA-F]{6}$/),portrait:z.enum(['ranger','warrior','mage','enemy','custom']),hp:number,maxHp:z.number().min(1).max(1_000_000),armor:number,initiative:number,hidden:z.boolean(),ownerId:z.string().max(200).nullable(),attributes:dictionary,conditions:z.array(z.string().max(40)).max(20),notes:z.string().max(6000),traits:z.array(z.string().max(200)).max(100).optional(),speed:z.number().min(0).max(10000).optional(),swimSpeed:z.number().min(0).max(10000).optional(),vision:z.number().min(0).max(10000).optional(),faction:z.enum(['party','hostile','neutral']).optional(),level:z.number().int().min(1).max(30).optional(),species:z.string().max(100).optional(),subraceId:name.optional(),classId:z.string().max(100).optional(),subclassId:name.optional(),monsterId:z.string().max(100).optional(),abilities:z.array(z.string().max(100)).max(500).optional(),spellSlots:slotsSchema.optional(),attackBonus:number.optional(),spellAttackBonus:number.optional(),attackRange:z.number().min(0).max(10000).optional(),damage:z.string().max(100).optional(),saveDC:z.number().int().min(1).max(50).optional(),saves:dictionary.optional(),resistances:z.array(name).max(30).optional(),immunities:z.array(name).max(30).optional(),vulnerabilities:z.array(name).max(30).optional(),concentration:z.string().max(100).nullable().optional(),tempHp:z.number().min(0).max(1000000).optional(),statusEffects:z.array(z.object({id:name,condition:name,sourceId:name,rounds:z.number().int().min(0).max(10000),concentration:z.boolean(),saveAbility:z.string().optional(),saveDC:z.number().optional(),manual:z.boolean().optional(),spellId:name.optional(),spellLevel:z.number().int().min(0).max(9).optional()})).max(100).optional(),shieldUntilTurn:z.boolean().optional()});
const drawing=z.object({id:name,kind:z.enum(['line','circle','fog','reveal']),x:z.number().min(0).max(maxMapSide),y:z.number().min(0).max(maxMapSide),x2:z.number().min(0).max(maxMapSide),y2:z.number().min(0).max(maxMapSide),color:z.string().regex(/^#[0-9a-fA-F]{6}$/)});
const baseSceneSchema=z.object({
 darkness:z.boolean().optional(),night:z.boolean().optional(),
 privateStats:z.object({hp:z.boolean(),armor:z.boolean(),abilities:z.boolean()}).optional(),
 rememberFog:z.boolean().optional(),
 explored:z.array(z.object({
  viewer:z.string().max(200).nullable(),
  bitmap:z.string().max(10924).regex(/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/),
 })).max(200).optional(),
 surfaceOnly:z.boolean().optional(),mapFit:z.enum(['cover','contain']).optional(),lighting:sceneLightingSchema.optional(),mapData:mapDocumentSchema.optional(),mapRevision:z.number().int().nonnegative().optional(),id:name,name,subtitle:z.string().max(200),map:mapImagePath,grid:z.enum(['square','hex','none']),gridSize:z.number().int().min(20).max(150),distance:z.number().min(0.1).max(1000),unit:z.string().min(1).max(10),fog:z.boolean(),tokens:z.array(tokenSchema).max(200),drawings:z.array(drawing).max(500),visionMode:z.enum(['shared','owned','manual']).optional(),walls:z.array(z.object({id:name,x1:z.number().min(0).max(maxMapSide),y1:z.number().min(0).max(maxMapSide),x2:z.number().min(0).max(maxMapSide),y2:z.number().min(0).max(maxMapSide),open:z.boolean(),kind:z.enum(['wall','door','window']).optional(),blocksVision:z.boolean().optional(),blocksMovement:z.boolean().optional(),source:z.literal('map').optional()})).max(6000).optional()});
const floorCoordinates=z.object({floorId:name,x:z.number().min(0).max(maxMapSide),y:z.number().min(0).max(maxMapSide)});
export const floorMetadataSchema=z.object({id:name.refine(id=>id!=='ground','Этот идентификатор зарезервирован'),name,elevation:z.number().min(-10000).max(10000),offsetX:z.number().min(-maxMapSide).max(maxMapSide),offsetY:z.number().min(-maxMapSide).max(maxMapSide),surfaceOnly:z.boolean().optional()});
export const floorZoneSchema=floorCoordinates.extend({source:name.optional(),spellId:name.optional(),tone:z.enum(visualTones).optional(),temporary:z.boolean().optional(),difficult:z.boolean().optional(),shape:zoneShape,altitude:zoneAltitude,
 id:name,name,radius:z.number().min(.1).max(1000),height:z.number().min(.1).max(1000),active:z.boolean()});
export const floorLinkSchema=z.object({id:name,name,from:floorCoordinates,to:floorCoordinates,cost:z.number().min(.1).max(10000),oneWay:z.boolean(),openRadius:z.number().min(1).max(2000).optional()});
export const groundFloorSchema=z.object({groundName:name,surfaceOnly:z.boolean()});
const floorSchema=baseSceneSchema.omit({id:true,name:true,subtitle:true,tokens:true}).extend(floorMetadataSchema.shape);
export const alarmSchema=z.object({name,value:z.number().int().min(0).max(12),max:z.number().int().min(1).max(12),reserve:z.string().trim().max(80).optional(),startCombat:z.boolean()});
export const sceneSchema=baseSceneSchema.extend({alarm:alarmSchema.optional(),lair:z.object({actorId:name,cards:z.string().uuid().array().max(20)}).optional(),groundName:name.optional(),referenceImage:z.union([z.literal('/maps/tower-reference.png'),mapImagePath]).optional(),floors:floorSchema.array().max(20).optional(),floorLinks:floorLinkSchema.array().max(100).optional(),floorZones:floorZoneSchema.array().max(240).optional()});
export const journalSchema=z.object({
 id:name,title:name,body:z.string().max(16000),public:z.boolean(),
 related:z.object({sceneId:name,tokenId:name.optional()}).optional(),
 marker:z.object({sceneId:name,floorId:name,x:z.number().min(0).max(maxMapSide),y:z.number().min(0).max(maxMapSide)}).optional(),
 recipientId:z.string().min(1).max(200).optional(),
 category:z.enum(['note','clue','quest','recap','completed']).optional(),
 image:z.string().regex(assetPathPattern).optional(),presentation:z.string().uuid().optional(),
});
export const rollSchema=z.object({formula:z.string(),total:z.number(),symbols:z.record(z.string(),z.number()),groups:z.array(z.object({notation:z.string(),total:z.number(),successes:z.boolean(),selection:z.enum(['advantage','disadvantage']).optional(),items:z.array(z.object({value:z.number(),label:z.string(),dropped:z.boolean().optional(),rerolled:z.boolean().optional(),exploded:z.boolean().optional(),symbols:z.record(z.string(),z.number()).optional()}))}))});
export const maxCheckRequests=100;
const checkDifficultySchema=z.object({value:number,comparison:z.enum(['gte','lte']),public:z.boolean()});
export const verdictSchema=z.object({outcome:z.enum(['success','cost','failure']),note:z.string().trim().max(600).optional(),audience:z.enum(['gm','owner','all'])});
const checkCircumstance=z.enum(['advantage','disadvantage']).optional();
const checkFields={contest:z.boolean().optional(),passive:z.boolean().optional(),mode:z.enum(['personal','all','blind','secret']).optional(),group:z.boolean().optional(),attribute:name,formula:z.string().trim().min(1).max(300),difficulty:checkDifficultySchema.optional()};
export const newCheckSchema=z.object({
 ...checkFields,id:z.string().uuid().optional(),
 targets:z.array(z.object({sceneId:name,tokenId:name,attribute:name.optional(),circumstance:checkCircumstance,modifier:number.optional()})).min(1).max(200),
});
export const checkRequestSchema=z.object({
 ...checkFields,id:z.string().uuid(),createdAt:z.number().int().nonnegative(),closed:z.boolean().optional(),
 dice:systemSchema.shape.dice.optional(),cancellations:systemSchema.shape.cancellations.optional(),
 participants:z.array(z.object({
  id:z.string().uuid(),name,ownerId:tokenSchema.shape.ownerId,modifier:number,formula:z.string().min(1).max(300).optional(),
  tokenId:name.optional(),sceneId:name.optional(),attribute:name.optional(),circumstance:checkCircumstance,submitted:z.boolean().optional(),revealedTo:name.optional(),verdict:verdictSchema.optional(),
  result:z.object({roll:rollSchema,total:z.number()}).optional(),
 })).min(1).max(200),
});
export const rulingInput=z.object({
 title:z.string().trim().min(1).max(240),actor:name,target:name,
 scope:z.enum(['once','scene','session','campaign']).default('once'),verdict:verdictSchema,
 health:number.int().default(0),condition:z.string().trim().max(40).default(''),
 conditionMode:z.enum(['apply','remove']).optional(),conditionRounds:z.number().int().min(1).max(10000).optional(),
 resource:z.enum(['actions','bonus','reactions','movement']).optional(),refund:z.boolean().default(false),
 slot:z.number().int().min(1).max(9).optional(),item:z.string().uuid().optional(),
 move:z.object({x:z.number().min(0).max(maxMapSide),y:z.number().min(0).max(maxMapSide)}).optional(),
});
export const rulingRecord=z.object({
 id:z.string().uuid(),createdAt:z.number().int().nonnegative(),sceneId:name,actor:name,actorName:name,
 ownerId:tokenSchema.shape.ownerId,title:rulingInput.shape.title,
 decision:rulingInput.optional(),closed:z.boolean().optional(),proposal:z.boolean().optional(),
});
const battlePoint=z.object({x:z.number(),y:z.number()});
export const adjudicationSchema=z.object({
 targetId:name.optional(),roll:z.enum(['normal','advantage','disadvantage']).optional(),
 attack:z.enum(['hit','miss','critical']).optional(),save:z.enum(['pass','fail']).optional(),
 armor:z.number().int().min(-100).max(1000).optional(),dc:z.number().int().min(0).max(1000).optional(),
 damage:z.number().int().min(0).max(1_000_000).optional(),free:z.boolean().optional(),
}).strict();
const combatVisualSchema=z.object({style:z.enum(visualStyles),tone:z.enum(visualTones),count:z.number().int().min(1).max(12).optional(),
 routes:name.array().max(12).optional(),fromZ:number.optional(),toZ:number.optional()});
const effectSchema=z.object({castMinutes:z.number().int().nonnegative().optional(),clockApplied:z.boolean().optional(),privateTo:name.optional(),floorId:name.optional(),id:name,name,kind:name,actorId:name,targetIds:z.array(name),from:battlePoint,to:battlePoint,radius:z.number(),area:z.object({shape:z.enum(['sphere','cylinder','cone','line','cube']),origin:battlePoint,size:z.number().min(0),spreadsAroundCorners:z.boolean().optional(),points:z.array(battlePoint).min(3).max(4).optional()}).optional(),color:z.string(),visual:combatVisualSchema.optional(),createdAt:z.number(),results:z.array(z.object({id:name,hit:z.boolean(),amount:z.number(),finisher:z.enum(finisherClasses).optional(),saved:z.boolean().optional(),critical:z.boolean().optional(),warded:z.boolean().optional(),detail:z.string().max(100).optional(),rolls:z.array(rollSchema)}))});
const hitSpellSchema=z.object({id:name,name,level:z.number().int().min(0).max(9).optional(),concentration:z.boolean().optional(),condition:name.optional(),saveAbility:name.optional(),
 saveDC:number.optional(),durationRounds:number.optional(),repeatSave:z.boolean().optional()});
export const resistancePromptSchema=z.object({id:z.string().uuid(),effect:effectSchema,
 hits:z.array(z.object({targetId:name,fail:number,pass:number,half:z.boolean(),rolls:rollSchema.array(),spell:hitSpellSchema})).min(1).max(200)});
export const shieldPromptSchema=z.object({
 id:z.string().uuid(),targetId:name,slots:z.number().int().min(1).max(9).array().max(9),
 pending:z.object({
  effect:effectSchema,
  hits:z.array(z.object({
   strike:tokenSchema.shape.lastStrike,targetId:name,blocks:z.boolean(),damage:z.number().nonnegative(),critical:z.boolean(),knockout:z.boolean(),rolls:rollSchema.array(),
   spell:hitSpellSchema.optional(),
  })).min(1).max(15),
 }).optional(),
});
const responsePoint=battlePoint.extend({floorId:name.optional(),altitude:number.optional()});
export const interruptSchema=z.object({
 id:z.string().uuid(),kind:z.enum(['counter','strike']),actorId:name,targetId:name,slots:z.array(z.number().int().min(3).max(9)),label:name,
 cast:z.object({action:frozenCast,targetIds:name.array().max(200),point:responsePoint.optional(),prepareText:z.string().max(200).optional(),adjudication:adjudicationSchema.optional(),dispelZoneId:name.optional(),
  spellChoice:z.enum(['blinded','deafened']).optional(),guardians:guardianChoicesSchema.optional(),
  privateTo:name.optional(),knockout:z.boolean(),stack:z.array(z.object({id:name,level:z.number().int().min(0).max(9),passed:name.array().max(200)})).min(1).max(201)
 }).optional(),
 travel:z.object({to:responsePoint,cost:number,points:battlePoint.array().max(201).optional(),segment:z.number().int().min(0).max(200).optional(),
  stops:z.array(z.object({actor:name,at:battlePoint,cost:number,segment:z.number().int().min(0).max(200).optional()})).max(200)}).optional(),
});
export const tacticsSchema=z.object({
 weaponUsed:name.optional(),disengaged:name.optional(),surprised:name.array().max(200).optional(),hidden:z.record(name,number).optional(),
 help:z.record(name,name).optional(),grapples:z.record(name,name).optional(),
 ready:z.record(name,z.string().max(200)).optional(),readyWeapon:z.record(name,z.boolean()).optional(),cover:z.record(name,z.union([z.literal(2),z.literal(5)])).optional(),
});
const combatSchema=z.object({legendary:z.object({spent:z.record(name,z.number().int().min(0).max(10)),window:z.object({after:name,used:name.array().max(200)}).optional()}).optional(),tactics:tacticsSchema.optional(),surged:z.boolean().optional(),spellTurn:z.record(z.string(),z.enum(['bonus','other'])).optional(),active:z.boolean(),round:z.number().int().min(1).max(10000),turn:z.number().int().min(0).max(200),order:z.array(name).max(200),encounterId:z.string().uuid().optional(),movement:z.record(z.string(),z.number()).optional(),actions:z.record(z.string(),z.boolean()).optional(),bonus:z.record(z.string(),z.boolean()).optional(),reactions:z.record(z.string(),z.boolean()).optional(),dash:z.record(z.string(),z.number()).optional(),dashUses:z.record(name,z.number().int().min(0).max(20)).optional(),attacksRemaining:z.record(z.string(),z.number()).optional(),effects:z.array(effectSchema).max(40).optional(),currentTokenId:z.string().nullable().optional(),deathSavePending:name.optional()});
const combatWithLairSchema=combatSchema.extend({lair:z.object({round:z.number().int().min(1).max(10000),window:z.enum(['start-combat','start-turn','end-round']).optional(),
 last:z.object({id:z.string().uuid(),round:z.number().int().min(1).max(10000)}).optional()}).optional()});
const undoSchema=z.object({rulingId:z.string().uuid().optional(),sceneId:name,combat:combatWithLairSchema,tokens:tokenSchema.array().max(200)});
export const partySchema=z.object({
 home:name,members:z.array(z.object({userId:name,id:name,sceneId:name})).max(200),
 battles:z.array(z.object({sceneId:name,combat:combatWithLairSchema,combatUndo:undoSchema.optional(),interrupt:interruptSchema.optional(),shieldPrompt:shieldPromptSchema.optional(),resistancePrompt:resistancePromptSchema.optional()})).max(50)
});
export const recordSchema=z.object({
 id:z.string().uuid(),name,type:z.enum(['npc','trap','lock','cache','clue','monster','item','ability','spell','legendary','lair','table']),
 body:z.string().max(6000),formula:z.string().trim().max(100).default(''),dc:z.number().int().min(1).max(100).default(15),skill:name.default('Анализ'),searchSkill:name.default('Внимательность'),
 hp:z.number().int().min(1).max(9999).default(10),armor:z.number().int().min(0).max(99).default(12),
 initiative:z.number().int().min(-30).max(99).default(0),bonus:z.number().int().min(-20).max(99).default(3),
 reward:z.number().int().min(0).max(1000000).default(0),creature:name.default('humanoid'),
 motive:z.string().max(300).optional(),attitude:z.string().max(100).optional(),promises:z.string().max(1000).optional(),
 found:z.boolean().optional(),done:z.boolean().optional(),
 power:customPowerSchema.omit({id:true,name:true,description:true}).optional(),damageType:damageTypeSchema.optional(),
 saveAbility:z.enum(['str','dex','con','int','wis','cha']).optional(),halfOnSave:z.boolean().optional(),allowRepeat:z.boolean().optional(),
 alarmOnFailure:z.number().int().min(0).max(12).optional()
});
export const workshopSchema=z.object({cards:recordSchema.array().max(300),log:z.string().max(500).array().max(40),minutes:z.number().int().nonnegative(),watch:z.string().max(150)});
export const combatRulesSchema=z.object({opportunity:z.boolean().optional(),counterspell:z.boolean().optional(),
 shield:z.boolean().optional(),deathSaveOnPass:z.boolean().optional(),zoneTriggers:z.boolean().optional(),legendaryResistance:z.boolean().optional()}).strict();
export const stateSchema=z.object({
 optionalRules:z.object({feats:z.boolean(),multiclass:z.boolean()}).optional(),
 combatRules:combatRulesSchema.optional(),
 workshop:workshopSchema.optional(),
 groups:partySchema.optional(),
 timeOfDay:timeOfDaySchema.optional(),
 candidates:tokenSchema.array().max(100).optional(),treasury:treasurySchema.optional(),interrupt:interruptSchema.optional(),shieldPrompt:shieldPromptSchema.optional(),resistancePrompt:resistancePromptSchema.optional(),
 rulings:rulingRecord.array().max(100).optional(),
 combatUndo:undoSchema.optional(),
 region:regionSchema.optional(),checks:checkRequestSchema.array().max(maxCheckRequests).optional(),system:systemSchema,activeScene:name,scenes:z.array(sceneSchema).min(1).max(50),journal:z.array(journalSchema).max(100),macros:z.array(macroSchema).max(maxMacros),combat:combatWithLairSchema,paused:z.boolean(),ambience:z.string().max(64).refine(v=>isBuiltInSound(v)||assetPathPattern.test(v),'Неизвестный звук'),ambienceName:z.string().max(100).optional(),ambienceStartedAt:z.number().int().nonnegative().optional()}).superRefine((v,ctx)=>{
 for(const scene of v.scenes){
  const floorIds=new Set(['ground',...(scene.floors??[]).map(floor=>floor.id)]);
  if(floorIds.size!==(scene.floors?.length??0)+1||scene.tokens.some(t=>t.floorId&&!floorIds.has(t.floorId)))ctx.addIssue({code:'custom',message:'Неверный этаж карты или персонажа'});
  if(scene.floorZones?.some(zone=>!floorIds.has(zone.floorId)))ctx.addIssue({code:'custom',message:'Этаж зоны не найден'});
  if(scene.floorLinks?.some(link=>link.from.floorId===link.to.floorId||!floorIds.has(link.from.floorId)||!floorIds.has(link.to.floorId)))ctx.addIssue({code:'custom',message:'Переход должен соединять два существующих этажа'});
 }
 if(v.groups){
  const ids=new Set(v.scenes.map(s=>s.id));
  if(!ids.has(v.groups.home)||v.groups.battles.some(b=>!ids.has(b.sceneId)||b.sceneId===v.activeScene)||
   v.groups.members.some(m=>!v.scenes.find(s=>s.id===m.sceneId)?.tokens.some(t=>t.id===m.id&&t.ownerId===m.userId)))
   ctx.addIssue({code:'custom',message:'Сначала верните героев в основную группу'});
 }
 if(!v.scenes.some(s=>s.id===v.activeScene))ctx.addIssue({code:'custom',message:'Активная сцена не найдена'});
 for(const collection of [v.scenes,v.journal,v.macros,v.checks??[],...v.scenes.map(s=>s.tokens),...v.scenes.map(s=>s.drawings),...v.scenes.flatMap(s=>[s.floorLinks??[],s.floorZones??[],...(s.floors??[]).map(f=>f.drawings)])])if(new Set(collection.map(x=>x.id)).size!==collection.length)ctx.addIssue({code:'custom',message:'Повторяющиеся идентификаторы'});
});
