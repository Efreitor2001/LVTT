import * as T from 'three';
import type {Token} from '../../lib/game/types';
import {tokenHealth,type PresentedHealth} from './token-health';
import {badgeLimit,statusBackground,statusGlyphs,tokenBadges} from './token-status';

const nameFont='600 44px "Segoe UI", sans-serif';
const healthScale=2.35;
const healthWidth=128*healthScale;
const plateHeight=190;

export function makeTokenBillboard(name:string){
 const canvas=document.createElement('canvas');
 const ctx=canvas.getContext('2d')!;
 ctx.font=nameFont;
 canvas.width=Math.max(Math.ceil(healthWidth),Math.min(512,Math.ceil(ctx.measureText(name.slice(0,32)).width)+48));
 canvas.height=plateHeight;
 const texture=new T.CanvasTexture(canvas);
 texture.colorSpace=T.SRGBColorSpace;
 texture.generateMipmaps=false;
 texture.minFilter=T.LinearFilter;
 const sprite=new T.Sprite(new T.SpriteMaterial({map:texture,transparent:true,toneMapped:false,depthTest:false,depthWrite:false}));
 sprite.renderOrder=4;
 sprite.scale.set(canvas.width/196,plateHeight/196,1);
 sprite.position.y=.8;
 return sprite;
}

export function updateTokenBillboard(sprite:T.Sprite,token:Token,visible:boolean,d20:boolean,shown?:PresentedHealth){
 const health=tokenHealth(token,visible,d20,shown);
 const badges=tokenBadges(token),show=badges.slice(0,badgeLimit),remaining=badges.length-badgeLimit;
 const key=health.status+':'+health.ratio+':'+badges.map(badge=>badge.name+badge.color+badge.glyph).join('|');
 if(sprite.userData.healthKey===key)return;
 sprite.userData.healthKey=key;
 const texture=sprite.material.map!,canvas=texture.image as HTMLCanvasElement;
 const ctx=canvas.getContext('2d')!;
 ctx.clearRect(0,0,canvas.width,canvas.height);
 const name=token.name.slice(0,32);
 ctx.font=nameFont;
 const nameWidth=Math.min(canvas.width,Math.ceil(ctx.measureText(name).width)+48);
 ctx.fillStyle='#101828ed';ctx.beginPath();ctx.roundRect((canvas.width-nameWidth)/2+4,4,nameWidth-8,70,16);ctx.fill();
 ctx.fillStyle='#fff0d8';ctx.textAlign='center';ctx.textBaseline='middle';
 ctx.fillText(name,canvas.width/2,38,nameWidth-40);

 // One camera-facing plane keeps the name, health and conditions aligned at any tilt.
 ctx.save();
 ctx.translate((canvas.width-healthWidth)/2,83);
 ctx.scale(healthScale,healthScale);
 ctx.fillStyle=health.status==='black'?'#b3a5a0':'#0b0d12';
 ctx.beginPath();ctx.roundRect(1,2,126,18,7);ctx.fill();
 ctx.fillStyle='#3b4148';
 ctx.beginPath();ctx.roundRect(5,6,118,10,4);ctx.fill();
 ctx.fillStyle=health.color;
 ctx.beginPath();ctx.roundRect(5,6,Math.max(3,118*health.ratio),10,4);ctx.fill();
 if(health.status==='black'){
  ctx.strokeStyle='#c7b8b3';ctx.lineWidth=2;ctx.lineCap='round';
  ctx.beginPath();ctx.moveTo(61,8);ctx.lineTo(67,14);ctx.moveTo(67,8);ctx.lineTo(61,14);ctx.stroke();
 }
 const offset=(128-(show.length+Number(remaining>0))*22)/2+1;
 for(const [i,badge] of show.entries()){
  const x=offset+i*22;
  ctx.fillStyle=statusBackground[badge.kind];ctx.strokeStyle=badge.color;ctx.lineWidth=1.2;
  ctx.beginPath();ctx.roundRect(x,24,19,18,4);ctx.fill();ctx.stroke();
  ctx.save();ctx.translate(x+1.8,25.3);ctx.scale(.76,.76);ctx.lineWidth=1.9;ctx.lineJoin='round';ctx.lineCap='round';
  ctx.stroke(new Path2D(statusGlyphs[badge.glyph]));ctx.restore();
 }
 if(remaining>0){
  const x=offset+badgeLimit*22;
  ctx.fillStyle='#272e3b';ctx.beginPath();ctx.roundRect(x,24,19,18,4);ctx.fill();
  ctx.fillStyle='#eee8db';ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='bold 11px sans-serif';ctx.fillText('+'+remaining,x+9.5,33);
 }
 ctx.restore();
 texture.needsUpdate=true;
}
