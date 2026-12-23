import { Search, Video } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { MODES, plural, relativeDay, rupees, time, useData } from '../lib.js';
import { Avatar, Field, Load, Rating } from '../ui.jsx';

const SORTS = {
  soonest: ['Soonest free', (a, b) => (a.next ? a.next.date + String(a.next.start ?? 0).padStart(4, '0') : 'z').localeCompare(b.next ? b.next.date + String(b.next.start ?? 0).padStart(4, '0') : 'z')],
  fee: ['Lowest fee', (a, b) => a.fee - b.fee],
  experience: ['Most experience', (a, b) => b.experience - a.experience],
  rating: ['Best rated', (a, b) => (b.rating || 0) - (a.rating || 0)],
};

export default function Doctors() {
  const state = useData('/doctors');
  const [params, setParams] = useSearchParams();
  const get = (k) => params.get(k) || '';
  const set = (k, v) => setParams((p) => { if (v) p.set(k, v); else p.delete(k); return p; }, { replace: true });
  return (
    <>
      <h1>Find a doctor</h1>
      <Load state={state}>{({ doctors, today }) => {
        const words = get('q').toLowerCase().split(/\s+/).filter(Boolean);
        const sort = SORTS[get('sort')] || SORTS.soonest;
        const found = doctors.filter((d) => {
          const text = `${d.name} ${d.specialization} ${d.languages} ${d.bio}`.toLowerCase();
          return words.every((w) => text.includes(w)) && (!get('spec') || d.specialization === get('spec'))
            && (!get('fee') || d.fee <= Number(get('fee'))) && (!get('video') || d.offers_video)
            && (!get('today') || d.next?.date === today);
        }).sort(sort[1]);
        return (
          <>
            <div className="filters">
              <Field label="Search"><span className="with-icon"><Search size={18} aria-hidden />
                <input type="search" value={get('q')} placeholder="Name, problem or language" onChange={(e) => set('q', e.target.value)} /></span></Field>
              <Field label="Specialization"><select value={get('spec')} onChange={(e) => set('spec', e.target.value)}>
                <option value="">All</option>{[...new Set(doctors.map((d) => d.specialization))].sort().map((s) => <option key={s}>{s}</option>)}</select></Field>
              <Field label="Fee"><select value={get('fee')} onChange={(e) => set('fee', e.target.value)}>
                <option value="">Any</option>{[500, 700, 900].map((f) => <option key={f} value={f}>Up to {rupees(f)}</option>)}</select></Field>
              <Field label="Sort by"><select value={get('sort') || 'soonest'} onChange={(e) => set('sort', e.target.value)}>
                {Object.entries(SORTS).map(([k, [label]]) => <option key={k} value={k}>{label}</option>)}</select></Field>
              <div className="checks">
                <label className="check"><input type="checkbox" checked={!!get('today')} onChange={(e) => set('today', e.target.checked ? '1' : '')} /> Free today</label>
                <label className="check"><input type="checkbox" checked={!!get('video')} onChange={(e) => set('video', e.target.checked ? '1' : '')} /> Video visits</label>
              </div>
            </div>
            <p className="muted" role="status">{plural(found.length, 'doctor')}</p>
            {!found.length && <div className="empty"><p>No doctor matches all of these filters.</p><button className="btn" onClick={() => setParams({})}>Clear filters</button></div>}
            <ul className="doctor-list">{found.map((d) => (
              <li key={d.id}><Link to={`/doctors/${d.id}`}>
                <Avatar name={d.name} />
                <div className="doctor-main"><h2>{d.name}</h2><p>{d.specialization}, {plural(d.experience, 'year')}</p><Rating value={d.rating} count={d.review_count} /></div>
                <div className="doctor-side"><strong>{rupees(d.fee)}</strong>
                  <span>{d.next ? `${relativeDay(d.next.date, today)}${d.next.start === null ? ', by token' : `, ${time(d.next.start)}`}` : 'Nothing free soon'}</span>
                  <span className="muted">{MODES[d.booking_mode].label}{d.offers_video && <Video size={16} aria-label="Offers video visits" />}</span></div>
              </Link></li>))}</ul>
          </>
        );
      }}</Load>
    </>
  );
}
