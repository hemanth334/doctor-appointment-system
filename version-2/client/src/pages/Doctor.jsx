import { Star, Video } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, longDate, MODES, plural, rupees, time, useAction, useApp, useData } from '../lib.js';
import { Avatar, Field, Load, PlacePicker, Rating } from '../ui.jsx';

function BookingForm({ doctor, days }) {
  const { user } = useApp();
  const [params, setParams] = useSearchParams();
  const [visitType, setVisitType] = useState('clinic');
  const [reason, setReason] = useState('');
  const [run, busy] = useAction();
  const navigate = useNavigate();
  const walkin = doctor.booking_mode === 'walkin';
  const today = days[0].date;
  const day = days.find((d) => d.date === params.get('date')) || days.find((d) => d.open) || days[0];
  const wanted = params.has('start') ? Number(params.get('start')) : null;
  const start = day.slots?.some((s) => s.start === wanted && s.free) ? wanted : null;
  const taken = wanted !== null && start === null && !walkin;
  const ready = day.open && (walkin || start !== null);
  const pick = (v) => setParams({ date: v.date, ...(v.start !== null && { start: v.start }) }, { replace: true });
  const when = `${longDate(day.date)}${start === null ? '' : ` at ${time(start)}`}`;

  const submit = async (e) => {
    e.preventDefault();
    const done = await run(() => api('POST', '/appointments', { doctorId: doctor.id, date: day.date, start, visitType, reason }),
      doctor.booking_mode === 'approval' ? 'Request sent' : 'Appointment booked');
    if (done) navigate(`/appointments?new=${done.appointment.id}`);
  };
  if (!days.some((d) => d.open)) return <div className="booking"><h2>Book a visit</h2><p>Nothing is free in the next two weeks. Check again soon, or <Link to="/doctors">see other doctors</Link>.</p></div>;
  return (
    <form className="booking" onSubmit={submit}>
      <h2>{walkin ? 'Take a token' : 'Pick a time'}</h2>
      <PlacePicker days={days} today={today} value={{ date: day.date, start }} onChange={pick} />
      {taken && <p className="warn">That time was just taken. Pick another one.</p>}
      {doctor.offers_video && (
        <fieldset className="choice"><legend>How will you see the doctor?</legend>
          {[['clinic', 'At the clinic'], ['video', 'By video']].map(([v, label]) => (
            <label key={v} className="check"><input type="radio" name="type" checked={visitType === v} onChange={() => setVisitType(v)} /> {label}</label>))}
        </fieldset>)}
      <Field label="Reason for visit (optional)" hint="Only the doctor sees this."><textarea rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      {user.role !== 'patient' ? <p className="muted">Log in with a patient account to book.</p> : (
        <div className="book-bar">
          <p>{ready ? <><strong>{when}</strong><br />{rupees(doctor.fee)}</> : 'Pick a time to continue'}</p>
          <button className="btn primary" disabled={!ready || busy}>{walkin ? 'Get my token' : doctor.booking_mode === 'approval' ? 'Send request' : 'Book appointment'}</button>
        </div>)}
    </form>
  );
}

export default function Doctor() {
  const { id } = useParams();
  const state = useData(`/doctors/${encodeURIComponent(id)}`);
  return (
    <Load state={state}>{({ doctor, days, reviews }) => (
      <div className="doctor-page">
        <section className="about">
          <div className="doctor-head"><Avatar name={doctor.name} /><div><h1>{doctor.name}</h1><p>{doctor.specialization}</p><Rating value={doctor.rating} count={doctor.review_count} /></div></div>
          {doctor.bio && <p className="bio">{doctor.bio}</p>}
          <dl className="facts">
            <div><dt>Fee</dt><dd>{rupees(doctor.fee)}</dd></div>
            <div><dt>Experience</dt><dd>{plural(doctor.experience, 'year')}</dd></div>
            {doctor.languages && <div><dt>Speaks</dt><dd>{doctor.languages}</dd></div>}
            <div><dt>Booking</dt><dd>{MODES[doctor.booking_mode].label}</dd></div>
            {doctor.offers_video && <div><dt>Video</dt><dd><Video size={18} aria-hidden /> Available</dd></div>}
          </dl>
        </section>
        <BookingForm doctor={doctor} days={days} />
        <section className="reviews"><h2>What patients say</h2>
          {!reviews.length && <p className="muted">No reviews yet. Patients can leave one after a visit.</p>}
          <ul>{reviews.map((r) => <li key={r.id}><span className="rating" aria-label={`${r.rating} out of 5`}>{Array.from({ length: 5 }, (_, i) => <Star key={i} size={15} fill={i < r.rating ? 'currentColor' : 'none'} aria-hidden />)}</span>
            {r.comment && <p>{r.comment}</p>}<small>{r.first_name}</small></li>)}</ul>
        </section>
      </div>
    )}</Load>
  );
}
