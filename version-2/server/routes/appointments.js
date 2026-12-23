import { Router } from 'express';
import { z } from 'zod';
import * as appts from '../appointments.js';
import { requireRole } from '../auth.js';
import { fail } from '../errors.js';
import { announceChange } from '../events.js';
import { isRealDate, SLOT_MINUTES, toInstant } from '../time.js';
import { idField } from './public.js';

export const dateField = z.string().refine(isRealDate, 'Pick a valid date.');
const startField = z.number().int().min(0).max(1439).nullable().default(null);

export function appointmentRoutes(db) {
  const router = Router();
  const change = (fn) => async (req, res) => {
    const appt = await fn(req);
    announceChange();
    res.json({ appointment: appts.present(appt) });
  };
  const id = (req) => idField.parse(req.params.id);

  // Doctors and the clinic can cancel too, so this comes before the patient-only rule.
  router.post('/:id/cancel', requireRole(), change((req) => appts.cancel(db, req.user, id(req))));

  router.use(requireRole('patient'));
  router.get('/', async (req, res) => {
    const rows = await appts.findAppointments(db, 'WHERE a.patient_id = $1 ORDER BY a.date, a.start_min, a.queue_no', [req.user.id]);
    res.json({ appointments: rows.map(appts.present) });
  });
  router.post('/', change((req) => appts.book(db, req.user.id, z.object({
    doctorId: idField, date: dateField, start: startField,
    visitType: z.enum(['clinic', 'video']).default('clinic'),
    reason: z.string().trim().max(500, 'Keep the reason under 500 characters.').default(''),
  }).parse(req.body))));
  router.post('/:id/reschedule', change((req) => appts.reschedule(db, req.user, id(req),
    z.object({ date: dateField, start: startField }).parse(req.body))));
  router.post('/:id/pay', change((req) => appts.pay(db, req.user, id(req))));
  router.post('/:id/review', change((req) => appts.review(db, req.user, id(req), z.object({
    rating: z.number().int().min(1, 'Pick a star rating.').max(5),
    comment: z.string().trim().max(600, 'Keep the review under 600 characters.').default(''),
  }).parse(req.body))));

  router.get('/:id/calendar.ics', async (req, res) => {
    const [a] = await appts.findAppointments(db, 'WHERE a.id = $1 AND a.patient_id = $2', [id(req), req.user.id]);
    if (!a || a.status !== 'confirmed') fail(404, 'Only confirmed appointments can be added to a calendar.');
    res.type('text/calendar').set('Content-Disposition', `attachment; filename="appointment-${a.id}.ics"`).send(toIcs(a));
  });
  return router;
}

export function toIcs(a) {
  const stamp = (d) => d.toISOString().replace(/[-:]|\.\d{3}/g, '');
  const escape = (s) => s.replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n');
  const start = a.start_min === null ? null : toInstant(a.date, a.start_min);
  const times = start
    ? [`DTSTART:${stamp(start)}`, `DTEND:${stamp(new Date(start.getTime() + SLOT_MINUTES * 60000))}`]
    : [`DTSTART;VALUE=DATE:${a.date.replaceAll('-', '')}`];
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//CareToken//EN', 'BEGIN:VEVENT',
    `UID:appointment-${a.id}@caretoken`, `DTSTAMP:${stamp(new Date())}`, ...times,
    `SUMMARY:${escape(`${a.doctor_name}${a.queue_no ? `, token ${a.queue_no}` : ''}`)}`,
    'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');
}
