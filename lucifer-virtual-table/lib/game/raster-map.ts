import {rotatePoint,type MapElement,type MapPoint} from './map-document';

type Raster=NonNullable<MapElement['raster']>;
type Crop=NonNullable<Raster['crop']>;
export const fullCrop:Crop={x:0,y:0,w:1,h:1};

export function rasterPoint(node:MapElement,point:MapPoint):MapPoint {
 const center={x:node.x+node.w/2,y:node.y+node.h/2};
 const local=rotatePoint(point,center,-node.rotation),crop=node.raster?.crop??fullCrop;
 const limit=(n:number)=>Math.min(1,Math.max(0,n));
 return {x:crop.x+limit((local.x-node.x)/node.w)*crop.w,y:crop.y+limit((local.y-node.y)/node.h)*crop.h};
}

export function rasterSelection(node:MapElement,a:MapPoint,b:MapPoint):Crop|null {
 const p=rasterPoint(node,a),q=rasterPoint(node,b),w=Math.abs(p.x-q.x),h=Math.abs(p.y-q.y);
 return w<.0001||h<.0001?null:{x:Math.min(p.x,q.x),y:Math.min(p.y,q.y),w,h};
}

export function cropRaster(node:MapElement,crop:Crop):MapElement {
 const source=node.raster!.crop??fullCrop;
 const w=node.w*crop.w/source.w,h=node.h*crop.h/source.h;
 const center={x:node.x+node.w/2,y:node.y+node.h/2};
 const placed=rotatePoint({x:node.x+(crop.x-source.x)*node.w/source.w+w/2,y:node.y+(crop.y-source.y)*node.h/source.h+h/2},center,node.rotation);
 return {...node,x:placed.x-w/2,y:placed.y-h/2,w,h,raster:{...node.raster!,crop}};
}

export function rasterSelectionPolygon(node:MapElement,box:Crop):MapPoint[] {
 const selected=cropRaster(node,box),center={x:selected.x+selected.w/2,y:selected.y+selected.h/2};
 return [{x:selected.x,y:selected.y},{x:selected.x+selected.w,y:selected.y},{x:selected.x+selected.w,y:selected.y+selected.h},{x:selected.x,y:selected.y+selected.h}].map(p=>rotatePoint(p,center,selected.rotation));
}
