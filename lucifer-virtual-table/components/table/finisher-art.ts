import type {FinisherClass} from '../../lib/game/finishers';

type Style = {name: string; clip: string; impact: number; color: string; melee: boolean};

export type Point3 = [number, number, number];
export type Stroke = (a:Point3, b:Point3, width:number, opacity:number) => void;
const {sin,cos,PI} = Math;
const turn = 2 * PI;
const clamp = (x:number) => Math.max(0,Math.min(1,x));
const ease = (x:number) => 1 - (1-clamp(x)) ** 3;

export const finisherSeconds = 2.1;

// One choreography for both renderers. Distances are in pawn diameters,
// Y is up and +Z faces the viewer. Time is relative to the killing blow.
export function traceFinisher(id:FinisherClass, seconds:number, stroke:Stroke) {
  if(seconds<0 || seconds>=finisherSeconds) return;
  const impact=finishers[id].impact,t=seconds-impact,wind=clamp(seconds/impact);
  const alpha=clamp(seconds*9)*clamp((finisherSeconds-seconds)*2);
  const line:Stroke=(a,b,w,k=1)=>{if(k>.005)stroke(a,b,w,k*alpha);};
  const curve=(point:(f:number)=>Point3,n:number,w:number,k:number,taper=false)=>{
    if(k<=0)return;
    let a=point(0);
    for(let j=1;j<=n;j++){
      const b=point(j/n);
      line(a,b,w*(taper?sin(PI*(j-.5)/n)**.6:1),k);
      a=b;
    }
  };
  const polar=(angle:number,r:number,h:number):Point3=>[r*cos(angle),h,r*sin(angle)];
  const ring=(r:number,h:number,w:number,k:number)=>curve(f=>polar(turn*f,r,h),40,w,k);
  const arc=(x:number,y:number,z:number,r:number,w:number,k:number)=>{
    curve(f=>[x+r*cos(turn*f),y+r*sin(turn*f),z],28,w,k);
  };
  // Directional slashes leave a narrowing trail after the tip passes.
  function slash(angle:number,delay:number,bend:number,width:number,offset=0) {
    const p=(t-delay)/.32;
    if(p<=0||p>2.2)return;
    curve(f=>{
      const u=-1+2*(clamp(p-1)*(1-f)+clamp(p)*f),v=offset+bend*(1-u*u);
      return [1.5*u*cos(angle)-v*sin(angle),1.1+1.5*u*sin(angle)+v*cos(angle),.72-u*u];
    },22,width,clamp(2.2-p),true);
  }

  switch(id){
    case 'fighter':
      slash(-.63,-.36,.19,.14);
      slash(.68,-.12,-.16,.17);
      slash(.68,-.04,-.15,.035,.2);
      break;
    case 'barbarian':
      slash(-PI/2,-.26,.05,.26);
      if(t>0)for(let i=0;i<8;i++){
        const a=i*turn/8;
        curve(f=>polar(a+.11*sin(23*f+i),(.13+f*(1.45+.38*cos(i*7)))*ease(t*2.5),.15),12,.075,clamp(1.45-t),true);
        const h=sin(PI*clamp(t*1.6));
        line(polar(a,.42,.14),polar(a,.89,h*(.78+.3*sin(i*4))+.14),.12*h,h);
      }
      break;
    case 'rogue':
      for(let i=0;i<3;i++)slash(-.42-i*.06,i*.085-.22,.08,.085,.26-i*.27);
      for(const side of [-1,1]){
        const x=side*(1.44-1.24*ease(wind)),y=.92+.38*side;
        const k=clamp(1-2.8*t);
        line([x,y,.61],[x+side*.85,y-.4,.55],.11,k);
        line([x+side*.46,y-.39,.55],[x+side*.65,y-.05,.55],.08,k);
      }
      break;
    case 'paladin': {
      const y=.22+2.5*(1-wind**3),fade=clamp(1.7-t*2);
      for(const s of [-1,1]){
        line([0,y,.6],[s*.14,y+.36,.6],.09,fade);
        line([s*.14,y+.36,.6],[s*.14,y+1.68,.6],.095,fade);
        line([0,y+1.68,.6],[s*.58,y+1.8,.6],.14,fade);
        for(let i=0;i<4;i++){
          const end=(1.55-i*.2)*ease(2.5*t);
          curve(f=>[s*(.15+end*f),y+1.46-i*.16+.76*f*f,.4-.74*f],10,.12,clamp(t*9)*fade,true);
        }
      }
      line([0,y+1.64,.6],[0,y+2.23,.6],.13,fade);
      break;
    }
    case 'ranger':
      ring(1.4-wind*.85,.22,.044,clamp(1-t*2));
      for(let i=-1;i<=1;i++){
        const p=clamp((t+.53-.09*i)/.53),x=i*(.22+1.5*(1-p)),y=.4+3.1*(1-p*p);
        const k=clamp(1.6-2.4*t);
        line([x,y,.44],[x+.61*i,y+1.28,.06],.06,k);
        for(const s of [-1,1])line([x,y,.44],[x+.13*i+s*.16,y+.23-s*i*.09,.43],.09,k);
      }
      break;
    case 'monk':
      for(let i=0;i<5;i++){
        const p=(t+.52-i*.13)*1.95;
        if(p<0||p>=1)continue;
        const x=i===4?0:.55*cos(2.4*i),y=1+.36*sin(2.4*i);
        arc(x,y,.7,(i===4?1.15:.45)*ease(p),.1*(1-p),1-p);
        line([x,y,.7],[x*1.9,y*1.24,1.5],.13,clamp(1-p*3));
      }
      break;
    case 'cleric': {
      const y=2.35+.3*sin(seconds*3),fade=clamp(1.65-t*1.8);
      arc(0,y,0,.36,.08,fade);
      for(let i=0;i<12;i++){
        const a=i*turn/12+seconds*.9,d=i%2?.62:.98;
        line([.45*cos(a),y+.45*sin(a),0],[d*cos(a),y+d*sin(a),0],.065,fade);
      }
      for(let i=-2;i<=2;i++){
        const x=i*.19;
        line([x,y,0],[x,(1-wind**4)*y+.15,.4],i===0?.22:.052,fade);
      }
      break;
    }
    case 'bard':
      for(let i=-2;i<=2;i++)curve(f=>[3.6*f-1.8,1.14+.35*sin(6*f-4*t)+.12*i,.66-sin(f*PI)*.15],32,.026,clamp(1.15-t),true);
      for(let i=0;i<5;i++){
        const a=turn*i/5+seconds*1.5,x=1.06*cos(a),z=1.06*sin(a);
        const y=.9+.46*sin(2*a)+.88*seconds,k=clamp(1.38-t);
        arc(x,y,z,.102,.11,k);
        line([x+.1,y,z],[x+.1,y+.55,z],.064,k);
        line([x+.1,y+.55,z],[x+.34,y+.39,z],.093,k);
      }
      break;
    case 'druid':
      for(let i=0;i<3;i++){
        const vine=(f:number):Point3=>polar(i*turn/3+f*5.6+seconds*.75,1.13-.74*f,.18+2.28*f);
        const h=ease(wind*.87),k=clamp(1.5-t*1.35);
        curve(f=>vine(f*h),32,.087,k);
        for(let j=1;j<7*h;j++){
          const [x,y,z]=vine(j/7),p=clamp((7*h-j)*2);
          curve(f=>[x*(1+f*p),y+f*p*.32+sin(f*turn)*.07,z*(1+f*p)],9,.15,k,true);
        }
      }
      break;
    case 'wizard': {
      const r=.4+.87*ease(wind),k=clamp(1.38-t*1.2);
      ring(r,.17,.05,k);
      ring(r*.91,.17,.025,k);
      for(let i=0;i<6;i++){
        const a=turn*i/6+seconds*1.25;
        line(polar(a,.91*r,.17),polar(a+turn/3,.91*r,.17),.04,k);
        const y=.42+wind*(.85+.2*sin(3*a))+Math.max(0,t)*.82;
        for(const s of [-1,1])for(const v of [-1,1])
          line(polar(a,r,y+s*.33),polar(a+.12*v,r,y),.054,k);
      }
      break;
    }
    case 'sorcerer':
      for(let i=-1;i<=1;i++){
        const k=clamp(1.28-t*1.7);
        curve(f=>{
          const h=f*clamp(wind*1.6-i*.13-.25),noise=sin(91*f+i*3+Math.floor(seconds*14)*7);
          return [i*(1-h)*1.36+.27*noise*sin(PI*h),3.8-h*3.42,.48+.19*cos(34*h+i)];
        },19,i===0?.115:.053,k);
      }
      break;
    case 'warlock': {
      const k=clamp(1.55-t*1.45),y=2.17+.19*cos(t*4);
      for(const s of [-1,1])curve(f=>[(2*f-1)*.97,y+s*.45*sin(PI*f)*wind,.25],20,.086,k,true);
      arc(0,y,.25,.24*wind,.067,k);
      line([0,y-.13,.26],[0,y+.13,.26],.087,k);
      for(let i=0;i<4;i++){
        curve(f=>polar(i*PI/2+f*3.6-4*t,(1-f)*1.47*(1-.74*ease(t)),.18+f*1.85),28,.117,k,true);
      }
      break;
    }
  }
  if(t<0)return;
  // Shock front and ballistic embers. No random numbers or timers per frame.
  const r=ease(t*1.52);
  ring(.25+r*1.32,.14,.095-.06*r,1-t*1.46);
  for(let i=0;i<17;i++){
    const age=t-i%4*.027;
    if(age<=0||age>1.1)continue;
    const spark=(u:number)=>polar(2.4*i,.18+u*(1.1+.58*sin(i*7)),.82+u*(1.6+1.77*cos(i*4))-3.2*u*u);
    const head=spark(age);
    if(head[1]>.14)line(head,spark(Math.max(0,age-.062)),.043,clamp(1.24-age));
  }
}
export const finishers: Record<FinisherClass, Style> = {
  barbarian: {name:'Раскол земли', clip:'2H_Melee_Attack_Chop', impact:.64, color:'#ff641e', melee:true},
  bard: {name:'Последний аккорд', clip:'Special', impact:.65, color:'#ff54c8', melee:false},
  cleric: {name:'Солнечный приговор', clip:'Special', impact:.72, color:'#ffda55', melee:false},
  druid: {name:'Терновые объятия', clip:'Special', impact:.72, color:'#90ec36', melee:false},
  fighter: {name:'Стальной крест', clip:'2H_Melee_Attack_Spin', impact:.54, color:'#70caff', melee:true},
  monk: {name:'Пять ударов ветра', clip:'Attack', impact:.69, color:'#34ffe3', melee:true},
  paladin: {name:'Клинок небес', clip:'1H_Melee_Attack_Chop', impact:.68, color:'#ffac21', melee:true},
  ranger: {name:'Звёздный залп', clip:'Attack', impact:.61, color:'#38ff94', melee:false},
  rogue: {name:'Шаг сквозь тень', clip:'Dualwield_Melee_Attack_Stab', impact:.46, color:'#e259ff', melee:true},
  sorcerer: {name:'Грозовой разряд', clip:'Spellcast_Shoot', impact:.53, color:'#599bff', melee:false},
  warlock: {name:'Око бездны', clip:'Spellcast_Long', impact:.75, color:'#aa58ff', melee:false},
  wizard: {name:'Печать распада', clip:'Spellcast_Raise', impact:.7, color:'#40d9ff', melee:false},
};
