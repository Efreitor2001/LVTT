import {useState} from 'react';
import {Plus,ScrollText,Trash2} from 'lucide-react';
import {labels,encounterEstimate,type Card} from '../../lib/game/workshop';
import {skills} from '../../lib/game/tokens';
import {recordSchema} from '../../lib/game/validation';
import {abilityNames} from '../../lib/game/battle';
import {damageLabel} from '../../lib/game/srd-ru';
import type {Command,World} from '../../lib/game/types';
import {CustomPowerEditor} from './CustomPowerEditor';

type Props={world:World;floorId:string;command:(c:Command)=>Promise<boolean>;pending:boolean};
const automationLabels={opportunity:'Предлагать провоцированную атаку',counterspell:'Предлагать «Контрзаклинание»',shield:'Предлагать «Щит»',
 deathSaveOnPass:'Бросать спасбросок от смерти при передаче хода мастером',zoneTriggers:'Автоматически применять эффекты зон',
 legendaryResistance:'Предлагать мастеру легендарное сопротивление при провале'} as const;
function draft(type:Card['type']='trap'){
 return recordSchema.parse({id:crypto.randomUUID(),type,name:labels[type],body:'',skill:type==='npc'?'Убеждение':type==='trap'||type==='lock'?'Ловкость':'Анализ'});
}
function CheckAction({card,run}:{card:Card;run:(kind:string,options:{modifier:number})=>Promise<boolean>}){
 const [modifier,setModifier]=useState('0');
 const valid=Number.isInteger(Number(modifier))&&Math.abs(Number(modifier))<=100;
 const resolve=async(kind:string)=>{if(valid&&await run(kind,{modifier:Number(modifier)}))setModifier('0');};
 return <>
  <label>Разовая поправка для цели<input type="number" min={-100} max={100} value={modifier} onChange={e=>setModifier(e.target.value)}/></label>
  {card.type!=='npc'&&<button disabled={!valid} className="secondary" onClick={()=>void resolve('find')}>Искать · {card.searchSkill}</button>}
  <button disabled={!valid} className="secondary" onClick={()=>void resolve('use')}>{card.type==='trap'?'Обезвредить':'Проверить'} · {card.skill}</button>
 </>;
}

export function Workshop({world,floorId,command,pending}:Props){
 const state=world.state,map=state.scenes.find(s=>s.id===state.activeScene)!;
 const [tab,setTab]=useState('cards'),[card,setCard]=useState<Card>(()=>draft());
 const [targetId,setTarget]=useState(''),[confirm,setConfirm]=useState('');
 const patch=(p:Partial<Card>)=>setCard(old=>({...old,...p}));
 const active=map.tokens.filter(t=>!t.reserve),target=active.find(t=>t.id===targetId)??active[0];
 const tools=state.workshop,minutes=tools?.minutes??0;
 const cmd=(kind:string,data:Record<string,unknown>={})=>command({type:'workshop',kind,floorId,sceneId:map.id,target:target?.id,id:card.id,...data});
 const saved=tools?.cards.find(t=>t.id===card.id),monster=card.type==='monster',npc=card.type==='npc',table=card.type==='table';
 const powerCard=card.type==='ability'||card.type==='spell';
 const test=['trap','lock','cache','clue','npc'].includes(card.type);
 const alarm=map.alarm;
 const reserves=[...new Set([...map.tokens.flatMap(token=>token.reserve?[token.reserve]:[]),...alarm?.reserve?[alarm.reserve]:[]])];
 const estimate=encounterEstimate(active.filter(t=>t.faction==='party'),active.filter(t=>t.faction==='hostile'&&t.hp>0));
 const number=(key:'armor'|'hp'|'initiative'|'bonus'|'reward'|'dc',name:string,min=0,max=99)=><label>{name}
  <input type="number" min={min} max={max} required value={card[key]} onChange={e=>patch({[key]:Number(e.target.value)})}/></label>;
 return <section className="workshop">
  <nav>{Object.entries({cards:'Мои материалы',travel:'Путешествие и свет',fight:'Встреча',log:'История'}).map(([key,title])=>
   <button className="secondary" aria-pressed={key===tab} key={key} onClick={()=>setTab(key)}>{title}</button>)}</nav>
  <div className="session-row">
   <label>Цель на карте<select value={target?.id??''} onChange={e=>setTarget(e.target.value)}>
    {active.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}
   </select></label>
   <small>{map.name} · {Math.floor(minutes/60)} ч {minutes%60} мин</small>
  </div>
  {tools?.log.length?<p role="status" className="feature-last">{tools.log[0]}</p>:null}
  {tab==='cards'&&<div className="workshop-grid">
   <div className="journal-list">
    <button onClick={()=>{setConfirm('');setCard(draft());}}><Plus size={15}/>Новый материал</button>
    {tools?.cards.map(t=><button className={t.id===card.id?'active':''} key={t.id} onClick={()=>{setConfirm('');setCard(t);}}>
     <ScrollText size={15}/><span>{t.name}<small>{labels[t.type]}{t.done?' · завершено':t.found?' · найдено':''}</small></span></button>)}
   </div>
   <div><form onSubmit={e=>{e.preventDefault();void cmd('save',{card:{...card,found:saved?.found,done:saved?.done}});}}>
    <div className="form-grid">
     <label>Вид материала<select value={card.type} disabled={!!saved} onChange={e=>setCard(draft(e.target.value as Card['type']))}>
      {Object.entries(labels).map(([type,text])=><option key={type} value={type}>{text}</option>)}</select></label>
     <label>Название<input required maxLength={100} value={card.name} onChange={e=>patch({name:e.target.value})}/></label>
     {test&&<><datalist id="workshop-skills">{[...new Set([...Object.values(skills),...Object.keys(skills)])].map(k=><option key={k}>{k}</option>)}</datalist>
      {!npc&&<label>Навык или характеристика для поиска<input required list="workshop-skills" maxLength={100} value={card.searchSkill} onChange={e=>patch({searchSkill:e.target.value})}/></label>}
      <label>Характеристика или навык<input required list="workshop-skills" maxLength={100} value={card.skill} onChange={e=>patch({skill:e.target.value})}/></label>{number('dc','Сложность',1,100)}
      {state.system.id==='d20'&&<label>Тревога при провале<input type="number" min={0} max={12} value={card.alarmOnFailure??0} onChange={e=>patch({alarmOnFailure:Number(e.target.value)})}/></label>}</>}
     {npc&&<><label>Цель персонажа<input maxLength={300} value={card.motive??''} onChange={e=>patch({motive:e.target.value})}/></label>
      <label>Отношение к партии<input maxLength={100} value={card.attitude??''} onChange={e=>patch({attitude:e.target.value})}/></label></>}
     {monster&&<>{number('hp','Хиты',1,9999)}{number('armor','Класс доспеха')}{number('bonus','Бонус атаки',-20)}
      {number('initiative','Инициатива',-30)}{number('reward','Опыт',0,1000000)}
      <label>Тип<select value={card.creature} onChange={e=>patch({creature:e.target.value})}>
       {Object.entries({humanoid:'Гуманоид',undead:'Нежить',fiend:'Исчадие',beast:'Зверь',dragon:'Дракон',construct:'Конструкт',monstrosity:'Чудовище'}).map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label></>}
     {!table&&!npc&&card.type!=='item'&&!card.power&&<label>Формула урона или эффекта<input placeholder="2d6+3" maxLength={100} value={card.formula} onChange={e=>patch({formula:e.target.value})}/></label>}
     {card.type==='lair'&&<>
      <label>Тип урона<select value={card.damageType??'force'} onChange={e=>patch({damageType:e.target.value as Card['damageType']})}>
       {recordSchema.shape.damageType.unwrap().options.map(type=><option key={type} value={type}>{damageLabel(type)}</option>)}
      </select></label>
      <label>Спасбросок<select value={card.saveAbility??''} onChange={e=>patch({saveAbility:(e.target.value||undefined) as Card['saveAbility']})}>
       <option value="">Без спасброска</option>{Object.entries(abilityNames).map(([key,title])=><option key={key} value={key}>{title}</option>)}
      </select></label>
      {card.saveAbility&&<>{number('dc','Сложность',1,100)}<label className="check-label"><input type="checkbox" checked={!!card.halfOnSave} onChange={e=>patch({halfOnSave:e.target.checked})}/>Половина урона при успехе</label></>}
      <label className="check-label"><input type="checkbox" checked={!!card.allowRepeat} onChange={e=>patch({allowRepeat:e.target.checked})}/>Разрешить повтор в следующем раунде</label>
     </>}
    </div>
    {powerCard&&state.system.id==='d20'&&<label className="check-label"><input type="checkbox" checked={!!card.power}
     onChange={e=>patch({power:e.target.checked?{kind:'save',cost:'action',range:30,formula:card.formula,damageType:'force',dc:card.dc}:undefined})}/>
     Использовать как боевое действие D&D 5e</label>}
    {powerCard&&card.power&&<CustomPowerEditor power={card.power} magic={card.type==='spell'} update={power=>patch({power})}/>}
    {npc&&<label>Обещания и последствия<textarea value={card.promises??''} maxLength={1000} onChange={e=>patch({promises:e.target.value})}/></label>}
    <label>{table?'По одному событию в каждой строке':'Описание и особые условия'}
     <textarea rows={4} maxLength={card.type==='item'?1000:6000} value={card.body} onChange={e=>patch({body:e.target.value})}/></label>
    <div className="session-row"><button className="primary" disabled={pending}>Сохранить материал</button>
     {saved&&<button type="button" className="secondary" disabled={pending} onClick={async()=>{
      if(confirm!==card.id){setConfirm(card.id);return;}
      if(await cmd('remove'))setCard(draft());
     }}><Trash2 size={14}/>{confirm===card.id?'Подтвердить удаление':'Удалить'}</button>}</div>
   </form>
   {saved&&<fieldset disabled={pending} className="workshop-use"><legend>Применить сохранённый материал</legend>
    {saved.power&&<div className="session-row">
     <button type="button" className="secondary" disabled={!target} onClick={()=>void cmd('power.attach')}>Выдать действие выбранному персонажу</button>
     {target?.customPowers?.some(power=>power.id===saved.id)&&<button type="button" className="secondary" onClick={()=>void cmd('power.detach')}>Снять действие с персонажа</button>}
    </div>}
    {saved.type==='lair'?<>
     <span>{map.lair?.cards.includes(saved.id)?'На этой сцене · инициатива 20':'Выберите хозяина логова в списке целей на карте.'}</span>
     <button className="secondary" disabled={state.combat.active||state.system.id!=='d20'} onClick={()=>void cmd(map.lair?.cards.includes(saved.id)?'lair.detach':'lair.attach')}>
      {map.lair?.cards.includes(saved.id)?'Отвязать от сцены':'Привязать к сцене'}</button>
    </>:saved.power?null:test?<CheckAction key={saved.id+'-'+target?.id} card={saved} run={cmd}/>:
     <button className="secondary" onClick={()=>void cmd('use')}>{monster?'Добавить скрытым':table?'Выбрать событие':card.type==='item'?'Выдать предмет':'Разрешить вручную'}</button>}
    {saved.formula&&!saved.power&&!monster&&saved.type!=='lair'&&<button className="danger-button" onClick={()=>void cmd('trigger',{damage:true})}>Нанести урон цели</button>}
    {(saved.found||saved.done)&&<button className="secondary" onClick={()=>void cmd('reset')}>Сбросить состояние</button>}
    {saved.type!=='lair'&&<small>Броски из мастерской видит мастер.</small>}
   </fieldset>}
   </div>
  </div>}
  {tab==='travel'&&<>
   <form onSubmit={e=>{e.preventDefault();const d=new FormData(e.currentTarget);void cmd('march',{minutes:Number(d.get('minutes')),watch:d.get('watch'),advanceAlarm:d.has('raiseAlarm')});}}>
    <div className="form-grid"><label>Продвинуть время, мин<input name="minutes" type="number" min="1" max="10080" defaultValue="60" required/></label>
     <label>Кто в дозоре<input name="watch" maxLength={150} defaultValue={tools?.watch}/></label></div>
    <p>На этой сцене пройдёт время для факелов, вдохновения, дикого облика и отдыха. День и ночь переключает мастер.</p>
    {alarm&&<label className="check-label"><input type="checkbox" name="raiseAlarm"/>Добавить 1 к тревоге</label>}
    <button className="primary" disabled={pending||state.combat.active}>Продвинуть время</button>
   </form>
   {target&&<form key={target.id+'-'+target.torch} onSubmit={e=>{e.preventDefault();const d=new FormData(e.currentTarget);
    if(Number(d.get('exhaustion'))===6&&!window.confirm('Шестая степень истощения приведёт к смерти героя. Применить?'))return;
    void cmd('travel',{exhaustion:Number(d.get('exhaustion')),darkvision:Number(d.get('darkvision')),torch:d.has('torch')});}}>
    <h3>{target.name} · факел {target.torch??0} мин</h3>
    <div className="form-grid"><label>Степень истощения<input type="number" name="exhaustion" min="0" max="6" defaultValue={target.exhaustion??0}/></label>
    <label>Тёмное зрение в единицах карты<input type="number" name="darkvision" min="0" max="1000" step="any" defaultValue={target.darkvision??0}/></label></div>
    <label className="check-label"><input name="torch" type="checkbox"/>Зажечь факел из рюкзака на час</label>
    <button className="secondary" disabled={pending}>Применить к герою</button>
   </form>}
  </>}
  {tab==='fight'&&<>
   <h3>Текущая встреча</h3>
   {estimate?<p>{estimate.unknown?'Не у всех противников задан опыт':estimate.difficulty} · опыт за победу {estimate.reward} · с учётом числа врагов {estimate.adjusted}<br/>
    Пороги от лёгкой до смертельной · {estimate.limits.join(' / ')}</p>:<p>Добавьте в сцену отряд и противников для оценки сложности.</p>}
   <p>Учитываются все живые враги на карте, включая скрытых. Подкрепления в резерве не входят в эту оценку.</p>
   {state.system.id==='d20'&&<details className="class-tools"><summary>Автоматизация боя</summary>
    <form key={JSON.stringify(state.combatRules)} onSubmit={e=>{
     e.preventDefault();const data=new FormData(e.currentTarget);
     void command({type:'rules.combat',rules:Object.fromEntries(Object.keys(automationLabels).map(key=>[key,data.has(key)]))});
    }}>
     {Object.entries(automationLabels).map(([key,title])=><label className="check-label" key={key}>
      <input type="checkbox" name={key} defaultChecked={state.combatRules?.[key as keyof typeof automationLabels]!==false}/>{title}
     </label>)}
     <button className="primary" disabled={pending}>Сохранить правила боя</button>
    </form>
   </details>}
   {state.system.id==='d20'&&<details className="class-tools"><summary>{alarm?`${alarm.name} · ${alarm.value} / ${alarm.max}`:'Шкала тревоги'}</summary>
    <form key={alarm?.name??'alarm'} onSubmit={e=>{e.preventDefault();const d=new FormData(e.currentTarget);
     void cmd('alarm.save',{alarm:{name:d.get('name'),max:Number(d.get('max')),value:0,reserve:d.get('reserve')||undefined,startCombat:d.has('startCombat')}});}}>
     <div className="form-grid">
      <label>Название шкалы<input name="name" required maxLength={100} defaultValue={alarm?.name??'Тревога'}/></label>
      <label>Порог<input type="number" name="max" min={1} max={12} required defaultValue={alarm?.max??4}/></label>
      <label>Подкрепление на пороге<select name="reserve" defaultValue={alarm?.reserve??''}><option value="">Без подкреплений</option>
       {reserves.map(name=><option key={name}>{name}</option>)}
      </select></label>
     </div>
     <label className="check-label"><input name="startCombat" type="checkbox" defaultChecked={alarm?.startCombat}/>Начать бой при выходе подкрепления</label>
     <div className="session-row"><button className="primary" disabled={pending}>Сохранить шкалу</button>
      {alarm&&<>
       <button type="button" className="secondary" disabled={pending||alarm.value===0} onClick={()=>void cmd('alarm.step',{delta:-1})}>Уменьшить тревогу</button>
       <button type="button" className="secondary" disabled={pending||alarm.value===alarm.max} onClick={()=>void cmd('alarm.step',{delta:1})}>Поднять тревогу</button>
       <button type="button" className="secondary" disabled={pending} onClick={()=>void cmd('alarm.remove')}>Убрать шкалу</button>
      </>}
     </div>
    </form>
   </details>}
   <form onSubmit={e=>{e.preventDefault();const d=new FormData(e.currentTarget);
    void cmd('visibility',{stats:{hp:d.has('hp'),armor:d.has('armor'),abilities:d.has('abilities')},darkness:d.has('darkness')});}}>
    <h3>Видимость для игроков</h3>
    {(['hp','armor','abilities'] as const).map((key,i)=><label key={key} className="check-label"><input type="checkbox" name={key} defaultChecked={map.privateStats?.[key]}/>
     Скрыть {['хиты','класс доспеха','способности'][i]} противников</label>)}
    <label className="check-label"><input type="checkbox" name="darkness" defaultChecked={map.darkness}/>При включённом тумане ночью учитывать тёмное зрение и факелы</label>
    <button className="primary" disabled={pending}>Сохранить видимость</button>
   </form>
  </>}
  {tab==='log'&&<ol>{tools?.log.map((line,i)=><li key={i}>{line}</li>)}</ol>}
 </section>;
}
