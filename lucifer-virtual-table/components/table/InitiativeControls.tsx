import {useState} from 'react';
import type {Command,Scene,WorldState} from '../../lib/game/types';

export function InitiativeControls({scene,combat,command,pending}:{
 scene:Scene;combat:WorldState['combat'];command:(command:Command)=>Promise<boolean>;pending:boolean;
}){
 const [choice,select]=useState('');
 const participants=combat.order.flatMap(id=>scene.tokens.find(token=>token.id===id)??[]);
 const actor=participants.find(token=>token.id===choice)??participants[combat.turn]??participants[0];
 if(!actor)return null;
 const position=combat.order.indexOf(actor.id);
 return <details className="class-tools"><summary>Изменить инициативу</summary>
  <form onSubmit={event=>{
   event.preventDefault();const data=new FormData(event.currentTarget);
   void command({type:'combat.initiative',id:actor.id,value:Number(data.get('initiative'))});
  }}>
   <div className="form-grid">
    <label>Участник очереди<select value={actor.id} onChange={event=>select(event.target.value)}>
     {participants.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
    </select></label>
    <label>Значение инициативы<input key={actor.id+':'+actor.initiative} name="initiative" type="number" min={-100} max={1000} required defaultValue={actor.initiative}/></label>
   </div>
   <div className="session-row">
    <button className="secondary" disabled={pending}>Установить инициативу</button>
    <button type="button" className="secondary" disabled={pending||position===0} onClick={()=>void command({type:'combat.initiative',id:actor.id,delta:-1})}>Поднять в очереди</button>
    <button type="button" className="secondary" disabled={pending||position===combat.order.length-1} onClick={()=>void command({type:'combat.initiative',id:actor.id,delta:1})}>Опустить в очереди</button>
   </div>
  </form>
 </details>;
}
