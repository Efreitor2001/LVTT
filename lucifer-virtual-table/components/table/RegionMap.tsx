import {useState, type FormEvent, type KeyboardEvent} from 'react';
import {TimeOfDayControl,type Daylight} from './TimeOfDayControl';
import {groundFloor} from '../../lib/game/floors';
import {cellId,edgeHours,route,type Region,type RegionCell,type RegionCharacter} from '../../lib/game/region';
import type {Command,Scene} from '../../lib/game/types';

const terrains={plain:'Равнина',forest:'Лес',water:'Вода',mountain:'Горы',tunnel:'Тоннель'};
const colors={plain:'#77976b',forest:'#416d50',water:'#346d87',mountain:'#938674',tunnel:'#677389'};
const nightColors={plain:'#344867',forest:'#1c3742',water:'#153b6d',mountain:'#515477',tunnel:'#343256'};
const initialRegion:Region={cells:[],links:[],visited:[],hours:0};

export default function RegionMap({region=initialRegion,scenes,daylight,characters=[],groupExits=[],gm,command,close}: {
 region?:Region; scenes:Scene[]; daylight:Daylight; characters?:RegionCharacter[]; groupExits?:string[]; gm:boolean;
 command:(c:Command)=>Promise<boolean>; close:(tokenId?:string)=>void;
}) {
 const night=daylight.timeOfDay==='night',edge=night?'#101933':'#293933';
 const [selected,setSelected]=useState('');
 const [chosenLayer,setLayer]=useState<number|null>(null);
 const [entranceChoice,setEntranceScene]=useState<string|null>(null);
 const [characterId,setCharacter]=useState('');
 const groupAllowed=gm&&!region.split&&!region.separate;
 const character=characters.find(token=>token.id===characterId)??(!groupAllowed?characters[0]:undefined);
 const currentId=character?.current??region.current;
 const current=region.cells.find(c=>cellId(c)===currentId);
 const layer=chosenLayer??current?.tier??0;
 const id=selected||currentId||'',cell=region.cells.find(c=>cellId(c)===id);
 const inside=character?character.inside:!!region.inside;
 const canTravel=!!character||groupAllowed;
 const hours=character?.hours??region.hours;
 const identity=character?{tokenId:character.id,from:currentId}:{};
 const plan=cell?route(region,id,currentId):null;
 const visible=region.cells.filter(c=>c.tier===layer);
 const editCell=cell&&cell.tier===layer?cell:undefined;
 const entranceScene=entranceChoice??editCell?.entrance?.sceneId??'';
 const selectedScene=scenes.find(s=>s.id===entranceScene);
 const accounting=region.supplies!==undefined;
 const availableExits=character?.exits??groupExits;
 const exitCells=region.cells.filter(c=>availableExits.includes(cellId(c)));
 const hasEntrance=!!cell&&(!!cell.entrance||!!region.entrances?.includes(id));
 const center=(c:RegionCell)=>({x:48*Math.sqrt(3)*(c.q+c.r/2),y:48*1.5*c.r*.58-(c.terrain==='mountain'?15:0)});
 const locations=visible.length?visible.map(center):[{x:0,y:0}];
 const left=Math.min(...locations.map(p=>p.x))-100,right=Math.max(...locations.map(p=>p.x))+100;
 const top=Math.min(...locations.map(p=>p.y))-75,bottom=Math.max(...locations.map(p=>p.y))+75;

 function select(c:RegionCell) {
  setSelected(cellId(c));setLayer(c.tier);setEntranceScene(c.entrance?.sceneId??'');
 }
 function onHexKey(event:KeyboardEvent,c:RegionCell) {
  if(event.key==='Enter'||event.key===' '){event.preventDefault();select(c);}
 }
 async function saveCell(event:FormEvent<HTMLFormElement>) {
  event.preventDefault();
  const data=new FormData(event.currentTarget);
  const saved={q:Number(data.get('q')),r:Number(data.get('r')),tier:layer,name:String(data.get('name')),
   terrain:String(data.get('terrain')),hours:Number(data.get('hours')),hidden:data.has('hidden'),event:data.get('event')||undefined,
   entrance:entranceScene?{sceneId:entranceScene,floorId:String(data.get('floor')),x:Number(data.get('x')),y:Number(data.get('y'))}:undefined};
  if(await command({type:'region.cell',cell:saved}))setSelected(cellId(saved));
 }

 return <div className="region-map">
  <div className="region-toolbar">
   {characters.length>0&&<label>Кто путешествует<select aria-label="Кто путешествует" value={character?.id??''} onChange={event=>{
    setCharacter(event.target.value);setSelected('');setLayer(null);setEntranceScene(null);
   }}>
    {groupAllowed&&<option value="">Вся партия</option>}
    {characters.map(token=><option key={token.id} value={token.id}>{token.name}</option>)}
   </select></label>}
   <label>Ярус региона<select aria-label="Ярус региона" value={layer} onChange={e=>{setLayer(Number(e.target.value));setSelected('');setEntranceScene(null);}}>
    {[...new Set([0,layer,...region.cells.map(c=>c.tier)])].sort((a,b)=>b-a).map(t=><option value={t} key={t}>{t}</option>)}
   </select></label>
   {gm&&<label>Открыть ярус<input aria-label="Номер яруса региона" type="number" min="-20" max="20" value={layer} onChange={e=>{setLayer(Number(e.target.value));setSelected('');setEntranceScene(null);}}/></label>}
   <span>В пути {hours.toLocaleString('ru-RU')} ч</span>
   <TimeOfDayControl {...daylight}/>
   {accounting&&<span>Припасы · {region.supplies}</span>}
  </div>
  {visible.length>0?<svg className="region-hexes" data-time={daylight.timeOfDay} role="group" aria-label="Изометрический гекскраул" viewBox={[left,top,right-left,bottom-top].join(' ')}>
   {[...visible].sort((a,b)=>a.r-b.r).map(c=>{
    const key=cellId(c),{x,y}=center(c);
    const points=Array.from({length:6},(_,i)=>{const angle=(i*60-90)*Math.PI/180;return [48*Math.cos(angle),48*.58*Math.sin(angle)];});
    const polygon=points.map(p=>p.join(',')).join(' '),face=points.slice(1,5);
    const side=[...face,...[...face].reverse().map(([dx,dy])=>[dx,dy+9])].map(p=>p.join(',')).join(' ');
    return <g key={key} transform={`translate(${x} ${y})`} role="button" tabIndex={0} aria-label={c.name} aria-pressed={id===key} onClick={()=>select(c)} onKeyDown={e=>onHexKey(e,c)}>
     <polygon fill={edge} points={side}/>
     <polygon fill={(night?nightColors:colors)[c.terrain]} stroke={id===key?'#ffe4a6':edge} strokeWidth={id===key?3:1.2} opacity={c.hidden&&!region.visited.includes(key)?.65:1} points={polygon}/>
     <text textAnchor="middle" y={4}>{key===currentId?'● ':''}{c.name.length>13?c.name.slice(0,12)+'…':c.name}</text>
    </g>;
   })}
   {region.links.map(link=>{
    const a=visible.find(c=>cellId(c)===link.from),b=visible.find(c=>cellId(c)===link.to);
    if(!a||!b)return null;
    const p=center(a),q=center(b);
    return <line key={link.from+':'+link.to} x1={p.x} y1={p.y+12} x2={q.x} y2={q.y+12} stroke="#d5b680" strokeWidth={2} strokeDasharray="5 4" pointerEvents="none"/>;
   })}
   {plan&&plan.steps.length>1&&<polyline fill="none" stroke="#ffe4a6" strokeWidth={2} pointerEvents="none" points={plan.steps.map(step=>visible.find(c=>cellId(c)===step)).filter((c):c is RegionCell=>!!c).map(c=>{const p=center(c);return p.x+','+(p.y-10);}).join(' ')}/>}
  </svg>:<p>На этом ярусе пока нет гексов.</p>}
  {cell&&<div className="region-toolbar">
   <strong>{cell.name}</strong><span>{terrains[cell.terrain]}</span>
   {plan&&plan.steps.length>1&&<span>{plan.steps.length-1} гексов · {plan.hours.toLocaleString('ru-RU')} ч</span>}
   {canTravel&&current&&!inside&&(edgeHours(region,current,cell)!==null||plan&&plan.steps.length>1)&&<button className="primary" onClick={async()=>{
    const step=plan?.steps[1]??id;
    if(await command({type:'region.travel',id:step,...identity}))setLayer(region.cells.find(c=>cellId(c)===step)?.tier??layer);
   }}>{plan&&plan.steps.length>2?'Следующий шаг':'Перейти в гекс'}</button>}
   {canTravel&&!inside&&current&&cell===current&&hasEntrance&&<button className="primary" onClick={async()=>{if(await command({type:'region.enter',...identity}))close(character?.id);}}>Войти в локацию</button>}
  </div>}
  {current?.event&&!inside&&<div className="hint road-event">
   <strong>{current.name} · В пути</strong><p>{current.event}</p>
  </div>}
  {accounting&&<small>Один паёк на каждого путешественника на 24 ч пути и стоянок.{character?' Осталось у героя — '+(region.rations?.find(r=>r.id===character.id)?.hours??0)+' ч.':''}</small>}
  {gm&&current&&!region.inside&&canTravel&&<div className="region-toolbar">
   <button className="secondary" onClick={()=>void command({type:'region.camp',...identity})}>Стоянка · 8 ч</button>
   <small>Долгий отдых · {character?.name??'вся партия'}</small>
  </div>}
  {canTravel&&inside&&<div className="region-toolbar">
   {exitCells.length===0&&<span>{character?'Подойдите к выходу на его этаже.':'Соберите партию у выхода на его этаже.'}</span>}
   {exitCells.map(exit=><button type="button" className="secondary" key={cellId(exit)} onClick={async()=>{
    if(await command({type:'region.leave',id:cellId(exit),...identity}))select(exit);
   }}>Выход — {exit.name}</button>)}
  </div>}
  {gm&&!region.cells.length&&<button type="button" className="secondary" onClick={()=>void command({type:'region.example'})}>Добавить пример с башней</button>}
  {gm&&region.cells.length>0&&<details className="region-editor">
   <summary>Походные припасы</summary>
   <form key={region.supplies??'off'} className="region-toolbar" onSubmit={e=>{
    e.preventDefault();
    const amount=new FormData(e.currentTarget).get('amount');
    void command({type:'region.supplies',amount:Number(amount)});
   }}>
    <label>Общий запас<input type="number" name="amount" min="0" max="9999" defaultValue={region.supplies??10} required/></label>
    <button className="secondary">{accounting?'Обновить запас':'Включить учёт'}</button>
    {accounting&&<button type="button" className="secondary" onClick={()=>void command({type:'region.supplies',amount:null})}>Отключить учёт</button>}
   </form>
  </details>}
  {gm&&<details className="region-editor">
   <summary>Редактор гексов</summary>
   <div className="region-toolbar"><button type="button" className="secondary" onClick={()=>{setSelected('new');setEntranceScene('');}}>Новый гекс</button>
    {cell&&canTravel&&!inside&&<button type="button" className="secondary" onClick={()=>void command({type:'region.start',id,...identity})}>
     {character?'Поставить персонажа здесь':'Поставить партию здесь'}
    </button>}
   </div>
   <form key={(editCell?cellId(editCell):'new')+':'+layer} onSubmit={saveCell} className="region-cell-form">
    <label>Q<input name="q" type="number" min="-20" max="20" required defaultValue={editCell?.q??0}/></label>
    <label>R<input name="r" type="number" min="-20" max="20" required defaultValue={editCell?.r??0}/></label>
    <label>Название гекса<input name="name" required maxLength={100} defaultValue={editCell?.name??''}/></label>
    <label>Местность<select name="terrain" defaultValue={editCell?.terrain??'plain'}>{Object.entries(terrains).map(([key,name])=><option key={key} value={key}>{name}</option>)}</select></label>
    <label>Часы на вход<input name="hours" type="number" required min=".25" max="168" step=".25" defaultValue={editCell?.hours??1}/></label>
    <label className="check-label"><input name="hidden" type="checkbox" defaultChecked={editCell?.hidden}/>Скрыт до посещения</label>
    <label style={{gridColumn:'1 / -1'}}>Событие после посещения<textarea name="event" maxLength={1500} rows={2} defaultValue={editCell?.event??''}/></label>
    <label>Вход в сцену<select value={entranceScene} onChange={e=>setEntranceScene(e.target.value)}><option value="">Без входа</option>{scenes.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
    {selectedScene&&<>
     <label>Входной этаж<select name="floor" defaultValue={editCell?.entrance?.floorId??groundFloor}><option value={groundFloor}>Основной этаж</option>{selectedScene.floors?.map(f=><option value={f.id} key={f.id}>{f.name}</option>)}</select></label>
     <label>X входа<input name="x" type="number" min="0" step="any" required defaultValue={editCell?.entrance?.x??120}/></label>
     <label>Y входа<input name="y" type="number" min="0" step="any" required defaultValue={editCell?.entrance?.y??120}/></label>
    </>}
    <button className="primary">Сохранить гекс</button>
   </form>
   {region.cells.length>1&&<form className="region-cell-form" onSubmit={e=>{e.preventDefault();const data=new FormData(e.currentTarget);void command({type:'region.link',link:{from:data.get('from'),to:data.get('to'),hours:Number(data.get('hours'))}});}}>
    {['from','to'].map((key,index)=><label key={key}>{index?'Конец маршрута':'Начало маршрута'}<select name={key}>{region.cells.map(c=><option key={cellId(c)} value={cellId(c)}>{c.name} ({cellId(c)})</option>)}</select></label>)}
    <label>Часы пути<input name="hours" type="number" required min=".25" max="168" step=".25" defaultValue="1"/></label>
    <button className="secondary">Связать гексы дорогой или тоннелем</button>
   </form>}
  </details>}
 </div>;
}
