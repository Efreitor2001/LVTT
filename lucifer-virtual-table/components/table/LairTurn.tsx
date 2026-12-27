import {useState} from 'react';
import {lairCards} from '../../lib/game/battle';
import {deathSaves} from '../../lib/game/vitality';
import type {Command,Scene,WorldState} from '../../lib/game/types';

export function LairTurn({state,scene,command,pending}:{state:WorldState;scene:Scene;command:(c:Command)=>Promise<boolean>;pending:boolean}){
 const [id,select]=useState('');
 const cards=lairCards(state),card=cards.find(item=>item.id===id)??cards[0];
 return <form className="vitality-card" aria-label="Действие логова" onSubmit={event=>{
  event.preventDefault();
  if(card)void command({type:'combat.lair',id:card.id,targetIds:new FormData(event.currentTarget).getAll('target')});
 }}>
  <strong>Действие логова · инициатива 20</strong>
  {card&&<>
   <label>Действие<select value={card.id} onChange={event=>select(event.target.value)}>
    {cards.map(item=><option value={item.id} key={item.id}>{item.name}</option>)}
   </select></label>
   {card.body&&<details><summary>Условия действия</summary><p>{card.body}</p></details>}
   {(card.formula||card.saveAbility)&&<fieldset><legend>Цели</legend>
    {scene.tokens.filter(token=>!token.reserve&&deathSaves(token)?.status!=='dead').map(token=><label key={token.id} className="check-label">
     <input type="checkbox" name="target" value={token.id}/>{token.name}
    </label>)}
   </fieldset>}
   <button className="primary" disabled={pending}>Применить действие логова</button>
  </>}
  <button type="button" className="secondary" disabled={pending} onClick={()=>void command({type:'combat.lair',skip:true})}>Пропустить действие логова</button>
 </form>;
}
