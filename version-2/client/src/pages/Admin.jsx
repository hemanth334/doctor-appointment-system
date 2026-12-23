import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, dayMonth, longDate, MODES, plural, rupees, shortDate, STATUS, time, useAction, useData } from '../lib.js';
import { Field, Load, Modal, Status } from '../ui.jsx';
import { Tabs } from './Desk.jsx';

function Daily({ rows }) {
  const [on, setOn] = useState(null);
  const top = Math.max(4, Math.ceil(Math.max(...rows.map((r) => r.visits)) / 4) * 4);
  const shown = on ?? rows.length - 1;
  return (
    <figure className="chart"><figcaption><h2>Visits per day</h2><p role="status">{longDate(rows[shown].date)}: <strong>{plural(rows[shown].visits, 'visit')}</strong></p></figcaption>
      <div className="columns" onMouseLeave={() => setOn(null)}>
        {[top, top / 2, 0].map((n) => <span key={n} className="grid" style={{ bottom: `${(n / top) * 100}%` }}><em>{n}</em></span>)}
        {rows.map((r, i) => <button key={r.date} className="column" aria-label={`${longDate(r.date)}: ${plural(r.visits, 'visit')}`} onMouseEnter={() => setOn(i)} onFocus={() => setOn(i)} onBlur={() => setOn(null)} onClick={() => setOn(i)}><i style={{ height: `${(r.visits / top) * 100}%` }} /></button>)}
      </div>
      <div className="axis"><span>{dayMonth(rows[0].date)}</span><span>{dayMonth(rows[7].date)}</span><span>Today</span></div>
      <details><summary>Show as a table</summary><table><thead><tr><th>Day</th><th>Visits</th></tr></thead><tbody>{rows.map((r) => <tr key={r.date}><td>{shortDate(r.date)}</td><td>{r.visits}</td></tr>)}</tbody></table></details>
    </figure>
  );
}

function Overview() {
  const state = useData('/admin/overview');
  return <Load state={state}>{(d) => {
    const top = Math.max(1, ...d.perDoctor.map((x) => x.visits));
    const seen = d.completed + d.no_shows;
    return (
      <>
        <dl className="totals">
          <div><dt>Visits today</dt><dd>{d.today}</dd></div><div><dt>Requests waiting</dt><dd>{d.waiting}</dd></div>
          <div><dt>Paid online, last 30 days</dt><dd>{rupees(d.revenue)}</dd></div><div><dt>Missed, last 30 days</dt><dd>{seen ? Math.round((d.no_shows / seen) * 100) : 0}%</dd></div>
        </dl>
        <div className="charts"><Daily rows={d.daily} />
          <figure className="chart"><figcaption><h2>Visits per doctor</h2><p>Last 30 days</p></figcaption>
            <ul className="bars">{d.perDoctor.map((x) => <li key={x.name}><span>{x.name}</span><span className="track"><i style={{ width: `${(x.visits / top) * 100}%` }} /></span><strong>{x.visits}</strong></li>)}</ul></figure></div>
      </>);
  }}</Load>;
}

const BLANK = { name: 'Dr. ', email: '', password: '', specialization: '', experience: 5, fee: 500, booking_mode: 'instant', offers_video: false, active: true };
function DoctorForm({ doctor, onClose }) {
  const [form, setForm] = useState(doctor || BLANK);
  const [run, busy] = useAction();
  const text = (name, props) => <input value={form[name]} onChange={(e) => setForm({ ...form, [name]: e.target.value })} required {...props} />;
  const save = async (e) => {
    e.preventDefault();
    const body = { ...form, experience: Number(form.experience), fee: Number(form.fee) };
    if (await run(() => (doctor ? api('PATCH', `/admin/doctors/${doctor.id}`, body) : api('POST', '/admin/doctors', body)), doctor ? 'Doctor saved' : 'Doctor added')) onClose();
  };
  return (
    <Modal title={doctor ? `Edit ${doctor.name}` : 'Add a doctor'} onClose={onClose}><form onSubmit={save} className="grid-form">
      <Field label="Name">{text('name', { minLength: 2, maxLength: 80 })}</Field><Field label="Specialization">{text('specialization', { maxLength: 60 })}</Field>
      {!doctor && <><Field label="Email">{text('email', { type: 'email', autoComplete: 'off' })}</Field><Field label="First password" hint="They can change it after logging in.">{text('password', { type: 'password', minLength: 8, autoComplete: 'new-password' })}</Field></>}
      <Field label="Years of experience">{text('experience', { type: 'number', min: 0, max: 70 })}</Field><Field label="Fee in rupees">{text('fee', { type: 'number', min: 0, max: 100000 })}</Field>
      <Field label="Booking"><select value={form.booking_mode} onChange={(e) => setForm({ ...form, booking_mode: e.target.value })}>{Object.entries(MODES).map(([k, m]) => <option key={k} value={k}>{m.label}</option>)}</select></Field>
      <div className="checks"><label className="check"><input type="checkbox" checked={form.offers_video} onChange={(e) => setForm({ ...form, offers_video: e.target.checked })} /> Offers video visits</label>
        {doctor && <label className="check"><input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} /> Taking bookings</label>}</div>
      <div className="actions"><button className="btn primary" disabled={busy}>{doctor ? 'Save doctor' : 'Add doctor'}</button><button type="button" className="btn quiet" onClick={onClose}>Go back</button></div>
    </form></Modal>
  );
}

function DoctorTable() {
  const state = useData('/admin/doctors');
  const [editing, setEditing] = useState(null);
  return (
    <><button className="btn primary" onClick={() => setEditing('new')}>Add a doctor</button>
      <Load state={state}>{({ doctors }) => <ul className="entries">{doctors.map((d) => (
        <li key={d.id} className="entry plain"><div className="entry-main"><h3>{d.name}</h3><p>{d.specialization}, {plural(d.experience, 'year')}, {rupees(d.fee)}</p><p className="muted">{d.email}</p></div>
          <span className={`status ${d.active ? 'status-confirmed' : 'status-cancelled'}`}>{d.active ? MODES[d.booking_mode].label : 'Not taking bookings'}</span>
          <div className="actions"><button className="btn" onClick={() => setEditing(d)}>Edit</button></div></li>))}</ul>}</Load>
      {editing && <DoctorForm doctor={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}</>
  );
}

function Bookings() {
  const state = useData('/admin/appointments');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [cancelling, setCancelling] = useState(null);
  const [run, busy] = useAction();
  return (
    <><div className="filters two"><Field label="Search"><input type="search" placeholder="Patient or doctor" value={q} onChange={(e) => setQ(e.target.value)} /></Field>
      <Field label="Status"><select value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All</option>{Object.entries(STATUS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field></div>
      <Load state={state}>{({ appointments }) => {
        const found = appointments.filter((a) => (!status || a.status === status) && `${a.patient_name} ${a.doctor_name}`.toLowerCase().includes(q.trim().toLowerCase()));
        return <><p className="muted" role="status">{plural(found.length, 'booking')}{appointments.length === 500 && ', from the latest 500'}</p><ul className="entries">{found.slice(0, 100).map((a) => (
          <li key={a.id} className="entry"><strong className="entry-when">{a.queue_no === null ? time(a.start_min) : `No. ${a.queue_no}`}<small>{shortDate(a.date)}</small></strong>
            <div className="entry-main"><h3>{a.patient_name}</h3><p>{a.doctor_name}</p><p className="muted">{rupees(a.fee)} {a.payment_status}</p></div><Status value={a.status} />
            <div className="actions">{['pending', 'confirmed'].includes(a.status) && <button className="btn quiet" onClick={() => setCancelling(a)}>Cancel</button>}</div></li>))}</ul>
          {found.length > 100 && <p className="muted">Showing the first 100. Search to narrow it down.</p>}</>;
      }}</Load>
      {cancelling && <Modal title="Cancel this booking?" onClose={() => setCancelling(null)}><p>{cancelling.patient_name} with {cancelling.doctor_name}, {longDate(cancelling.date)}. The patient will be emailed, and refunded if they paid.</p>
        <div className="actions"><button className="btn danger" disabled={busy} onClick={async () => { if (await run(() => api('POST', `/appointments/${cancelling.id}/cancel`), 'Booking cancelled')) setCancelling(null); }}>Cancel booking</button><button className="btn quiet" onClick={() => setCancelling(null)}>Keep it</button></div></Modal>}</>
  );
}

const MAIL = { queued: ['Waiting to send', 'pending'], sent: ['Sent', 'confirmed'], failed: ['Failed', 'cancelled'], not_sent: ['Saved only', 'completed'] };
function Emails() {
  const state = useData('/admin/emails');
  return <Load state={state}>{({ emails }) => (emails.length ? <><p className="muted">"Saved only" means no email service is connected yet, so the message was written but not sent.</p><ul className="entries">{emails.map((m) => (
    <li key={m.id} className="entry plain"><div className="entry-main"><h3>{m.subject}</h3><p className="muted">To {m.recipient}</p><details><summary>Read</summary><p className="notes">{m.body}</p></details></div><span className={`status status-${MAIL[m.status][1]}`}>{MAIL[m.status][0]}</span></li>))}</ul></> : <div className="empty"><p>No emails yet. They appear here when someone books, moves or cancels.</p></div>)}</Load>;
}

export default function Admin() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'overview';
  return (
    <><h1>Clinic</h1><Tabs current={tab} onPick={(t) => setParams({ tab: t }, { replace: true })} tabs={[['overview', 'Overview'], ['doctors', 'Doctors'], ['bookings', 'Bookings'], ['emails', 'Emails']]} />
      {{ overview: <Overview />, doctors: <DoctorTable />, bookings: <Bookings />, emails: <Emails /> }[tab]}</>
  );
}
