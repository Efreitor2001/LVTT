import {useState} from 'react';
import {Coins,PackageOpen,Store} from 'lucide-react';
import {equipmentList} from '../../lib/game/equipment';
import {carried,money} from '../../lib/game/treasury';
import type {Command,InventoryItem,World} from '../../lib/game/types';

export function Treasury({world,uid,command,pending}:{world:World;uid:string;command:(c:Command)=>Promise<boolean>;pending:boolean}){
 const [actor,setActor]=useState(''),[box,setBox]=useState(''),[other,setOther]=useState(''),[count,setCount]=useState(1),[coins,setCoins]=useState(1),[unit,setUnit]=useState(100);
 const gm=world.role==='gm',s=world.state,pool=s.treasury??{coins:0,ammunition:false,stores:[]};
 const tokens=s.scenes.find(x=>x.id===s.activeScene)!.tokens.filter(t=>!t.reserve);
 const actors=tokens.filter(t=>gm||t.ownerId===uid),hero=actors.find(t=>t.id===actor)??actors[0];
 const destinations=tokens.filter(t=>t!==hero&&(gm||t.faction==='party'));
 const store=pool.stores.find(b=>b.id===box)??pool.stores[0];
 const send=(kind:string,data:Record<string,unknown>={})=>command({type:'economy',kind,store:store?.id,id:hero?.id,quantity:count,amount:coins*unit,...data});
 const act=(kind:string,text:string,data:Record<string,unknown>={},blocked=false)=><button type="button" className="secondary" disabled={pending||blocked} onClick={()=>void send(kind,data)}>{text}</button>;
 const itemRow=(item:InventoryItem,bag:boolean)=>{
  const magic=item.magic,id={itemId:item.id};
  const price=bag?Math.floor((item.price??0)/2):item.price??0;
  return <article key={item.id} className="treasure-row">
   <strong>{item.name} × {item.quantity}</strong>
   {store?.merchant&&<small>{bag?'Выкуп':'Цена'} · {money(price)} за шт.</small>}
   {magic&&<><small>{magic.identified?'Опознано':'Не опознано'}{magic.bonded?' · настроено':''} · Заряды {magic.charges}/{magic.max}</small>{magic.secret&&<p>{magic.secret}</p>}</>}
   <div className="feature-options">
    {!bag?act('take',store?.merchant?'Купить':'Забрать',id,!hero||count>item.quantity):<>
     {store&&act('put',store.merchant?'Продать':'Положить',id,!!item.equipped||!!magic?.bonded||count>item.quantity||!!store.merchant&&!price)}
     {destinations.length>0&&act('give','Передать',{...id,target:other},!other||!!item.equipped||!!magic?.bonded)}
     {gm&&magic&&!magic.identified&&act('identify','Опознать',id)}
     {magic?.identified&&magic.requiresBond&&act('bond',magic.bonded?'Снять настройку':'Настроиться',id)}
     {magic?.identified&&magic.max>0&&act('spend','Потратить заряд',id,!magic.charges||magic.requiresBond&&!magic.bonded)}
    </>}
   </div>
  </article>;
 };
 return <div className="adventure-panel treasury">
  <div className="feature-head"><h3><Coins size={18}/> Общая казна · {money(pool.coins)}</h3>{gm&&act('divide','Поровну между героями')}</div>
  <div className="form-grid">
   <label>Герой<select value={hero?.id??''} onChange={e=>{setActor(e.target.value);setOther('');}}>
    {actors.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
   <label>Получатель передачи<select value={other} onChange={e=>setOther(e.target.value)}>
    <option value="">Выберите героя</option>{destinations.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
   <label>Сумма<input type="number" min="0" step="1" value={coins} onChange={e=>setCoins(Number(e.target.value))}/></label>
   <label>Монеты<select value={unit} onChange={e=>setUnit(Number(e.target.value))}><option value={1}>Медные</option><option value={10}>Серебряные</option><option value={50}>Электрумовые</option><option value={100}>Золотые</option><option value={1000}>Платиновые</option></select></label>
  </div>
  <div className="feature-options">
   {hero&&act('deposit','В казну',{},!coins)}{hero&&act('pay','Передать монеты',{target:other},!other||!coins)}
   {gm&&hero&&act('withdraw','Выдать из казны',{},!coins)}
  </div>
  {gm&&<details><summary>Управление казной и хранилищами</summary>
   <p>Задать остаток выбранной суммой</p>
   <div className="feature-options">{act('balance','Казна',{to:'party'})}{hero&&act('balance','Кошелёк героя',{to:'hero'})}{store&&act('balance',store.name,{to:'store'})}</div>
   <label className="check-label"><input type="checkbox" checked={pool.ammunition} onChange={e=>void send('ammo',{enabled:e.target.checked})}/>Списывать боеприпасы для экипированного оружия</label>
   <form className="feature-options" onSubmit={async e=>{
    e.preventDefault();const form=e.currentTarget,data=new FormData(form);
    if(await send('create',{name:data.get('name'),merchant:data.has('merchant')}))form.reset();
   }}>
    <input name="name" aria-label="Новое хранилище" placeholder="Сундук на пристани" required maxLength={100}/>
    <label className="check-label"><input type="checkbox" name="merchant"/>Торговец</label>
    <button className="secondary" disabled={pending}>Создать</button>
   </form>
  </details>}
  <div className="form-grid">
   <label>Хранилище<select value={store?.id??''} onChange={e=>setBox(e.target.value)}>
    {pool.stores.map(b=><option key={b.id} value={b.id}>{b.name}{!b.open?' · закрыто':''}</option>)}</select></label>
   <label>Штук за операцию<input type="number" min="1" max="9999" value={count} onChange={e=>setCount(Number(e.target.value))}/></label>
  </div>
  {gm&&store&&<details key={store.id}><summary>Добавить предмет · {store.name}</summary>
   <form className="form-grid" onSubmit={async e=>{
    e.preventDefault();
    const form=e.currentTarget,d=new FormData(form);
    const item={name:d.get('name')||'Предмет',equipmentId:d.get('gear')||undefined,potion:d.has('potion')?'healing':undefined,kind:'item',
     price:d.get('price')?Number(d.get('price')):undefined,weight:d.get('weight')?Number(d.get('weight')):undefined,quantity:Number(d.get('qty')),
     magic:d.has('magic')?{identified:false,secret:d.get('secret'),bonded:false,requiresBond:d.has('bond'),max:Number(d.get('charges')),charges:Number(d.get('charges')),refresh:d.get('refresh')}:undefined};
    if(await send('stock',{item}))form.reset();
   }}>
    <label>Название<input name="name" maxLength={100}/></label>
    <label>Из справочника<select name="gear"><option value="">Свой предмет</option>{equipmentList.map(i=><option value={i.id} key={i.id}>{i.name}</option>)}</select></label>
    <label>Количество<input name="qty" type="number" min="1" max="9999" defaultValue={1} required/></label>
    <label>Цена в медных<input name="price" type="number" min="0" placeholder="По справочнику"/></label>
    <label>Вес в фунтах<input name="weight" type="number" min="0" step="any" placeholder="По справочнику"/></label>
    <label className="check-label"><input type="checkbox" name="potion"/>Зелье лечения</label>
    <label className="check-label"><input type="checkbox" name="magic"/>Магический предмет</label>
    <label className="check-label"><input type="checkbox" name="bond"/>Требует настройки</label>
    <label>Скрытые свойства<textarea name="secret" maxLength={1000}/></label>
    <label>Заряды<input name="charges" type="number" min="0" max="100" defaultValue={0}/></label>
    <label>Восстановление<select name="refresh"><option value="none">Вручную</option><option value="short">Короткий отдых</option><option value="long">Долгий отдых</option></select></label>
    <button className="primary" disabled={pending}>Добавить предмет</button>
   </form>
  </details>}
  <div className="treasure-columns">
   <section><h3>{store?.merchant?<Store size={18}/>:<PackageOpen size={18}/>} {store?.name??'Нет открытых хранилищ'}</h3>
    {store&&<>
     <div className="feature-options">{money(store.coins)}{gm&&act('open',store.open?'Закрыть игрокам':'Открыть игрокам')}
      {!store.merchant&&store.coins>0&&act('collect','Забрать в казну',{quantity:1})}</div>
     {store.items.map(i=>itemRow(i,false))}
    </>}
   </section>
   <section><h3>{hero?hero.name+' · '+money(hero.purse??0):'Сначала выберите героя'}</h3>
    {hero&&<small>Вес снаряжения · {carried(hero).toLocaleString('ru-RU')} фунт.</small>}
    {hero?.inventory?.map(i=>itemRow(i,true))}
   </section>
  </div>
 </div>;
}
