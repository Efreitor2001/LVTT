import type {VisualProfile,VisualStyle,VisualTone} from '../../lib/game/combat-visuals';
import type {AreaTemplate} from '../../lib/game/combat-types';

export type FxPoint=[number,number,number];
export type FxBrush={
 line(a:FxPoint,b:FxPoint,width:number,color:string,alpha:number):void;
 glow(p:FxPoint,radius:number,color:string,alpha:number):void;
};
type Palette={body:string;hot:string;shade:string;ink:string};
export const fxPalette:Record<VisualTone,Palette>={
 steel:{body:'#bdc5dc',hot:'#fff0d8',shade:'#7183a8',ink:'#1d2339'},
 gold:{body:'#ffc66b',hot:'#fff3cd',shade:'#eb8d42',ink:'#492223'},
 ember:{body:'#ff8238',hot:'#fff2a8',shade:'#d63a27',ink:'#3e1623'},
 ice:{body:'#7adfff',hot:'#edfaff',shade:'#4674e5',ink:'#25395b'},
 storm:{body:'#8eafff',hot:'#f2f6ff',shade:'#7754df',ink:'#251945'},
 arcane:{body:'#b395ff',hot:'#ffe8ff',shade:'#5655e7',ink:'#26173e'},
 violet:{body:'#e99bef',hot:'#ffd8e9',shade:'#8e42b8',ink:'#36162d'},
 spirit:{body:'#8cecb8',hot:'#e5ffe4',shade:'#3ea6a0',ink:'#193c37'},
 venom:{body:'#b3e56a',hot:'#f6ffb4',shade:'#578435',ink:'#2b3822'},
 nature:{body:'#99d778',hot:'#eaf5a7',shade:'#4c9977',ink:'#273d29'},
 water:{body:'#64e9df',hot:'#d6fff5',shade:'#3b7db6',ink:'#163847'},
 stone:{body:'#dbab78',hot:'#ffe9ce',shade:'#916b63',ink:'#42312c'},
 ash:{body:'#b18bca',hot:'#e2d1f4',shade:'#77536f',ink:'#1b132b'},
 prism:{body:'#ffb5d1',hot:'#fff4e1',shade:'#8692f6',ink:'#332040'},
};
export const fxWindow=2350;
export const reducedFxWindow=950;
const pi=Math.PI*2;
const rainbow=['#ff786a','#ffcc75','#a3edac','#8fdcff','#ae9bff','#ffc3dc'];
const clamp=(n:number)=>Math.max(0,Math.min(1,n));
const ease=(n:number)=>1-(1-clamp(n))**3;
const blend=(a:number,b:number,t:number)=>a+(b-a)*t;
const add=(p:FxPoint,x=0,y=0,z=0):FxPoint=>[p[0]+x,p[1]+y,p[2]+z];
const between=(a:FxPoint,b:FxPoint,t:number):FxPoint=>[blend(a[0],b[0],t),blend(a[1],b[1],t),blend(a[2],b[2],t)];
const orbit=(p:FxPoint,theta:number,r:number,z=0):FxPoint=>add(p,Math.cos(theta)*r,Math.sin(theta)*r,z);
const hash=(n:number)=>{const sine=Math.sin(n*172.513+13.1)*15837.274;return sine-Math.floor(sine);};
export function fxSeed(id:string){let out=0;for(const char of id)out=(Math.imul(31,out)+char.charCodeAt(0))>>>0;return out%8161;}
const fade=(t:number)=>clamp(t*10)*clamp((1-t)*2.8);
const remaining=(t:number)=>clamp(1-t);
const normal=(a:FxPoint,b:FxPoint)=>{const x=b[0]-a[0],y=b[1]-a[1],d=Math.hypot(x,y)||1;return [x/d,y/d,-y/d,x/d];};
const safePalette=(tone:VisualTone,index:number)=>tone==='prism'?rainbow[index%rainbow.length]:fxPalette[tone].body;
const during=(ms:number,start:number,length:number)=>(ms-start)/length;
export function impactTime(style:VisualStyle){
 switch(style){
  case 'fireball':case 'meteor':return 680;
  case 'missiles':case 'bolt':case 'arrow':return 490;
  case 'chain':case 'lance':case 'fan':return 310;
  case 'slash':case 'claw':case 'hammer':return 270;
  case 'gate':case 'summon':case 'shape':return 430;
  default:return 340;
 }
}

function path(b:FxBrush,points:FxPoint[],width:number,color:string,alpha:number){
 if(alpha<=.01)return;
 for(let i=1;i<points.length;i++)b.line(points[i-1],points[i],width,color,alpha);
}
function trace(b:FxBrush,steps:number,get:(t:number)=>FxPoint,width:number,color:string,alpha:number){
 if(alpha<=.01)return;
 let from=get(0);
 for(let i=1;i<=steps;i++){const to=get(i/steps);b.line(from,to,width,color,alpha);from=to;}
}
function ring(b:FxBrush,p:FxPoint,r:number,width:number,color:string,a:number,phase=0){
 trace(b,28,t=>orbit(p,t*pi+phase,r),width,color,a);
}
function illuminate(b:FxBrush,p:FxPoint,r:number,palette:Palette,a:number){
 if(a<=.01)return;
 b.glow(p,r*1.9,palette.shade,a*.34);
 b.glow(p,r,palette.body,a*.78);
 b.glow(p,r*.26,palette.hot,a*.85);
}

function motes(b:FxBrush,p:FxPoint,size:number,t:number,tone:VisualTone,seed:number,count=20,fall=false){
 if(t<0||t>1)return;
 const palette=fxPalette[tone],alpha=fade(t);
 for(let i=0;i<count;i++){
  const k=seed+i*5,angle=hash(k)*pi,speed=.25+hash(k+1),z=size*(.2+hash(k+2));
  const q=orbit(p,angle,speed*size*ease(t),fall?z*remaining(t):z*Math.sin(Math.PI*t)*.8);
  const tip=orbit(q,angle,(2+hash(k+3)*8)*(1-t*.7),fall?3:5);
  if(i%4===0)b.glow(q,7+hash(k+4)*7,safePalette(tone,i),alpha*.5);
  b.line(q,tip,1.4+hash(k+4)*2,i%3===0?palette.hot:safePalette(tone,i),alpha*.92);
  if(tone==='ice'&&i%2===0){
   path(b,[tip,orbit(q,angle+1.45,5,-2),orbit(q,angle-1.8,4,3),tip],1.7,palette.hot,alpha*.88);
  }
 }
}

function sparkImpact(b:FxBrush,p:FxPoint,size:number,t:number,tone:VisualTone,seed:number){
 if(t<0||t>1)return;
 const palette=fxPalette[tone];
 illuminate(b,p,size*(.5+t*.7),palette,remaining(t*2.8)*.8);
 motes(b,p,size,t,tone,seed,14);
}

function glyph(b:FxBrush,p:FxPoint,r:number,t:number,palette:Palette,seed:number,n=6){
 if(t<0||t>1)return;
 const alpha=fade(t),angle=t*.35+seed*.027;
 ring(b,p,r,1.45,palette.body,alpha*.68);
 for(let i=0;i<n;i++){
  const a=i*pi/n+angle;
  const q=orbit(p,a,r*1.13),w=orbit(p,a,r*.73);
  b.line(q,w,1.6,palette.hot,alpha*.86);
  b.line(orbit(p,a-.08,r*.86),orbit(p,a+.08,r*.86),1.4,palette.body,alpha*.8);
 }
 trace(b,n,s=>orbit(p,s*pi+angle,r*.67),1.4,palette.body,alpha*.42);
 b.glow(p,r*1.28,palette.shade,alpha*.27);
}

function ward(b:FxBrush,p:FxPoint,r:number,t:number,palette:Palette,seed:number){
 if(t<0||t>1)return;
 const a=fade(t),radius=r*(.45+.55*ease(t*4)),spin=seed*.02+t*.31;
 glyph(b,p,radius,t,palette,seed);
 for(let row=0;row<3;row++){
  const z=radius*row*.34,wide=radius*Math.sqrt(1-(z/radius)**2);
  trace(b,6,s=>orbit(p,s*pi+spin+row*.24,wide,z),2.3-row*.4,row?palette.body:palette.hot,a*(.8-row*.12));
  for(let i=0;i<6&&row>0;i++){
   const ang=i*pi/6+spin;
   b.line(orbit(p,ang+(row-1)*.24,radius*Math.sqrt(1-((row-1)*.34)**2),z-radius*.34),
    orbit(p,ang+row*.24,wide,z),2,palette.body,a*.58);
  }
 }
 b.glow(add(p,0,0,r*.35),r*1.65,palette.shade,a*.22);
}

function projectile(b:FxBrush,start:FxPoint,end:FxPoint,r:number,ms:number,hit:number,profile:VisualProfile,seed:number,lane=0){
 const t=during(ms,90,hit-90);
 if(t<0||t>1.08)return;
 const palette=fxPalette[profile.tone],a=clamp(t*9)*clamp((1.08-t)*14);
 const [dx,dy,nx,ny]=normal(start,end),length=Math.hypot(end[0]-start[0],end[1]-start[1]);
 const arced=profile.style==='fireball'||profile.style==='arrow';
 const curve=(s:number)=>{
  const q=between(start,end,s),wave=Math.sin(s*Math.PI)*(arced?0:lane*24+Math.sin(s*9+seed)*8);
  return add(q,nx*wave,ny*wave,Math.sin(s*Math.PI)*Math.min(130,length*(arced?.23:.045))+(arced?0:Math.sin(s*Math.PI*2+seed)*4));
 };
 const head=clamp(t**1.22),tail=Math.max(0,head-(profile.style==='missiles'?.34:.23));
 const color=safePalette(profile.tone,seed%6);
 for(let i=1;i<=12;i++){
  const u=(i-1)/12,v=i/12;
  const from=curve(blend(tail,head,u)),to=curve(blend(tail,head,v));
  b.line(from,to,r*(.35+v)*1.6,palette.shade,a*v*.72);
  b.line(from,to,r*v*(profile.style==='arrow'?.5:.83),color,a*v);
  if(v>.45)b.line(from,to,r*v*.28,palette.hot,a*v);
 }
 const point=curve(head);
 if(profile.style==='arrow'){
  const back=add(point,-dx*r*2.8,-dy*r*2.8,2);
  path(b,[add(back,nx*r*.55,ny*r*.55),point,add(back,-nx*r*.55,-ny*r*.55)],2.4,palette.hot,a);
 }else illuminate(b,point,r*3,palette,a*.98);
 if(profile.style==='fireball')for(let i=0;i<12;i++){
  const p=curve(blend(tail,head,hash(i+seed))),j=hash(i+1+seed)-.5;
  b.glow(add(p,nx*j*r*3,ny*j*r*3,i*.8),r*(.55+hash(i)*1.5),i%4?palette.body:palette.hot,a*.41);
 }
}

function lightning(b:FxBrush,from:FxPoint,to:FxPoint,width:number,a:number,ms:number,palette:Palette,seed:number,branches=true){
 if(a<=.01)return;
 const [, ,nx,ny]=normal(from,to),step=Math.floor(ms/82),points:FxPoint[]=[from];
 for(let i=1;i<13;i++){
  const t=i/13,j=(hash(seed+i*7+step)-.5)*Math.sin(t*Math.PI)*(16+width*2);
  points.push(add(between(from,to,t),nx*j,ny*j,j*.72));
 }
 points.push(to);
 path(b,points,width*3.6,palette.shade,a*.43);
 path(b,points,width*1.35,palette.body,a*.95);
 path(b,points,width*.46,palette.hot,a);
 if(branches)for(let i=3;i<=9;i+=3){
  const p=points[i],end=add(points[i+2],nx*(i%2?1:-1)*(11+width*1.8),ny*(i%2?1:-1)*(11+width*1.8),10);
  path(b,[p,between(p,end,.48),end],width*.35,palette.body,a*.75);
 }
}

function detonation(b:FxBrush,p:FxPoint,r:number,t:number,tone:VisualTone,seed:number){
 if(t<0||t>1)return;
 const palette=fxPalette[tone],alpha=fade(t);
 const shock=alpha*remaining((t-.23)/.55);
 illuminate(b,add(p,0,0,r*.16),r*(.5+ease(t)*.65),palette,remaining(t*2.7)*.88);
 ring(b,add(p,0,0,4),r*(.1+.9*ease(t)),r*.035,palette.body,shock*.89);
 ring(b,add(p,0,0,4),r*(.16+.98*ease(t)),r*.015,palette.hot,shock*.57);
 for(let i=0;i<19;i++){
  const theta=i*pi/19+hash(seed+i)*.32,reach=r*ease(t)*(.58+hash(i*2+seed)*.42),height=r*(.1+hash(i+7)*.46)*Math.sin(Math.PI*t);
  const tip=orbit(p,theta,reach,height);
  const knee=orbit(p,theta-.19*(1-t),reach*.53,height*.48);
  b.glow(tip,r*(.13+hash(seed+i+2)*.14),i%3===0?palette.shade:palette.body,alpha*.34);
  path(b,[orbit(p,theta,r*.17,5),knee,tip],Math.max(1.8,r*.043*remaining(t)),i%3===0?palette.hot:palette.body,shock*.82);
 }
 if(tone==='ember'){
  // The incandescent front rolls outward first. Heavier smoke rises behind it.
  for(let i=0;i<25;i++){
   const theta=i*pi/25+hash(seed+i*9)*.34,rise=r*(.17+hash(i+6)*.58);
   const radial=r*(.21+hash(i+3)*.51)*ease(t*1.43);
   const plume=orbit(p,theta,radial,rise*ease(t));
   b.glow(plume,r*(.23+hash(i*5)*.23),i%4?palette.ink:palette.shade,alpha*(.21+hash(i)*.23));
   if(t<.76){
    const flame=orbit(p,theta+.21,radial*1.09,rise*Math.sin(Math.PI*t)*.69);
    b.glow(flame,r*(.15+hash(i+4)*.19),i%4===0?palette.hot:palette.body,alpha*remaining(t)*.84);
    b.glow(add(flame,0,0,4),r*(.055+hash(i+2)*.09),palette.hot,alpha*remaining(t)*.93);
   }
  }
 }
 motes(b,p,r*.99,t,tone,seed,28);
}

function column(b:FxBrush,p:FxPoint,r:number,t:number,palette:Palette,moon=false){
 if(t<0||t>1)return;
 const a=fade(t),h=r*(moon?3.4:2.65),target=add(p,0,0,4);
 const top=add(target,0,0,h),bottom=between(top,target,ease(t*6));
 b.line(top,bottom,r*.42,palette.shade,a*.3);
 b.line(top,bottom,r*.18,palette.body,a*.54);
 b.line(top,bottom,r*.05,palette.hot,a*.83);
 for(let i=0;i<(moon?9:7);i++){
  const a0=i*pi/9,edge=orbit(target,a0,r*(moon?.74:.65));
  b.line(add(edge,0,0,h*(.65+hash(i)*.34)),add(edge,0,0,h*.18*remaining(t)),1.9,palette.body,a*(moon?.52:.7));
 }
 illuminate(b,add(p,0,0,5),r,palette,a*.57);
 ring(b,add(p,0,0,4),r*(.38+.59*ease(t)),2,palette.hot,a*.8);
}

function strike(b:FxBrush,p:FxPoint,from:FxPoint,r:number,t:number,profile:VisualProfile,seed:number){
 if(t<0||t>1)return;
 const palette=fxPalette[profile.tone],a=fade(t),bearing=Math.atan2(p[1]-from[1],p[0]-from[0]);
 const claw=profile.style==='claw';
 for(let i=0;i<(claw?3:2);i++){
  const middle=add(p,0,0,r*(.27+i*.17));
  const theta=bearing+i*.29-.86,arc=(.25+.75*ease(t*4))*(claw?1.8:2.6);
  const blade=(v:number)=>orbit(middle,theta+v*arc,r*(.93+Math.sin(v*Math.PI)*.19),r*Math.sin(v*Math.PI)*(.27+i*.07));
  trace(b,15,blade,r*.11*(1-t*.7),palette.shade,a*.68);
  trace(b,15,blade,r*.036,palette.hot,a);
 }
 sparkImpact(b,add(p,0,0,9),r*.92,t,profile.tone,seed);
}

function sweep(b:FxBrush,from:FxPoint,to:FxPoint,area:AreaTemplate|undefined,r:number,t:number,profile:VisualProfile,seed:number){
 if(t<0||t>1)return;
 const palette=fxPalette[profile.tone],a=fade(t),[dx,dy,nx,ny]=normal(from,to);
 const ends=area?.points?.length===3?area.points.slice(1).map((p):FxPoint=>[p.x,p.y,to[2]])
  :[add(to,-nx*r,-ny*r),add(to,nx*r,ny*r)];
 for(let i=0;i<13;i++){
  const fraction=i/12,edge=between(ends[0],ends[1],fraction),speed=.66+hash(seed+i)*.34;
  const head=ease(t*1.25)*speed,tail=Math.max(0,head-.45);
  const get=(s:number)=>{
   const point=between(from,edge,blend(tail,head,s)),wiggle=Math.sin(s*8+i+t*10)*(6+8*fraction);
   return add(point,nx*wiggle,ny*wiggle,r*(.1+hash(seed+i)*.2)*Math.sin(Math.PI*s));
  };
  trace(b,10,get,5.6,safePalette(profile.tone,i),a*.74);
  trace(b,10,get,1.7,palette.hot,a*.73);
  b.glow(get(.95),16+hash(i)*12,palette.body,a*.22);
 }
 if(profile.style==='gust')for(let i=0;i<5;i++){
  const anchor=add(from,dx*r*ease(t)*i*.46,dy*r*ease(t)*i*.46,9+i*4);
  trace(b,12,u=>orbit(anchor,u*3.4+i+5*t,r*.35),1.8,palette.hot,a*.6);
 }
}

function healing(b:FxBrush,p:FxPoint,r:number,t:number,palette:Palette,seed:number){
 if(t<0||t>1)return;
 const a=fade(t);
 for(let layer=0;layer<3;layer++){
  const radius=r*(.35+layer*.15);
  trace(b,33,v=>orbit(p,v*pi*1.5+t*4+layer*2,radius*(1-v*.45),r*(v*1.1+ease(t)*.49)),3.1-layer*.65,
   layer===0?palette.hot:palette.body,a*.81);
 }
 for(let i=0;i<16;i++){
  const q=orbit(p,i*pi/16+t*2,r*(.38+hash(i+seed)*.34),r*ease(t)*(.65+hash(i)*.74));
  b.glow(q,5+hash(i+22)*9,i%3?palette.body:palette.hot,a*.75);
  if(i%4===0){b.line(add(q,-4,0),add(q,4,0),2,palette.hot,a);b.line(add(q,0,0,-4),add(q,0,0,4),2,palette.hot,a);}
 }
 ring(b,add(p,0,0,3),r*(.28+ease(t)*.71),2.1,palette.body,a*.76);
}

function portal(b:FxBrush,p:FxPoint,r:number,t:number,palette:Palette,seed:number){
 if(t<0||t>1)return;
 const a=fade(t),h=r*(.82+ease(t)*.18);
 const outline=(v:number,phase=0):FxPoint=>add(p,Math.cos(v*pi)*h*.62,Math.sin(v*pi+phase)*h*.13,h*(1+Math.sin(v*pi)));
 trace(b,34,v=>outline(v),r*.105,palette.shade,a*.77);
 trace(b,34,v=>outline(v),r*.039,palette.hot,a);
 trace(b,32,v=>outline(v,.8),r*.018,palette.body,a*.76);
 for(let i=0;i<19;i++){
  const v=hash(seed+i*2),q=outline(v);
  b.glow(add(q,(hash(i+1)-.5)*19,(hash(i+2)-.5)*14,(hash(i+3)-.5)*15),6+hash(i)*8,palette.body,a*.62);
 }
 b.glow(add(p,0,0,h),r*1.3,palette.shade,a*.56);
 ring(b,add(p,0,0,4),r*.79,1.5,palette.hot,a*.55);
}

function tendrils(b:FxBrush,p:FxPoint,r:number,t:number,palette:Palette,seed:number,root:boolean){
 if(t<0||t>1)return;
 const a=fade(t);
 for(let i=0;i<(root?11:7);i++){
  const theta=hash(seed+i*7)*pi,direction=(i%2?1:-1),span=ease(t*3)*(.52+hash(i+2)*.48);
  const get=(v:number)=>orbit(p,theta+Math.sin(v*4)*direction*(root?.5:1.6),r*v*span,r*(root?.45:1.21)*Math.sin(Math.PI*v*.79)*span);
  trace(b,11,get,5.5,palette.ink,a*.9);
  trace(b,11,get,2.6,palette.body,a*.8);
  for(const u of [.35,.65,.82]){
   const q=get(u);
   path(b,[orbit(q,theta+direction*1.1,r*.13,4),q,orbit(q,theta-direction*.95,r*.10,7)],2,palette.hot,a*.58);
  }
 }
}

function clouds(b:FxBrush,p:FxPoint,r:number,t:number,palette:Palette,seed:number,amount=18){
 if(t<0||t>1)return;
 for(let i=0;i<amount;i++){
  const theta=hash(seed+i*4)*pi+t*.9,radius=r*hash(i+seed+2)*(.45+ease(t)*.53);
  const pos=orbit(p,theta,radius,r*hash(i+seed+3)*(.21+t*.4));
  b.glow(pos,r*(.16+hash(i+1)*.33),i%4===0?palette.body:i%2?palette.shade:palette.ink,fade(t)*(.19+hash(i+5)*.22));
 }
}

function dagger(b:FxBrush,p:FxPoint,a:number,r:number,alpha:number,palette:Palette){
 const point=orbit(p,a,r,3),base=orbit(p,a+Math.PI,r*.48,-2);
 const heel=orbit(p,a+Math.PI,r*.89,-3),left=orbit(base,a+Math.PI/2,r*.25),right=orbit(base,a-Math.PI/2,r*.25);
 path(b,[point,left,right,point],2.1,palette.body,alpha);
 b.line(point,base,1.25,palette.hot,alpha);
 b.line(base,heel,2.3,palette.shade,alpha);
}

function spirit(b:FxBrush,p:FxPoint,a:number,r:number,t:number,palette:Palette){
 b.glow(add(p,0,0,r*.32),r*.75,palette.shade,t*.56);
 const end=add(orbit(p,a+Math.PI,r*.32),0,0,-r*.37);
 for(let i=0;i<3;i++)trace(b,9,v=>{
  const q=between(add(p,0,0,r*.57),end,v);
  return orbit(q,a+Math.sin(v*6+i)*.5,r*v*(.24+i*.08),Math.sin(v*5+i)*r*.11);
 },r*.09,palette.body,t*.62);
 ring(b,add(p,0,0,r*.6),r*.135,1.6,palette.hot,t*.9);
 for(const side of [-1,1])trace(b,10,v=>orbit(add(p,0,0,r*(.19+Math.sin(v*Math.PI)*.44)),a+side*v*1.5,r*.7*v),2,palette.hot,t*.62);
}

function groundArt(b:FxBrush,p:FxPoint,r:number,t:number,profile:VisualProfile,seed:number,area?:AreaTemplate){
 if(t<0||t>1)return;
 const palette=fxPalette[profile.tone],a=fade(t);
 switch(profile.style){
  case 'ward':ward(b,p,r,t,palette,seed);break;
  case 'mend':healing(b,p,r,t,palette,seed);break;
  case 'gate':case 'summon':case 'shape':
   portal(b,p,r,t,palette,seed);
   if(profile.style!=='gate')motes(b,p,r,t,profile.tone,seed,18,profile.style==='shape');
   break;
  case 'grasp':case 'vines':tendrils(b,p,r,t,palette,seed,profile.style==='vines');break;
  case 'mist':case 'veil':clouds(b,p,r,t,palette,seed);break;
  case 'pillar':case 'moonbeam':column(b,p,r,t,palette,profile.style==='moonbeam');break;
  case 'flame-strike':
   column(b,p,r,t,palette);
   motes(b,p,r*.76,t,'ember',seed,24,true);
   ring(b,p,r*ease(t*2),3.5,fxPalette.ember.body,fade(t)*.81);
   break;
  case 'ember-orb':{
   const a=fade(t),q=add(p,0,0,26+ease(t)*15);
   illuminate(b,q,r*.44,palette,a);
   for(let i=0;i<8;i++)trace(b,14,u=>orbit(q,i*pi/8+t*8+u*1.7,r*.37*(1-u*.58),u*r*.58),
    2.1,i%3===0?palette.hot:palette.body,a*.88);
   break;
  }
  case 'guardians':case 'daggers':{
   const spiritForm=profile.style==='guardians';
   for(let i=0;i<(spiritForm?5:11);i++){
    const angle=t*(spiritForm?4.4:9)+i*pi/(spiritForm?5:11);
    const q=orbit(p,angle,r*(spiritForm?.67:.52)*(i%2?.8:1),r*(.27+hash(i+seed)*.52));
    if(spiritForm)spirit(b,q,angle,r*.37,a,palette);
    else dagger(b,q,angle+i,r*.22,a,palette);
   }
   ring(b,p,r,1.5,palette.body,a*.45);break;
  }
  case 'wall':case 'fracture':case 'tide':{
   const route=area?.points?.map((q):FxPoint=>[q.x,q.y,p[2]])??[add(p,-r,.23*r),add(p,r,-.23*r)];
   for(let i=1;i<route.length;i++){
    const start=route[i-1],end=route[i];
    for(let beam=0;beam<9;beam++){
     const n=beam/8,q=between(start,end,n);
     const h=r*(.16+hash(seed+beam)*.47)*ease(t*4),bend=profile.style==='wall'?2.4:9;
     const tip=add(q,Math.sin(n*14+t*9)*bend,Math.cos(n*12+t*8)*bend,h);
     b.line(q,tip,2,palette.hot,a*.83);
     b.glow(add(between(q,tip,.55),0,0,3),r*.3,palette.shade,a*.32);
    }
    b.line(add(start,0,0,2),add(end,0,0,2),2.2,palette.body,a*.79);
   }
   if(profile.style!=='wall')motes(b,p,r,t,profile.tone,seed,17);
   break;
  }
  case 'curse':case 'unravel':{
   const out=profile.style==='unravel';
   clouds(b,p,r*.78,t,palette,seed,8);
   for(let i=0;i<7;i++){
    const radius=r*(out?.1+ease(t)*.88:1-ease(t)*.58);
    trace(b,11,u=>orbit(p,i*pi/7+u*.96+t*1.8,radius*(.5+.5*u),r*(.14+u*.65)),2.8,i%3?palette.body:palette.hot,a*.86);
   }
   break;
  }
  case 'song':case 'sight':case 'sigil':case 'rally':case 'stride':{
   glyph(b,add(p,0,0,4),r*(.76+.24*ease(t)),t,palette,seed,profile.style==='sight'?4:6);
   if(profile.style==='song'||profile.style==='stride'){
    for(let i=0;i<4;i++)trace(b,15,u=>orbit(p,u*4.6+i+t*1.65,r*(.34+.2*i)*ease(t*4),5+i*8+Math.sin(u*11+t*9)*4),
     2.4-i*.27,palette.hot,a*.68);
   }else motes(b,p,r*.69,t,profile.tone,seed,12);
   break;
  }
  default:detonation(b,p,r,t,profile.tone,seed);
 }
}

export type FxTarget={point:FxPoint;hit:boolean;saved?:boolean;warded?:boolean};
export type FxCue={from:FxPoint;to:FxPoint;targets:FxTarget[];area?:AreaTemplate;radius:number;profile:VisualProfile;seed:number;count:number};

export function paintCue(b:FxBrush,cue:FxCue,ms:number,reduced:boolean){
 const {from,to,area,targets,profile,seed,count}=cue,{style,tone}=profile,palette=fxPalette[tone];
 const r=Math.max(35,Math.min(380,cue.radius)),base=impactTime(style),t=during(ms,base,style==='fireball'?1250:1160);
 if(reduced){
  const opacity=fade(ms/reducedFxWindow)*.77;
  const points=(targets.length?targets:[{point:to}]).slice(0,7);
  for(const target of points){
   ring(b,add(target.point,0,0,4),Math.min(r,51),2.35,palette.body,opacity);
   b.glow(add(target.point,0,0,7),34,palette.shade,opacity*.25);
  }
  return;
 }
 const apart=Math.hypot(from[0]-to[0],from[1]-to[1])>10;
 const origin=add(from,0,0,32),centre=add(to,0,0,3);
 if(ms<510&&style!=='slash'&&style!=='claw'&&style!=='hammer'){
  const a=fade(ms/510);
  b.glow(origin,24,palette.shade,a*.43);
  if(apart)ring(b,add(from,0,0,5),19+ms*.025,1.5,palette.body,a*.54);
 }
 for(const target of targets.slice(0,9)){
  if(target.warded)ward(b,target.point,44,during(ms,base-125,1110),fxPalette.ice,seed);
  else if(target.saved||!target.hit){
   const f=during(ms,base,730);
   if(f>=0&&f<1)trace(b,14,v=>orbit(add(target.point,0,0,11),v*2.3+f*1.4,28+f*12),
    2.2,fxPalette.steel.body,fade(f)*.78);
  }
 }
 if(style==='fireball'){
  projectile(b,origin,add(to,0,0,16),12,ms,base,profile,seed);
  detonation(b,centre,r,t,tone,seed);
 }else if(style==='meteor'){
  const count=4;
  for(let i=0;i<count;i++){
   const point=orbit(centre,seed+i*pi/count,r*(i===0?0:.5));
   const launch=add(point,-r*.43+i*14,-r*.28,r*(1.25+hash(seed+i)*.56));
   projectile(b,launch,point,12,ms-i*73,base,{style:'fireball',tone},seed+i);
   detonation(b,point,r*.64,during(ms,base+i*73,1000),tone,seed+i);
  }
 }else if(style==='bolt'||style==='missiles'||style==='arrow'){
  for(let i=0;i<Math.min(count,12);i++){
   const target=targets[i%Math.max(1,targets.length)],p=target?.point??to;
   const start=ms-i*(style==='missiles'?29:46);
   const [, ,nx,ny]=normal(from,p);
   const shift=target&&!target.hit&&!target.warded?22+hash(seed+i)*23:0;
   const point=add(p,nx*shift,ny*shift,24+(i%3)*7);
   projectile(b,origin,point,style==='missiles'?5:style==='arrow'?4:8,start,base,profile,seed+i,i-(count-1)/2);
   sparkImpact(b,point,style==='missiles'?35:49,during(start,base,610),tone,seed+i*8);
  }
 }else if(style==='chain'||style==='lance'||style==='storm'){
  const chainTargets=style==='lance'&&area?[{point:to,hit:true}]:targets.length?
   Array.from({length:Math.min(9,Math.max(count,targets.length))},(_,i)=>targets[i%targets.length]):[{point:to,hit:true}];
  if(style==='storm'){
   clouds(b,add(centre,0,0,r*.76),r*.86,ms/1520,palette,seed,15);
   for(let i=0;i<8;i++){
    const q=orbit(centre,hash(seed+i)*pi,r*(.17+hash(i+5)*.72));
    const u=during(ms,base+i*65,610);
    if(u>=0&&u<1){
     if(tone==='storm')lightning(b,add(q,7,4,r*1.9),q,3,fade(u),ms,palette,seed+i);
     else b.line(add(q,7,4,r*1.24*(1-u)),q,3.8,palette.body,fade(u));
     sparkImpact(b,q,r*.32,u,tone,seed+i);
    }
   }
  }else for(const [i,target] of chainTargets.entries()){
   const p=add(target.point,0,0,27+i%3*7),source=style==='chain'&&i?add(chainTargets[0].point,0,0,29):add(origin,0,i%3*6);
   const u=during(ms,base-155+i*51,465),a=fade(u);
   if(style==='chain'||tone==='storm')lightning(b,source,p,i?3.7:6,a,ms,palette,seed+i);
   else if(a>0&&u<1){
    const lead=between(source,p,ease(u*3.1));
    b.line(source,lead,14,palette.shade,a*.57);b.line(source,lead,5.7,palette.body,a*.9);b.line(source,lead,2.25,palette.hot,a);
   }
   sparkImpact(b,p,52,during(ms,base+i*51,730),tone,seed+i*2);
  }
 }else if(style==='fan'||style==='gust'&&apart){
  sweep(b,origin,centre,area,r,t,profile,seed);
 }else if(style==='slash'||style==='claw'||style==='hammer'){
  for(const [i,target] of (targets.length?targets:[{point:to,hit:true}]).slice(0,6).entries()){
   if(!target.hit)continue;
   if(style==='hammer')detonation(b,target.point,r*.79,during(ms,base+i*72,950),tone,seed+i*2);
   else strike(b,target.point,from,r*.83,during(ms,base+i*72,810),profile,seed+i*2);
  }
 }else{
  const spread=area||!targets.length? [{point:centre,hit:true}]:targets.slice(0,12);
  if(style==='gate'&&apart)portal(b,from,Math.min(r,88),during(ms,100,1300),palette,seed);
  if((style==='song'||style==='unravel')&&apart){
   const u=during(ms,120,900);
   const a=fade(u),[,,nx,ny]=normal(from,to);
   for(let i=0;i<3;i++)trace(b,22,s=>{
    const q=between(origin,add(to,0,0,29),s*ease(u*2.2));
    const wave=Math.sin(s*9+i*pi/3-u*6)*(8+i*3);
    return add(q,nx*wave,ny*wave,5+i*4);
   },2.1,palette.body,a*.68);
  }
  for(const [i,target] of spread.entries()){
   if(!target.hit&&['curse','grasp','unravel','shape'].includes(style))continue;
   groundArt(b,add(target.point,0,0,4),r,during(ms,base+i*27,style==='mist'?1620:1250),profile,seed+i,area);
  }
 }
}

export type ZoneCue={centre:FxPoint;radius:number;height:number;profile:VisualProfile;seed:number;contains:(x:number,y:number)=>boolean};
export function paintZone(b:FxBrush,zone:ZoneCue,seconds:number,quiet:boolean){
 const {centre:p,radius:r,height:h,profile,seed,contains}=zone;
 const palette=fxPalette[profile.tone],turn=quiet?0:seconds*.59;
 if(profile.style==='moonbeam'){
  for(let i=0;i<8;i++){
   const q=orbit(p,i*pi/8,r*.65);
   if(!contains(q[0],q[1]))continue;
   b.line(q,add(q,0,0,h*.88),i===0?r*.05:1.4,i%3===0?palette.hot:palette.body,i===0?.32:.23);
   const z=quiet?h*.45:h*((seconds*.37+hash(seed+i))%1);
   b.glow(add(q,0,0,z),r*.28,palette.body,.35);
  }
 }else for(let i=0;i<(profile.style==='mist'?14:10);i++){
  const angle=i*pi/10+turn*(i%2?1.02:-.72),rad=r*(.19+hash(seed+i*2)*.58);
  const q=orbit(p,angle,rad,Math.min(h,r*.74)*(.14+hash(i+seed)*.8));
  if(!contains(q[0],q[1]))continue;
  if(profile.style==='daggers')dagger(b,q,angle*1.8,r*.21,.71,palette);
  else if(profile.style==='guardians'&&i%2===0)spirit(b,q,angle,r*.33,.54,palette);
  else if(profile.style==='mist')b.glow(q,r*(.16+hash(i+2)*.33),i%3?palette.shade:palette.body,.22);
  else b.glow(q,Math.min(r*.32,22),i%2?palette.body:palette.hot,.32);
 }
}

export type StatusCue={point:FxPoint;buff?:string;harm?:string;binding:boolean;seed:number};
export function paintStatus(b:FxBrush,state:StatusCue,time:number,quiet:boolean){
 const {point:p,buff,harm,binding,seed}=state;
 const phase=quiet?0:time*.94+seed*.014;
 if(buff){
  ring(b,add(p,0,0,3),43,1.65,buff,.44);
  for(let i=0;i<4;i++){
   const angle=phase+i*pi/4,q=orbit(p,angle,40,6+Math.sin(angle)*4);
   b.glow(q,8,buff,.31);
   b.line(orbit(q,angle+.6,3.5,1),orbit(q,angle+Math.PI+.6,3.5),1.4,buff,.64);
  }
 }
 if(harm){
  if(binding){
   for(let row=0;row<2;row++)trace(b,15,u=>orbit(p,u*pi+row*.46+phase*.18,31+row*3,5+row*14+Math.sin(u*12)*5),
    1.8,harm,.49);
  }else for(let i=0;i<6;i++){
   const angle=phase*.6+i*pi/6,q=orbit(p,angle,31+hash(seed+i)*6,9+Math.sin(phase+i)*8);
   b.glow(q,8+hash(i)*5,harm,.25);
  }
 }
}
