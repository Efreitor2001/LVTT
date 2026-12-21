import {Moon,Sun} from 'lucide-react';
import type {TimeOfDay} from '../../lib/game/lighting';

export type Daylight = {
  timeOfDay: TimeOfDay;
  pending: boolean;
  change?: (value:TimeOfDay)=>void;
};

const modes = {
  day: {label:'День',icon:Sun},
  night: {label:'Ночь',icon:Moon},
};

export function TimeOfDayControl({timeOfDay,pending,change}:Daylight) {
  if (!change) {
    const {icon:Icon,label}=modes[timeOfDay];
    return <span className="time-indicator" data-time={timeOfDay} role="status" aria-label={label} title={label}>
      <Icon size={16} aria-hidden="true"/><span>{label}</span>
    </span>;
  }
  return <div className="control-group time-switch" role="group" aria-label="Время суток">
    {(['day','night'] as const).map(value=>{
      const {icon:Icon,label}=modes[value],active=timeOfDay===value;
      return <button key={value} type="button" data-time={value} aria-label={label} aria-pressed={active}
        title={label+' для всех игроков'} disabled={pending} onClick={()=>{if(!active)change(value);}}>
        <Icon size={16} aria-hidden="true"/><span>{label}</span>
      </button>;
    })}
  </div>;
}
