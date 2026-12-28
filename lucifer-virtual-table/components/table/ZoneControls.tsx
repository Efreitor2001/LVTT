import type {Command,Token} from '../../lib/game/types';
import {pulseRule} from '../../lib/game/spell-zones';

export function ZoneControls({actor,tokens,command,pending}:{
 actor:Token;tokens:Token[];command:(command:Command)=>Promise<boolean>;pending:boolean;
}){
 const zone=actor.spellZone,pulse=zone?.pulse,rule=pulseRule(actor.concentration);
 if(!zone||!pulse||!rule)return null;
 return <details className="class-tools"><summary>Поправка мастера к зоне{pulse.disabled?' · приостановлена':''}</summary>
  <form key={JSON.stringify([zone.id,pulse.disabled,pulse.dc,pulse.damage,pulse.exempt])} onSubmit={event=>{
   event.preventDefault();
   const fields=new FormData(event.currentTarget),damage=fields.get('damage');
   void command({type:'combat.zone',id:actor.id,zoneId:zone.id,patch:{
    disabled:fields.has('disabled'),dc:rule.save?Number(fields.get('dc')):undefined,
    damage:damage===''?null:Number(damage),exempt:rule.slows?fields.getAll('exempt'):undefined,
   }});
  }}>
   <label className="check-label"><input type="checkbox" name="disabled" defaultChecked={pulse.disabled}/>Приостановить автоматические эффекты зоны</label>
   <div className="form-grid">
    {rule.save&&<label>Сложность спасброска<input type="number" name="dc" min="1" max="1000" defaultValue={pulse.dc} required/></label>}
    <label>Итоговый урон за срабатывание<input type="number" name="damage" min="0" max="1000000" defaultValue={pulse.damage} placeholder="По правилам"/></label>
   </div>
   {rule.slows&&<details><summary>Кого зона не затрагивает</summary>
    {tokens.filter(token=>!token.reserve).map(token=><label className="check-label" key={token.id}>
     <input type="checkbox" name="exempt" value={token.id} defaultChecked={pulse.exempt?.includes(token.id)}/>{token.name}
    </label>)}
   </details>}
   <button type="submit" className="secondary" disabled={pending}>Применить поправку к зоне</button>
  </form>
 </details>;
}
