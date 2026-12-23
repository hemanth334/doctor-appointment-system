import { Star } from 'lucide-react';
import { useEffect, useId, useRef } from 'react';
import { dayName, dayNumber, plural, relativeDay, STATUS, time } from './lib.js';

export function Field({ label, hint, children }) {
  return <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
}

export function Status({ value }) { return <span className={`status status-${value}`}>{STATUS[value]}</span>; }

export function Load({ state, children }) {
  if (state.data) return children(state.data);
  if (state.error) return <div className="empty"><p>{state.error}</p><button className="btn" onClick={state.reload}>Try again</button></div>;
  return <div className="loading" role="status">Loading</div>;
}

export function Rating({ value, count }) {
  if (!count) return <span className="muted">No reviews yet</span>;
  return <span className="rating"><Star size={15} fill="currentColor" aria-hidden /> {value.toFixed(1)} <span className="muted">({plural(count, 'review')})</span></span>;
}

export const Avatar = ({ name }) => (
  <span className="avatar" aria-hidden>{name.replace(/^Dr\.?\s+/, '').split(' ').map((w) => w[0]).slice(0, 2).join('')}</span>
);

export function Modal({ title, onClose, children }) {
  const ref = useRef(null);
  const id = useId();
  useEffect(() => { ref.current.showModal(); }, []);
  return (
    <dialog ref={ref} aria-labelledby={id} onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      <div className="modal"><h2 id={id}>{title}</h2>{children}</div>
    </dialog>
  );
}

/** Day strip plus free times (or a token, for walk-in doctors). value = { date, start } */
export function PlacePicker({ days, today, value, onChange }) {
  const day = days.find((d) => d.date === value.date) || days[0];
  const parts = [['Morning', 0, 720], ['Afternoon', 720, 1020], ['Evening', 1020, 1440]];
  return (
    <div className="picker">
      <div className="days" role="group" aria-label="Day">
        {days.map((d) => (
          <button type="button" key={d.date} className="day" aria-pressed={d.date === day.date} disabled={!d.open}
            aria-label={`${relativeDay(d.date, today)}${d.open ? '' : ', nothing free'}`}
            onClick={() => onChange({ date: d.date, start: null })}>
            <span>{d.date === today ? 'Today' : dayName(d.date)}</span><strong>{dayNumber(d.date)}</strong>
          </button>
        ))}
      </div>
      {!day.open && <p className="muted">Nothing is free on this day. Pick another one.</p>}
      {day.open && day.mode === 'walkin' && (
        <p className="walkin-note">Come any time from {time(day.opens)} to {time(day.closes)}. {plural(day.left, 'token')} left. You'll get your number when you book, and can follow the queue live.</p>
      )}
      {day.open && day.slots && parts.map(([name, from, to]) => {
        const slots = day.slots.filter((s) => s.start >= from && s.start < to);
        return slots.length > 0 && (
          <fieldset key={name} className="slots"><legend>{name}</legend>
            {slots.map((s) => (
              <button type="button" key={s.start} className="slot" disabled={!s.free} aria-pressed={value.start === s.start}
                onClick={() => onChange({ date: day.date, start: s.start })}>{time(s.start)}</button>
            ))}
          </fieldset>
        );
      })}
    </div>
  );
}
