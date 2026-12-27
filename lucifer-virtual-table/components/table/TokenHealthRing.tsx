import type {Token} from '../../lib/game/types';
import {tokenHealth,type PresentedHealth} from './token-health';
import {badgeLimit,statusBackground,statusGlyphs,tokenBadges} from './token-status';

export function TokenHealthRing({token,visible,d20,health:shown}:{token:Token;visible:boolean;d20:boolean;health?:PresentedHealth}){
 const health=tokenHealth(token,visible,d20,shown);
 const badges=tokenBadges(token),remaining=badges.length-badgeLimit;
 const show=badges.slice(0,badgeLimit),pitch=18,start=-(Math.min(badgeLimit+1,badges.length)-1)*pitch/2;
 return <g data-hp-state={health.status} className="token-health-ring" pointerEvents="none" role="img" aria-label={[health.label,...badges.map(badge=>badge.name)].join(' · ')}>
  <title>{health.label}</title>
  <circle r="39" fill="none" stroke={health.status==='black'?'#b3a5a0':'#090c10'} strokeWidth="8"/>
  <circle r="39" fill="none" stroke="#3b4148" strokeWidth="5"/>
  <circle r="39" fill="none" stroke={health.color} strokeWidth="5" pathLength="100"
   strokeLinecap={health.ratio===1?'butt':'round'} strokeDasharray={health.ratio*100+' 100'} transform="rotate(-90)"/>
  {health.status==='black'&&<path d="M -5 -44 4 -34 M 4 -44 -5 -34" stroke="#c7b8b3" strokeWidth="2" strokeLinecap="round"/>}
  {show.map((badge,i)=><g key={badge.name} transform={'translate(51 '+(start+i*pitch-7)+')'} pointerEvents="all" data-status-kind={badge.kind}>
   <title>{badge.name}</title>
   <rect width="15" height="15" rx="4" fill={statusBackground[badge.kind]} stroke={badge.color} strokeOpacity=".67"/>
   <path transform="translate(1.5 1.5) scale(.6)" d={statusGlyphs[badge.glyph]} fill="none" stroke={badge.color} strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round"/>
  </g>)}
  {remaining>0&&<g transform={'translate(51 '+(start+badgeLimit*pitch-7)+')'} pointerEvents="all">
   <title>{badges.slice(badgeLimit).map(badge=>badge.name).join(' · ')}</title>
   <rect width="15" height="15" rx="4" fill="#252a38" stroke="#788599"/>
   <text x="7.5" y="10.6" fill="#f3eddf" fontSize="8" fontWeight="700" textAnchor="middle">+{remaining}</text>
  </g>}
 </g>;
}
