import type {BattleAction} from '../../lib/game/combat-types';
import type {adjudicationSchema} from '../../lib/game/validation';
import type {z} from 'zod';

export type Adjudication=z.infer<typeof adjudicationSchema>;

export function CombatAdjudication({action,value,target,update,canUseFree}:{
 action:BattleAction;value:Adjudication;target?:{id:string;name:string};update:(value:Adjudication)=>void;canUseFree:boolean;
}){
 const attack=action.kind==='attack',save=action.kind==='save';
 function set<K extends keyof Adjudication>(key:K,next:Adjudication[K]){
  update({...value,[key]:next});
 }
 const changed=Object.values(value).some(field=>field!==undefined&&field!==false);
 return <details className="class-tools">
  <summary>{changed?'Поправка мастера выбрана':'Поправка мастера к действию'}</summary>
  <div className="form-grid">
   {(attack||save)&&<label>Режим броска<select value={value.roll??''} onChange={event=>set('roll',(event.target.value||undefined) as Adjudication['roll'])}>
    <option value="">По правилам</option><option value="normal">Обычный бросок</option><option value="advantage">Преимущество</option><option value="disadvantage">Помеха</option>
   </select></label>}
   {attack&&<>
    <label>Исход атаки<select value={value.attack??''} onChange={event=>set('attack',(event.target.value||undefined) as Adjudication['attack'])}>
     <option value="">По броску</option><option value="hit">Попадание</option><option value="miss">Промах</option><option value="critical">Критическое попадание</option>
    </select></label>
    <label>КД для этого действия<input type="number" min={-100} max={1000} placeholder="Текущая КД" value={value.armor??''} onChange={event=>set('armor',event.target.value===''?undefined:Number(event.target.value))}/></label>
   </>}
   {save&&<>
    <label>Исход спасброска<select value={value.save??''} onChange={event=>set('save',(event.target.value||undefined) as Adjudication['save'])}>
     <option value="">По броску</option><option value="pass">Успех</option><option value="fail">Провал</option>
    </select></label>
    <label>Сложность спасброска<input type="number" min={0} max={1000} placeholder="Текущая Сл" value={value.dc??''} onChange={event=>set('dc',event.target.value===''?undefined:Number(event.target.value))}/></label>
   </>}
   {action.kind!=='heal'&&(action.damage.length>0||action.sequence?.some(item=>item.damage.length))&&<label>Итоговый урон за одно срабатывание
    <input type="number" min={0} max={1000000} placeholder="По правилам" value={value.damage??''} onChange={event=>set('damage',event.target.value===''?undefined:Number(event.target.value))}/>
   </label>}
  </div>
  {target&&<label className="check-label"><input type="checkbox" checked={value.targetId===target.id} onChange={event=>set('targetId',event.target.checked?target.id:undefined)}/>
   Только для цели «{target.name}»</label>}
  {canUseFree&&<label className="check-label"><input type="checkbox" checked={!!value.free} onChange={event=>set('free',event.target.checked)}/>Без расхода действия и ресурсов</label>}
  {changed&&<button type="button" className="secondary" onClick={()=>update({})}>Сбросить поправку</button>}
 </details>;
}
