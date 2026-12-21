import {groundFloor,type SceneFloor} from './floors';
import {blankMap,compileMapWalls,type MapDocument,type MapElement} from './map-document';
import type {Region} from './region';
import type {Scene} from './types';

export function regionExample():{scene:Scene;region:Region} {
 const id=crypto.randomUUID(),grid='square',gridSize=60,distance=1.5,unit='м';
 const settings={map:'',grid,gridSize,distance,unit,fog:false,drawings:[]} as const;
 function area(id:string,label:string,x:number,y:number,w:number,h:number,shape:MapElement['shape']='rect',solid=false):MapElement {
  return {id,label,x,y,w,h,shape,solid,kind:'room',layerId:'rooms',rotation:0,material:'stone',color:'#b7a78b',open:false};
 }
 function document(background:string,elements:MapElement[]):MapDocument {
  return {...blankMap(gridSize),background,grid,distance,unit,width:900,height:660,elements};
 }
 function floor(id:string,name:string,elevation:number,mapData:MapDocument):SceneFloor {
  return {...settings,drawings:[],id,name,elevation,surfaceOnly:true,offsetX:0,offsetY:0,mapData,walls:compileMapWalls(mapData)};
 }
 const lower=document('#223630',[
  area('cistern','Цистерна',270,150,420,420,'ellipse'),
  {...area('moss','Затопленный водосбор',384,264,192,192,'ellipse'),layerId:'ground',kind:'terrain',material:'water',color:'#5d897e'},
  {...area('well','Колодец',455,335,50,50),layerId:'props',kind:'object',asset:'altar'},
 ]);
 const upper=document('#34453b',[
  area('court','Дозорная площадка',300,120,480,360),
  area('landing','Площадка лестницы',180,270,150,120),
  {...area('tower','Башня',495,145,165,175),kind:'object',layerId:'props',asset:'pillar'},
 ]);
 const main=document('#303b34',[
  area('west','Западный зал',90,165,270,330),
  area('east','Восточная галерея',615,165,225,330),
  {...area('bridge','Каменный мост',360,300,255,120),kind:'corridor',material:'wood'},
  {...area('chest','Сундук дозорных',685,215,40,30),kind:'object',layerId:'props',asset:'chest'},
 ]);
 const scene:Scene={...settings,drawings:[],id,name:'Башня над цистерной',subtitle:'Дозорная площадка, галерея и подземный водосбор',referenceImage:'/maps/tower-reference.png',groundName:'Галерея',surfaceOnly:true,mapData:main,
  walls:compileMapWalls(main),tokens:[],floorZones:[{id:'cistern-gas',name:'Газ из цистерны',floorId:'lower',x:450,y:360,radius:4,height:6,active:false}],floors:[floor('upper','Башня и площадка',4,upper),floor('lower','Цистерна',-4,lower)],
  floorLinks:[
   {id:'tower-stairs',name:'Лестница на площадку',cost:4,oneWay:false,from:{floorId:groundFloor,x:210,y:330},to:{floorId:'upper',x:210,y:330},openRadius:25},
   {id:'well-stairs',name:'Спуск в цистерну',cost:4,oneWay:false,from:{floorId:groundFloor,x:450,y:360},to:{floorId:'lower',x:450,y:360},openRadius:50},
  ],
 };
 const region:Region={current:'0,0,0',visited:['0,0,0'],hours:0,links:[{from:'1,0,0',to:'2,-1,-1',hours:2}],cells:[
  {q:0,r:0,tier:0,name:'Тракт',terrain:'plain',hours:1,hidden:false},
  {q:1,r:0,tier:0,name:'Дозорный холм',event:'На мокрых ступенях башни видны свежие следы. Один обрывается у стены, за которой шумит вода.',terrain:'mountain',hours:2,hidden:false,entrance:{sceneId:id,floorId:groundFloor,x:210,y:330}},
  {q:1,r:-1,tier:0,name:'Ольховый лес',event:'В чаще трещат ветки. Дозорный с перевязанной рукой просит проводить его к башне.',terrain:'forest',hours:2,hidden:false},
  {q:2,r:-1,tier:-1,name:'Водосброс',terrain:'tunnel',hours:1,hidden:true,entrance:{sceneId:id,floorId:'lower',x:450,y:360}},
 ]};
 return {scene,region};
}
