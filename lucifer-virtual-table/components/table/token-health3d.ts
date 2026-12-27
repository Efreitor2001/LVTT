import * as T from 'three';
import type {Token} from '../../lib/game/types';
import {tokenHealth,type PresentedHealth} from './token-health';
import {badgeLimit,statusBackground,statusGlyphs,tokenBadges} from './token-status';

export function makeHealthBar(){
 const canvas=document.createElement('canvas');
 canvas.width=128;canvas.height=46;
 const texture=new T.CanvasTexture(canvas);
 texture.colorSpace=T.SRGBColorSpace;
 texture.generateMipmaps=false;
 texture.minFilter=T.LinearFilter;
 const sprite=new T.Sprite(new T.SpriteMaterial({map:texture,transparent:true,toneMapped:false,depthTest:true,depthWrite:false}));
 sprite.renderOrder=4;
 sprite.scale.set(1.52,.55,1);
 sprite.position.y=.47;
 sprite.userData.healthBar=true;
 // The pawn stays the pointer target even when the bar is drawn nearby.
 sprite.raycast=()=>{};
 return sprite;
}

export function updateHealthBar(sprite:T.Sprite,token:Token,visible:boolean,d20:boolean,shown?:PresentedHealth){
 const health=tokenHealth(token,visible,d20,shown);
 const badges=tokenBadges(token),show=badges.slice(0,badgeLimit),remaining=badges.length-badgeLimit;
 const key=health.status+':'+health.ratio+':'+badges.map(badge=>badge.name+badge.color+badge.glyph).join('|');
 if(sprite.userData.healthKey===key)return;
 sprite.userData.healthKey=key;
 const texture=sprite.material.map!,canvas=texture.image as HTMLCanvasElement;
 const ctx=canvas.getContext('2d')!;
 ctx.clearRect(0,0,128,46);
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
 texture.needsUpdate=true;
}
