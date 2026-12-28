'use client';
import {useEffect,useState} from 'react';
import {rollDice} from '../../lib/game/dice';
import {pointCost} from '../../lib/game/progression';
import {equipmentList} from '../../lib/game/equipment';
import {skills} from '../../lib/game/tokens';
import {Search,Plus,BookOpen,ChevronLeft,ChevronRight,UserPlus} from 'lucide-react';
import type {Command,Member} from '../../lib/game/types';
type Item={id:string;name:string;originalName:string;summary:string};
type Detail={id:string;name:string;originalName:string;original:string[];facts:{key:string;value:string}[];source:string;
 sections:{title:string;entries:{name:string;summary:string;original:string[]}[]}[]};
function SourceText({lines}:{lines:string[]}){
 if(!lines.length)return null;
 return <details><summary>Исходный текст правил</summary>{lines.map((line,i)=><p lang="en" key={i}>{line}</p>)}</details>;
}
const kinds=[['monsters','Монстры'],['spells','Заклинания'],['races','Расы'],['subraces','Подрасы'],['classes','Классы'],['subclasses','Подклассы'],['features','Способности'],['traits','Черты'],['equipment','Снаряжение'],['conditions','Состояния']];
export default function Catalog({gm,command,members,notify}:{gm:boolean;command:(c:Command)=>Promise<boolean>;members:Member[];notify:(text:string)=>void}){
 const [kind,setKind]=useState('monsters'),[query,setQuery]=useState(''),[offset,setOffset]=useState(0),[items,setItems]=useState<Item[]>([]),[count,setCount]=useState(0),[detail,setDetail]=useState<Detail|null>(null),[loading,setLoading]=useState(false),[create,setCreate]=useState(false);
 useEffect(()=>{const controller=new AbortController(),timer=setTimeout(()=>{setLoading(true);fetch('/api/catalog?kind='+kind+'&q='+encodeURIComponent(query)+'&offset='+offset,{signal:controller.signal}).then(r=>r.json()).then((d:unknown)=>{const page=d as {items:Item[];count:number};setItems(page.items??[]);setCount(page.count??0);}).catch(()=>{}).finally(()=>setLoading(false));},100);return()=>{clearTimeout(timer);controller.abort();};},[kind,query,offset]);
 async function inspect(id:string){try{const r=await fetch('/api/catalog?kind='+kind+'&id='+id);if(!r.ok)throw new Error();setDetail(await r.json() as Detail);}catch{notify('Не удалось открыть запись');}}
 return <>{create?<><button className="secondary" onClick={()=>setCreate(false)}><ChevronLeft size={15}/>К каталогу</button><CharacterCreator command={command} members={members} notify={notify}/></>:<>
  <div className="catalog-head"><select aria-label="Раздел каталога" value={kind} onChange={e=>{setKind(e.target.value);setQuery('');setItems([]);setOffset(0);setDetail(null);}}>{kinds.map(([id,name])=><option key={id} value={id}>{name}</option>)}</select><div className="search-field"><Search size={17}/><input aria-label="Поиск в SRD" value={query} onChange={e=>{setQuery(e.target.value);setOffset(0);}} placeholder="Название на русском или английском…"/></div>{gm&&<button className="primary" onClick={()=>setCreate(true)}><UserPlus size={16}/>Создать героя</button>}</div>
  <div className="catalog-layout"><div className="catalog-results"><span className="eyebrow">SRD 5.1 · Найдено {count}</span>{loading&&<p className="muted">Загружаем…</p>}{items.map(item=><button key={item.id} className={detail?.id===item.id?'active':''} onClick={()=>void inspect(item.id)}><strong>{item.name}</strong><small>{item.summary}</small></button>)}<div className="catalog-pagination"><button className="icon-button" aria-label="Предыдущая страница каталога" disabled={offset===0} onClick={()=>setOffset(Math.max(0,offset-50))}><ChevronLeft size={16}/></button><span>{count?offset+1:0}–{Math.min(offset+50,count)} / {count}</span><button className="icon-button" aria-label="Следующая страница каталога" disabled={offset+50>=count} onClick={()=>setOffset(offset+50)}><ChevronRight size={16}/></button></div></div>
   <article className="catalog-detail">{detail?<><span className="eyebrow">{detail.source}</span><h3>{detail.name}</h3>
    <div className="catalog-facts">
     {detail.facts.map((f,i)=><span key={i}><small>{f.key}</small><b>{f.value}</b></span>)}
    </div>
    <SourceText lines={detail.original}/>
    {detail.sections.map(section=><section key={section.title}><h4>{section.title}</h4>
     {section.entries.map((entry,i)=><div key={i} className="catalog-ability">
      <strong>{entry.name}</strong>{entry.summary&&<p>{entry.summary}</p>}
      <SourceText lines={entry.original}/>
     </div>)}
    </section>)}
    {gm&&kind==='monsters'&&<button className="primary full" onClick={async()=>{if(await command({type:'catalog.monster',monsterId:detail.id}))notify(detail.name+' добавлен на сцену');}}><Plus size={16}/>Добавить на сцену</button>}{gm&&['races','classes'].includes(kind)&&<button className="primary full" onClick={()=>setCreate(true)}><UserPlus size={16}/>Создать персонажа</button>}</>:<div className="catalog-empty"><BookOpen size={44} strokeWidth={1}/><h3>Открытая библиотека приключений</h3><p>Выберите запись, чтобы увидеть полный блок правил. Здесь содержимое SRD 2014, а не всех платных книг D&D.</p><a href="/licenses/SRD-ATTRIBUTION.txt" target="_blank" rel="noreferrer">Источники и лицензия ↗</a></div>}</article>
  </div></>}</>;
}
export function CharacterCreator({command,members,notify,personal=false}:{personal?:boolean;command:(c:Command)=>Promise<boolean>;members:Member[];notify:(text:string)=>void}){
 type Option={id:string;name:string};type Spell=Option & {level:number;classes:string[]};
 const [method,setMethod]=useState('manual');
 const [subraceId,setSubrace]=useState(''),[subclassId,setSubclass]=useState('');
 const [options,setOptions]=useState<{races:Option[];classes:Option[];subraces:(Option&{race:string})[];subclasses:(Option&{classId:string;minimum:number;spells:{id:string;level:number}[]})[];spells:Spell[];slots:Record<string,{cantrips:number;highest:number}>}|null>(null),[name,setName]=useState('Новый герой'),[species,setSpecies]=useState('human'),[classId,setClass]=useState('fighter'),[level,setLevel]=useState(1),[owner,setOwner]=useState(''),[abilities,setAbilities]=useState<string[]>([]),[scores,setScores]=useState<Record<string,number>>({str:15,dex:14,con:13,int:12,wis:10,cha:8});
 useEffect(()=>{fetch('/api/catalog?kind=creation').then(r=>r.json()).then(d=>setOptions(d as typeof options)).catch(()=>{});},[]);
 const slots=options?.slots[classId+'-'+level];
 const subraces=options?.subraces.filter(r=>r.race===species)??[];
 const subclasses=options?.subclasses.filter(s=>s.classId===classId&&s.minimum<=level)??[];
 const selected=subclasses.find(s=>s.id===subclassId);
 const granted=selected?.spells.filter(s=>s.level<=level).map(s=>s.id)??[];
 const available=options?.spells.filter(s=>(s.classes.includes(classId)||granted.includes(s.id))&&(s.level===0?slots?.cantrips:s.level<=(slots?.highest??0)))??[];
 const prepared=selected?.id==='fiend'?[]:granted;
 return <form className="creator" onSubmit={async e=>{e.preventDefault();
 const data=new FormData(e.currentTarget);
 const origin={method,background:data.get('background'),languages:data.get('languages'),proficiencies:data.get('proficiencies'),
  trained:data.getAll('trained'),expertise:data.getAll('expertise'),gear:data.getAll('gear')};
 if(await command({type:'catalog.character',origin,name,species,subraceId:subraceId||undefined,classId,subclassId:selected?.id,level,ownerId:owner||null,abilities:abilities.filter(id=>available.some(s=>s.id===id)),scores}))notify('Герой создан с характеристиками расы и класса');}}><h3>Новый герой вашей истории</h3><p className="muted">Хиты, скорость, модификаторы, спасброски, особенности и ячейки рассчитываются по открытым правилам SRD. Подготовку заклинаний подтверждает ведущий.</p><div className="form-grid"><label>Имя<input value={name} onChange={e=>setName(e.target.value)} maxLength={100} required/></label>{!personal&&<label>Владелец<select value={owner} onChange={e=>setOwner(e.target.value)}><option value="">Ведущий</option>{members.map(m=><option key={m.userId} value={m.userId}>{m.name}</option>)}</select></label>}<label>Раса<select value={species} onChange={e=>{setSpecies(e.target.value);setSubrace('');}}>{options?.races.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
 {subraces.length>0&&<label>Подраса<select value={subraceId} onChange={e=>setSubrace(e.target.value)}><option value="">Без подрасы</option>{subraces.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select></label>}
 <label>Класс<select value={classId} onChange={e=>{setClass(e.target.value);setSubclass('');setAbilities([]);}}>{options?.classes.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label><label>Уровень<input type="number" min={1} max={20} value={level} onChange={e=>setLevel(Number(e.target.value))}/></label>
 {subclasses.length>0&&<label>Подкласс<select value={selected?.id??''} onChange={e=>setSubclass(e.target.value)}><option value="">Без подкласса</option>{subclasses.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
 </div>
 <label>Характеристики до расовых бонусов<select value={method} onChange={e=>{
  const mode=e.target.value;setMethod(mode);
  if(mode==='points')setScores({str:8,dex:8,con:8,int:8,wis:8,cha:8});
  if(mode==='standard')setScores({str:15,dex:14,con:13,int:12,wis:10,cha:8});
  if(mode==='rolled')setScores(Object.fromEntries(Object.keys(scores).map(k=>[k,rollDice('4d6dl1').total])));
 }}>
  <option value="manual">Вручную</option><option value="standard">Стандартный набор</option><option value="points">Покупка за 27 очков</option><option value="rolled">Бросить 4d6 без меньшей кости</option>
 </select></label>
 {method==='points'&&<small>Потрачено {Number.isFinite(pointCost(scores))?pointCost(scores):'—'} / 27</small>}
 <div className="attribute-grid">{[['str','Сила'],['dex','Ловкость'],['con','Телосложение'],['int','Интеллект'],['wis','Мудрость'],['cha','Харизма']].map(([key,label])=><label key={key}>{label}<input type="number" min={method==='points'?8:3} max={method==='points'?15:method==='rolled'?18:20} value={scores[key]} onChange={e=>setScores({...scores,[key]:Number(e.target.value)})}/></label>)}</div>
 <details><summary>Предыстория, владения и начальное снаряжение</summary>
  <div className="form-grid"><label>Предыстория<input name="background" maxLength={160}/></label>
   <label>Языки<input name="languages" maxLength={350}/></label>
   <label>Оружие, доспехи и инструменты<input name="proficiencies" maxLength={600}/></label></div>
  <p className="muted">Согласуйте выбор с мастером. Компетентность удваивает бонус мастерства для выбранного навыка.</p>
  <div className="spell-selection">{Object.keys(skills).map(k=><div className="feature-head" key={k}>
   <label className="check-label"><input name="trained" type="checkbox" value={k}/>{k}</label>
   <label className="check-label"><input name="expertise" type="checkbox" aria-label={'Компетентность · '+k} value={k}/>×2</label>
  </div>)}</div>
  <label>Снаряжение · несколько предметов с Ctrl<select name="gear" multiple size={6} style={{height:160}}>{equipmentList.map(i=><option key={i.id} value={i.id}>{i.name}</option>)}</select></label>
 </details>
 {available.length>0&&<><h4>Известные и подготовленные заклинания · {available.filter(s=>abilities.includes(s.id)||prepared.includes(s.id)).length}</h4><div className="spell-selection">{available.map(s=><label className="check-label" key={s.id}><input type="checkbox" disabled={prepared.includes(s.id)} checked={prepared.includes(s.id)||abilities.includes(s.id)} onChange={e=>setAbilities(a=>e.target.checked?[...a,s.id]:a.filter(id=>id!==s.id))}/><span>{s.name}<small>{s.level===0?'Заговор':'Уровень '+s.level}{prepared.includes(s.id)?' · всегда подготовлено':''}</small></span></label>)}</div></>}<div className="modal-actions"><button className="primary" disabled={!options}><UserPlus size={16}/>Создать персонажа</button></div></form>;
}
