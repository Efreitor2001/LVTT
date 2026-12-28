import type {BattleAction,CombatEffect} from './combat-types';

export const visualStyles=['sigil','sight','ward','mend','rally','curse','veil','shape','gate','summon','grasp','bolt',
 'missiles','arrow','lance','chain','storm','fireball','ember-orb','meteor','fan','nova','pillar','flame-strike','moonbeam','mist','daggers','guardians',
 'wall','vines','fracture','tide','gust','slash','claw','hammer','stride','song','unravel'] as const;
export const visualTones=['steel','gold','ember','ice','storm','arcane','violet','spirit','venom','nature','water','stone','ash','prism'] as const;
export type VisualStyle=typeof visualStyles[number];
export type VisualTone=typeof visualTones[number];
export type VisualProfile={style:VisualStyle;tone:VisualTone};
export type CombatVisual=VisualProfile&{
 count?:number;routes?:string[];fromZ?:number;toZ?:number;
};

// The spell's described action selects its motion. Its material selects palette and particles.
const spellGroups:[VisualStyle,VisualTone,string][]=[
 ['arrow','venom','acid-arrow'],['bolt','venom','acid-splash'],
 ['ward','gold','aid death-ward sanctuary shield-of-faith warding-bond protection-from-evil-and-good'],
 ['ward','ice','shield mage-armor globe-of-invulnerability protection-from-energy resilient-sphere'],
 ['ward','arcane','alarm arcane-lock guards-and-wards contingency glyph-of-warding magic-circle private-sanctum warding'],
 ['ward','ash','antilife-shell antimagic-field nondetection mind-blank sequester'],
 ['ward','nature','barkskin protection-from-poison resistance'],['ward','stone','stoneskin'],
 ['ward','ember','fire-shield divine-favor'],['ward','water','water-breathing water-walk freedom-of-movement'],
 ['rally','gold','beacon-of-hope bless branding-smite enhance-ability guidance heroism true-strike'],
 ['rally','violet','false-life'],['rally','arcane','haste expeditious-retreat longstrider magic-weapon'],
 ['rally','nature','shillelagh awaken'],['rally','steel','jump'],['rally','prism','wish'],
 ['mend','spirit','cure-wounds heal mass-cure-wounds mass-heal prayer-of-healing regenerate spare-the-dying'],
 ['mend','gold','healing-word mass-healing-word revivify raise-dead resurrection true-resurrection'],
 ['mend','nature','goodberry lesser-restoration greater-restoration remove-curse reincarnate'],
 ['shape','nature','animal-shapes giant-insect polymorph shapechange true-polymorph'],
 ['shape','prism','alter-self disguise-self enlarge-reduce seeming arcane-hand'],
 ['shape','stone','flesh-to-stone meld-into-stone stone-shape fabricate'],
 ['shape','ash','gaseous-form simulacrum clone'],
 ['song','nature','animal-friendship animal-messenger speak-with-animals speak-with-plants'],
 ['song','gold','command divine-word zone-of-truth suggestion mass-suggestion enthrall'],
 ['song','violet','calm-emotions compulsion glibness hideous-laughter irresistible-dance vicious-mockery'],
 ['song','arcane','comprehend-languages magic-mouth message sending telepathic-bond tongues speak-with-dead'],
 ['curse','violet','antipathy-sympathy bane bestow-curse blight charm-person confusion dominate-beast dominate-monster dominate-person dream eyebite fear feeblemind geas'],
 ['curse','ash','blindness-deafness chill-touch contagion harm hunters-mark inflict-wounds modify-memory phantasmal-killer power-word-kill power-word-stun ray-of-enfeeblement sleep slow vampiric-touch weird'],
 ['grasp','ash','black-tentacles imprisonment maze'],['grasp','arcane','forcecage hold-monster hold-person mage-hand planar-binding telekinesis'],
 ['gate','violet','astral-projection banishment demiplane dimension-door etherealness gate plane-shift'],
 ['gate','arcane','blink misty-step passwall rope-trick teleport teleportation-circle word-of-recall'],
 ['gate','nature','transport-via-plants tree-stride'],['gate','gold','magnificent-mansion'],
 ['summon','nature','conjure-animals conjure-fey conjure-woodland-beings find-familiar'],
 ['summon','gold','conjure-celestial find-steed guardian-of-faith planar-ally'],
 ['summon','ash','animate-dead create-undead faithful-hound phantom-steed unseen-servant'],
 ['summon','arcane','animate-objects conjure-elemental conjure-minor-elementals instant-summons'],
 ['veil','violet','arcanists-magic-aura blur greater-invisibility illusion invisibility mirror-image mislead pass-without-trace'],
 ['veil','prism','hallucinatory-terrain illusory-script major-image minor-illusion mirage-arcane programmed-illusion project-image secret-chest silent-image'],
 ['sight','gold','augury commune detect-evil-and-good divination foresight true-seeing'],
 ['sight','nature','commune-with-nature detect-poison-and-disease find-the-path locate-animals-or-plants'],
 ['sight','arcane','arcane-eye clairvoyance contact-other-plane darkvision detect-magic detect-thoughts find-traps identify legend-lore locate-creature locate-object scrying see-invisibility'],
 ['sigil','gold','hallow heroes-feast purify-food-and-drink'],
 ['sigil','arcane','creation floating-disk gentle-repose knock magic-jar mending prestidigitation symbol thaumaturgy time-stop'],
 ['sigil','nature','create-food-and-water druidcraft'],['sigil','ice','tiny-hut'],
 ['bolt','ember','fire-bolt produce-flame heat-metal hellish-rebuke'],
 ['bolt','violet','eldritch-blast'],['arrow','gold','guiding-bolt'],['missiles','arcane','magic-missile'],
 ['fireball','ember','fireball'],['fireball','ice','freezing-sphere'],
 ['ember-orb','ember','delayed-blast-fireball flaming-sphere continual-flame'],['meteor','ember','meteor-swarm'],
 ['fan','ember','burning-hands'],['fan','ice','cone-of-cold'],['fan','prism','color-spray prismatic-spray'],
 ['fan','venom','poison-spray'],['lance','ice','ray-of-frost'],['lance','gold','sunbeam'],
 ['lance','venom','disintegrate'],['lance','violet','finger-of-death'],['lance','storm','lightning-bolt'],['lance','ember','scorching-ray'],
 ['chain','storm','chain-lightning shocking-grasp'],
 ['storm','storm','call-lightning storm-of-vengeance'],['storm','ice','ice-storm sleet-storm'],
 ['storm','venom','insect-plague'],['storm','water','control-weather'],
 ['pillar','gold','sacred-flame holy-aura daylight light'],['flame-strike','gold','flame-strike'],['moonbeam','ice','moonbeam'],
 ['mist','venom','cloudkill stinking-cloud'],['mist','ice','fog-cloud'],['mist','ash','darkness silence'],['mist','ember','incendiary-cloud'],
 ['daggers','steel','cloud-of-daggers blade-barrier'],['guardians','gold','spirit-guardians'],
 ['slash','ember','flame-blade'],['slash','arcane','arcane-sword spiritual-weapon'],
 ['nova','ash','circle-of-death forbiddance'],['nova','gold','sunburst'],['nova','storm','shatter thunderwave'],
 ['nova','prism','faerie-fire hypnotic-pattern dancing-lights'],
 ['wall','ember','wall-of-fire fire-storm'],['wall','ice','wall-of-ice'],['wall','arcane','wall-of-force'],
 ['wall','stone','wall-of-stone'],['wall','prism','prismatic-wall'],
 ['vines','nature','entangle plant-growth spike-growth wall-of-thorns'],['vines','ice','web'],
 ['fracture','stone','earthquake move-earth'],['tide','water','control-water create-or-destroy-water grease'],
 ['gust','ice','gust-of-wind wind-wall reverse-gravity'],['stride','ice','feather-fall fly levitate wind-walk spider-climb'],
 ['unravel','ice','counterspell dispel-magic dispel-evil-and-good'],
];
const spellProfile=new Map<string,VisualProfile>();
for(const [style,tone,keys] of spellGroups)for(const key of keys.split(' '))spellProfile.set(key,{style,tone});

export function spellVisual(id:string){return spellProfile.get(id);}

const damageTones:Partial<Record<string,VisualTone>>={
 fire:'ember',cold:'ice',lightning:'storm',thunder:'storm',radiant:'gold',necrotic:'ash',psychic:'violet',
 acid:'venom',poison:'venom',piercing:'steel',slashing:'steel',bludgeoning:'stone',force:'arcane',healing:'spirit',
};
const featureProfiles:Record<string,VisualProfile>={
 rage:{style:'rally',tone:'ember'},calm:{style:'unravel',tone:'ember'},reckless:{style:'slash',tone:'ember'},
 flurry:{style:'claw',tone:'steel'},stun:{style:'hammer',tone:'storm'},smite:{style:'pillar',tone:'gold'},
 sneak:{style:'slash',tone:'ash'},wind:{style:'mend',tone:'steel'},surge:{style:'rally',tone:'storm'},
 defense:{style:'ward',tone:'steel'},step:{style:'stride',tone:'ice'},slip:{style:'stride',tone:'ash'},
 cunning:{style:'stride',tone:'ash'},inspiration:{style:'song',tone:'gold'},'spend-inspiration':{style:'song',tone:'gold'},
 shape:{style:'shape',tone:'nature'},revert:{style:'shape',tone:'nature'},channel:{style:'nova',tone:'gold'},
 hands:{style:'mend',tone:'gold'},recovery:{style:'sigil',tone:'arcane'},awareness:{style:'sight',tone:'nature'},
 'create-slot':{style:'sigil',tone:'violet'},'convert-slot':{style:'unravel',tone:'violet'},eldritch:{style:'gate',tone:'violet'},
 grapple:{style:'grasp',tone:'steel'},escape:{style:'unravel',tone:'steel'},trip:{style:'hammer',tone:'steel'},
 shove:{style:'gust',tone:'steel'},dodge:{style:'ward',tone:'steel'},dash:{style:'stride',tone:'steel'},
 disengage:{style:'stride',tone:'ash'},hide:{style:'veil',tone:'ash'},help:{style:'rally',tone:'gold'},
 search:{style:'sight',tone:'gold'},ready:{style:'sigil',tone:'steel'},stand:{style:'rally',tone:'steel'},
};
export function featureVisual(id:string,fallback:VisualProfile={style:'sigil',tone:'gold'}){
 return Object.hasOwn(featureProfiles,id)?featureProfiles[id]:fallback;
}

function suppliedProfile(text:string,type:string|undefined,area:boolean,melee:boolean,attack:boolean):VisualProfile{
 const tone=(type?damageTones[type]:undefined)??'arcane';
 if(/\b(?:breath|exhales?)\b|дыхани[ея]|выдыхает/.test(text))return {style:'fan',tone};
 if(/teleport|portal|телепорт|портал/.test(text))return {style:'gate',tone};
 if(/\b(?:blade barrier|spinning blades?|whirling daggers?)\b|вращающ.{0,12}(?:клинк|кинжал)/.test(text))return {style:'daggers',tone};
 if(/tentacles?|grapple|щупаль|схватыва/.test(text))return {style:'grasp',tone};
 if(/summon|призыва/.test(text))return {style:'summon',tone};
 if(/cloud|mist|vapou?r|туман|облак/.test(text))return {style:'mist',tone};
 if(/ice crystals|lightning|молни/.test(text))return {style:area?'storm':'chain',tone};
 if(/heal|regain.{0,25}hit points|лечит|восстанов.{0,18}хит/.test(text))return {style:'mend',tone:'spirit'};
 if(/shield|barrier|protect|щит|барьер|защит/.test(text))return {style:'ward',tone};
 if(/charm|frighten|hypnot|испуг|очаров|прокля/.test(text))return {style:'curse',tone:'violet'};
 if(/arrow|crossbow|javelin|стрел|арбалет|дротик/.test(text))return {style:'arrow',tone};
 if(/\b(?:bite|claw|talon|fang|sting)\b|укус|когт|жало/.test(text))return {style:'claw',tone};
 if(/\b(?:ray|beam|lines?)\b|луч/.test(text))return {style:'lance',tone};
 if(melee)return {style:type==='bludgeoning'?'hammer':'slash',tone:tone==='arcane'?'steel':tone};
 if(area)return {style:tone==='ember'?'fireball':'nova',tone};
 if(attack)return {style:tone==='steel'?'arrow':'bolt',tone};
 return {style:type?'nova':'sigil',tone};
}

export function actionVisual(action:BattleAction):VisualProfile{
 const stock=action.id.startsWith('spell:')&&spellVisual(action.id.slice(6));
 if(stock)return stock;
 if(action.kind==='heal')return {style:'mend',tone:'spirit'};
 if(action.id==='first-aid')return {style:'mend',tone:'steel'};
 if(['weapon','offhand','opportunity','flurry'].includes(action.id))return {
  style:action.id==='flurry'?'claw':action.melee===false?'arrow':action.damage[0]?.type==='bludgeoning'?'hammer':'slash',tone:'steel',
 };
 const text=[action.name,action.originalDescription??action.description,action.condition].filter(Boolean).join(' ').toLowerCase();
 return suppliedProfile(text,action.damage[0]?.type,!!action.radius,!!action.melee,action.kind==='attack');
}

export function effectVisual(effect:CombatEffect):VisualProfile{
 if(effect.visual)return effect.visual;
 if(effect.kind==='shield')return {style:'ward',tone:'ice'};
 if(effect.kind==='counter')return {style:'unravel',tone:'ice'};
 if(effect.kind==='death-save'||effect.kind==='first-aid'||effect.kind==='healing')return {style:'mend',tone:'spirit'};
 return suppliedProfile(effect.name.toLowerCase(),effect.kind,!!effect.area,effect.kind==='slash',effect.targetIds.length>0);
}
