import {rotatePoint,type MapElement,type MapPoint} from '../../lib/game/map-document';
import {maxMapSide} from '../../lib/game/map-space';

type Transform = {mode:'move'|'rotate'|'resize';start:MapPoint;current:MapPoint};

export function transformMapElement(node:MapElement,{mode,start,current}:Transform):MapElement {
 const dx=current.x-start.x,dy=current.y-start.y;
 if(mode==='move')return {...node,x:node.x+dx,y:node.y+dy};
 const center={x:node.x+node.w/2,y:node.y+node.h/2};
 if(mode==='rotate'){
  const angle=(p:MapPoint)=>Math.atan2(p.y-center.y,p.x-center.x)*180/Math.PI;
  return {...node,rotation:Math.round((node.rotation+angle(current)-angle(start))/15)*15%360};
 }
 const local=rotatePoint({x:dx,y:dy},{x:0,y:0},-node.rotation);
 const w=Math.min(maxMapSide*2,Math.max(5,node.w+local.x)),h=Math.min(maxMapSide*2,Math.max(5,node.h+local.y));
 const end=rotatePoint({x:node.x+w/2,y:node.y+h/2},center,node.rotation);
 return {...node,x:end.x-w/2,y:end.y-h/2,w,h,points:node.points?.map(p=>({x:p.x*w/node.w,y:p.y*h/node.h}))};
}

export function extendStroke(points:MapPoint[],point:MapPoint) {
 const last=points.at(-1);
 if(last&&Math.hypot(point.x-last.x,point.y-last.y)<1.5)return points;
 return [...(points.length>=200?points.filter((_,i)=>i%2===0):points),point];
}
