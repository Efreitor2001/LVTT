import {useId,useRef,useState,type FormEvent} from 'react';
import {ClipboardCheck,Dices} from 'lucide-react';
import {Reveal} from './Audience';
import {Portrait} from './Board';
import {verdictLabels} from '../../lib/game/rulings';
import {answered,canAnswerCheck,checkPassed,contestOutcome,groupOutcome} from '../../lib/game/checks';
import {attributeModifier,checkBase,skills} from '../../lib/game/tokens';
import type {CheckRequest,Command,Member,World} from '../../lib/game/types';

const numbers=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:10});
function signed(value:number){
 return (value>0?'+':value<0?'−':'')+numbers.format(Math.abs(value));
}

export function CheckRequestForm({world,pending,notice,command,onClose,initialActor}:{
 initialActor?:string;
 world:World;pending:boolean;notice:string;command:(command:Command)=>Promise<boolean>;onClose:()=>void;
}) {
 const {state,members}=world,system=state.system;
 const [attribute,setAttribute]=useState(system.attributes[0]??'');
 const [formula,setFormula]=useState(checkBase(system));
 const [contest,setContest]=useState(false),[skillsByHero,setSkillsByHero]=useState<Record<string,string>>({});
 const [mode,setMode]=useState('personal'),[group,setGroup]=useState(false);
 const [passive,setPassive]=useState(false);
 const [circumstances,setCircumstances]=useState<Record<string,string>>({});
 const showCircumstances=system.id==='d20'&&(passive||/^1?d20$/i.test(formula));
 const [difficulty,setDifficulty]=useState('');
 const [comparison,setComparison]=useState<'gte'|'lte'>(system.id==='percentile'?'lte':'gte');
 const [publicDifficulty,setPublicDifficulty]=useState(false);
 const [selected,setSelected]=useState<string[]>(initialActor?[JSON.stringify([state.activeScene,initialActor])]:[]);
 const [modifiers,setModifiers]=useState<Record<string,string>>({});
 const attributeList=useId(),requestId=useRef<string|null>(null);
 const owners=new Map(members.map(member=>[member.userId,member]));
 const candidates=state.scenes.flatMap(scene=>scene.tokens
  .filter(token=>!token.hidden&&(owners.get(token.ownerId??'')?.role==='player'||scene.id===state.activeScene&&token.faction!=='hostile'))
  .map(token=>({key:JSON.stringify([scene.id,token.id]),token,scene,owner:owners.get(token.ownerId??'')})));
 const options=[...new Set([
  ...system.attributes,
  ...(system.id==='d20'?Object.keys(skills):[]),
  ...candidates.flatMap(({token})=>Object.keys(token.attributes)),
 ])];
 const targets=candidates.filter(candidate=>selected.includes(candidate.key));
 const onScene=candidates.filter(({scene})=>scene.id===state.activeScene);

 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(!targets.length||!attribute.trim()||!passive&&!formula.trim()||pending)return;
  const sent=await command({
   type:'check.request',
   check:{
    id:requestId.current??=crypto.randomUUID(),attribute,formula:passive?'10':formula,mode:passive?'secret':mode,passive:passive||undefined,group,contest:contest||undefined,
    difficulty:difficulty===''?undefined:{value:Number(difficulty),comparison,public:publicDifficulty},
    targets:targets.map(({key,scene,token})=>({
     sceneId:scene.id,tokenId:token.id,attribute:contest?skillsByHero[key]||attribute:undefined,circumstance:showCircumstances&&circumstances[key]||undefined,
     modifier:modifiers[key]!==undefined&&modifiers[key]!==''?Number(modifiers[key]):undefined,
    })),
   },
  });
  if(sent)onClose();
 }

 return <form className="check-request-form" onSubmit={submit}>
  <div className="check-essentials form-grid">
   <label>Навык или характеристика<input required list={attributeList} maxLength={100} value={attribute} onChange={event=>{
    setAttribute(event.target.value);setModifiers({});
   }}/></label>
   <datalist id={attributeList}>{options.map(name=><option key={name} value={name}/>)}</datalist>
   {!contest&&<label>Сложность (необязательно)<input type="number" step="any" value={difficulty} placeholder="Например, 15" onChange={event=>{
    setDifficulty(event.target.value);if(event.target.value==='')setGroup(false);
   }}/></label>}
  </div>
  <fieldset className="check-targets">
   <legend>Кто проходит проверку</legend>
   {onScene.length>1&&<button type="button" className="secondary check-select-all" onClick={()=>setSelected(previous=>[...new Set([...previous,...onScene.map(target=>target.key)])])}>
    Все герои на сцене
   </button>}
   {!candidates.length&&<p className="muted">Добавьте героев на сцену и назначьте их игрокам.</p>}
   <div className="check-people">
    {candidates.map(({key,token,scene,owner})=><label className="check-person" key={key}>
     <input type="checkbox" checked={selected.includes(key)} onChange={event=>{
      const enabled=event.target.checked;
      setSelected(previous=>enabled?[...previous,key]:previous.filter(value=>value!==key));
     }}/>
     <span className="check-person-portrait" aria-hidden="true"><Portrait token={token} size={32}/></span>
     <span><strong>{token.name}</strong><small>{owner?.name??'Мастер'}{scene.id!==state.activeScene?' · '+scene.name:''}</small></span>
    </label>)}
   </div>
  </fieldset>
  <details className="check-options">
   <summary>Особые условия и бонусы</summary>
   <div className="form-grid">
    {passive?<small>Основа 10. Преимущество даёт +5, помеха −5. Итог увидит только мастер.</small>:<label>Формула броска<input required maxLength={300} value={formula} onChange={event=>setFormula(event.target.value)}/></label>}
    {!passive&&<label>Кто увидит результат<select value={mode} onChange={e=>setMode(e.target.value)}>
     <option value="personal">Каждый свой и мастер</option>
     <option value="all">Весь стол</option>
     <option value="blind">Вслепую · игроки бросают, итог у мастера</option>
     <option value="secret">Тайно · мастер бросает за героев</option>
    </select></label>}
   </div>
   {difficulty!==''&&<><label>Условие успеха<select value={comparison} onChange={event=>setComparison(event.target.value==='lte'?'lte':'gte')}>
    <option value="gte">Не меньше сложности</option><option value="lte">Не больше сложности</option>
   </select></label>
    <label className="check-label"><input type="checkbox" checked={publicDifficulty} onChange={event=>setPublicDifficulty(event.target.checked)}/>Показать сложность игрокам</label>
    <label className="check-label"><input type="checkbox" checked={group} onChange={e=>setGroup(e.target.checked)}/>Групповая проверка · достаточно половины успехов</label>
   </>}
   {system.id==='d20'&&<>
    <label className="check-label"><input type="checkbox" checked={passive} onChange={e=>setPassive(e.target.checked)}/>Пассивная проверка без броска</label>
    <label className="check-label"><input type="checkbox" checked={contest} onChange={e=>{
     setContest(e.target.checked);setGroup(false);setModifiers({});setDifficulty('');
    }}/>Встречная проверка · выберите двоих и укажите навыки</label>
   </>}
   {targets.map(({key,token})=><div className="check-target" key={key}>
     <strong className="check-target-name">{token.name}</strong>
     {contest&&<label>Навык<input aria-label={'Навык '+token.name} list={attributeList} maxLength={100}
      value={skillsByHero[key]??attribute} onChange={e=>{
       setSkillsByHero({...skillsByHero,[key]:e.target.value});const next={...modifiers};delete next[key];setModifiers(next);
      }}/></label>}
     {showCircumstances&&<label className="check-circumstance">Условия
      <select aria-label={'Условия '+token.name} value={circumstances[key]??''} onChange={e=>{
       const value=e.target.value;
       setCircumstances(previous=>({...previous,[key]:value}));
      }}>
       <option value="">Обычно</option><option value="advantage">Преимущество</option><option value="disadvantage">Помеха</option>
      </select>
     </label>}
     <label className="check-target-bonus">Бонус
      <input type="number" step="any" aria-label={'Бонус '+token.name}
       value={modifiers[key]??attributeModifier(token,contest&&skillsByHero[key]||attribute)} onChange={event=>{
        const value=event.target.value;
        setModifiers(previous=>({...previous,[key]:value}));
       }}/>
     </label>
   </div>)}
  </details>
  {notice&&<p role="alert" className="form-error">{notice}</p>}
  <div className="modal-actions">
   <span className="muted" aria-live="polite">{targets.length?'Выбрано: '+targets.length:'Выберите участников'}</span>
   <button className="primary" disabled={pending||!targets.length||!attribute.trim()||!passive&&!formula.trim()}>
    {pending?'Отправляем…':passive?'Рассчитать тайно':mode==='secret'?'Бросить тайно':'Запросить бросок'}
   </button>
  </div>
 </form>;
}

export function CheckCard({check,member,pending,command,highlighted,world}:{
 world:World;
 check:CheckRequest;member:Pick<Member,'role'|'userId'>;pending:boolean;command:(command:Command)=>Promise<boolean>;highlighted?:boolean;
}) {
 const gm=member.role==='gm';
 const responded=check.participants.filter(answered).length;
 const group=groupOutcome(check),contest=contestOutcome(check);
 const done=responded===check.participants.length;
 return <section id={'check-'+check.id} className={'check-card'+(highlighted?' check-card-active':'')} aria-label={'Проверка '+check.attribute}>
  <header className="check-card-header">
   <ClipboardCheck size={17} aria-hidden="true"/>
   <div>
    <h3>{check.attribute}</h3>
    {check.mode&&check.mode!=='personal'&&<small>{check.passive?'Пассивная проверка':check.mode==='all'?'Для всех':check.mode==='blind'?'Вслепую':'Тайная проверка'}</small>}
    <small>{check.passive?'Основа 10':check.formula}{check.difficulty?' · '+(check.difficulty.comparison==='gte'?'≥ ':'≤ ')+numbers.format(check.difficulty.value):''}</small>
   </div>
   {gm&&<span className="subtle-tag">{check.closed?'Закрыта':responded+' из '+check.participants.length}</span>}
  </header>
  {gm&&<details className="check-decision">
   <summary>Изменить проверку</summary>
   <form key={check.attribute+'-'+check.difficulty?.value} onSubmit={async e=>{
    e.preventDefault();
    const form=e.currentTarget,fields=Object.fromEntries(new FormData(form));
    if(await command({type:'check.adjust',id:check.id,attribute:fields.attribute,
     difficulty:fields.dc===''?undefined:{value:Number(fields.dc),public:!!fields.show,comparison:check.difficulty?.comparison??'gte'}})){
     const details=form.closest('details');if(details)details.open=false;
    }
   }}>
    <input name="attribute" aria-label="Новая характеристика" required maxLength={100} defaultValue={check.attribute}/>
    <input name="dc" aria-label="Новая сложность" type="number" placeholder="Без сложности" defaultValue={check.difficulty?.value}/>
    <label className="check-label"><input name="show" type="checkbox" defaultChecked={check.difficulty?.public}/>Открытая сложность</label>
    <small>При смене характеристики бонусы берутся из листов. Выпавшие кости сохраняются.</small>
    <button className="secondary" disabled={pending}>Обновить проверку</button>
   </form>
  </details>}
  <ul className="check-results">
   {check.participants.map(target=>{
    const result=target.result;
    const passed=checkPassed(target,check);
    const eligible=canAnswerCheck(target,member)&&!check.closed&&!answered(target);
    const common={id:check.id,participantId:target.id};
    return <li key={target.id} className="check-result">
     <div><strong>{target.name}</strong><small>{target.attribute&&target.attribute+' · '}Бонус {signed(target.modifier)}{target.formula&&target.formula!==check.formula?' · '+(check.passive?(target.formula==='15'?'преимущество':'помеха'):target.formula):''}</small></div>
     {result?<div className="check-result-total">
      <strong aria-label={'Итог '+target.name}>{numbers.format(result.total)}</strong>
      <small>{check.passive?'Основа':'На костях'} {numbers.format(result.roll.total)}{!target.verdict&&passed!==undefined?' · '+(passed?'Успех':'Провал'):''}</small>
     </div>:eligible?<button className="secondary" type="button" disabled={pending} aria-label={'Бросить за '+target.name}
      onClick={()=>void command({type:'check.roll',id:check.id,participantId:target.id})}><Dices size={15}/>Бросить</button>
      :<small>{target.verdict?'':target.submitted?'Бросок принят':check.closed?'Закрыта':'Ожидает броска'}</small>}
     {target.verdict&&<div className="verdict">{verdictLabels[target.verdict.outcome]} {target.verdict.note}</div>}
     {gm&&<details className="check-decision">
      <summary>Решение мастера</summary>
      <form key={target.modifier} onSubmit={async e=>{
       e.preventDefault();
       const modifier=Number(new FormData(e.currentTarget).get('modifier'));
       await command({...common,type:'check.adjust',attribute:check.attribute,difficulty:check.difficulty,modifier});
      }}>
       <input type="number" step="any" required name="modifier" aria-label={'Новый бонус '+target.name} defaultValue={target.modifier}/>
       <button className="secondary" disabled={pending}>Изменить бонус</button>
      </form>
      <form onSubmit={async e=>{
       e.preventDefault();
       const form=e.currentTarget,fields=new FormData(form);
       if(await command({...common,type:'check.verdict',verdict:Object.fromEntries(fields)})){
        const details=form.closest('details');if(details)details.open=false;
       }
      }}>
       <select name="outcome" aria-label="Исход проверки" defaultValue={target.verdict?.outcome}>
        {Object.entries(verdictLabels).map(([value,label])=><option key={value} value={value}>{label}</option>)}
       </select>
       <input name="note" placeholder="Последствие или пояснение" maxLength={600} defaultValue={target.verdict?.note}/>
       <select name="audience" aria-label="Кто видит решение" defaultValue={target.verdict?.audience??(check.mode==='secret'?'gm':'owner')}>
        <option value="gm">Только я</option><option value="owner">Владелец и я</option><option value="all">Все</option>
       </select>
       <button className="secondary" disabled={pending}>Применить решение</button>
       {target.verdict&&<button type="button" disabled={pending} onClick={()=>void command({...common,type:'check.verdict',verdict:null})}>Отменить решение</button>}
      </form>
     </details>}
     {gm&&result&&check.mode!=='all'&&target.revealedTo!=='all'&&<Reveal world={world} onReveal={to=>command({...common,type:'check.reveal',to})}/>}
    </li>;
   })}
  </ul>
  {contest&&<strong>{contest.winner?'Побеждает '+contest.winner:'Ничья · ситуация не меняется'}</strong>}
  {group&&<strong>Группа · {group.success?'Успех':'Провал'} · {group.passed} из {check.participants.length}</strong>}
  {gm&&!check.closed&&!done&&<button type="button" className="secondary check-close" disabled={pending} onClick={()=>void command({type:'check.close',id:check.id})}>Закрыть проверку</button>}
 </section>;
}
