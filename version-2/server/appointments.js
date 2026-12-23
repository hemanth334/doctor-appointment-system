import { randomBytes } from 'node:crypto';
import { config } from './config.js';
import { getAvailability } from './availability.js';
import { fail } from './errors.js';
import { queueEmail } from './mail.js';
import { addDays, BOOKING_DAYS, clinicNow } from './time.js';

const SELECT = `
  SELECT a.id, a.patient_id, a.doctor_id, to_char(a.date, 'YYYY-MM-DD') AS date, a.start_min, a.queue_no,
    a.visit_type, a.video_room, a.status, a.status_note, a.reason, a.notes, a.fee, a.payment_status, a.created_at,
    p.name AS patient_name, p.email AS patient_email, p.phone AS patient_phone,
    u.name AS doctor_name, d.specialization, d.booking_mode, r.rating, r.comment,
    CASE WHEN a.queue_no IS NOT NULL THEN (SELECT s.queue_no FROM appointments s WHERE s.doctor_id = a.doctor_id
      AND s.date = a.date AND s.queue_no IS NOT NULL AND s.status = 'in_progress' LIMIT 1) END AS now_serving,
    CASE WHEN a.queue_no IS NOT NULL THEN (SELECT count(*)::int FROM appointments s WHERE s.doctor_id = a.doctor_id
      AND s.date = a.date AND s.queue_no < a.queue_no AND s.status IN ('confirmed', 'in_progress')) END AS ahead
  FROM appointments a
  JOIN users p ON p.id = a.patient_id
  JOIN doctors d ON d.id = a.doctor_id
  JOIN users u ON u.id = d.user_id
  LEFT JOIN reviews r ON r.appointment_id = a.id`;

/** `where` is always a fixed string from this codebase; values go in params. */
export const findAppointments = (q, where, params = []) => q.query(`${SELECT} ${where}`, params);

const getOne = async (q, id) => (await findAppointments(q, 'WHERE a.id = $1', [id]))[0];

/** What a patient or doctor may see: adds the video link while it's usable. */
export function present({ video_room, ...a }) {
  const usable = ['confirmed', 'in_progress'].includes(a.status);
  return { ...a, video_url: video_room && usable ? `https://meet.jit.si/${video_room}` : null };
}

async function lockDoctor(q, id) {
  const [doctor] = await q.query('SELECT * FROM doctors WHERE id = $1 FOR UPDATE', [id]);
  if (!doctor) fail(404, "That doctor doesn't exist.");
  return doctor;
}

/** Checks a place is really free and returns what to store. The doctor row must be locked. */
async function takePlace(q, doctor, date, start) {
  const today = clinicNow().date;
  if (!doctor.active) fail(409, "This doctor isn't taking bookings.");
  if (date < today || date >= addDays(today, BOOKING_DAYS)) fail(400, `Pick a date in the next ${BOOKING_DAYS} days.`);
  const day = (await getAvailability(q, [doctor], date, 1)).get(doctor.id)[0];
  if (doctor.booking_mode === 'walkin') {
    if (!day.open) fail(409, 'No tokens are left for that day. Pick another date.');
    // Numbers are never reused, even after a cancellation, so two people can't hold the same slip.
    const [{ next }] = await q.query(
      'SELECT COALESCE(max(queue_no), 0)::int + 1 AS next FROM appointments WHERE doctor_id = $1 AND date = $2::date', [doctor.id, date]);
    return { start: null, queueNo: next, status: 'confirmed' };
  }
  if (!day.slots?.some((s) => s.start === start && s.free)) fail(409, 'That time is no longer free. Pick another one.');
  return { start, queueNo: null, status: doctor.booking_mode === 'approval' ? 'pending' : 'confirmed' };
}

const CLASHES = {
  one_booking_per_slot: 'That time is no longer free. Pick another one.',
  one_place_at_a_time: 'You already have an appointment at that time.',
  one_token_per_day: 'You already have a token for this doctor that day.',
};
async function explainClash(work) {
  try { return await work(); } catch (err) {
    if (err.code === '23505' && CLASHES[err.constraint]) fail(409, CLASHES[err.constraint]);
    throw err;
  }
}

export const book = (db, patientId, { doctorId, date, start, visitType, reason }) =>
  explainClash(() => db.tx(async (q) => {
    const doctor = await lockDoctor(q, doctorId);
    if (visitType === 'video' && !doctor.offers_video) fail(400, "This doctor doesn't offer video visits.");
    const place = await takePlace(q, doctor, date, start);
    const [{ id }] = await q.query(
      `INSERT INTO appointments (patient_id, doctor_id, date, start_min, queue_no, visit_type, video_room, status, reason, fee)
       VALUES ($1, $2, $3::date, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
      [patientId, doctorId, date, place.start, place.queueNo, visitType,
        visitType === 'video' ? `CareToken-${randomBytes(12).toString('hex')}` : null, place.status, reason, doctor.fee]);
    const appt = await getOne(q, id);
    await queueEmail(q, appt.status === 'pending' ? 'requested' : 'confirmed', appt);
    return appt;
  }));

/** Locks an appointment, checking that it belongs to the person asking. */
async function lockAppointment(q, id, owner) {
  const [found] = await q.query('SELECT doctor_id FROM appointments WHERE id = $1', [id]);
  if (found) await lockDoctor(q, found.doctor_id); // same order as booking, so they can't deadlock
  const appt = found && await getOne(q, id);
  const mine = appt && (owner.role === 'admin'
    || (owner.role === 'patient' && appt.patient_id === owner.id)
    || (owner.role === 'doctor' && appt.doctor_id === owner.doctor_id));
  if (!mine) fail(404, "That appointment doesn't exist.");
  return appt;
}

const hasStarted = (a) => {
  const now = clinicNow();
  return a.date < now.date || (a.date === now.date && a.start_min !== null && a.start_min <= now.minutes);
};

export const reschedule = (db, user, id, { date, start }) =>
  explainClash(() => db.tx(async (q) => {
    const appt = await lockAppointment(q, id, user);
    if (!['pending', 'confirmed'].includes(appt.status) || hasStarted(appt)) fail(409, "This appointment can't be moved any more.");
    if (appt.date === date && (appt.queue_no !== null || appt.start_min === start)) fail(400, "That's when it already is. Pick a different time.");
    const doctor = await lockDoctor(q, appt.doctor_id);
    const place = await takePlace(q, doctor, date, start);
    await q.query(
      `UPDATE appointments SET date = $2::date, start_min = $3, queue_no = $4, status = $5, reminded_at = NULL WHERE id = $1`,
      [id, date, place.start, place.queueNo, place.status]);
    const moved = await getOne(q, id);
    await queueEmail(q, 'moved', moved);
    return moved;
  }));

/** Ends an appointment that won't happen, and refunds it if it was paid. */
async function release(q, appt, status, note) {
  const refunded = await q.query("UPDATE payments SET status = 'refunded' WHERE appointment_id = $1 AND status = 'paid' RETURNING id", [appt.id]);
  await q.query('UPDATE appointments SET status = $2, status_note = $3, payment_status = $4 WHERE id = $1',
    [appt.id, status, note, refunded.length ? 'refunded' : appt.payment_status]);
  const done = await getOne(q, appt.id);
  await queueEmail(q, status, done);
  return done;
}

export const cancel = (db, user, id) => db.tx(async (q) => {
  const appt = await lockAppointment(q, id, user);
  if (!['pending', 'confirmed'].includes(appt.status)) fail(409, "This appointment can't be cancelled any more.");
  if (user.role === 'patient' && hasStarted(appt)) fail(409, "This appointment has already started, so it can't be cancelled.");
  return release(q, appt, 'cancelled', { patient: 'Cancelled by the patient.', doctor: 'Cancelled by the doctor.', admin: 'Cancelled by the clinic.' }[user.role]);
});

/** Test payments only: no card details are asked for and no money moves. */
export const pay = (db, user, id) => db.tx(async (q) => {
  if (!config.testPayments) fail(409, 'Online payment is off. Please pay at the clinic.');
  const appt = await lockAppointment(q, id, user);
  if (appt.payment_status !== 'unpaid') fail(409, 'This appointment is already paid.');
  if (!['confirmed', 'in_progress', 'completed'].includes(appt.status)) fail(409, 'You can pay once the appointment is confirmed.');
  await q.query("INSERT INTO payments (appointment_id, amount, provider, reference, status) VALUES ($1, $2, 'test', $3, 'paid')",
    [id, appt.fee, `TEST-${randomBytes(5).toString('hex').toUpperCase()}`]);
  await q.query("UPDATE appointments SET payment_status = 'paid' WHERE id = $1", [id]);
  return getOne(q, id);
});

export const review = (db, user, id, { rating, comment }) => db.tx(async (q) => {
  const appt = await lockAppointment(q, id, user);
  if (appt.status !== 'completed') fail(409, 'You can review a visit once it is finished.');
  if (appt.rating) fail(409, 'You have already reviewed this visit.');
  await q.query('INSERT INTO reviews (appointment_id, rating, comment) VALUES ($1, $2, $3)', [id, rating, comment]);
  return getOne(q, id);
});

/** The moves a doctor can make, and when each is allowed. */
const doctorMoves = {
  accept: { from: ['pending'], check: (a) => hasStarted(a) && 'That time has already passed.' },
  reject: { from: ['pending'] },
  start: { from: ['confirmed'], check: (a, today) => a.date !== today && 'You can only start visits booked for today.' },
  complete: { from: ['in_progress', 'confirmed'], check: (a, today) => a.date > today && "This visit hasn't happened yet." },
  no_show: { from: ['confirmed'], check: (a, today) => a.date > today && "This visit hasn't happened yet." },
};
export const DOCTOR_ACTIONS = Object.keys(doctorMoves);

export const doctorAction = (db, user, id, action, notes = '') => db.tx(async (q) => {
  const appt = await lockAppointment(q, id, user);
  const move = doctorMoves[action];
  if (!move.from.includes(appt.status)) fail(409, 'This appointment has changed. Refresh and try again.');
  const problem = move.check?.(appt, clinicNow().date);
  if (problem) fail(409, problem);

  if (action === 'reject') return release(q, appt, 'rejected', notes || 'The doctor is not available then.');
  if (action === 'start') {
    const busy = await q.query("SELECT 1 FROM appointments WHERE doctor_id = $1 AND date = $2::date AND status = 'in_progress'", [appt.doctor_id, appt.date]);
    if (busy.length) fail(409, 'Finish the current visit before starting the next one.');
  }
  const status = { accept: 'confirmed', start: 'in_progress', complete: 'completed', no_show: 'no_show' }[action];
  await q.query('UPDATE appointments SET status = $2, notes = $3 WHERE id = $1', [id, status, action === 'complete' ? notes : appt.notes]);
  const done = await getOne(q, id);
  if (action === 'accept') await queueEmail(q, 'confirmed', done);
  return done;
});

/** Closes requests the doctor never answered. Returns how many. */
export const expireRequests = (db) => db.tx(async (q) => {
  const now = clinicNow();
  const stale = await findAppointments(q,
    "WHERE a.status = 'pending' AND (a.date < $1::date OR (a.date = $1::date AND a.start_min <= $2::int))", [now.date, now.minutes]);
  let closed = 0;
  for (const { id, doctor_id } of stale) {
    await lockDoctor(q, doctor_id);
    const appt = await getOne(q, id);
    if (appt.status !== 'pending' || !hasStarted(appt)) continue; // answered or moved meanwhile
    await release(q, appt, 'rejected', "The doctor didn't reply in time.");
    closed += 1;
  }
  return closed;
});

/** Reminds patients the day before. Marking and emailing happen together, so nobody is reminded twice. */
export const sendReminders = (db) => db.tx(async (q) => {
  const { date, minutes } = clinicNow();
  const due = await q.query(
    `UPDATE appointments SET reminded_at = now()
     WHERE status = 'confirmed' AND reminded_at IS NULL AND created_at < now() - interval '2 hours'
       AND (date = $2::date OR (date = $1::date AND (start_min IS NULL OR start_min > $3::int)))
     RETURNING id`, [date, addDays(date, 1), minutes]);
  for (const { id } of due) await queueEmail(q, 'reminder', await getOne(q, id));
  return due.length;
});
