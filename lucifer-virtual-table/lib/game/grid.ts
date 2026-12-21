type Point={x:number;y:number};
export function gridStepPixels(grid:'square'|'hex'|'none',size:number){
 return grid==='hex'?Math.sqrt(3)*size:size;
}

export function snapPoint(x:number,y:number,size:number,grid:'square'|'hex'|'none',origin:Point={x:0,y:0},bounds?:Point):Point{
 if(grid==='none')return {x,y};
 if(grid==='square'){
  function center(value:number,offset:number,edge?:number){
   const first=offset+size/2,nearest=Math.round((value-first)/size);
   if(edge===undefined)return first+nearest*size;
   const min=Math.ceil(-first/size),max=Math.floor((edge-first)/size);
   return min<=max?first+Math.min(max,Math.max(min,nearest))*size:value;
  }
  return {x:center(x,origin.x,bounds?.x),y:center(y,origin.y,bounds?.y)};
 }
 const width=gridStepPixels(grid,size),row=Math.round((y-origin.y-size)/(1.5*size));
 let best={x,y},distance=Infinity;
 for(let r=row-1;r<=row+1;r++){const offset=origin.x+(r%2===0?width/2:0),col=Math.round((x-offset)/width);for(let c=col-1;c<=col+1;c++){const candidate={x:c*width+offset,y:origin.y+r*1.5*size+size};if(bounds&&(candidate.x<0||candidate.x>bounds.x||candidate.y<0||candidate.y>bounds.y))continue;const d=Math.hypot(candidate.x-x,candidate.y-y);if(d<distance){distance=d;best=candidate;}}}
 return best;
}
