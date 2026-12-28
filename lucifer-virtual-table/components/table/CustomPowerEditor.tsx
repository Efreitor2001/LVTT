import {abilityNames} from '../../lib/game/battle';
import {damageLabel,conditionOptions} from '../../lib/game/srd-ru';
import {customPowerSchema} from '../../lib/game/validation';
import type {Card} from '../../lib/game/workshop';

type Power=NonNullable<Card['power']>;

export function CustomPowerEditor({power,magic,update}:{power:Power;magic:boolean;update:(value:Power)=>void}){
 function patch<K extends keyof Power>(key:K,value:Power[K]){update({...power,[key]:value});}
 return <fieldset>
  <legend>Параметры действия на столе</legend>
  <div className="form-grid">
   <label>Разрешение<select value={power.kind} onChange={e=>patch('kind',e.target.value as Power['kind'])}>
    <option value="attack">Бросок атаки</option><option value="save">Спасбросок</option><option value="heal">Лечение</option><option value="utility">Без встречного броска</option>
   </select></label>
   <label>Ресурс<select value={power.cost} onChange={e=>patch('cost',e.target.value as Power['cost'])}>
    <option value="action">Действие</option><option value="bonus">Бонусное действие</option><option value="reaction">Реакция</option>
   </select></label>
   {magic&&<label>Минимальный уровень ячейки<input type="number" min={0} max={9} value={power.spellLevel??0} onChange={e=>patch('spellLevel',Number(e.target.value))}/></label>}
   <label>Дальность в футах<input type="number" min={0} max={100000} value={power.range} onChange={e=>patch('range',Number(e.target.value))}/></label>
   <label>Область<select value={power.shape??''} onChange={e=>patch('shape',(e.target.value||undefined) as Power['shape'])}>
    <option value="">Одна цель</option><option value="sphere">Сфера</option><option value="cone">Конус</option><option value="line">Линия</option><option value="cube">Куб</option>
   </select></label>
   {power.shape&&<label>Размер области в футах<input type="number" min={1} max={2000} required value={power.size??''} onChange={e=>patch('size',e.target.valueAsNumber||undefined)}/></label>}
   {power.kind==='save'&&<>
    <label>Характеристика спасброска<select required value={power.ability??''} onChange={e=>patch('ability',(e.target.value||undefined) as Power['ability'])}>
     <option value="">Выберите характеристику</option>{Object.entries(abilityNames).map(([key,title])=><option key={key} value={key}>{title}</option>)}
    </select></label>
    <label>Сложность спасброска<input type="number" min={1} max={100} value={power.dc} onChange={e=>patch('dc',Number(e.target.value))}/></label>
   </>}
   {power.kind==='attack'&&<label>Бонус атаки<input type="number" min={-100} max={100} placeholder="Бонус персонажа" value={power.attackBonus??''}
    onChange={e=>patch('attackBonus',e.target.value===''?undefined:Number(e.target.value))}/></label>}
   <label>{power.kind==='heal'?'Формула лечения':'Формула урона'}<input maxLength={100} value={power.formula} placeholder="2d6+3" onChange={e=>patch('formula',e.target.value)}/></label>
   {power.kind!=='heal'&&<label>Тип урона<select value={power.damageType} onChange={e=>patch('damageType',e.target.value as Power['damageType'])}>
    {customPowerSchema.shape.damageType.unwrap().options.map(type=><option key={type} value={type}>{damageLabel(type)}</option>)}
   </select></label>}
   <label>Состояние при срабатывании<input list="workshop-power-conditions" maxLength={40} value={power.condition??''} onChange={e=>patch('condition',e.target.value)}/></label>
   <datalist id="workshop-power-conditions">{conditionOptions.map(condition=><option key={condition.id} value={condition.name}/>)}</datalist>
   {(power.condition||power.concentration)&&<label>Раунды действия<input type="number" min={1} max={10000} value={power.rounds??''}
    placeholder={power.condition?'10':'Пока держится концентрация'} onChange={e=>patch('rounds',e.target.valueAsNumber||undefined)}/></label>}
   <label>Лимит применений<input type="number" min={1} max={100} value={power.uses??''} placeholder="Без лимита" onChange={e=>patch('uses',e.target.valueAsNumber||undefined)}/></label>
   {power.uses&&<label>Восстановление<select value={power.recharge??'long'} onChange={e=>patch('recharge',e.target.value as Power['recharge'])}>
    <option value="long">Долгий отдых</option><option value="short">Короткий или долгий отдых</option>
   </select></label>}
  </div>
  {power.kind==='attack'&&<label className="check-label"><input type="checkbox" checked={!!power.melee} onChange={e=>patch('melee',e.target.checked)}/>Рукопашная атака</label>}
  {power.kind==='save'&&<label className="check-label"><input type="checkbox" checked={!!power.halfOnSave} onChange={e=>patch('halfOnSave',e.target.checked)}/>Половина урона при успехе</label>}
  {power.kind==='save'&&power.condition&&<label className="check-label"><input type="checkbox" checked={!!power.repeatSave} onChange={e=>patch('repeatSave',e.target.checked)}/>Повторный спасбросок от состояния в конце хода</label>}
  <label className="check-label"><input type="checkbox" checked={!!power.concentration} onChange={e=>patch('concentration',e.target.checked)}/>Требует концентрации</label>
  {magic&&<label className="check-label"><input type="checkbox" checked={!!power.verbal} onChange={e=>patch('verbal',e.target.checked)}/>Вербальный компонент</label>}
 </fieldset>;
}
