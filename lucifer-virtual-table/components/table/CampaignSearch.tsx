import {ArrowUpRight,BookOpen,Dices,Grid2X2,Search,Users} from 'lucide-react';
import type {Macro,Token,WorldState} from '../../lib/game/types';

export function CampaignSearch({state,query,onQuery,pending,macros,onScene,onNote,onMacro}:{
 state:WorldState;query:string;onQuery:(query:string)=>void;pending:boolean;macros:Macro[];
 onScene:(id:string,token?:Token)=>void;onNote:(id:string)=>void;onMacro:(formula:string)=>void;
}){
 const term=query.trim().toLocaleLowerCase('ru');
 const matches=(value:string)=>value.toLocaleLowerCase('ru').includes(term);
 const scenes=state.scenes.filter(scene=>matches(scene.name)||matches(scene.subtitle));
 const tokens=state.scenes.flatMap(scene=>scene.tokens.filter(token=>!token.reserve&&matches(token.name)).map(token=>({token,scene})));
 const notes=state.journal.filter(note=>matches(note.title));
 const rolls=macros.filter(macro=>matches(macro.name));
 return <>
  <div className="search-field"><Search size={19}/><input autoFocus aria-label="Поиск" placeholder="Сцена, персонаж, заметка или макрос…" value={query} onChange={e=>onQuery(e.target.value)}/></div>
  <div className="search-results">
   {scenes.map(scene=><button key={scene.id} disabled={pending} onClick={()=>onScene(scene.id)}>
    <Grid2X2 size={17}/><span>{scene.name}<small>Сцена</small></span><ArrowUpRight size={15}/>
   </button>)}
   {tokens.map(({scene,token})=><button key={scene.id+'/'+token.id} disabled={pending} onClick={()=>onScene(scene.id,token)}>
    <Users size={17}/><span>{token.name}<small>{scene.name}</small></span><ArrowUpRight size={15}/>
   </button>)}
   {notes.map(note=><button key={note.id} onClick={()=>onNote(note.id)}>
    <BookOpen size={17}/><span>{note.title}<small>Журнал</small></span><ArrowUpRight size={15}/>
   </button>)}
   {rolls.map(macro=><button key={macro.id} onClick={()=>onMacro(macro.formula)}>
    <Dices size={17}/><span>{macro.name}<small>{macro.formula}</small></span><ArrowUpRight size={15}/>
   </button>)}
   {!scenes.length&&!tokens.length&&!notes.length&&!rolls.length&&<p className="muted">Совпадений нет.</p>}
  </div>
 </>;
}
