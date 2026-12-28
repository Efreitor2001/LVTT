import {useId,useState, type FormEvent} from 'react';
import {Layers3, Settings2} from 'lucide-react';
import {floorMap, floorOf, groundFloor, linkEnds, type FloorLink, type FloorPosition} from '../../lib/game/floors';
import {floorBelow,zoneContains} from '../../lib/game/floor-geometry';
import {BoardArtwork,GridArtwork} from './BoardLayers';
import {mapSize,snapToScene} from '../../lib/game/map-space';
import type {Command,Scene,Token} from '../../lib/game/types';

function floorOptions(scene: Scene) {
 return [
  {id: groundFloor, name: scene.groundName??'Основной этаж', elevation: 0},
  ...(scene.floors ?? []),
 ].sort((a,b) => b.elevation-a.elevation);
}

export function FloorControls({scene,id,choose,gm,edit,token,userId,travel,follow,toggleFollow,setAltitude,fall,readOnly=false}: {
 scene: Scene; id: string; choose: (id:string)=>void; gm: boolean; edit: ()=>void; token?: Token;
 userId: string; travel:(link:FloorLink,end:FloorPosition)=>void;setAltitude:(value:number)=>void;fall:()=>void; follow:boolean; toggleFollow:()=>void;readOnly?:boolean;
}) {
 if (!gm && !scene.floors?.length) return null;
 const landing=token&&(gm||token.ownerId===userId)&&!!scene.floors?.length?floorBelow(scene,token):null;
 const links=token && floorOf(token)===id && (gm||token.ownerId===userId)
  ? scene.floorLinks?.flatMap(link=>{
   const ends=linkEnds(link,token);
   return ends&&Math.hypot(ends.start.x-token.x,ends.start.y-token.y)<=floorMap(scene,id).gridSize*.65 ? [{link,end:ends.end}] : [];
  })
  : [];
 return <div className="board-floors">
  <label title="Этаж карты"><Layers3 size={16}/><select aria-label="Этаж карты" value={id} onChange={event=>choose(event.target.value)}>
   {floorOptions(scene).map(floor=><option key={floor.id} value={floor.id}>{floor.name}{floor.elevation ? ' ('+floor.elevation+' '+scene.unit+')' : ''}</option>)}
  </select></label>
  {gm&&<button type="button" className="icon-button" onClick={edit} title="Настроить этажи" aria-label="Настроить этажи"><Settings2 size={16}/></button>}
  {!readOnly&&!!scene.floors?.length&&<button type="button" className="secondary" aria-pressed={follow} onClick={toggleFollow}>За фишкой</button>}
  {token&&floorOf(token)===id&&(gm||token.ownerId===userId&&token.canFly)&&!!scene.floors?.length&&<details className="flight-control">
   <summary>Высота {token.altitude??0} {scene.unit}</summary>
   <form key={token.id+':'+(token.altitude??0)} onSubmit={event=>{event.preventDefault();setAltitude(Number(new FormData(event.currentTarget).get('altitude')));}}>
    <label>Над полом<input type="number" name="altitude" required min="0" max="1000" step="any" defaultValue={token.altitude??0}/></label>
    <button className="secondary">Применить</button>
   </form>
  </details>}
  {token&&landing&&floorOf(token)===id&&(token.altitude||landing.floorId!==floorOf(token))&&<button type="button" className="secondary" onClick={fall}>Спуститься до опоры</button>}
  {links?.map(({link,end})=><button type="button" key={link.id} className="secondary" title={link.cost+' '+scene.unit} onClick={()=>travel(link,end)}>{link.name} → {floorOptions(scene).find(f=>f.id===end.floorId)?.name}</button>)}
 </div>;
}

export function TransitionPoint({label,suffix,scene,initial,onChange}:{
 label:string;suffix:string;scene:Scene;initial:FloorPosition;onChange?:(point:FloorPosition)=>void;
}){
 const [point,updatePoint]=useState(initial);
 function setPoint(next:FloorPosition){updatePoint(next);onChange?.(next);}
 const prefix=useId().replace(/[^a-z0-9]/gi,'');
 const map=floorMap(scene,point.floorId);
 const {width,height}=mapSize(map.mapData);
 const radius=Math.max(width,height)*.021;
 return <fieldset className="floor-endpoint">
  <legend>{label}</legend>
  <label>Этаж<select name={'floor'+suffix} value={point.floorId} onChange={event=>{
   const floorId=event.target.value;
   const next=floorMap(scene,floorId);
   setPoint({...snapToScene(point,next),floorId});
  }}>{floorOptions(scene).map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
  {(['x','y'] as const).map(axis=><label key={axis}>{axis.toUpperCase()}
   <input required type="number" min="0" max={axis==='x'?width:height} step="any" name={axis+suffix} value={point[axis]}
    onChange={e=>setPoint({...point,[axis]:Number(e.target.value)})}/>
  </label>)}
  <svg className="transition-plan" viewBox={'0 0 '+width+' '+height} aria-label={label+(onChange?' на плане':' перехода на плане')} onClick={event=>{
   const matrix=event.currentTarget.getScreenCTM();
   if(!matrix)return;
   const position=new DOMPoint(event.clientX,event.clientY).matrixTransform(matrix.inverse());
   if(position.x<0||position.y<0||position.x>width||position.y>height)return;
   setPoint({...snapToScene(position,map),floorId:point.floorId});
  }}>
   <BoardArtwork scene={map} prefix={prefix}/>
   <GridArtwork scene={map} id={'grid'+prefix}/>
   {(map.walls??[]).map(wall=><line key={wall.id} x1={wall.x1} x2={wall.x2} y1={wall.y1} y2={wall.y2}
    stroke={wall.open?'#8bdba5':'#181e20'} strokeWidth={radius*.27}/>)}
   <circle cx={point.x} cy={point.y} r={radius} fill="#e4a458" stroke="#221711" strokeWidth={radius*.25}/>
   <circle cx={point.x} cy={point.y} r={radius*.36} fill="#fff"/>
  </svg>
 </fieldset>;
}

export function FloorEditor({scene,activeFloor,token,command,openMap,upload}: {
 scene:Scene; activeFloor:string; token?:Token; command:(c:Command)=>Promise<boolean>; openMap:(id:string)=>void;upload:(file:File)=>Promise<string|null>;
}) {
 const floors=floorOptions(scene);
 const [selected,setSelected]=useState(activeFloor===groundFloor?'':activeFloor);
 const [linkId,setLinkId]=useState(''),[zoneId,setZoneId]=useState('');
 const zone=scene.floorZones?.find(z=>z.id===zoneId);
 const floor=scene.floors?.find(f=>f.id===selected);
 const link=scene.floorLinks?.find(l=>l.id===linkId);
 const other=floors.find(f=>f.id!==activeFloor)?.id??groundFloor;

 async function saveFloor(event:FormEvent<HTMLFormElement>) {
  event.preventDefault();
  const data=new FormData(event.currentTarget),id=floor?.id??crypto.randomUUID();
  if(await command({type:'floor.save',floor:{id,name:String(data.get('name')),elevation:Number(data.get('elevation')),offsetX:Number(data.get('offsetX')),offsetY:Number(data.get('offsetY')),surfaceOnly:data.has('surfaceOnly')}}))setSelected(id);
 }

 async function saveLink(event:FormEvent<HTMLFormElement>) {
  event.preventDefault();
  const data=new FormData(event.currentTarget),id=link?.id??crypto.randomUUID();
  function endpoint(suffix:string) {
   return {floorId:String(data.get('floor'+suffix)),x:Number(data.get('x'+suffix)),y:Number(data.get('y'+suffix))};
  }
  if(await command({type:'floor.link',link:{id,name:String(data.get('name')),from:endpoint('From'),to:endpoint('To'),cost:Number(data.get('cost')),oneWay:data.has('oneWay'),openRadius:Number(data.get('openRadius'))||undefined}}))setLinkId(id);
 }

 function fields(label:string,suffix:string,point?:FloorPosition) {
  const floorId=point?.floorId??(suffix==='From'?activeFloor:other);
  const {width,height}=mapSize(floorMap(scene,floorId).mapData);
  const marker=token&&floorOf(token)===floorId?token:undefined;
  return <TransitionPoint label={label} suffix={suffix} scene={scene} initial={{
   floorId,x:point?.x??marker?.x??Math.round(width/2),y:point?.y??marker?.y??Math.round(height/2),
  }}/>;
 }

 return <div className="floor-editor">
  <label>Этаж<select value={selected} onChange={event=>setSelected(event.target.value)}>
   <option value="">Новый этаж</option>{scene.floors?.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}
  </select></label>
  <form key={selected} onSubmit={saveFloor}>
   <label>Название этажа<input name="name" required maxLength={100} defaultValue={floor?.name??''}/></label>
   <label>Высота ({scene.unit})<input name="elevation" required type="number" step="any" defaultValue={floor?.elevation??3}/></label>
   <details><summary>Совмещение с основным этажом</summary>
    <label>Смещение X на плане<input name="offsetX" type="number" step="any" defaultValue={floor?.offsetX??0}/></label>
    <label>Смещение Y на плане<input name="offsetY" type="number" step="any" defaultValue={floor?.offsetY??0}/></label>
   </details>
   <label className="check-label"><input name="surfaceOnly" type="checkbox" defaultChecked={floor?.surfaceOnly}/>Пол только внутри комнат и коридоров</label>
   <div className="form-actions"><button className="primary">{floor?'Сохранить этаж':'Добавить этаж'}</button>
    {floor&&<button type="button" className="secondary" onClick={()=>openMap(floor.id)}>Редактор карты этажа</button>}
   </div>
  </form>
  {floor&&<details><summary>Удаление этажа</summary>
   <p>Карта этажа и связанные переходы будут удалены из локации.</p>
   <button type="button" className="danger-button" onClick={async()=>{if(await command({type:'floor.delete',id:floor.id}))setSelected('');}}>Удалить этаж</button>
  </details>}
  {token&&<label className="check-label"><input type="checkbox" checked={!!token.canFly} onChange={event=>void command({type:'token.update',id:token.id,patch:{canFly:event.target.checked}})}/>Полёт разрешён: {token.name}</label>}
  <details><summary>Основной этаж и рисунок локации</summary>
   <form onSubmit={event=>{event.preventDefault();const data=new FormData(event.currentTarget);void command({type:'floor.ground',floor:{groundName:String(data.get('name')),surfaceOnly:data.has('surfaceOnly')}});}}>
    <label>Название основного этажа<input name="name" required defaultValue={scene.groundName??'Основной этаж'}/></label>
    <label className="check-label"><input name="surfaceOnly" type="checkbox" defaultChecked={scene.surfaceOnly}/>Пол только внутри комнат и коридоров</label>
    <button className="secondary">Сохранить основной этаж</button>
   </form>
   <label>Рисунок для разметки этажей<input type="file" accept="image/*" onChange={async event=>{
    const file=event.target.files?.[0];if(!file)return;const image=await upload(file);if(image)await command({type:'floor.reference',image});
   }}/></label>
   <button type="button" className="secondary" onClick={()=>openMap(groundFloor)}>Редактор основного этажа</button>
  </details>
  {floors.length>1&&<details>
   <summary>Объёмные зоны</summary>
   <label>Зона<select value={zoneId} onChange={e=>setZoneId(e.target.value)}><option value="">Новая зона</option>
    {scene.floorZones?.map(z=><option key={z.id} value={z.id}>{z.name}</option>)}
   </select></label>
   <form key={zoneId} onSubmit={async event=>{
    event.preventDefault();const data=new FormData(event.currentTarget),id=zone?.id??crypto.randomUUID();
    if(await command({type:'floor.zone',zone:{id,difficult:data.has('difficult'),name:String(data.get('name')),floorId:String(data.get('floor')),x:Number(data.get('x')),y:Number(data.get('y')),radius:Number(data.get('radius')),height:Number(data.get('height')),active:data.has('active')}}))setZoneId(id);
   }}>
    <label>Название зоны<input name="name" required maxLength={100} defaultValue={zone?.name??'Газ'}/></label>
    <label>Исходный этаж<select name="floor" defaultValue={zone?.floorId??activeFloor}>{floors.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
    <div className="floor-endpoint">
     <label>X<input name="x" type="number" min="0" required defaultValue={zone?.x??token?.x??300}/></label>
     <label>Y<input name="y" type="number" min="0" required defaultValue={zone?.y??token?.y??300}/></label>
     <label>Радиус ({scene.unit})<input name="radius" type="number" step="any" min=".1" required defaultValue={zone?.radius??4}/></label>
     <label>Высота ({scene.unit})<input name="height" type="number" step="any" min=".1" required defaultValue={zone?.height??4}/></label>
    </div>
    <label className="check-label"><input name="difficult" type="checkbox" defaultChecked={zone?.difficult}/>Труднопроходимая местность на исходном этаже</label>
    <label className="check-label"><input name="active" type="checkbox" defaultChecked={zone?.active??true}/>Активна</label>
    {zone?.active&&<p>В зоне: {scene.tokens.filter(t=>zoneContains(scene,zone,t)).map(t=>t.name).join(', ')||'никого'}.</p>}
    <div className="form-actions"><button className="primary">Сохранить зону</button>
     {zone&&<button type="button" className="secondary" onClick={async()=>{if(await command({type:'floor.zone.delete',id:zone.id}))setZoneId('');}}>Удалить зону</button>}
    </div>
   </form>
  </details>}
  {floors.length>1&&<>
   <h4>Переходы между этажами</h4>
   <label>Переход<select value={linkId} onChange={event=>setLinkId(event.target.value)}>
    <option value="">Новый переход</option>{scene.floorLinks?.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}
   </select></label>
   <form key={linkId+':'+floors.length} onSubmit={saveLink}>
    <label>Название перехода<input name="name" required maxLength={100} defaultValue={link?.name??'Лестница'}/></label>
    <p className="muted">Щёлкните на плане каждого этажа, чтобы отметить обе точки перехода.</p>
    {fields('Начало','From',link?.from)}{fields('Назначение','To',link?.to)}
    <label>Стоимость движения ({scene.unit})<input name="cost" required type="number" min=".1" step="any" defaultValue={link?.cost??scene.distance}/></label>
    <label>Радиус проёма в верхнем полу (пиксели, 0 — без проёма)<input name="openRadius" type="number" min="0" max="2000" defaultValue={link?.openRadius??0}/></label>
    <label className="check-label"><input type="checkbox" name="oneWay" defaultChecked={link?.oneWay}/>В одну сторону</label>
    <div className="form-actions"><button className="primary">Сохранить переход</button>
     {link&&<button type="button" className="secondary" onClick={async()=>{if(await command({type:'floor.unlink',id:link.id}))setLinkId('');}}>Удалить переход</button>}
    </div>
   </form>
  </>}
 </div>;
}
