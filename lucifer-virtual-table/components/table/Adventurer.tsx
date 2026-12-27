import {useState,type ReactNode} from 'react';
import type {RulingContext} from './Rulings';
import {classNames} from '../../lib/game/class-levels';
import {SpellStudy} from './SpellStudy';
import {Advancement} from './Advancement';
import {ClassActions} from './ClassActions';
import {classActions} from '../../lib/game/class-actions';
import {Backpack,Sparkles,BookOpen,TrendingUp,Check,Dices,Moon,Plus,Trash2,UserRound} from 'lucide-react';
import {activeCombatToken} from '../../lib/game/movement';
import {incapacitated} from '../../lib/game/vitality';
import {attributeModifier,skills,sheetFormula} from '../../lib/game/tokens';
import {abilityNames,savingBonus,savingDice} from '../../lib/game/battle';
import {abilityFormula,armorClass,equipmentList,weaponStats} from '../../lib/game/equipment';
import {hitDie,longRestWait,potions} from '../../lib/game/rest';
import {activeRollEffects} from '../../lib/game/timed-effects';
import {visibleFear} from '../../lib/game/condition-sources';
import type {Command,InventoryItem,Token,World} from '../../lib/game/types';

type Props={
 openRuling:(context:RulingContext)=>void;
 world:World;token:Token;pending:boolean;
 command:(command:Command)=>Promise<boolean>;
};

function BackpackPanel({world,token,pending,command,openRuling}:Props){
 const [kind,setKind]=useState<InventoryItem['kind']>('item');
 const [equipmentId,setEquipmentId]=useState('');
 const [potion,setPotion]=useState<NonNullable<InventoryItem['potion']>|''>('');
 const [name,setName]=useState(''),[quantity,setQuantity]=useState('1'),[healing,setHealing]=useState('0');
 const gm=world.role==='gm',combat=world.state.combat;
 const [fed,setFed]=useState(false);
 const [dieClass,setDieClass]=useState(token.classId);
 const level=token.level??1,remaining=Math.max(0,level-(token.spentHitDice??0));
 const slots=Object.entries(token.maxSpellSlots??token.spellSlots??{}).filter(([,max])=>max>0);
 const wait=world.state.system.id==='d20'?longRestWait(token):0;
 const recovery=token.lastRecovery;
 const weapon=weaponStats(token);
 const blocked=pending||!gm&&world.state.paused;
 const canUse=!incapacitated(token)&&(!combat.active||activeCombatToken(world.state)===token.id&&!combat.actions?.[token.id]);
 const act=(type:string,item:InventoryItem)=>command({type,id:token.id,itemId:item.id,equipped:!item.equipped});
 return <div className="adventure-panel">
  <div className="session-row">
   <strong>Здоровье {token.hp} / {token.maxHp}</strong>
   {!!token.exhaustion&&<span>Истощение · {token.exhaustion}</span>}
   <span>КД {armorClass(token)}</span>
   <span>Кости хитов {remaining} / {level} · d{hitDie({...token,classId:dieClass})}</span>
  </div>
  {!!slots.length&&<p>Ячейки {slots.map(([n,max])=>n+' ур. '+(token.spellSlots?.[n]??0)+'/'+max).join(' · ')}</p>}
  {weapon&&<p>{weapon.name} · атака {weapon.attackBonus>=0?'+':''}{weapon.attackBonus} · {weapon.special?'без урона':'урон '+weapon.damage[0].dice}</p>}
  {recovery&&<div className="hint">{recovery.name} · {recovery.roll&&<>{recovery.roll.formula} = {recovery.roll.total} · </>}Восстановлено хитов — {recovery.healed}</div>}
  {gm&&!combat.active&&token.hp>0&&<>
   <div className="session-row">
    <button type="button" className="secondary" disabled={pending}
     onClick={()=>void command({type:'hero.rest',id:token.id,kind:'short',spend:false})}><Moon size={15}/>Короткий отдых · 1 ч</button>
    {token.shortRest&&token.levels&&<label>Кость класса<select value={dieClass} onChange={e=>setDieClass(e.target.value)}>
     {Object.entries(token.levels).map(([id,n])=><option key={id} value={id}>{classNames[id]} · {n-(token.spentDiceByClass?.[id]??0)}d{hitDie({...token,classId:id})}</option>)}
    </select></label>}
    {token.shortRest&&<button type="button" className="secondary" disabled={pending||!remaining||token.hp>=token.maxHp}
     onClick={()=>void command({type:'hero.rest',id:token.id,kind:'die',classId:dieClass})}><Dices size={15}/>Потратить кость хитов</button>}
    {!!token.exhaustion&&<label className="check-label"><input type="checkbox" checked={fed} onChange={e=>setFed(e.target.checked)}/>Есть еда и вода · отдых снимет степень истощения</label>}
    <button type="button" className="secondary" disabled={pending||wait>0}
     onClick={()=>void command({type:'hero.rest',id:token.id,kind:'long',foodAndWater:fed})}><Moon size={15}/>Долгий отдых · 8 ч</button>
   </div>
   {wait>0&&<form className="session-row" onSubmit={event=>{
    event.preventDefault();void command({type:'hero.time',id:token.id,hours:Number(new FormData(event.currentTarget).get('hours'))});
   }}>
    <small>До начала следующего долгого отдыха ещё {wait} ч. Путь по региону учитывается автоматически.</small>
    <label>Прошло часов вне похода<input type="number" name="hours" required min=".25" max="168" step=".25" defaultValue={wait}/></label>
    <button className="secondary" disabled={pending}>Учесть время</button>
   </form>}
  </>}
  <h3>Инвентарь</h3>
  {!token.inventory?.length&&<p className="muted">Рюкзак пуст.</p>}
  {token.inventory?.map(item=><div className="pack-row" key={item.id}>
   <div><strong>{item.name} × {item.quantity}</strong>{item.description&&<small>{item.description}</small>}
    <small>{item.kind==='gear'?(item.equipped?'Экипировано':'Снаряжение'):item.kind==='item'?'Предмет':
      item.potion?'Лечение · '+potions[item.potion].dice:item.healing?'Лечение +'+item.healing+' ОЗ':'Расходник'}</small>
   </div>
   {item.kind==='gear'&&<button className="secondary" aria-pressed={!!item.equipped} disabled={blocked||combat.active&&!gm} onClick={()=>void act('item.equip',item)}>{item.equipped?'Снять':'Надеть'}</button>}
   {item.kind==='consumable'&&<button className="secondary" disabled={blocked||!canUse||!!(item.healing||item.potion)&&token.hp>=token.maxHp}
    onClick={()=>void act('item.use',item)}>{combat.active?'Потратить действие':'Использовать'}</button>}
   <button type="button" className="secondary" aria-label={(gm?'Решение мастера для предмета ':'Предложить использование предмета ')+item.name}
    onClick={()=>openRuling({actor:token.id,title:'Использовать · '+item.name,item:item.kind==='consumable'?item.id:undefined})}>{gm?'Решение':'Предложить'}</button>
   {gm&&<button className="icon-button" aria-label={'Убрать из рюкзака '+item.name} disabled={pending} onClick={()=>void act('item.remove',item)}><Trash2 size={16}/></button>}
  </div>)}
  {gm&&<details>
   <summary>Выдать снаряжение из справочника</summary>
   <form className="form-grid" onSubmit={async e=>{
    e.preventDefault();
    const selected=equipmentList.find(item=>item.id===equipmentId);
    if(!selected)return;
    const data=new FormData(e.currentTarget);
    if(await command({type:'item.give',id:token.id,item:{name:selected.name,kind:'item',equipmentId,quantity:Number(data.get('quantity'))}}))setEquipmentId('');
   }}>
    <label>Предмет из справочника<select value={equipmentId} onChange={e=>setEquipmentId(e.target.value)} required>
     <option value="">Выберите предмет</option>
     {equipmentList.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
    </select></label>
    <label>Количество по справочнику<input name="quantity" type="number" min="1" max="9999" defaultValue="1" required/></label>
    <button className="secondary" disabled={pending||!equipmentId}>Выдать из справочника</button>
   </form>
  </details>}
  {gm&&<form onSubmit={async event=>{
   event.preventDefault();
   const preset=kind==='consumable'&&potion?potion:undefined;
   const item={name:preset?potions[preset].name:name,kind,quantity:Number(quantity),potion:preset,healing:kind==='consumable'&&!preset?Number(healing):undefined};
   if(await command({type:'item.give',id:token.id,item})){
    setName('');setQuantity('1');setHealing('0');setPotion('');
   }
  }}>
   <div className="form-grid">
    {!(kind==='consumable'&&potion)&&<label>Название предмета<input value={name} required maxLength={100} onChange={e=>setName(e.target.value)}/></label>}
    <label>Вид предмета<select value={kind} onChange={e=>setKind(e.target.value as InventoryItem['kind'])}>
     <option value="item">Предмет</option><option value="gear">Снаряжение</option><option value="consumable">Расходник</option>
    </select></label>
    <label>Количество<input type="number" min="1" max="9999" required value={quantity} onChange={e=>setQuantity(e.target.value)}/></label>
    {kind==='consumable'&&<label>Вид расходника<select value={potion} onChange={e=>setPotion(e.target.value as typeof potion)}>
     <option value="">Свой расходник</option>
     {Object.entries(potions).map(([id,value])=><option key={id} value={id}>{value.name} · {value.dice}</option>)}
    </select></label>}
    {kind==='consumable'&&!potion&&<label>Восстановление хитов<input type="number" required min="0" max="1000000" value={healing} onChange={e=>setHealing(e.target.value)}/></label>}
   </div>
   <button className="primary" disabled={pending||(!name.trim()&&!(kind==='consumable'&&potion))}><Plus size={15}/>Выдать предмет</button>
  </form>}
 </div>;
}

export function Adventurer({children,userId,onRoll,rollControl,...props}:Props&{
 children:ReactNode;rollControl:ReactNode;userId:string;onRoll:(formula:string,label:string)=>void;
}){
 const [tab,setTab]=useState<'sheet'|'rolls'|'pack'|'class'|'level'|'spells'>('sheet');
 const {world,token}=props,system=world.state.system;
 const scene=world.state.scenes.find(item=>item.id===world.state.activeScene)!;
 if(world.role!=='gm'&&token.ownerId!==userId)return children;
 const attributes=[...new Set([...system.attributes,...Object.keys(token.attributes).filter(key=>system.id!=='d20'||!Object.hasOwn(skills,key))])];
 function rollButton(name:string,bonus:number,label=name,dice:string|null='1d20'){
  if(!dice)return <button key={name} type="button" className="secondary" disabled>{name} · автоматический провал</button>;
  const base=sheetFormula(system,bonus);
  const baseRoll=system.id==='d20'&&label===name?abilityFormula(token,name,base,visibleFear(scene,token)):base.replace(/^1d20/,dice);
  const formula=baseRoll+(system.id==='d20'&&label!==name?activeRollEffects(token):'');
  return <button key={name} type="button" className="secondary" aria-label={label+' '+(bonus>=0?'+':'')+bonus} onClick={()=>onRoll(formula,token.name+' · '+label)}>
   <span>{name}{baseRoll!==base?baseRoll.includes('kh1')?' · преимущество':' · помеха':''}</span><strong>{bonus>=0?'+':''}{bonus}</strong>
  </button>;
 }
 return <div className="character-book">
  <nav className="session-tabs" aria-label="Разделы персонажа" onClick={event=>{
    if ((event.target as Element).closest('button')) event.currentTarget.closest('.modal-content')?.scrollTo(0, 0);
  }}>
   <button className="secondary" aria-pressed={tab==='sheet'} onClick={()=>setTab('sheet')}><UserRound size={15}/>Лист</button>
   <button className="secondary" aria-pressed={tab==='rolls'} onClick={()=>setTab('rolls')}><Dices size={15}/>Броски</button>
   {system.id==='d20'&&token.classId&&!token.monsterId&&Object.keys(token.maxSpellSlots??token.spellSlots??{}).length>0&&<button type="button" className="secondary" aria-pressed={tab==='spells'} onClick={()=>setTab('spells')}><BookOpen size={15}/>Заклинания</button>}
   {system.id==='d20'&&token.classId&&!token.monsterId&&<button type="button" className="secondary" aria-pressed={tab==='level'} onClick={()=>setTab('level')}><TrendingUp size={15}/>Развитие</button>}
   {system.id==='d20'&&(token.concentration||classActions(token).length>0||token.classId==='warlock')&&<button type="button" className="secondary" aria-pressed={tab==='class'} onClick={()=>setTab('class')}><Sparkles size={15}/>Класс</button>}
   <button className="secondary" aria-pressed={tab==='pack'} onClick={()=>setTab('pack')}><Backpack size={15}/>Рюкзак и отдых</button>
  </nav>
  <div className="character-page">
  <div hidden={tab!=='sheet'}>{children}</div>
  {tab==='rolls'&&<div className="adventure-panel">
   {rollControl}<h3>Характеристики</h3>
   <div className="quick-rolls">{attributes.map(name=>rollButton(name,attributeModifier(token,name)))}</div>
   {system.id==='d20'&&<>
    <h3>Спасброски</h3>
    <div className="quick-rolls">{Object.entries(abilityNames).map(([key,name])=>rollButton(name,savingBonus(token,key),'Спасбросок · '+name,savingDice(token,key)))}</div>
    <h3>Навыки</h3>
    <div className="quick-rolls">{Object.keys(skills).map(name=>rollButton(name,attributeModifier(token,name)))}</div>
   </>}
  </div>}
  {tab==='spells'&&<SpellStudy key={JSON.stringify([token.id,token.level,token.abilities,token.spellbook,token.canPrepare,token.preparedClasses,token.classSpells])} {...props}/>}
  {tab==='level'&&<Advancement {...props}/>}
  {tab==='class'&&<div className="adventure-panel">{rollControl}<ClassActions {...props}/></div>}
  {tab==='pack'&&<BackpackPanel {...props}/>}
  </div>
 </div>;
}

export function SkillBonuses({token,onChange,canEdit}:{token:Token;onChange:(attributes:Token['attributes'])=>void;canEdit:boolean}){
 const [skill,setSkill]=useState('Внимательность');
 const [bonus,setBonus]=useState('');
 const custom=Object.keys(skills).filter(name=>Object.hasOwn(token.attributes,name));
 return <details>
  <summary>Бонусы навыков{custom.length?' · '+custom.length:''}</summary>
  <div className="form-grid">
   <label>Навык<select value={skill} onChange={event=>{setSkill(event.target.value);setBonus('');}}>{Object.keys(skills).map(name=><option key={name}>{name}</option>)}</select></label>
   <label>Полный бонус<input type="number" value={bonus} disabled={!canEdit} placeholder={String(attributeModifier(token,skill))} onChange={event=>setBonus(event.target.value)}/></label>
  </div>
  {canEdit&&<button type="button" className="secondary" disabled={!bonus.trim()} onClick={()=>{
   onChange({...token.attributes,[skill]:Number(bonus)});setBonus('');
  }}><Check size={15}/>Применить бонус</button>}
  {custom.map(name=><div className="pack-row" key={name}><span>{name} {token.attributes[name]>=0?'+':''}{token.attributes[name]}</span>
   {canEdit&&<button type="button" className="secondary" onClick={()=>{
    const next={...token.attributes};delete next[name];onChange(next);
   }}>Сбросить</button>}
  </div>)}
 </details>;
}
