import {strFromU8,strToU8,unzip,zipSync} from 'three/addons/libs/fflate.module.js';
import {assetPathPattern,assetUploads} from '../game/assets';
import {mapSnapshotSchema,type MapSnapshot} from '../game/map-document';

const maxArchiveBytes=64_000_000,maxManifestBytes=3_000_000;
const extensions:Record<string,string>={'image/png':'png','image/jpeg':'jpg','image/webp':'webp'};
const mimeTypes:Record<string,string>={png:'image/png',jpg:'image/jpeg',webp:'image/webp'};
const archiveAsset=/^images\/([a-f0-9-]{36})\.(png|jpg|webp)$/;

function linkedImages(snapshot:MapSnapshot) {
 const urls=new Set(snapshot.document.elements.flatMap(node=>node.raster?[node.raster.url]:[]));
 if(snapshot.image)urls.add(snapshot.image);
 return [...urls].filter(url=>assetPathPattern.test(url));
}

export async function packMap(snapshot:MapSnapshot):Promise<Blob> {
 const manifest=strToU8(JSON.stringify({format:'lucifer-map',version:2,...mapSnapshotSchema.parse(snapshot)}));
 if(manifest.length>maxManifestBytes)throw new Error('Слишком много данных карты для архива');
 const files:Record<string,Uint8Array>={'map.json':manifest};
 let size=manifest.length;
 for(const url of linkedImages(snapshot)){
  const response=await fetch(url);
  const extension=extensions[response.headers.get('Content-Type')??''];
  if(!response.ok||!extension)throw new Error('Изображение из карты недоступно');
  const bytes=new Uint8Array(await response.arrayBuffer());
  size+=bytes.length;
  if(size>maxArchiveBytes-100_000)throw new Error('Архив карты превышает 64 МБ');
  files['images/'+url.split('/').at(-1)+'.'+extension]=bytes;
 }
 return new Blob([new Uint8Array(zipSync(files,{level:0}))],{type:'application/zip'});
}

function parseManifest(value:string) {
 const raw=JSON.parse(value);
 return mapSnapshotSchema.parse({document:raw.document??raw,image:raw.image??''});
}

export async function readMapPackage(file:Blob,upload:(file:File)=>Promise<string|null>) {
 if(file.size>maxArchiveBytes)throw new Error('Архив карты превышает 64 МБ');
 const signature=new Uint8Array(await file.slice(0,2).arrayBuffer());
 if(signature[0]!==0x50||signature[1]!==0x4b){
  if(file.size>maxManifestBytes)throw new Error('Файл карты слишком большой');
  return parseManifest(await file.text());
 }
 const bytes=new Uint8Array(await file.arrayBuffer());
 const entries=await new Promise<Record<string,Uint8Array>>((resolve,reject)=>{
  let size=0;
  const seen=new Set<string>();
  try{
   unzip(bytes,{filter:entry=>{
    const limit=entry.name==='map.json'?maxManifestBytes:archiveAsset.test(entry.name)?assetUploads.map.limit:0;
    if(!limit)return false;
    size+=entry.originalSize;
    if(!entry.originalSize||entry.originalSize>limit||size>maxArchiveBytes||seen.has(entry.name))throw new Error('Недопустимые данные в архиве карты');
    seen.add(entry.name);return true;
   }},(error,data)=>error?reject(error):resolve(data));
  }catch(error){reject(error);}
 });
 if(!entries['map.json'])throw new Error('В архиве нет карты');
 const snapshot=parseManifest(strFromU8(entries['map.json']));
 const available=new Map<string,File>();
 for(const [name,data] of Object.entries(entries)){
  const info=archiveAsset.exec(name);if(!info)continue;
  const path='/api/assets/'+info[1];
  if(available.has(path))throw new Error('В архиве повторяется изображение');
  available.set(path,new File([new Uint8Array(data)],info[1]+'.'+info[2],{type:mimeTypes[info[2]]}));
 }
 const urls=linkedImages(snapshot),transferred=new Map<string,string>();
 if(urls.some(url=>!available.has(url)))throw new Error('В архиве отсутствует часть изображений');
 for(const url of urls){
  const placed=await upload(available.get(url)!);
  if(!placed)throw new Error('Не удалось восстановить изображение карты');
  transferred.set(url,placed);
 }
 if(transferred.has(snapshot.image))snapshot.image=transferred.get(snapshot.image)!;
 for(const node of snapshot.document.elements){
  const placed=node.raster&&transferred.get(node.raster.url);
  if(placed)node.raster!.url=placed;
 }
 return snapshot;
}

type LibraryEntry={id:string;scope:string;name:string;createdAt:number;package:Blob};

function openLibrary():Promise<IDBDatabase> {
 return new Promise((resolve,reject)=>{
  const request=indexedDB.open('lucifer-map-library',1);
  request.onupgradeneeded=()=>{request.result.createObjectStore('maps',{keyPath:'id'}).createIndex('scope','scope');};
  request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
 });
}

async function libraryRequest<T>(mode:IDBTransactionMode,action:(store:IDBObjectStore)=>IDBRequest<T>):Promise<T> {
 const database=await openLibrary();
 try{
  return await new Promise((resolve,reject)=>{
   const tx=database.transaction('maps',mode),result=action(tx.objectStore('maps'));
   tx.oncomplete=()=>resolve(result.result);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
  });
 }finally{database.close();}
}

export async function libraryMaps(scope:string) {
 const maps:LibraryEntry[]=await libraryRequest('readonly',store=>store.index('scope').getAll(scope));
 return maps.sort((a,b)=>b.createdAt-a.createdAt);
}

export async function addLibraryMap(scope:string,name:string,archive:Blob) {
 const entry:LibraryEntry={id:crypto.randomUUID(),scope,name,createdAt:Date.now(),package:archive};
 await libraryRequest('readwrite',store=>store.put(entry));
 return entry;
}

export async function removeLibraryMap(id:string) {await libraryRequest('readwrite',store=>store.delete(id));}
