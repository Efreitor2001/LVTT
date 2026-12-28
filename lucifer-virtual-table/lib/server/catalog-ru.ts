import {abilityLabels,damageLabel,russianName,skillsById} from '../game/srd-ru';

type Row=Record<string,unknown>;
type Ref={name:string;index:string};
const schools:Record<string,string>={
 evocation:'Воплощение',conjuration:'Вызов',abjuration:'Ограждение',transmutation:'Преобразование',
 enchantment:'Очарование',necromancy:'Некромантия',divination:'Прорицание',illusion:'Иллюзия',
};
const types:Record<string,string>={
 aberration:'Аберрация',humanoid:'Гуманоид',dragon:'Дракон',elemental:'Элементаль',monstrosity:'Монстр',
 construct:'Конструкт',beast:'Зверь',plant:'Растение',fiend:'Исчадие',ooze:'Слизь',fey:'Фея',giant:'Великан',
 celestial:'Небожитель',undead:'Нежить','swarm of Tiny beasts':'Рой крошечных зверей',
};
const sizes:Record<string,string>={Tiny:'Крошечный',Small:'Маленький',Medium:'Средний',Large:'Большой',Huge:'Огромный',Gargantuan:'Громадный'};
const alignments:Record<string,string>={
 'lawful evil':'Законно-злое','any alignment':'Любое','chaotic evil':'Хаотично-злое','chaotic good':'Хаотично-доброе',
 'lawful good':'Законно-доброе',neutral:'Нейтральное','lawful neutral':'Законно-нейтральное',unaligned:'Без мировоззрения',
 'any non-good alignment':'Любое недоброе','any non-lawful alignment':'Любое незаконное','neutral evil':'Нейтрально-злое',
 'any chaotic alignment':'Любое хаотичное','neutral good':'Нейтрально-доброе','chaotic neutral':'Хаотично-нейтральное',
 'neutral good (50%) or neutral evil (50%)':'Нейтрально-доброе или нейтрально-злое (поровну)','any evil alignment':'Любое злое',
};
const measures:Record<string,string>={
 Self:'На себя',Touch:'Касание',Special:'Особая',Sight:'В пределах видимости',Unlimited:'Без ограничений',
 '1 action':'1 действие','1 bonus action':'1 бонусное действие','1 reaction':'1 реакция',
 Instantaneous:'Мгновенно','Until dispelled':'До рассеивания',
};
export function measure(value:string){
 return measures[value]??value.replace('Up to ','До ').replace(/\bfeet\b/,'фт.').replace(/\bmiles?\b/,'миль')
  .replace('1 миль','1 миля').replace(/\bhours?\b/,'ч').replace(/\bminutes?\b/,'мин.')
  .replace(/\brounds?\b/,'раунд').replace('До 1 раунд','До 1 раунда').replace('days','дн.');
}
const equipment:Record<string,string>={
 weapon:'Оружие',armor:'Доспехи',tools:'Инструменты','adventuring-gear':'Снаряжение','mounts-and-vehicles':'Транспорт и животные',
 Simple:'Простое',Martial:'Воинское',Melee:'рукопашное',Ranged:'дальнобойное',
 Light:'Лёгкий доспех',Medium:'Средний доспех',Heavy:'Тяжёлый доспех',Shield:'Щит',
 'standard-gear':'Походное снаряжение',ammunition:'Боеприпасы','holy-symbols':'Священные символы','arcane-foci':'Магическая фокусировка',
 'druidic-foci':'Друидическая фокусировка',kits:'Наборы','equipment-packs':'Комплекты снаряжения',
 'Mounts and Other Animals':'Верховые и другие животные','Tack, Harness, and Drawn Vehicles':'Сбруя, упряжь и повозки',
 'Waterborne Vehicles':'Водный транспорт',"Artisan's Tools":'Инструменты ремесленника','Gaming Sets':'Игровые наборы',
 'Musical Instrument':'Музыкальный инструмент','Other Tools':'Другие инструменты',
 light:'лёгкое',monk:'монашеское',finesse:'фехтовальное',thrown:'метательное','two-handed':'двуручное',versatile:'универсальное',
 loading:'перезарядка',heavy:'тяжёлое',reach:'досягаемость',special:'особое',
};
const coins:Record<string,string>={cp:'мм',sp:'см',ep:'эм',gp:'зм',pp:'пм'};
const areaTypes:Record<string,string>={sphere:'сфера',line:'линия',cone:'конус',cube:'куб',cylinder:'цилиндр',square:'квадрат'};
const level=(n:unknown)=>n===0?'Заговор':n+'-й уровень';
const ref=(r:unknown)=>(r as Ref|undefined)?.index??'';
const signed=(n:number)=>n>=0?'+'+n:String(n);
const cr=(n:unknown)=>n===.125?'1/8':n===.25?'1/4':n===.5?'1/2':String(n);
const money=(row:Row)=>{
 const cost=row.cost as {quantity:number;unit:string}|undefined;
 return cost?cost.quantity+' '+coins[cost.unit]:'';
};
const related=(kind:string,value:unknown)=>value?russianName(kind,(value as Ref).name):'';
export function summary(kind:string,row:Row){
 switch(kind){
  case 'monsters':return 'ПО '+cr(row.challenge_rating)+' · '+types[String(row.type)]+' · '+row.hit_points+' хитов';
  case 'spells':return [level(row.level),schools[ref(row.school)],measure(String(row.range)),measure(String(row.casting_time))].join(' · ');
  case 'equipment':return [equipment[ref(row.equipment_category)],money(row)].filter(Boolean).join(' · ');
  case 'classes':return 'Кость хитов · к'+row.hit_die;
  case 'races':return sizes[String(row.size)]+' · '+row.speed+' фт.';
  case 'subraces':return related('races',row.race);
  case 'subclasses':return related('classes',row.class);
  case 'features':return [related('classes',row.class),related('subclasses',row.subclass),level(row.level)].filter(Boolean).join(' · ');
  case 'traits':return (row.races as Ref[]).map(r=>related('races',r)).join(', ')||'Расовая черта';
  default:return 'Состояние';
 }
}

export function actionText(action:Row){
 const parts:string[]=[];
 if(typeof action.attack_bonus==='number')parts.push('Атака '+signed(action.attack_bonus));
 const range=String(action.desc).match(/(?:reach|range) (\d+(?:\/\d+)?) ft/i);
 if(range)parts.push('Дистанция '+range[1]+' фт.');
 const dc=action.dc as {dc_type:Ref;dc_value:number}|undefined;
 if(dc)parts.push('Спасбросок · '+abilityLabels[dc.dc_type.index]+', Сл '+dc.dc_value);
 for(const d of (action.damage??[]) as {damage_type?:Ref;damage_dice?:string}[]){
  if(d.damage_dice&&d.damage_type)parts.push(d.damage_dice+' ('+damageLabel(d.damage_type.index)+')');
 }
 const usage=action.usage as {times?:number;min_value?:number;type?:string}|undefined;
 if(usage?.type==='recharge on roll'&&usage.min_value)parts.push('Перезарядка '+(usage.min_value===6?'6':usage.min_value+'–6'));
 if(usage?.type==='per day')parts.push(usage.times+' в день');
 if(usage?.type==='recharge after rest')parts.push('Восстановление после короткого или долгого отдыха');
 const magic=action.spellcasting as {ability:Ref;dc?:number;level?:number;spells:{name:string;level:number;usage?:{type:string;times?:number};notes?:string}[]}|undefined;
 if(magic){
  parts.push(abilityLabels[magic.ability.index]);
  if(magic.dc)parts.push('Сл '+magic.dc);
  if(magic.level)parts.push('Уровень заклинателя '+magic.level);
  const groups=new Map<string,string[]>();
  const notes:Record<string,string>={
   'self only':'только на себя','cast on self before combat':'на себя до боя','can create wine instead of water':'можно создать вино вместо воды',
   'air elemental only':'только воздушный элементаль','fire elemental only':'только огненный элементаль','any humanoid form':'любой облик гуманоида',
  };
  for(const s of magic.spells){
   const group=s.usage?.type==='at will'?'Неограниченно':s.usage?.times?s.usage.times+' в день':s.level?s.level+'-й уровень':'Заговоры';
   const note=notes[s.notes?.toLowerCase()??''];
   const line=russianName('spells',s.name)+(note?' ('+note+')':'');
   if(!groups.has(group))groups.set(group,[]);
   groups.get(group)!.push(line);
  }
  for(const [key,spells] of groups)parts.push(key+' — '+spells.join(', '));
 }
 return parts.join(' · ');
}

export function facts(kind:string,row:Row){
 const result:{key:string;value:string}[]=[];
 function add(key:string,value:unknown){
  if(value!==undefined&&value!==null&&value!=='')result.push({key,value:String(value)});
 }
 if(row.size)add('Размер',sizes[String(row.size)]);
 if(kind==='monsters'){
  add('Тип',types[String(row.type)]);add('Мировоззрение',alignments[String(row.alignment)]);
  add('Класс Доспеха',(row.armor_class as {value:number}[]).map(a=>a.value).join(' / '));
  add('Хиты',row.hit_points+' ('+row.hit_points_roll+')');add('Опасность',cr(row.challenge_rating)+' · '+row.xp+' опыта');
  add('Бонус мастерства',signed(Number(row.proficiency_bonus)));
  const labels:Record<string,string>={walk:'Ходьба',fly:'Полёт',swim:'Плавание',climb:'Лазание',burrow:'Копание',hover:'Парение',darkvision:'Тёмное зрение',blindsight:'Слепое зрение',truesight:'Истинное зрение',tremorsense:'Чувство вибрации',passive_perception:'Пассивная Внимательность'};
  for(const [key,value] of Object.entries({...row.speed as Row,...row.senses as Row}))add(labels[key],String(value).replaceAll('ft.','фт.').replace('blind beyond this radius','за пределами радиуса слеп').replace('or 10 фт. while deafened','или 10 фт. при глухоте').replace('true','Да').replace('false','Нет'));
  for(const key of ['strength','dexterity','constitution','intelligence','wisdom','charisma']){
   add(abilityLabels[key.slice(0,3)],row[key]+' ('+signed(Math.floor((Number(row[key])-10)/2))+')');
  }
  for(const p of row.proficiencies as {value:number;proficiency:Ref}[]){
   const id=p.proficiency.index;
   add(id.startsWith('skill-')?skillsById[id.slice(6)]:'Спасбросок · '+abilityLabels[id.slice(13)],signed(p.value));
  }
  for(const [key,label] of [['damage_vulnerabilities','Уязвимость'],['damage_resistances','Сопротивление'],['damage_immunities','Иммунитет к урону']]){
   add(label,(row[key] as string[]).map(damageLabel).join(', '));
  }
  add('Иммунитет к состояниям',(row.condition_immunities as Ref[]).map(v=>related('conditions',v)).join(', '));
 }else if(kind==='spells'){
  add('Уровень',level(row.level));add('Школа',schools[ref(row.school)]);
  add('Время накладывания',measure(String(row.casting_time)));add('Дистанция',measure(String(row.range)));
  add('Компоненты',(row.components as string[]).map(c=>({V:'В',S:'С',M:'М'}[c])).join(', '));
  add('Длительность',measure(String(row.duration)));add('Концентрация',row.concentration?'Да':'Нет');
  if(row.ritual)add('Ритуал','Да');
  if(row.attack_type)add('Атака',row.attack_type==='melee'?'Рукопашная':'Дальнобойная');
  if(row.dc)add('Спасбросок',abilityLabels[ref((row.dc as Row).dc_type)]);
  const area=row.area_of_effect as {type:string;size:number}|undefined;
  if(area)add('Область',areaTypes[area.type]+' · '+area.size+' фт.');
  add('Классы',(row.classes as Ref[]).map(v=>related('classes',v)).join(', '));
  for(const part of (row.damage??[]) as Row[]){
   const dice=Object.values((part.damage_at_slot_level??part.damage_at_character_level??{}) as Row)[0];
   if(row.index==='magic-missile'){add('Урон','3 дротика по 1d4+1 · силовое поле');continue;}
   if(dice)add(!part.damage_type?'Бросок эффекта':'Урон · '+damageLabel(ref(part.damage_type)),String(dice).replaceAll('MOD','модификатор').replaceAll(' OR ',' или '));
  }
  if(row.heal_at_slot_level)add(row.index==='false-life'?'Временные хиты':row.index==='aid'?'Прибавка к текущим и максимальным хитам':'Лечение',String(Object.values(row.heal_at_slot_level)[0]).replaceAll('MOD','модификатор'));
 }else if(kind==='equipment'){
  add('Раздел',equipment[ref(row.equipment_category)]);
  add('Категория',equipment[ref(row.gear_category)]??equipment[String(row.tool_category??row.vehicle_category??row.armor_category)]);
  add('Стоимость',money(row));if(row.weight!==undefined)add('Вес',row.weight+' фунт.');
  if(row.weapon_category)add('Оружие',equipment[String(row.weapon_category)]+', '+equipment[String(row.weapon_range)]);
  const weapon=row.damage as {damage_dice:string;damage_type:Ref}|undefined;
  if(weapon)add('Урон',weapon.damage_dice+' · '+damageLabel(weapon.damage_type.index));
  const range=(row.throw_range??row.range) as {normal:number;long?:number}|undefined;
  if(range)add('Дистанция',[range.normal,range.long].filter(Boolean).join('/')+' фт.');
  if(row.properties)add('Свойства',(row.properties as Ref[]).map(prop=>equipment[prop.index]).join(', '));
  const armor=row.armor_class as {base:number;dex_bonus:boolean;max_bonus?:number}|undefined;
  if(armor)add('Класс Доспеха',(row.index==='shield'?'+':'')+String(armor.base)+(armor.dex_bonus?' + Ловкость'+(armor.max_bonus?' (до +'+armor.max_bonus+')':''):''));
  if(row.str_minimum)add('Минимальная Сила',row.str_minimum);
  if(row.stealth_disadvantage)add('Скрытность','Помеха');
 }else{
  add('Раздел',summary(kind,row));
  if(row.hit_die)add('Кость хитов','1к'+row.hit_die);
  if(row.saving_throws)add('Спасброски',(row.saving_throws as Ref[]).map(r=>abilityLabels[r.index]).join(', '));
  if(row.traits)add('Черты',(row.traits as Ref[]).map(t=>related('traits',t)).join(', '));
  if(row.ability_bonuses)add('Характеристики',(row.ability_bonuses as {ability_score:Ref;bonus:number}[]).map(a=>abilityLabels[a.ability_score.index]+' '+signed(a.bonus)).join(', '));
 }
 return result;
}
