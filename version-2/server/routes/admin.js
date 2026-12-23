import { Router } from 'express';
import { z } from 'zod';
import { findAppointments } from '../appointments.js';
import { hashPassword, requireRole } from '../auth.js';
import { fail } from '../errors.js';
import { announceChange } from '../events.js';
import { addDays, clinicNow } from '../time.js';
import { emailField, nameField, passwordField } from './auth.js';
import { idField } from './public.js';

const profile = {
  name: nameField,
  specialization: z.string().trim().min(2, 'Enter a specialization.').max(60),
  experience: z.number().int().min(0).max(70),
  fee: z.number().int().min(0).max(100000),
  booking_mode: z.enum(['instant', 'approval', 'walkin']),
  offers_video: z.boolean(),
};

export function adminRoutes(db) {
  const router = Router();
  router.use(requireRole('admin'));

  router.get('/overview', async (_req, res) => {
    const { date: today } = clinicNow();
    const [totals] = await db.query(
      `SELECT count(*) FILTER (WHERE date = $1::date AND status NOT IN ('cancelled', 'rejected'))::int AS today,
         count(*) FILTER (WHERE status = 'pending')::int AS waiting,
         count(*) FILTER (WHERE status = 'no_show' AND date > $1::date - 30)::int AS no_shows,
         count(*) FILTER (WHERE status = 'completed' AND date > $1::date - 30)::int AS completed
       FROM appointments`, [today]);
    const [money] = await db.query(
      `SELECT COALESCE(sum(p.amount), 0)::int AS revenue FROM payments p JOIN appointments a ON a.id = p.appointment_id
       WHERE p.status = 'paid' AND a.date > $1::date - 30 AND a.date <= $1::date`, [today]);
    const rows = await db.query(
      `SELECT to_char(date, 'YYYY-MM-DD') AS date, count(*)::int AS visits FROM appointments
       WHERE date > $1::date - 14 AND date <= $1::date AND status NOT IN ('cancelled', 'rejected') GROUP BY date`, [today]);
    const counts = new Map(rows.map((r) => [r.date, r.visits]));
    const perDoctor = await db.query(
      `SELECT u.name, count(a.id)::int AS visits FROM doctors d JOIN users u ON u.id = d.user_id
       LEFT JOIN appointments a ON a.doctor_id = d.id AND a.date > $1::date - 30 AND a.date <= $1::date AND a.status NOT IN ('cancelled', 'rejected')
       GROUP BY d.id, u.name ORDER BY visits DESC, u.name`, [today]);
    res.json({
      ...totals, ...money, perDoctor,
      daily: Array.from({ length: 14 }, (_, i) => addDays(today, i - 13)).map((date) => ({ date, visits: counts.get(date) || 0 })),
    });
  });

  router.get('/doctors', async (_req, res) => res.json({
    doctors: await db.query(
      `SELECT d.id, u.name, u.email, d.specialization, d.experience, d.fee, d.booking_mode, d.offers_video, d.active
       FROM doctors d JOIN users u ON u.id = d.user_id ORDER BY d.active DESC, u.name`),
  }));

  router.post('/doctors', async (req, res) => {
    const b = z.object({ ...profile, email: emailField, password: passwordField }).parse(req.body);
    const hash = await hashPassword(b.password);
    await db.tx(async (q) => {
      const [user] = await q.query(
        "INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, 'doctor') ON CONFLICT (email) DO NOTHING RETURNING id",
        [b.name, b.email, hash]);
      if (!user) fail(409, 'An account with this email already exists.');
      const [doctor] = await q.query(
        `INSERT INTO doctors (user_id, specialization, experience, fee, booking_mode, offers_video)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [user.id, b.specialization, b.experience, b.fee, b.booking_mode, b.offers_video]);
      // Monday to Friday, 9 to 5, until the doctor sets their own hours.
      for (let d = 1; d <= 5; d += 1) {
        await q.query('INSERT INTO working_hours (doctor_id, weekday, start_min, end_min) VALUES ($1, $2, 540, 1020)', [doctor.id, d]);
      }
    });
    announceChange();
    res.status(201).json({ ok: true });
  });

  router.patch('/doctors/:id', async (req, res) => {
    const b = z.object({ ...profile, active: z.boolean() }).parse(req.body);
    await db.tx(async (q) => {
      const [doctor] = await q.query(
        `UPDATE doctors SET specialization = $2, experience = $3, fee = $4, booking_mode = $5, offers_video = $6, active = $7
         WHERE id = $1 RETURNING user_id`,
        [idField.parse(req.params.id), b.specialization, b.experience, b.fee, b.booking_mode, b.offers_video, b.active]);
      if (!doctor) fail(404, "That doctor doesn't exist.");
      await q.query('UPDATE users SET name = $2 WHERE id = $1', [doctor.user_id, b.name]);
    });
    announceChange();
    res.json({ ok: true });
  });

  router.get('/appointments', async (_req, res) => {
    const rows = await findAppointments(db, 'ORDER BY a.date DESC, a.start_min, a.queue_no LIMIT 500');
    // The front desk doesn't need medical details, so they never leave the server.
    res.json({ appointments: rows.map(({ reason, notes, video_room, comment, ...a }) => a) });
  });

  router.get('/emails', async (_req, res) => res.json({
    emails: await db.query('SELECT id, recipient, subject, body, status, created_at FROM emails ORDER BY id DESC LIMIT 100'),
  }));
  return router;
}
