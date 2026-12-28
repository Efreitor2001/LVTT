'use client';

import {useLayoutEffect,useRef} from 'react';
import type {FinisherClass} from '../../lib/game/finishers';
import {finishers,finisherSeconds,traceFinisher} from './finisher-art';

export function Finisher2D({id,createdAt}:{id:FinisherClass;createdAt:number}){
  const ref=useRef<HTMLCanvasElement>(null);
  useLayoutEffect(()=>{
    const ctx=ref.current?.getContext('2d');
    if(!ctx)return;
    const color=finishers[id].color;
    const shade=ctx.createRadialGradient(256,285,8,256,285,190);
    shade.addColorStop(0,'#0a1322ad');
    shade.addColorStop(1,'#0a132200');
    ctx.lineCap='round';
    let frame=0;
    function draw(){
      if(!ctx)return;
      const seconds=Math.max(0,(Date.now()-createdAt)/1000);
      ctx.clearRect(0,0,512,512);
      if(seconds>=finisherSeconds)return;
      ctx.fillStyle=shade;
      ctx.globalAlpha=Math.min(1,seconds*5,(finisherSeconds-seconds)*2);
      ctx.fillRect(0,0,512,512);
      traceFinisher(id,seconds,([x,y,z],[u,v,w],width,k)=>{
        ctx.beginPath();
        ctx.moveTo(256+x*100,350-y*78+z*66);
        ctx.lineTo(256+u*100,350-v*78+w*66);
        ctx.strokeStyle=color;
        ctx.globalAlpha=k*.18;ctx.lineWidth=width*340;ctx.stroke();
        ctx.globalAlpha=k;ctx.lineWidth=width*145;ctx.stroke();
        ctx.strokeStyle='#fff9ea';ctx.lineWidth=width*56;ctx.stroke();
      });
      frame=requestAnimationFrame(draw);
    }
    draw();
    return()=>cancelAnimationFrame(frame);
  },[id,createdAt]);
  return <foreignObject x={-154} y={-210} width={308} height={308} data-finisher={id}>
    <canvas aria-label={finishers[id].name} width={512} height={512} ref={ref} style={{width:'100%',height:'100%'}}/>
  </foreignObject>;
}
