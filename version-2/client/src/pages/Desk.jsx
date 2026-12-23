import { Video } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, longDate, MODES, plural, relativeDay, shortDate, time, useAction, useData } from '../lib.js';
import { Field, Load, Modal, Status } from '../ui.jsx';

export function Tabs({ tabs, current, onPick }) {
  return <div className="tabs" role="group" aria-label="Sections">{tabs.map(([key, label, count]) => <button key={key} aria-pressed={key === current} onClick={() => onPick(key)}>{label}{count > 0 && <span className="count">{count}</span>}</button>)}</div>;
}

function Entry({ a, today, act, busy, ask, showDate, roomBusy }) {
  const due = a.date <= today;
  return (
    <li className="entry">
      <strong className="entry-when">{a.queue_no ?? time(a.start_min)}{showDate && <small>{relativeDay(a.date, today)}</small>}</strong>
      <div className="entry-main"><h3>{a.patient_name}</h3><p>{a.reason || <span className="muted">No reason given</span>}</p>
        <p className="muted">{[a.patient_phone, a.payment_status === 'paid' && 'Paid', a.visit_type === 'video' && 'Video visit'].filter(Boolean).join(', ')}</p>
        {a.notes && <details><summary>Your notes</summary><p className="notes">{a.notes}</p></details>}</div>
      <Status value={a.status} />
      <div className="actions">
        {a.video_url && <a className="btn" href={a.video_url} target="_blank" rel="noreferrer"><Video size={18} aria-hidden /> Join video</a>}
        {a.status === 'pending' && <><button className="btn primary" disabled={busy} onClick={() => act(a, 'accept', 'Request accepted')}>Accept</button><button className="btn" onClick={() => ask('reject', a)}>Decline</button></>}
        {a.status === 'confirmed' && a.date === today && <button className="btn" disabled={busy || roomBusy} title={roomBusy ? 'Finish the current visit first' : undefined} onClick={() => act(a, 'start')}>Start visit</button>}
        {(a.status === 'in_progress' || (a.status === 'confirmed' && a.date < today)) && <button className="btn primary" onClick={() => ask('complete', a)}>Finish visit</button>}
        {a.status === 'confirmed' && due && <button className="btn quiet" disabled={busy} onClick={() => act(a, 'no_show', 'Marked as missed')}>Didn't come</button>}
        {a.status === 'confirmed' && !due && <button className="btn quiet" onClick={() => ask('cancel', a)}>Cancel</button>}
      </div>
    </li>
  );
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const TIMES = Array.from({ length: 49 }, (_, i) => i * 30);

function Schedule() {
  const state = useData('/doctor/schedule');
  const [form, setForm] = useState(null);
  const [off, setOff] = useState('');
  const [run, busy] = useAction();
  useEffect(() => { if (state.data && !form) setForm(state.data); }, [state.data, form]);
  if (!form) return <Load state={state}>{() => null}</Load>;
  const set = (patch) => setForm({ ...form, ...patch });
  const setHour = (row, patch) => set({ hours: form.hours.map((h) => (h === row ? { ...h, ...patch } : h)) });
  const timeSelect = (row, key, label) => <select aria-label={label} value={row[key]} onChange={(e) => setHour(row, { [key]: Number(e.target.value) })}>{TIMES.map((t) => <option key={t} value={t}>{t === 1440 ? 'midnight' : time(t)}</option>)}</select>;
  const save = (e) => {
    e.preventDefault();
    const { daysOff, ...body } = form;
    run(() => api('PUT', '/doctor/schedule', { ...body, daily_capacity: Number(form.daily_capacity) }), 'Schedule saved');
  };
  return (
    <div className="schedule">
      <form onSubmit={save}>
        <fieldset className="modes"><legend>How patients book you</legend>{Object.entries(MODES).map(([key, m]) => (
          <label key={key} className="mode"><input type="radio" name="mode" checked={form.booking_mode === key} onChange={() => set({ booking_mode: key })} /><span><strong>{m.label}</strong>{m.help}</span></label>))}</fieldset>
        {form.booking_mode === 'walkin' && <Field label="Tokens per day"><input type="number" min="1" max="200" required value={form.daily_capacity} onChange={(e) => set({ daily_capacity: e.target.value })} /></Field>}
        <label className="check"><input type="checkbox" checked={form.offers_video} onChange={(e) => set({ offers_video: e.target.checked })} /> Offer video visits</label>
        <fieldset className="hours"><legend>Working hours</legend>{DAYS.map((name, weekday) => {
          const rows = form.hours.filter((h) => h.weekday === weekday);
          return (
            <div key={name} className="hours-day"><strong>{name}</strong><div>{!rows.length && <span className="muted">Closed</span>}
              {rows.map((row, i) => <div key={i} className="session">{timeSelect(row, 'start_min', `${name} from`)} to {timeSelect(row, 'end_min', `${name} until`)}<button type="button" className="btn quiet" onClick={() => set({ hours: form.hours.filter((h) => h !== row) })}>Remove</button></div>)}</div>
              {rows.length < 3 && <button type="button" className="btn quiet" onClick={() => { const from = Math.min(1380, rows.length ? Math.max(...rows.map((r) => r.end_min)) + 60 : 540); set({ hours: [...form.hours, { weekday, start_min: from, end_min: Math.min(1440, from + 180) }] }); }}>Add hours</button>}</div>);
        })}</fieldset>
        <Field label="About you" hint="Patients see this on your page."><textarea rows={3} maxLength={600} value={form.bio} onChange={(e) => set({ bio: e.target.value })} /></Field>
        <Field label="Languages"><input maxLength={120} value={form.languages} onChange={(e) => set({ languages: e.target.value })} /></Field>
        <p className="muted">Changes apply to new bookings. Existing ones stay as they are.</p>
        <button className="btn primary" disabled={busy}>Save schedule</button>
      </form>
      <section><h2>Days off</h2>
        <form className="inline" onSubmit={async (e) => { e.preventDefault(); if (await run(() => api('POST', '/doctor/days-off', { date: off }), 'Day off added')) setOff(''); }}>
          <Field label="Date"><input type="date" required value={off} onChange={(e) => setOff(e.target.value)} /></Field><button className="btn" disabled={busy}>Add day off</button></form>
        <ul className="off-list">{state.data?.daysOff.map((d) => <li key={d}>{longDate(d)}<button className="btn quiet" disabled={busy} onClick={() => run(() => api('DELETE', `/doctor/days-off/${d}`), 'Day off removed')}>Remove</button></li>)}</ul>
      </section>
    </div>
  );
}

export default function Desk() {
  const state = useData('/doctor/desk');
  const [params, setParams] = useSearchParams();
  const [modal, setModal] = useState(null);
  const [notes, setNotes] = useState('');
  const [run, busy] = useAction();
  const tab = params.get('tab') || 'today';
  const act = (a, action, message, body) => run(() => api('POST', `/doctor/appointments/${a.id}/${action}`, body), message);
  const ask = (type, a) => { setNotes(''); setModal({ type, a }); };
  const close = () => setModal(null);
  return (
    <Load state={state}>{({ today, appointments }) => {
      const todays = appointments.filter((a) => a.date === today && a.status !== 'pending');
      const lists = {
        today: todays.filter((a) => ['in_progress', 'confirmed'].includes(a.status)).concat(todays.filter((a) => !['in_progress', 'confirmed'].includes(a.status))),
        requests: appointments.filter((a) => a.status === 'pending'),
        upcoming: appointments.filter((a) => a.date > today && a.status === 'confirmed'),
        past: appointments.filter((a) => a.date < today && a.status !== 'pending').reverse(),
      };
      const inside = todays.find((a) => a.status === 'in_progress');
      const next = todays.find((a) => a.status === 'confirmed');
      const waiting = todays.filter((a) => a.status === 'confirmed').length;
      const name = (a) => (a.queue_no === null ? time(a.start_min) : `Token ${a.queue_no}`);
      const empty = { today: 'No visits today.', requests: 'No requests are waiting for you.', upcoming: 'Nothing booked after today.', past: 'No visits in the last 30 days.' };
      return (
        <>
          <h1>{longDate(today)}</h1>
          <Tabs current={tab} onPick={(t) => setParams({ tab: t }, { replace: true })} tabs={[['today', 'Today', waiting], ['requests', 'Requests', lists.requests.length], ['upcoming', 'Upcoming', lists.upcoming.length], ['past', 'Past'], ['schedule', 'Schedule']]} />
          {tab === 'today' && todays.length > 0 && (
            <section className="call-panel" aria-live="polite">
              <div><span>{inside ? 'With you now' : 'Room is free'}</span><strong>{inside ? name(inside) : waiting ? 'Ready' : 'All done'}</strong><span>{inside ? inside.patient_name : `${plural(waiting, 'patient')} waiting`}</span></div>
              {inside ? <button className="btn primary big" onClick={() => ask('complete', inside)}>Finish visit</button>
                : next && <button className="btn primary big" disabled={busy} onClick={() => act(next, 'start')}>Call {name(next).toLowerCase()}</button>}
            </section>)}
          {tab === 'schedule' ? <Schedule /> : lists[tab]?.length ? <ul className="entries">{lists[tab].map((a) => <Entry key={a.id} {...{ a, today, act, busy, ask }} showDate={tab !== 'today'} roomBusy={!!inside} />)}</ul> : <div className="empty"><p>{empty[tab]}</p></div>}
          {modal?.type === 'complete' && <Modal title={`Finish ${modal.a.patient_name}'s visit`} onClose={close}><form onSubmit={async (e) => { e.preventDefault(); if (await act(modal.a, 'complete', 'Visit finished', { notes })) close(); }}>
            <Field label="Notes for the patient (optional)" hint="The patient can read these. Add advice, medicines and follow-up."><textarea rows={5} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
            <div className="actions"><button className="btn primary" disabled={busy}>Finish visit</button><button type="button" className="btn quiet" onClick={close}>Go back</button></div></form></Modal>}
          {modal?.type === 'reject' && <Modal title={`Decline ${modal.a.patient_name}'s request?`} onClose={close}><form onSubmit={async (e) => { e.preventDefault(); if (await act(modal.a, 'reject', 'Request declined', { notes })) close(); }}>
            <Field label="Message to the patient (optional)" hint="Sent by email, so keep medical details out of it."><textarea rows={3} maxLength={300} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
            <div className="actions"><button className="btn danger" disabled={busy}>Decline request</button><button type="button" className="btn quiet" onClick={close}>Go back</button></div></form></Modal>}
          {modal?.type === 'cancel' && <Modal title={`Cancel ${modal.a.patient_name}'s visit?`} onClose={close}><p>{shortDate(modal.a.date)}, {name(modal.a)}. The patient will be emailed, and refunded if they paid.</p>
            <div className="actions"><button className="btn danger" disabled={busy} onClick={async () => { if (await run(() => api('POST', `/appointments/${modal.a.id}/cancel`), 'Visit cancelled')) close(); }}>Cancel visit</button><button className="btn quiet" onClick={close}>Keep it</button></div></Modal>}
        </>);
    }}</Load>
  );
}
