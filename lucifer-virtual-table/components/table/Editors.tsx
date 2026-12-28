'use client';
import { useState,useEffect } from 'react';
import { Dices,Pencil,Plus,Trash2,Upload,Check,ArrowUpRight } from 'lucide-react';
import type { Token,World,Command,Scene,SystemProfile,Macro } from '../../lib/game/types';
import {MODELS,modelHeightForToken} from '../../lib/game/models';
import {assetUploads,type AssetKind,type CampaignSound} from '../../lib/game/assets';
import {defaultSceneLighting} from '../../lib/game/lighting';
import {deathSaves,vitalityLabel} from '../../lib/game/vitality';
import { SYSTEMS } from '../../lib/game/seed';
import {conditionOptions} from '../../lib/game/srd-ru';
import {armorClass} from '../../lib/game/equipment';
import {SkillBonuses} from './Adventurer';
import { Portrait } from './Board';
export function CharacterEditor({token,world,command,onClose,userId,upload}:{
 token:Token;world:World;command:(c:Command)=>Promise<boolean>;onClose:()=>void;userId:string;
 upload:(file:File,kind:AssetKind)=>Promise<CampaignSound|null>;
}){
 const [draft,setDraft]=useState<Partial<Token>>({});
 const value={...token,...draft},gm=world.role==='gm',can=gm||token.ownerId===userId&&!world.state.combat.active;
 const d20=world.state.system.id==='d20',health=d20?deathSaves(token):null,isDemo=world.id==='demo';
 const [spellOptions,setSpellOptions]=useState<{id:string;name:string}[]>([]);
 const [uploading,setUploading]=useState(false),[damage,setDamage]=useState(1),[critical,setCritical]=useState(false);
 useEffect(()=>{if(gm)fetch('/api/catalog?kind=creation').then(r=>r.json()).then((d:unknown)=>setSpellOptions((d as {spells:{id:string;name:string}[]}).spells??[])).catch(()=>{});},[gm]);
 const [statusText,setStatusText]=useState<string>();
 function editConditions(text:string){
  setStatusText(text);
  patch({conditions:[...new Set(text.split(',').map(s=>s.trim()).filter(Boolean))]});
 }
 const patch=(p:Partial<Token>)=>setDraft(v=>({...v,...p}));
 async function attach(file:File,kind:'model'|'portrait'){
  setUploading(true);
  try{const result=await upload(file,kind);if(result)patch(kind==='model'?{modelAsset:result.url}:{portraitAsset:result.url});}
  finally{setUploading(false);}
 }
 async function healthAction(type:string){
  if(await command({type,id:value.id,amount:damage,critical}))onClose();
 }
 return <form onSubmit={async e=>{
  e.preventDefault();
  if(await command({type:'token.update',id:token.id,patch:draft}))onClose();
 }}>
  <div className="character-hero"><Portrait token={value} size={88}/><div><span className="eyebrow">ЛИСТ ПЕРСОНАЖА</span><h3>{value.name}</h3><span className="muted">{health?vitalityLabel(token):world.state.system.name}</span></div></div>
  <div className="form-grid">
   <label>Имя<input value={value.name} disabled={!gm} onChange={e=>patch({name:e.target.value})} maxLength={100} required/></label>
   <label>Цвет токена<input type="color" value={value.color} disabled={!gm} onChange={e=>patch({color:e.target.value})}/></label>
   <label>Здоровье<input type="number" min={0} max={value.maxHp} value={value.hp} disabled={!can||health?.status==='dead'} onChange={e=>patch({hp:Number(e.target.value)})}/></label>
   <label>Максимум здоровья<input type="number" min={1} value={value.maxHp} disabled={!gm} onChange={e=>patch({maxHp:Number(e.target.value),hp:Math.min(value.hp,Number(e.target.value))})}/></label>
   <label>Класс Доспеха{value.inventory?.some(item=>item.equipmentId&&item.equipped)&&<small>В снаряжении · {armorClass(value)}</small>}<input type="number" value={value.armor} disabled={!gm} onChange={e=>patch({armor:Number(e.target.value)})}/></label>
   <label>Скорость плавания ({world.state.scenes.find(s=>s.id===world.state.activeScene)?.unit})<input type="number" min={0} max={10000} step={.1} value={value.swimSpeed??0} disabled={!gm} onChange={e=>patch({swimSpeed:Number(e.target.value)})}/></label>
   <label>Скорость ({world.state.scenes.find(s=>s.id===world.state.activeScene)?.unit})<input type="number" min={0} step={.1} value={value.speed??9} disabled={!gm} onChange={e=>patch({speed:Number(e.target.value)})}/></label>
   <label>Дальность обзора<input type="number" min={0} step={.1} value={value.vision??9} disabled={!gm} onChange={e=>patch({vision:Number(e.target.value)})}/></label>
   <label>Сторона<select value={value.faction??'party'} disabled={!gm} onChange={e=>patch({faction:e.target.value as Token['faction']})}><option value="party">Отряд</option><option value="hostile">Противник</option><option value="neutral">Нейтральный</option></select></label>
   <label>Инициатива<input type="number" value={value.initiative} disabled={!gm} onChange={e=>patch({initiative:Number(e.target.value)})}/></label>
   {gm&&<label>Владелец<select value={value.ownerId??''} onChange={e=>patch({ownerId:e.target.value||null})}><option value="">Ведущий</option>{world.members.map(m=><option key={m.userId} value={m.userId}>{m.name}</option>)}</select></label>}
  </div>
  {gm&&!value.ownerId&&value.faction==='party'&&!value.monsterId&&!value.reserve&&<label className="check-label">
   <input type="checkbox" checked={!!value.claimable} onChange={e=>patch({claimable:e.target.checked})}/>Доступен игрокам для самостоятельного выбора
  </label>}
  {gm&&<details open><summary>Внешний вид токена</summary>
   <div className="form-grid">
    <label>3D-модель<select value={value.modelAsset?'uploaded':value.modelId??'auto'} onChange={e=>patch({modelId:e.target.value,modelAsset:null})}>
     {value.modelAsset&&<option value="uploaded">Своя GLB-модель</option>}<option value="auto">По классу / виду монстра</option><option value="token">Плоская фишка</option>{MODELS.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}
    </select></label>
    <label>Высота 3D-модели <small>Единицы сцены</small><input type="number" min={.1} max={20} step={.01} value={value.modelHeight??''} placeholder={String(modelHeightForToken({...value,modelHeight:null}))} onChange={e=>patch({modelHeight:e.target.value===''?null:Number(e.target.value)})}/></label>
    <label>Портрет<select value={value.portraitAsset?'uploaded':value.portrait} onChange={e=>patch({portrait:e.target.value as Token['portrait'],portraitAsset:null})}>
     {value.portraitAsset&&<option value="uploaded">Своё изображение</option>}{[['ranger','Следопыт'],['warrior','Воин'],['mage','Маг'],['enemy','Противник'],['custom','Стандартный']].map(([id,name])=><option key={id} value={id}>{name}</option>)}
    </select></label>
   </div>
   <div className="form-grid">
    {(['portrait','model'] as const).map(kind=><label key={kind}>{kind==='portrait'?'Загрузить портрет':'Загрузить GLB'} <small>{assetUploads[kind].hint}</small>
     <input type="file" accept={assetUploads[kind].accept} disabled={isDemo||uploading} onChange={e=>{
      const file=e.target.files?.[0];e.target.value='';if(file)void attach(file,kind);
     }}/>
    </label>)}
   </div>
   {isDemo&&<p className="muted">Для загрузки файлов сохраните кампанию.</p>}
  </details>}
  {gm&&d20&&<details><summary>Здоровье и спасброски</summary>
   <div className="form-grid">
    <label>Правило для 0 хитов<select value={value.deathSaveMode??'auto'} onChange={e=>patch({deathSaveMode:e.target.value as Token['deathSaveMode']})}><option value="auto">По типу персонажа</option><option value="character">Спасброски от смерти</option><option value="monster">Смерть при 0 хитов</option></select></label>
    <label>Медицина <small>Полный модификатор</small><input type="number" value={value.medicineBonus??''} placeholder={String(value.attributes['Мудрость']??0)} onChange={e=>patch({medicineBonus:e.target.value===''?null:Number(e.target.value)})}/></label>
   </div>
   {health?.status==='dead'?<button type="button" className="secondary" onClick={()=>void healthAction('token.revive')}>Вернуть к жизни с 1 хитом</button>:<>
    <div className="form-grid"><label>Ручной урон<input type="number" min={1} max={1_000_000} value={damage} onChange={e=>setDamage(Number(e.target.value))}/></label><label className="check-label"><input type="checkbox" checked={critical} onChange={e=>setCritical(e.target.checked)}/>Критический удар</label></div>
    <button type="button" className="secondary" disabled={!Number.isInteger(damage)||damage<1||damage>1_000_000} onClick={()=>void healthAction('token.damage')}>Применить урон</button>
    {health?.status==='stable'&&!world.state.combat.active&&<button type="button" className="secondary" onClick={()=>void healthAction('token.recover')}>Прошло {health.recoveryHours??1} ч. · восстановить 1 хит</button>}
   </>}
  </details>}
  {gm&&<details><summary>Заклинания, ячейки и боевые параметры</summary>
   <div className="form-grid">
    <label>Бонус атаки оружием<input type="number" value={value.attackBonus??4} onChange={e=>patch({attackBonus:Number(e.target.value)})}/></label>
    <label>Бонус атаки заклинанием<input type="number" value={value.spellAttackBonus??6} onChange={e=>patch({spellAttackBonus:Number(e.target.value)})}/></label>
    <label>Урон оружия<input value={value.damage??'1d8+2'} onChange={e=>patch({damage:e.target.value})}/></label>
    <label>Дальность оружия<input type="number" min={0} step={.1} value={value.attackRange??1.5} onChange={e=>patch({attackRange:Number(e.target.value)})}/></label>
    <label>Сложность спасброска<input type="number" min={1} max={50} value={value.saveDC??12} onChange={e=>patch({saveDC:Number(e.target.value)})}/></label>
    <label>Уровень<input type="number" min={1} max={20} value={value.level??1} onChange={e=>patch({level:Number(e.target.value)})}/></label>
   </div>
   <label>Известные и подготовленные заклинания<select aria-label="Известные заклинания" multiple size={8} value={value.abilities??[]} onChange={e=>patch({abilities:Array.from(e.target.selectedOptions).map(o=>o.value)})}>{spellOptions.map(o=><option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
   <div className="attribute-grid">{Array.from({length:9},(_,i)=>String(i+1)).map(n=><label key={n}>Ячейки {n} уровня<input type="number" min={0} max={100} value={value.spellSlots?.[n]??0} onChange={e=>patch({spellSlots:{...value.spellSlots,[n]:Number(e.target.value)}})}/></label>)}</div>
  </details>}
  {!!value.traits?.length&&<details><summary>Особенности расы и класса</summary>{value.traits.map((trait,i)=><p className="muted" key={i}>{trait}</p>)}</details>}
  <h4>Модификаторы характеристик</h4>
  <div className="attribute-grid">{world.state.system.attributes.map(name=><label key={name}><span>{name}</span><input type="number" disabled={!can} value={value.attributes[name]??0} onChange={e=>patch({attributes:{...value.attributes,[name]:Number(e.target.value)}})}/></label>)}</div>
  {d20&&(gm||token.ownerId===userId)&&<SkillBonuses token={value} canEdit={can} onChange={attributes=>patch({attributes})}/>}
  <label>Состояния <small>Через запятую</small><input aria-label="Состояния" disabled={!can} value={statusText??value.conditions.join(', ')} onChange={e=>editConditions(e.target.value)} placeholder="Отравлен, испуган…"/></label>
  {d20&&can&&<label>Добавить состояние<select value="" onChange={e=>editConditions([...value.conditions,e.target.value].join(', '))}>
   <option value="" disabled>Выберите состояние из справочника</option>
   {conditionOptions.map(c=>{
    const immune=token.conditionImmunities?.includes(c.id);
    return <option key={c.id} value={c.name} disabled={immune||value.conditions.includes(c.name)}>{c.name}{immune?' · иммунитет':''}</option>;
   })}
  </select></label>}
  {gm&&<><label>Заметки ведущего<textarea value={value.notes} onChange={e=>patch({notes:e.target.value})} rows={3}/></label><label className="check-label"><input type="checkbox" checked={value.hidden} onChange={e=>patch({hidden:e.target.checked})}/> Скрыть от игроков</label></>}
  <div className="modal-actions">{gm&&<button type="button" className="danger-button" onClick={async()=>{if(await command({type:'token.delete',id:value.id}))onClose();}}><Trash2 size={16}/>Удалить токен</button>}<button className="primary" disabled={!can||uploading}><Check size={16}/>Сохранить</button></div>
 </form>;
}
export function SceneEditor({scene,save,upload}:{scene:Scene;save:(patch:Partial<Scene>)=>void;upload:(file:File)=>Promise<string|null>}){
 const [value,setValue]=useState(scene),[busy,setBusy]=useState(false);
 const patch=(p:Partial<Scene>)=>setValue(v=>({...v,...p}));
 const light=value.lighting??defaultSceneLighting;
 function newBackground(map:string){
  patch({map,mapFit:value.mapFit??'contain',mapData:value.mapData?{...value.mapData,useSceneImage:!!map}:undefined});
 }
 return <form onSubmit={e=>{e.preventDefault();const {tokens,drawings,id,...rest}=value;void tokens;void drawings;void id;save(rest);}}>
  <label>Название сцены<input required value={value.name} onChange={e=>patch({name:e.target.value})}/></label>
  <label>Описание<input value={value.subtitle} onChange={e=>patch({subtitle:e.target.value})}/></label>
  <div className="map-upload" style={value.map?{backgroundImage:'linear-gradient(#11151c44,#11151cb0),url("'+value.map+'")',backgroundSize:value.mapFit==='contain'?'contain':'cover'}:{}}>
   <Upload size={27}/><strong>{busy?'Загрузка…':'Загрузить свою карту'}</strong><small>{assetUploads.map.hint}</small>
   <input aria-label="Загрузить карту" type="file" accept={assetUploads.map.accept} disabled={busy} onChange={async e=>{
    const file=e.target.files?.[0];e.target.value='';if(!file)return;
    setBusy(true);try{const url=await upload(file);if(url)newBackground(url);}finally{setBusy(false);}
   }}/>
  </div>
  {value.map&&<div className="form-grid"><label>Вписывание карты<select value={value.mapFit??'cover'} onChange={e=>patch({mapFit:e.target.value as Scene['mapFit']})}><option value="cover">Заполнить стол с обрезкой краёв</option><option value="contain">Показать карту целиком</option></select></label><button type="button" className="secondary" onClick={()=>newBackground('')}>Убрать фон карты</button></div>}
  <div className="form-grid">
   <label>Тип сетки<select value={value.grid} onChange={e=>patch({grid:e.target.value as Scene['grid']})}><option value="square">Квадратная</option><option value="hex">Гексагональная</option><option value="none">Без сетки</option></select></label>
   <label>Размер клетки<input type="number" min={20} max={150} value={value.gridSize} onChange={e=>patch({gridSize:Number(e.target.value)})}/></label>
   <label>Расстояние / клетка<input type="number" min={.1} step={.1} value={value.distance} onChange={e=>patch({distance:Number(e.target.value)})}/></label>
   <label>Единицы<input maxLength={10} value={value.unit} onChange={e=>patch({unit:e.target.value})}/></label>
  </div>
  <h4>Освещение сцены</h4>
  <div className="form-grid">
   <label>Цвет общего света<input type="color" value={light.color} onChange={e=>patch({lighting:{...light,color:e.target.value}})}/></label>
   <label>Яркость общего света <small>{Math.round(light.intensity*100)}%</small><input type="range" min={0} max={2} step={.05} value={light.intensity} onChange={e=>patch({lighting:{...light,intensity:Number(e.target.value)}})}/></label>
  </div>
  <label>Режим обзора<select value={value.visionMode??'shared'} onChange={e=>patch({visionMode:e.target.value as Scene['visionMode']})}><option value="shared">Общий обзор отряда</option><option value="owned">Каждый видит от своих фишек</option><option value="manual">Только ручное открытие</option></select></label>
  <label className="check-label"><input type="checkbox" checked={value.fog} onChange={e=>patch({fog:e.target.checked})}/> Закрыть карту туманом войны</label>
  {value.fog&&value.visionMode!=='manual'&&<label className="check-label">
   <input type="checkbox" checked={!!value.rememberFog} onChange={e=>patch({rememberFog:e.target.checked})}/>
   Запоминать разведку на этом этаже
  </label>}
  {scene.rememberFog&&value.rememberFog===false&&<p className="muted">При сохранении разведка этажа сбросится.</p>}
  <div className="modal-actions"><button className="primary" disabled={busy}>Сохранить сцену</button></div>
 </form>;
}
export function SystemEditor({system,onSave,gm}:{system:SystemProfile;onSave:(s:SystemProfile)=>void;gm:boolean}){
 const [current,setCurrent]=useState(structuredClone(system)),[json,setJson]=useState(JSON.stringify(system.dice,null,2)),[cancel,setCancel]=useState(JSON.stringify(system.cancellations)),[error,setError]=useState('');
 function choose(s:SystemProfile){setCurrent(structuredClone(s));setJson(JSON.stringify(s.dice,null,2));setCancel(JSON.stringify(s.cancellations));}
 return <form onSubmit={e=>{e.preventDefault();try{onSave({...current,dice:JSON.parse(json),cancellations:JSON.parse(cancel)});setError('');}catch{setError('Проверьте JSON костей и пар символов');}}}><div className="system-options">{SYSTEMS.map(s=><button type="button" disabled={!gm} key={s.id} className={s.id===current.id?'selected':''} onClick={()=>choose(s)}><Dices size={22}/><strong>{s.name}</strong><small>{s.subtitle}</small></button>)}</div><div className="form-grid"><label>Название системы<input value={current.name} disabled={!gm} onChange={e=>setCurrent({...current,name:e.target.value})}/></label><label>Основной бросок<input value={current.formula} disabled={!gm} onChange={e=>setCurrent({...current,formula:e.target.value})}/></label></div><label>Характеристики <small>Через запятую</small><input disabled={!gm} value={current.attributes.join(', ')} onChange={e=>setCurrent({...current,attributes:e.target.value.split(',').map(a=>a.trim()).filter(Boolean)})}/></label><details><summary>Свои кости и символы</summary><p className="muted">Определите кость с любым числом граней. Каждая грань содержит label, value и необязательные symbols. Бросок: <code>3d[oracle]</code>. Идентификаторы: латинские буквы, цифры, дефис и подчёркивание.</p><label>Кости · JSON<textarea className="code-input" disabled={!gm} rows={14} value={json} onChange={e=>setJson(e.target.value)} spellCheck={false}/></label><label>Взаимное погашение символов · JSON<input disabled={!gm} value={cancel} onChange={e=>setCancel(e.target.value)}/></label><button type="button" className="secondary" onClick={()=>choose(SYSTEMS[4])}>Загрузить пример с символами</button></details>{error&&<p className="form-error">{error}</p>}<div className="hint">Профили настраивают кости и характеристики. Тексты правил и автоматизация всех особенностей конкретных игр в комплект не входят.</div><div className="modal-actions"><button className="primary" disabled={!gm}>Применить систему</button></div></form>;
}
export const DICE_EXAMPLES=[['Классический d20','1d20+4'],['Преимущество','2d20kh1'],['Помеха','2d20kl1'],['Процентная проверка','1d100'],['Пул успехов','8d6>=5'],['Успехи и провалы','8d10cs>=8cf=1'],['Взрывные кости','4d6!'],['Переброс единиц','4d6r=1'],['Один переброс','4d6ro<3'],['Fate / Fudge','4dF+2'],['3d6','3d6'],['2d6 + модификатор','2d6+2'],['Нестандартный d24','1d24'],['Подбросить монету','1d2'],['Убрать низшую','4d6dl1'],['Арифметика','(2d8+4)*2']];
export function DiceLibrary({onRoll,onFormula,system}:{onRoll:(f:string)=>void;onFormula:(f:string)=>void;system:SystemProfile}){const [sides,setSides]=useState(36),[count,setCount]=useState(1);return <><div className="dice-library"><div className="any-die"><h3>Свой бросок</h3><div className="form-grid"><label>Количество<input type="number" min={1} max={200} value={count} onChange={e=>setCount(Number(e.target.value))}/></label><label>Граней<input type="number" min={2} max={1000000000} value={sides} onChange={e=>setSides(Number(e.target.value))}/></label></div><button className="primary" onClick={()=>onRoll(`${count}d${sides}`)}><Dices size={18}/>Бросить {count}d{sides}</button></div><div className="formula-examples">{DICE_EXAMPLES.map(([label,f])=><button key={f} onClick={()=>onFormula(f)}><span>{label}</span><code>{f}</code><ArrowUpRight size={14}/></button>)}</div></div>{system.dice.length>0&&<><h4>Кости системы</h4><div className="custom-dice-list">{system.dice.map(d=><button className="secondary" key={d.id} onClick={()=>onRoll(`1d[${d.id}]`)}>{d.name}<span>{d.faces.map(f=>f.label).slice(0,12).join(' · ')}</span></button>)}</div></>}<p className="muted">kh / kl — оставить высшие / низшие · dh / dl — отбросить · ! — взрыв · r — переброс · ro — один переброс · cs / cf — успехи / провалы. До 200 костей в группе и 1000 результатов с модификаторами.</p></>;}
const newMacro:Macro={id:'',name:'',formula:'1d20'};

export function MacroEditor({macros,pending,save,remove}:{
 macros:Macro[];
 pending:boolean;
 save:(macro:Macro)=>Promise<boolean>;
 remove:(id:string)=>Promise<boolean>;
}){
 const [draft,setDraft]=useState(newMacro);
 return <>
  {macros.length>0&&<div className="macro-list">
   {macros.map(m=><div key={m.id}>
    <Dices size={18}/>
    <strong>{m.name}</strong>
    <code>{m.formula}</code>
    <button type="button" className="icon-button" aria-label={`Изменить ${m.name}`} title="Изменить" disabled={pending} onClick={()=>setDraft(m)}><Pencil size={16}/></button>
    <button type="button" className="icon-button" aria-label={`Удалить ${m.name}`} title="Удалить" disabled={pending} onClick={async()=>{
     if(await remove(m.id)&&draft.id===m.id)setDraft(newMacro);
    }}><Trash2 size={16}/></button>
   </div>)}
  </div>}
  <form onSubmit={async e=>{
   e.preventDefault();
   if(await save({...draft,id:draft.id||crypto.randomUUID()}))setDraft(newMacro);
  }}>
   <div className="form-grid">
    <label>Название<input required value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})} maxLength={100} disabled={pending}/></label>
    <label>Формула<input required value={draft.formula} onChange={e=>setDraft({...draft,formula:e.target.value})} maxLength={300} disabled={pending}/></label>
   </div>
   <div className="modal-actions">
    {draft.id&&<button type="button" className="secondary" disabled={pending} onClick={()=>setDraft(newMacro)}>Отмена</button>}
    <button type="submit" className="primary" disabled={pending}>
     {draft.id?<><Check size={16}/>Сохранить макрос</>:<><Plus size={16}/>Добавить макрос</>}
    </button>
   </div>
  </form>
 </>;
}
