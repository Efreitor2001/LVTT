import {ArrowDown,ArrowUp,Copy,Eye,EyeOff,Group,Layers3,LockKeyhole,Plus,RotateCw,Trash2,Ungroup,UnlockKeyhole} from 'lucide-react';
import {MAP_OBJECTS,MATERIALS,type MapDocument,type MapElement} from '../../lib/game/map-document';
import {isWaterSurface} from '../../lib/game/water';
import {defaultSceneLighting,sourceLighting} from '../../lib/game/lighting';
import {mapSize,maxMapSide,minMapSide} from '../../lib/game/map-space';
import {drawingNames} from '../../lib/game/drawings';
import {ArtworkDefs,ElementArtwork,materialNames,objectNames} from './MapArtwork';

export function EditorNumber({label,value,min,max,step=1,onChange}:{label:string;value:number;min:number;max:number;step?:number;onChange:(value:number)=>void}){
 return <label>{label}<input key={value} type="number" min={min} max={max} step={step} defaultValue={value} onKeyDown={event=>{if(event.key==='Enter')event.currentTarget.blur();}} onBlur={event=>{
  const input=event.currentTarget,next=input.valueAsNumber;
  const bounded=Number.isFinite(next)?Math.min(max,Math.max(min,step===1?Math.round(next):next)):value;
  input.value=String(bounded);if(bounded!==value)onChange(bounded);
 }}/></label>;
}

export type ToolSettings={material:MapElement['material'];asset:NonNullable<MapElement['asset']>;shape:'rect'|'ellipse';solid:boolean;size:number;color:string;cells:number};

export default function MapEditorInspector({doc,layer,active,selection,tool,title,settings,background,sizeSection,chooseLayer,newLayer,moveLayer,deleteLayer,updateLayer,patchDoc,patchNode,updateSettings,duplicate,remove,group,promote,objectPreview}: {
 doc:MapDocument;layer:MapDocument['layers'][number];active?:MapElement;selection:string[];tool:string;title:string;settings:ToolSettings;background:boolean;sizeSection:React.RefObject<HTMLDetailsElement|null>;
 chooseLayer:(id:string)=>void;newLayer:()=>void;moveLayer:(direction:number)=>void;deleteLayer:()=>void;updateLayer:(id:string,patch:Partial<MapDocument['layers'][number]>)=>void;
 patchDoc:(patch:Partial<MapDocument>)=>void;patchNode:(patch:Partial<MapElement>)=>void;updateSettings:(patch:Partial<ToolSettings>)=>void;
 duplicate:()=>void;remove:()=>void;group:(enabled:boolean)=>void;promote:()=>void;objectPreview:(asset:NonNullable<MapElement['asset']>)=>MapElement;
}){
 const size=mapSize(doc),light=active&&selection.length===1?sourceLighting(active):null,lighting=doc.lighting??defaultSceneLighting;
 const origin=doc.gridOrigin??{x:0,y:0};
 return <aside className="editor-inspector">
  <section className="editor-section"><h3>{title}</h3>
   {['room','terrain'].includes(tool)&&<label>Форма<select value={settings.shape} onChange={e=>updateSettings({shape:e.target.value as ToolSettings['shape']})}><option value="rect">Прямоугольник</option><option value="ellipse">Круг / овал</option></select></label>}
   {['room','corridor','terrain','polygon','wall'].includes(tool)&&<label>Материал<select value={settings.material} onChange={e=>updateSettings({material:e.target.value as MapElement['material']})}>{MATERIALS.map(value=><option key={value} value={value}>{materialNames[value]}</option>)}</select></label>}
   {(tool==='room'||tool==='corridor')&&<label className="check-label"><input type="checkbox" checked={settings.solid} onChange={e=>updateSettings({solid:e.target.checked})}/>Стены по периметру</label>}
   {['corridor','object','door','window','brush','mask'].includes(tool)&&<EditorNumber label={tool==='brush'||tool==='mask'?'Толщина кисти':'Размер'} value={settings.size} min={8} max={400} onChange={value=>updateSettings({size:value})}/>}
   {tool==='brush'&&<label>Цвет кисти<input type="color" value={settings.color} onChange={e=>updateSettings({color:e.target.value})}/></label>}
   {tool==='polygon'&&<p className="muted">Точки по клику. Двойной клик завершает многоугольник.</p>}
   {['crop','mask','extract'].includes(tool)&&<p className="muted">{active?.raster?(tool==='mask'?'Проведите по изображению, чтобы скрыть участок.':'Выделите прямоугольник на изображении.'):'Выберите слой изображения на холсте.'}</p>}
   {tool==='calibrate'&&<><EditorNumber label="Клеток в отрезке" value={settings.cells} min={1} max={60} onChange={cells=>updateSettings({cells})}/><p className="muted">Укажите две точки вдоль ряда сетки на изображении.</p></>}
   {tool==='object'&&<div className="editor-object-library"><svg width="0" height="0" aria-hidden="true"><ArtworkDefs prefix="editor-library-art"/></svg>{MAP_OBJECTS.map(asset=><button type="button" key={asset} className={settings.asset===asset?'active':''} aria-label={objectNames[asset]} title={objectNames[asset]} onClick={()=>updateSettings({asset})}>
    <svg viewBox="0 0 80 80" aria-hidden="true"><ElementArtwork prefix="editor-library-art" node={objectPreview(asset)}/></svg><span>{objectNames[asset]}</span>
   </button>)}</div>}
  </section>
  {active&&<section className="editor-section editor-properties"><h3>Выделено {selection.length}</h3>
   <div className="editor-selection-actions">
    <button type="button" title="Дублировать" aria-label="Дублировать объект" onClick={duplicate}><Copy size={15}/></button>
    <button type="button" title="Повернуть на 90°" aria-label="Повернуть на 90°" onClick={()=>patchNode({rotation:(active.rotation+90)%360})}><RotateCw size={15}/></button>
    <button type="button" title="Сгруппировать" aria-label="Сгруппировать объекты" disabled={selection.length<2} onClick={()=>group(true)}><Group size={15}/></button>
    <button type="button" title="Разгруппировать" aria-label="Разгруппировать объекты" disabled={!active.groupId} onClick={()=>group(false)}><Ungroup size={15}/></button>
    <button type="button" title="Удалить" aria-label="Удалить объект карты" onClick={remove}><Trash2 size={15}/></button>
   </div>
   <label>Слой объекта<select value={active.layerId} onChange={e=>patchNode({layerId:e.target.value})}>{doc.layers.filter(l=>l.id===active.layerId||l.visible&&!l.locked).map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
   {selection.length===1&&<div className="editor-pair">{([['x','X'],['y','Y'],['w','Ширина'],['h','Высота'],['rotation','Угол']] as const).map(([key,label])=><EditorNumber key={key} label={'Объект · '+label} value={Math.round(active[key])} min={key==='w'||key==='h'?1:key==='rotation'?-3600:-maxMapSide} max={key==='rotation'?3600:2*maxMapSide} onChange={value=>{
    const points=(key==='w'||key==='h')?active.points?.map(p=>({...p,[key==='w'?'x':'y']:key==='w'?p.x*value/active.w:p.y*value/active.h})):active.points;
    patchNode({[key]:value,points});
   }}/>)}</div>}
   {['room','corridor','terrain','wall'].includes(active.kind)&&<label>Материал объекта<select value={active.material} onChange={e=>patchNode({material:e.target.value as MapElement['material']})}>{MATERIALS.map(m=><option key={m} value={m}>{materialNames[m]}</option>)}</select></label>}
   {selection.length===1&&isWaterSurface(active)&&<div className="editor-water">
    <label>Поведение в воде<select value={active.water?.mode??'decoration'} onChange={e=>{
     const mode=e.target.value;
     patchNode({water:mode==='decoration'?undefined:{depth:active.water?.depth??(mode==='swim'?2:.4),mode:mode==='swim'?'swim':'wade',pass:active.water?.pass??'normal'}});
    }}>
     <option value="decoration">Декорация</option><option value="wade">Вброд</option><option value="swim">Плавание</option>
    </select></label>
    {active.water&&<>
     <EditorNumber label={'Глубина ('+(doc.unit??'м')+')'} min={0} max={1000} step={.1} value={active.water.depth}
      onChange={depth=>patchNode({water:{...active.water!,depth}})}/>
     <label>Проход<select value={active.water.pass} onChange={e=>patchNode({water:{...active.water!,pass:e.target.value as NonNullable<MapElement['water']>['pass']}})}>
      <option value="normal">Обычный</option><option value="difficult">Труднопроходимая местность</option><option value="blocked">Закрыт для игроков</option>
     </select></label>
    </>}
   </div>}
   {active.kind==='text'&&<label>Подпись<input value={active.label} maxLength={200} onChange={e=>patchNode({label:e.target.value})}/></label>}
   {(active.kind==='text'||active.kind==='stroke')&&<label>Цвет объекта<input type="color" value={active.color} onChange={e=>patchNode({color:e.target.value})}/></label>}
   {(active.kind==='room'||active.kind==='corridor')&&<label className="check-label"><input type="checkbox" checked={active.solid} onChange={e=>patchNode({solid:e.target.checked})}/>Стены выбранного объекта</label>}
   {active.kind==='door'&&<label className="check-label"><input type="checkbox" checked={active.open} onChange={e=>patchNode({open:e.target.checked})}/>Дверь открыта</label>}
   {!!active.raster?.erasures?.length&&<button className="secondary" type="button" onClick={()=>patchNode({raster:{...active.raster!,erasures:[]}})}>Восстановить стёртые участки</button>}
   {light&&<div className="editor-light">
    <label>Цвет источника<input type="color" value={light.color} onChange={e=>patchNode({light:{...light,color:e.target.value}})}/></label>
    <EditorNumber label="Яркость источника" min={0} max={2} step={.05} value={light.intensity} onChange={intensity=>patchNode({light:{...light,intensity}})}/>
    <div className="editor-pair"><EditorNumber label="Яркий свет (футы)" min={0} max={300} value={light.brightFeet} onChange={brightFeet=>patchNode({light:{...light,brightFeet}})}/>
     <EditorNumber label="Тусклый свет ещё (футы)" min={0} max={300} value={light.dimFeet} onChange={dimFeet=>patchNode({light:{...light,dimFeet}})}/></div>
   </div>}
  </section>}
  <section className="editor-section"><div className="editor-layer-heading"><h3><Layers3 size={13}/>Слои</h3><button type="button" aria-label="Добавить слой карты" disabled={doc.layers.length>=30} onClick={newLayer}><Plus size={16}/></button></div>
   <div className="editor-layers">{[...doc.layers].reverse().map(l=><div key={l.id} className={layer.id===l.id?'active':''}>
    <button type="button" className="editor-layer-name" onClick={()=>chooseLayer(l.id)}>{l.name}<small>{doc.elements.filter(n=>n.layerId===l.id).length}</small></button>
    <button type="button" aria-label={(l.visible?'Скрыть слой ':'Показать слой ')+l.name} onClick={()=>updateLayer(l.id,{visible:!l.visible})}>{l.visible?<Eye size={15}/>:<EyeOff size={15}/>}</button>
    <button type="button" aria-label={(l.locked?'Разблокировать слой ':'Заблокировать слой ')+l.name} onClick={()=>updateLayer(l.id,{locked:!l.locked})}>{l.locked?<LockKeyhole size={15}/>:<UnlockKeyhole size={15}/>}</button>
   </div>)}</div>
   <label>Название слоя<input value={layer.name} onChange={e=>updateLayer(layer.id,{name:e.target.value||'Слой'})} maxLength={50}/></label>
   <EditorNumber label="Непрозрачность слоя (%)" min={0} max={100} value={Math.round((layer.opacity??1)*100)} onChange={value=>updateLayer(layer.id,{opacity:value/100})}/>
   <div className="editor-layer-actions"><button type="button" aria-label="Поднять слой" onClick={()=>moveLayer(1)}><ArrowUp size={15}/></button><button type="button" aria-label="Опустить слой" onClick={()=>moveLayer(-1)}><ArrowDown size={15}/></button>
    <button type="button" aria-label="Удалить слой" disabled={doc.layers.length===1||layer.locked} onClick={deleteLayer}><Trash2 size={15}/></button></div>
  </section>
  <details className="editor-section" ref={sizeSection}><summary>Размер и масштаб карты</summary>
   <div className="editor-pair"><EditorNumber label="Ширина холста" min={minMapSide} max={maxMapSide} value={size.width} onChange={width=>patchDoc({width})}/><EditorNumber label="Высота холста" min={minMapSide} max={maxMapSide} value={size.height} onChange={height=>patchDoc({height})}/></div>
   <button type="button" className="secondary" onClick={()=>patchDoc({width:12_000,height:8000,grid:'square',gridSize:60,gridOrigin:{x:0,y:0},distance:5,unit:'км'})}>Королевство</button>
   <label>Цвет фона<input type="color" value={doc.background} onChange={e=>patchDoc({background:e.target.value})}/></label>
   {background&&<><label className="check-label"><input type="checkbox" checked={doc.useSceneImage} onChange={e=>patchDoc({useSceneImage:e.target.checked})}/>Показывать фоновую карту сцены</label><button className="secondary" type="button" onClick={promote}>Редактировать фон как слой</button></>}
   <label>Тип сетки<select value={doc.grid??'square'} onChange={e=>patchDoc({grid:e.target.value as MapDocument['grid']})}><option value="square">Квадраты</option><option value="hex">Шестиугольники</option><option value="none">Без сетки</option></select></label>
   <div className="editor-pair"><EditorNumber label="Размер клетки" min={20} max={150} value={doc.gridSize} onChange={gridSize=>patchDoc({gridSize})}/><EditorNumber label="Расстояние в клетке" min={.1} max={1000} step={.1} value={doc.distance??1.5} onChange={distance=>patchDoc({distance})}/></div>
   <label>Единица расстояния<input value={doc.unit??'м'} maxLength={10} onChange={e=>patchDoc({unit:e.target.value||'м'})}/></label>
   <div className="editor-pair"><EditorNumber label="Смещение сетки X" min={-maxMapSide} max={maxMapSide} value={origin.x} onChange={x=>patchDoc({gridOrigin:{...origin,x}})}/><EditorNumber label="Смещение сетки Y" min={-maxMapSide} max={maxMapSide} value={origin.y} onChange={y=>patchDoc({gridOrigin:{...origin,y}})}/></div>
  </details>
  <details className="editor-section"><summary>Туман и освещение</summary>
   <label className="check-label"><input type="checkbox" checked={doc.fog??false} onChange={e=>patchDoc({fog:e.target.checked})}/>Туман войны</label>
   <label>Видимость<select value={doc.visionMode??'shared'} onChange={e=>patchDoc({visionMode:e.target.value as MapDocument['visionMode']})}><option value="shared">Общая для отряда</option><option value="owned">Только от своих токенов</option><option value="manual">Открывает ведущий</option></select></label>
   {!!doc.fogRegions?.length&&<ul className="editor-fog-list">{doc.fogRegions.map((d,i)=><li key={d.id}>{drawingNames[d.kind]} {i+1}<button type="button" aria-label={'Удалить область тумана '+(i+1)} onClick={()=>patchDoc({fogRegions:doc.fogRegions!.filter(region=>region.id!==d.id)})}><Trash2 size={14}/></button></li>)}</ul>}
   <label>Цвет освещения<input type="color" value={lighting.color} onChange={e=>patchDoc({lighting:{...lighting,color:e.target.value}})}/></label>
   <EditorNumber label="Яркость сцены" min={0} max={2} step={.05} value={lighting.intensity} onChange={intensity=>patchDoc({lighting:{...lighting,intensity}})}/>
  </details>
 </aside>;
}
