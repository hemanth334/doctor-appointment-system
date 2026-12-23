import { Router } from 'express';
import { z } from 'zod';
import * as appts from '../appointments.js';
import { requireRole } from '../auth.js';
import { fail } from '../errors.js';
import { announceChange } from '../events.js';
import { addDays, clinicNow, SLOT_MINUTES } from '../time.js';
import { dateField } from './appointments.js';
import { idField } from './public.js';

const minute = z.number().int().min(0).max(1440).multipleOf(SLOT_MINUTES);
const hoursField = z.array(z.object({ weekday: z.number().int().min(0).max(6), start_min: minute, end_min: minute })
  .refine((h) => h.start_min < h.end_min, 'Closing time must be after opening time.')).max(21)
  .refine((list) => list.every((a, i) => list.every((b, j) => i === j || a.weekday !== b.weekday
    || a.end_min <= b.start_min || b.end_min <= a.start_min)), 'Two sessions on the same day overlap.');

export function doctorDeskRoutes(db) {
  const router = Router();
  router.use(requireRole('doctor'));

  router.get('/desk', async (req, res) => {
    const today = clinicNow().date;
    const rows = await appts.findAppointments(db,
      `WHERE a.doctor_id = $1 AND a.date >= $2::date AND a.status NOT IN ('cancelled', 'rejected')
       ORDER BY a.date, a.start_min, a.queue_no`, [req.user.doctor_id, addDays(today, -30)]);
    res.json({ today, appointments: rows.map(appts.present) });
  });

  router.post('/appointments/:id/:action', async (req, res) => {
    const { id, action } = z.object({ id: idField, action: z.enum(appts.DOCTOR_ACTIONS) }).parse(req.params);
    const { notes } = z.object({ notes: z.string().trim().max(2000).default('') }).parse(req.body || {});
    const appt = await appts.doctorAction(db, req.user, id, action, notes);
    announceChange();
    res.json({ appointment: appts.present(appt) });
  });

  router.get('/schedule', async (req, res) => {
    const id = req.user.doctor_id;
    const [doctor] = await db.query('SELECT booking_mode, offers_video, daily_capacity, bio, languages FROM doctors WHERE id = $1', [id]);
    const hours = await db.query('SELECT weekday, start_min, end_min FROM working_hours WHERE doctor_id = $1 ORDER BY weekday, start_min', [id]);
    const daysOff = await db.query(
      "SELECT to_char(date, 'YYYY-MM-DD') AS date FROM days_off WHERE doctor_id = $1 AND date >= $2::date ORDER BY date", [id, clinicNow().date]);
    res.json({ ...doctor, hours, daysOff: daysOff.map((d) => d.date) });
  });

  router.put('/schedule', async (req, res) => {
    const s = z.object({
      booking_mode: z.enum(['instant', 'approval', 'walkin']), offers_video: z.boolean(),
      daily_capacity: z.number().int().min(1, 'Allow at least 1 token a day.').max(200),
      bio: z.string().trim().max(600), languages: z.string().trim().max(120), hours: hoursField,
    }).parse(req.body);
    const id = req.user.doctor_id;
    await db.tx(async (q) => {
      await q.query('SELECT id FROM doctors WHERE id = $1 FOR UPDATE', [id]);
      await q.query('UPDATE doctors SET booking_mode = $2, offers_video = $3, daily_capacity = $4, bio = $5, languages = $6 WHERE id = $1',
        [id, s.booking_mode, s.offers_video, s.daily_capacity, s.bio, s.languages]);
      await q.query('DELETE FROM working_hours WHERE doctor_id = $1', [id]);
      for (const h of s.hours) {
        await q.query('INSERT INTO working_hours (doctor_id, weekday, start_min, end_min) VALUES ($1, $2, $3, $4)', [id, h.weekday, h.start_min, h.end_min]);
      }
    });
    announceChange();
    res.json({ ok: true });
  });

  router.post('/days-off', async (req, res) => {
    const { date } = z.object({ date: dateField }).parse(req.body);
    if (date < clinicNow().date) fail(400, 'Pick today or a later date.');
    await db.tx(async (q) => {
      await q.query('SELECT id FROM doctors WHERE id = $1 FOR UPDATE', [req.user.doctor_id]);
      const [{ n }] = await q.query(
        "SELECT count(*)::int AS n FROM appointments WHERE doctor_id = $1 AND date = $2::date AND status IN ('pending', 'confirmed', 'in_progress')",
        [req.user.doctor_id, date]);
      if (n) fail(409, `You have ${n} ${n === 1 ? 'booking' : 'bookings'} that day. Cancel ${n === 1 ? 'it' : 'them'} first, so patients are told.`);
      await q.query('INSERT INTO days_off (doctor_id, date) VALUES ($1, $2::date) ON CONFLICT DO NOTHING', [req.user.doctor_id, date]);
    });
    announceChange();
    res.json({ ok: true });
  });
  router.delete('/days-off/:date', async (req, res) => {
    await db.query('DELETE FROM days_off WHERE doctor_id = $1 AND date = $2::date', [req.user.doctor_id, dateField.parse(req.params.date)]);
    announceChange();
    res.json({ ok: true });
  });
  return router;
}
