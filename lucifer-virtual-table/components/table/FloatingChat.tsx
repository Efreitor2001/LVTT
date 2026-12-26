import {useLayoutEffect,useRef,type KeyboardEvent,type PointerEvent,type ReactNode} from 'react';
import {Grip,Pin} from 'lucide-react';

type Bounds={left:number;top:number;width:number;height:number};
type WindowRect={x:number;y:number;width:number;height:number};
type GestureMode='move'|'resize';

function viewport():Bounds {
 const view=window.visualViewport;
 return {left:view?.offsetLeft??0,top:view?.offsetTop??0,width:view?.width??window.innerWidth,height:view?.height??window.innerHeight};
}

function fit(rect:WindowRect,bounds:Bounds):WindowRect {
 const gap=8,left=bounds.left+gap,top=bounds.top+gap;
 const maxWidth=Math.max(1,bounds.width-gap*2),maxHeight=Math.max(1,bounds.height-gap*2);
 const width=Math.min(maxWidth,Math.max(Math.min(280,maxWidth),rect.width));
 const height=Math.min(maxHeight,Math.max(Math.min(200,maxHeight),rect.height));
 return {x:Math.max(left,Math.min(rect.x,left+maxWidth-width)),y:Math.max(top,Math.min(rect.y,top+maxHeight-height)),width,height};
}

export default function FloatingChat({open,onDock,children}:{open:boolean;onDock:()=>void;children:ReactNode}) {
 const panel=useRef<HTMLElement>(null);
 const rect=useRef<WindowRect|null>(null);
 const header=useRef<HTMLButtonElement>(null);
 const gesture=useRef<{pointer:number;mode:GestureMode;x:number;y:number;start:WindowRect}|null>(null);

 function place(next:WindowRect){
  const node=panel.current;
  if(!node)return;
  rect.current=next;
  node.style.transform=`translate(${next.x}px, ${next.y}px)`;
  node.style.width=next.width+'px';
  node.style.height=next.height+'px';
 }

 useLayoutEffect(()=>{
  if(!open)return;
  function keepVisible(){
   const bounds=viewport();
   place(fit(rect.current??{
    x:bounds.left+bounds.width-445,y:bounds.top+Math.min(130,bounds.height*.15),width:420,height:430,
   },bounds));
  }
  keepVisible();
  header.current?.focus({preventScroll:true});
  window.addEventListener('resize',keepVisible);
  document.addEventListener('fullscreenchange',keepVisible);
  const view=window.visualViewport;
  view?.addEventListener('resize',keepVisible);
  view?.addEventListener('scroll',keepVisible);
  return()=>{
   gesture.current=null;
   window.removeEventListener('resize',keepVisible);
   document.removeEventListener('fullscreenchange',keepVisible);
   view?.removeEventListener('resize',keepVisible);
   view?.removeEventListener('scroll',keepVisible);
  };
 },[open]);

 function adjust(start:WindowRect,mode:GestureMode,dx:number,dy:number) {
  const bounds=viewport();
  if(mode==='move')return fit({...start,x:start.x+dx,y:start.y+dy},bounds);
  const availableWidth=bounds.left+bounds.width-start.x-8,availableHeight=bounds.top+bounds.height-start.y-8;
  return fit({...start,width:Math.min(start.width+dx,availableWidth),height:Math.min(start.height+dy,availableHeight)},bounds);
 }

 function begin(event:PointerEvent<HTMLButtonElement>,mode:GestureMode) {
  if(event.button!==0||gesture.current||!rect.current)return;
  event.currentTarget.setPointerCapture(event.pointerId);
  gesture.current={pointer:event.pointerId,mode,x:event.clientX,y:event.clientY,start:rect.current};
 }

 function move(event:PointerEvent<HTMLButtonElement>) {
  const action=gesture.current;
  if(action?.pointer===event.pointerId)place(adjust(action.start,action.mode,event.clientX-action.x,event.clientY-action.y));
 }

 function end(event:PointerEvent<HTMLButtonElement>) {
  if(gesture.current?.pointer===event.pointerId)gesture.current=null;
 }

 function arrows(event:KeyboardEvent<HTMLButtonElement>,mode:GestureMode) {
  const directions:Record<string,[number,number]>={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
  const direction=directions[event.key];
  if(!direction||!rect.current)return;
  event.preventDefault();
  const step=event.shiftKey?32:8;
  place(adjust(rect.current,mode,direction[0]*step,direction[1]*step));
 }

 if(!open)return null;
 return <section ref={panel} className="floating-chat table-ui" id="floating-chat" aria-label="Плавающий чат">
  <header className="floating-chat-header">
   <button ref={header} type="button" className="floating-chat-grip" title="Перетащить чат"
    aria-label="Переместить чат стрелками" onKeyDown={event=>arrows(event,'move')}
    onPointerDown={event=>begin(event,'move')} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}>
    <Grip size={16} aria-hidden="true"/>Чат
   </button>
   <button type="button" className="icon-button" aria-label="Вернуть чат в панель" title="Вернуть чат в панель" onClick={onDock}><Pin size={17}/></button>
  </header>
  {children}
  <button type="button" className="floating-chat-resize" aria-label="Изменить размер чата" title="Потяните, чтобы изменить размер"
   onKeyDown={event=>arrows(event,'resize')} onPointerDown={event=>begin(event,'resize')} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}/>
 </section>;
}
