import { addDays, clinicNow, SLOT_MINUTES, weekday } from './time.js';

/** Works out one doctor's day. Pure, so it can be tested without a database. */
export function buildDay({ date, now, mode, hours, dayOff, booked, capacity }) {
  const today = hours.filter((h) => h.weekday === weekday(date)).sort((a, b) => a.start_min - b.start_min);
  const base = { date, mode: mode === 'walkin' ? 'walkin' : 'slots', open: false };
  if (!today.length || dayOff || date < now.date) return base;

  if (mode === 'walkin') {
    const closes = Math.max(...today.map((h) => h.end_min));
    const taken = booked.filter((b) => b.queue_no !== null).length;
    const left = Math.max(0, capacity - taken);
    return { ...base, opens: today[0].start_min, closes, taken, left,
      open: left > 0 && (date > now.date || now.minutes < closes) };
  }

  const takenStarts = new Set(booked.map((b) => b.start_min));
  const slots = [];
  for (const h of today) {
    for (let t = h.start_min; t + SLOT_MINUTES <= h.end_min; t += SLOT_MINUTES) {
      if (date === now.date && t <= now.minutes) continue;
      slots.push({ start: t, free: !takenStarts.has(t) });
    }
  }
  return { ...base, slots, open: slots.some((s) => s.free) };
}

/** Availability for some doctors over a run of days: Map(doctorId -> day[]). */
export async function getAvailability(q, doctors, from, days) {
  const ids = doctors.map((d) => d.id);
  const to = addDays(from, days - 1);
  const now = clinicNow();
  const hours = await q.query('SELECT doctor_id, weekday, start_min, end_min FROM working_hours WHERE doctor_id = ANY($1::int[])', [ids]);
  const off = await q.query(
    `SELECT doctor_id, to_char(date, 'YYYY-MM-DD') AS date FROM days_off
     WHERE doctor_id = ANY($1::int[]) AND date BETWEEN $2::date AND $3::date`, [ids, from, to]);
  const booked = await q.query(
    `SELECT doctor_id, to_char(date, 'YYYY-MM-DD') AS date, start_min, queue_no FROM appointments
     WHERE doctor_id = ANY($1::int[]) AND date BETWEEN $2::date AND $3::date
       AND status NOT IN ('cancelled', 'rejected')`, [ids, from, to]);

  return new Map(doctors.map((d) => [d.id, Array.from({ length: days }, (_, i) => {
    const date = addDays(from, i);
    const here = (r) => r.doctor_id === d.id && r.date === date;
    return buildDay({
      date, now, mode: d.booking_mode, capacity: d.daily_capacity,
      hours: hours.filter((h) => h.doctor_id === d.id),
      dayOff: off.some(here), booked: booked.filter(here),
    });
  })]));
}
