const xmlNamespace='http://www.w3.org/2000/xmlns/';

export async function imageDimensions(url:string) {
 const image=new Image();image.src=url;await image.decode();
 return {width:image.naturalWidth,height:image.naturalHeight};
}

async function imageDataUrl(url:string):Promise<string> {
 const response=await fetch(url);
 if(!response.ok)throw new Error('Файл изображения недоступен');
 const blob=await response.blob();
 return new Promise((resolve,reject)=>{
  const reader=new FileReader();
  reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(reader.error);
  reader.readAsDataURL(blob);
 });
}

export async function mapSvg(source:SVGSVGElement,width:number,height:number,outputWidth=width,outputHeight=height) {
 const copy=source.cloneNode(true) as SVGSVGElement;
 copy.setAttributeNS(xmlNamespace,'xmlns','http://www.w3.org/2000/svg');
 copy.setAttribute('width',String(outputWidth));copy.setAttribute('height',String(outputHeight));copy.setAttribute('viewBox',`0 0 ${width} ${height}`);
 copy.removeAttribute('style');copy.removeAttribute('hidden');copy.removeAttribute('class');
 copy.querySelectorAll('[data-editor-only]').forEach(node=>node.remove());
 copy.querySelector('[data-editor-viewport]')?.removeAttribute('transform');
 const loaded=new Map<string,Promise<string>>();
 await Promise.all(Array.from(copy.querySelectorAll('image')).map(async image=>{
  const href=image.getAttribute('href');if(!href)return;
  let data=loaded.get(href);if(!data){data=imageDataUrl(href);loaded.set(href,data);}
  image.setAttribute('href',await data);
 }));
 return new Blob([new XMLSerializer().serializeToString(copy)],{type:'image/svg+xml'});
}

export async function rasterizeMap(svg:Blob,width:number,height:number) {
 const url=URL.createObjectURL(svg);
 try{
  const image=new Image();image.src=url;await image.decode();
  const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
  canvas.getContext('2d')!.drawImage(image,0,0,width,height);
  return canvas;
 }finally{URL.revokeObjectURL(url);}
}
