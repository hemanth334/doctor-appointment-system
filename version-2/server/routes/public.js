import { Router } from 'express';
import { z } from 'zod';
import { getAvailability } from '../availability.js';
import { fail } from '../errors.js';
import { BOOKING_DAYS, clinicNow } from '../time.js';

const DOCTOR = `
  SELECT d.id, u.name, d.specialization, d.experience, d.fee, d.bio, d.languages, d.booking_mode, d.offers_video,
    d.daily_capacity, d.active, avg(r.rating)::float AS rating, count(r.rating)::int AS review_count
  FROM doctors d JOIN users u ON u.id = d.user_id
  LEFT JOIN appointments a ON a.doctor_id = d.id LEFT JOIN reviews r ON r.appointment_id = a.id`;

export const idField = z.coerce.number().int().positive().max(2147483647);

export function doctorRoutes(db) {
  const router = Router();
  router.get('/', async (_req, res) => {
    const doctors = await db.query(`${DOCTOR} WHERE d.active GROUP BY d.id, u.name ORDER BY u.name`);
    const { date } = clinicNow();
    const days = await getAvailability(db, doctors, date, BOOKING_DAYS);
    res.json({
      today: date,
      doctors: doctors.map((d) => {
        const all = days.get(d.id);
        const next = all.find((x) => x.open);
        return {
          ...d,
          next: next ? { date: next.date, start: next.slots?.find((s) => s.free).start ?? null } : null,
          board: all.slice(0, 7), // the home page shows a week
        };
      }),
    });
  });

  router.get('/:id', async (req, res) => {
    const id = idField.parse(req.params.id);
    const [doctor] = await db.query(`${DOCTOR} WHERE d.id = $1 AND d.active GROUP BY d.id, u.name`, [id]);
    if (!doctor) fail(404, "That doctor isn't listed.");
    const days = (await getAvailability(db, [doctor], clinicNow().date, BOOKING_DAYS)).get(id);
    const reviews = await db.query(
      `SELECT r.appointment_id AS id, r.rating, r.comment, r.created_at, split_part(p.name, ' ', 1) AS first_name
       FROM reviews r JOIN appointments a ON a.id = r.appointment_id JOIN users p ON p.id = a.patient_id
       WHERE a.doctor_id = $1 ORDER BY r.created_at DESC LIMIT 20`, [id]);
    res.json({ doctor, days, reviews });
  });
  return router;
}
