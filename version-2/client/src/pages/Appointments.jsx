import { CalendarPlus, Star, Video } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, dayName, dayNumber, longDate, plural, rupees, time, useAction, useApp, useData } from '../lib.js';
import { Field, Load, Modal, PlacePicker, Status } from '../ui.jsx';

/** The clinic slip: a stub with the number that matters, and the details beside it. */
function Slip({ a, today, fresh, onOpen }) {
  const { config } = useApp();
  const [run, busy] = useAction();
  const open = ['pending', 'confirmed'].includes(a.status);
  const token = a.queue_no !== null;
  const live = token && a.date === today && a.status === 'confirmed';
  return (
    <li className={`slip ${['cancelled', 'rejected', 'no_show'].includes(a.status) ? 'void' : ''} ${fresh ? 'fresh' : ''}`}>
      <div className="stub"><span>{token ? 'Token' : dayName(a.date)}</span><strong>{token ? a.queue_no : dayNumber(a.date)}</strong><span>{token ? longDate(a.date).split(', ')[1] || longDate(a.date) : time(a.start_min)}</span></div>
      <div className="slip-body">
        <div className="slip-head"><h3><Link to={`/doctors/${a.doctor_id}`}>{a.doctor_name}</Link></h3><Status value={a.status} /></div>
        <p>{a.specialization}, {longDate(a.date)}{a.visit_type === 'video' && ', by video'}</p>
        {live && <p className="queue-now" role="status">{a.ahead === 0 ? <strong>You're next. Please be at the clinic.</strong> : <><strong>{plural(a.ahead, 'person', 'people')} ahead of you</strong>{a.now_serving ? `. Token ${a.now_serving} is with the doctor now.` : '. The doctor will start soon.'}</>}</p>}
        {a.status_note && <p className="muted">{a.status_note}</p>}
        {a.notes && <details><summary>Doctor's notes</summary><p className="notes">{a.notes}</p></details>}
        <p className="pay-line">{rupees(a.fee)} {{ paid: 'paid', refunded: 'refunded', unpaid: open || a.status === 'in_progress' ? 'to pay' : '' }[a.payment_status]}</p>
        <div className="actions">
          {a.video_url && <a className="btn primary" href={a.video_url} target="_blank" rel="noreferrer"><Video size={18} aria-hidden /> Join video</a>}
          {config.testPayments && a.payment_status === 'unpaid' && ['confirmed', 'in_progress', 'completed'].includes(a.status) && <button className="btn primary" onClick={() => onOpen('pay', a)}>Pay {rupees(a.fee)}</button>}
          {a.status === 'confirmed' && <a className="btn" href={`/api/appointments/${a.id}/calendar.ics`} download><CalendarPlus size={18} aria-hidden /> Add to calendar</a>}
          {open && <button className="btn" onClick={() => onOpen('move', a)}>Reschedule</button>}
          {open && <button className="btn quiet" disabled={busy} onClick={() => onOpen('cancel', a)}>Cancel</button>}
          {a.status === 'completed' && !a.rating && <button className="btn" onClick={() => onOpen('review', a)}>Leave a review</button>}
          {a.rating && <span className="rating"><Star size={15} fill="currentColor" aria-hidden /> You gave {a.rating}</span>}
        </div>
      </div>
    </li>
  );
}

function Move({ a, onClose }) {
  const state = useData(`/doctors/${a.doctor_id}`);
  const [place, setPlace] = useState(null);
  const [run, busy] = useAction();
  return (
    <Modal title={`Move your visit to ${a.doctor_name}`} onClose={onClose}>
      <Load state={state}>{({ doctor, days }) => {
        const firstOpen = days.find((d) => d.open && !(d.mode === 'walkin' && d.date === a.date)) || days[0];
        const value = place || { date: firstOpen.date, start: null };
        const ready = days.some((d) => d.date === value.date && d.open) && (doctor.booking_mode === 'walkin' || value.start !== null);
        return (
          <>
            <PlacePicker days={days} today={days[0].date} value={value} onChange={setPlace} />
            {doctor.booking_mode === 'approval' && <p className="muted">The doctor will need to confirm the new time.</p>}
            <div className="actions"><button className="btn primary" disabled={!ready || busy} onClick={async () => { if (await run(() => api('POST', `/appointments/${a.id}/reschedule`, value), 'Appointment moved')) onClose(); }}>Move appointment</button>
              <button className="btn quiet" onClick={onClose}>Keep it as it is</button></div>
          </>);
      }}</Load>
    </Modal>
  );
}

function Review({ a, onClose }) {
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [run, busy] = useAction();
  return (
    <Modal title={`How was your visit to ${a.doctor_name}?`} onClose={onClose}>
      <form onSubmit={async (e) => { e.preventDefault(); if (await run(() => api('POST', `/appointments/${a.id}/review`, { rating, comment }), 'Review posted')) onClose(); }}>
        <fieldset className="stars"><legend>Your rating</legend>{[1, 2, 3, 4, 5].map((n) => (
          <label key={n}><input type="radio" name="rating" required checked={rating === n} onChange={() => setRating(n)} /><Star size={32} fill={n <= rating ? 'currentColor' : 'none'} aria-hidden /><span className="sr">{plural(n, 'star')}</span></label>))}</fieldset>
        <Field label="Anything to add? (optional)" hint="Shown publicly with your first name. Leave out private health details."><textarea rows={3} maxLength={600} value={comment} onChange={(e) => setComment(e.target.value)} /></Field>
        <div className="actions"><button className="btn primary" disabled={busy || !rating}>Post review</button><button type="button" className="btn quiet" onClick={onClose}>Not now</button></div>
      </form>
    </Modal>
  );
}

export default function Appointments() {
  const state = useData('/appointments');
  const doctors = useData('/doctors');
  const [params] = useSearchParams();
  const [modal, setModal] = useState(null);
  const [run, busy] = useAction();
  const close = () => setModal(null);
  const a = modal?.a;
  const act = async (path, message) => { if (await run(() => api('POST', `/appointments/${a.id}/${path}`), message)) close(); };
  return (
    <>
      <h1>My appointments</h1>
      <Load state={state}>{({ appointments }) => {
        const today = doctors.data?.today || new Date().toLocaleDateString('en-CA');
        const coming = appointments.filter((x) => ['pending', 'confirmed', 'in_progress'].includes(x.status) && x.date >= today);
        const past = appointments.filter((x) => !coming.includes(x)).reverse();
        const list = (items) => <ul className="slips">{items.map((x) => <Slip key={x.id} a={x} today={today} fresh={String(x.id) === params.get('new')} onOpen={(type, appt) => setModal({ type, a: appt })} />)}</ul>;
        return (
          <>
            {coming.length ? list(coming) : <div className="empty"><p>You have nothing booked.</p><Link className="btn primary" to="/">See who's free</Link></div>}
            {past.length > 0 && <><h2>Earlier</h2>{list(past)}</>}
          </>);
      }}</Load>
      {modal?.type === 'move' && <Move a={a} onClose={close} />}
      {modal?.type === 'review' && <Review a={a} onClose={close} />}
      {modal?.type === 'cancel' && <Modal title="Cancel this appointment?" onClose={close}><p>{a.doctor_name}, {longDate(a.date)}{a.start_min === null ? `, token ${a.queue_no}` : ` at ${time(a.start_min)}`}. Your place goes to someone else.{a.payment_status === 'paid' && ` Your ${rupees(a.fee)} will be marked as refunded.`}</p>
        <div className="actions"><button className="btn danger" disabled={busy} onClick={() => act('cancel', 'Appointment cancelled')}>Cancel appointment</button><button className="btn quiet" onClick={close}>Keep it</button></div></Modal>}
      {modal?.type === 'pay' && <Modal title={`Pay ${rupees(a.fee)}`} onClose={close}><p>For your visit to {a.doctor_name} on {longDate(a.date)}.</p><p className="test-note">Test payment. No card is needed and no money moves.</p>
        <div className="actions"><button className="btn primary" disabled={busy} onClick={() => act('pay', 'Payment recorded')}>Pay {rupees(a.fee)}</button><button className="btn quiet" onClick={close}>Pay later</button></div></Modal>}
    </>
  );
}
