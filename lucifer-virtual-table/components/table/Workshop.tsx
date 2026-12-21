import {useState} from 'react';
import {Plus,ScrollText,Trash2} from 'lucide-react';
import {labels,encounterEstimate,type Card} from '../../lib/game/workshop';
import {skills} from '../../lib/game/tokens';
import {recordSchema} from '../../lib/game/validation';
import type {Command,World} from '../../lib/game/types';

type Props={world:World;floorId:string;command:(c:Command)=>Promise<boolean>;pending:boolean};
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
 const test=['trap','lock','cache','clue','npc'].includes(card.type);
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
      <label>Характеристика или навык<input required list="workshop-skills" maxLength={100} value={card.skill} onChange={e=>patch({skill:e.target.value})}/></label>{number('dc','Сложность',1,100)}</>}
     {npc&&<><label>Цель персонажа<input maxLength={300} value={card.motive??''} onChange={e=>patch({motive:e.target.value})}/></label>
      <label>Отношение к партии<input maxLength={100} value={card.attitude??''} onChange={e=>patch({attitude:e.target.value})}/></label></>}
     {monster&&<>{number('hp','Хиты',1,9999)}{number('armor','Класс доспеха')}{number('bonus','Бонус атаки',-20)}
      {number('initiative','Инициатива',-30)}{number('reward','Опыт',0,1000000)}
      <label>Тип<select value={card.creature} onChange={e=>patch({creature:e.target.value})}>
       {Object.entries({humanoid:'Гуманоид',undead:'Нежить',fiend:'Исчадие',beast:'Зверь',dragon:'Дракон',construct:'Конструкт',monstrosity:'Чудовище'}).map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label></>}
     {!table&&!npc&&card.type!=='item'&&<label>Формула урона или эффекта<input placeholder="2d6+3" maxLength={100} value={card.formula} onChange={e=>patch({formula:e.target.value})}/></label>}
    </div>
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
    {test?<CheckAction key={saved.id+'-'+target?.id} card={saved} run={cmd}/>:
     <button className="secondary" onClick={()=>void cmd('use')}>{monster?'Добавить скрытым':table?'Выбрать событие':card.type==='item'?'Выдать предмет':'Разрешить вручную'}</button>}
    {saved.formula&&!monster&&<button className="danger-button" onClick={()=>void cmd('trigger',{damage:true})}>Нанести урон цели</button>}
    {(saved.found||saved.done)&&<button className="secondary" onClick={()=>void cmd('reset')}>Сбросить состояние</button>}
    <small>Броски видит мастер. Особые эффекты, действия логова и легендарные действия мастер ведёт вручную.</small>
   </fieldset>}
   </div>
  </div>}
  {tab==='travel'&&<>
   <form onSubmit={e=>{e.preventDefault();const d=new FormData(e.currentTarget);void cmd('march',{minutes:Number(d.get('minutes')),watch:d.get('watch')});}}>
    <div className="form-grid"><label>Продвинуть время, мин<input name="minutes" type="number" min="1" max="10080" defaultValue="60" required/></label>
     <label>Кто в дозоре<input name="watch" maxLength={150} defaultValue={tools?.watch}/></label></div>
    <p>На этой сцене пройдёт время для факелов, вдохновения, дикого облика и отдыха. День и ночь переключает мастер.</p>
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
