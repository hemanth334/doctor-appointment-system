import { useState } from 'react';
import { Link } from 'react-router-dom';
import { dayName, dayNumber, plural, relativeDay, rupees, time, useData } from '../lib.js';
import { Load } from '../ui.jsx';

const SHOWN = 6;

/** Why a doctor has nothing to offer on a day. */
function closedReason(day, isToday) {
  if (day.slots?.length || (day.mode === 'walkin' && day.left === 0)) return 'Fully booked';
  if (isToday && (day.slots || day.closes)) return 'Finished for today';
  return 'Not in';
}

function Row({ doctor, day, isToday }) {
  const to = `/doctors/${doctor.id}?date=${day.date}`;
  const free = day.slots?.filter((s) => s.free) || [];
  return (
    <li className="board-row">
      <Link to={`/doctors/${doctor.id}`} className="board-doctor">
        <strong>{doctor.name}</strong><span>{doctor.specialization}, {rupees(doctor.fee)}</span>
      </Link>
      <div className="board-times">
        {!day.open && <span className="muted">{closedReason(day, isToday)}</span>}
        {day.open && day.mode === 'walkin' && (
          <Link className="slot token-slot" to={to}>Take a token <span>{plural(day.left, 'left', 'left')}, until {time(day.closes)}</span></Link>
        )}
        {free.slice(0, SHOWN).map((s) => (
          <Link key={s.start} className={doctor.booking_mode === 'approval' ? 'slot ask' : 'slot'} to={`${to}&start=${s.start}`}>{time(s.start)}</Link>
        ))}
        {free.length > SHOWN && <Link className="more" to={to}>{free.length - SHOWN} more</Link>}
      </div>
    </li>
  );
}

export default function Home() {
  const state = useData('/doctors');
  const [picked, setPicked] = useState(null);
  return (
    <>
      <section className="hero">
        <h1>Book the doctor, not the whole morning.</h1>
        <p>Every free time at the clinic is on this board. Tap one to book it, or take a token and follow the queue from home.</p>
      </section>
      <Load state={state}>{({ doctors, today }) => {
        if (!doctors.length) return <div className="empty"><p>No doctors are listed yet.</p></div>;
        const dates = doctors[0].board.map((d) => d.date);
        // In the evening most doctors are done, so open on the first day with a real choice.
        const openOn = (i) => doctors.filter((d) => d.board[i].open).length;
        const goodDay = dates.findIndex((_, i) => openOn(i) >= doctors.length / 2);
        const firstOpen = goodDay >= 0 ? goodDay : dates.findIndex((_, i) => openOn(i) > 0);
        const index = Math.max(0, dates.includes(picked) ? dates.indexOf(picked) : firstOpen);
        return (
          <section className="board" aria-label="Free appointments">
            <div className="board-days" role="group" aria-label="Day">
              {dates.map((date, i) => (
                <button key={date} className="day" aria-pressed={i === index} aria-label={relativeDay(date, today)} onClick={() => setPicked(date)}>
                  <span>{date === today ? 'Today' : dayName(date)}</span><strong>{dayNumber(date)}</strong>
                </button>
              ))}
            </div>
            <ul>{[...doctors].sort((a, b) => b.board[index].open - a.board[index].open).map((d) => <Row key={d.id} doctor={d} day={d.board[index]} isToday={dates[index] === today} />)}</ul>
            <p className="legend"><span className="slot">9:00 am</span> confirmed at once <span className="slot ask">9:00 am</span> doctor confirms first</p>
          </section>
        );
      }}</Load>
    </>
  );
}
