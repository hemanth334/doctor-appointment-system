import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { expireRequests, sendReminders } from '../appointments.js';
import { at, MONDAY, startApp, TUESDAY } from './helpers.js';

let app, asha, bala, chitra, dev, docs;
before(async () => {
  app = await startApp();
  [asha, bala, chitra, dev] = await Promise.all(['asha', 'bala', 'chitra', 'dev'].map(app.login));
  docs = { instant: await app.login('doc-instant'), approval: await app.login('doc-approval'), walkin: await app.login('doc-walkin') };
});
after(() => app.stop());
const book = (who, mode, date, start, extra) => who('POST', '/appointments', { doctorId: app.doctors[mode], date, start, ...extra });

test('instant booking is confirmed for the person logged in, and takes the slot', async () => {
  const r = await book(asha, 'instant', TUESDAY, 540, { reason: 'Fever' });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.appointment.status, 'confirmed');
  assert.equal(r.body.appointment.patient_name, 'asha');
  assert.equal((await book(bala, 'instant', TUESDAY, 540)).status, 409);
  assert.equal((await bala('GET', '/appointments')).body.appointments.length, 0);
});

test('two people racing for one slot: exactly one gets it', async () => {
  const results = await Promise.all([asha, bala, chitra, dev].map((who) => book(who, 'instant', TUESDAY, 600)));
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409, 409, 409]);
});

test('past times, days off the timetable, odd times and bad dates are refused', async () => {
  assert.equal((await book(asha, 'instant', MONDAY, 570)).status, 409, '9:30 has passed');
  assert.equal((await book(asha, 'instant', MONDAY, 600)).status, 409, '10:00 is now');
  assert.equal((await book(asha, 'instant', '2026-01-04', 600)).status, 400);
  assert.equal((await book(asha, 'instant', '2026-01-08', 600)).status, 409, 'Thursday is closed');
  assert.equal((await book(asha, 'instant', TUESDAY, 555)).status, 409);
  assert.equal((await book(asha, 'instant', TUESDAY, 720)).status, 409, 'closing time');
  assert.equal((await book(asha, 'instant', '2026-02-30', 600)).status, 400);
  assert.equal((await book(asha, 'instant', '2026-01-19', 600)).status, 400, 'beyond 14 days');
  assert.equal((await book(asha, 'instant', TUESDAY, null)).status, 409);
});

test('a patient cannot be in two places at once', async () => {
  assert.equal((await book(chitra, 'instant', TUESDAY, 660)).status, 200);
  const r = await book(chitra, 'approval', TUESDAY, 660);
  assert.equal(r.status, 409);
  assert.match(r.body.error, /already have an appointment/);
});

test('approval: request holds the slot, doctor accepts or rejects, rejecting frees it', async () => {
  const a = (await book(asha, 'approval', TUESDAY, 570)).body.appointment;
  assert.equal(a.status, 'pending');
  assert.equal((await book(bala, 'approval', TUESDAY, 570)).status, 409);
  assert.equal((await docs.instant('POST', `/doctor/appointments/${a.id}/accept`)).status, 404, 'another doctor');
  assert.equal((await docs.approval('POST', `/doctor/appointments/${a.id}/accept`)).body.appointment.status, 'confirmed');
  assert.equal((await docs.approval('POST', `/doctor/appointments/${a.id}/reject`)).status, 409);
  const b = (await book(bala, 'approval', TUESDAY, 630)).body.appointment;
  assert.equal((await docs.approval('POST', `/doctor/appointments/${b.id}/reject`)).body.appointment.status, 'rejected');
  assert.equal((await book(chitra, 'approval', TUESDAY, 630)).status, 200);
});

test('walk-in: tokens count up, are capped, never reused, and the queue moves', async () => {
  const a = (await book(asha, 'walkin', MONDAY)).body.appointment;
  const b = (await book(bala, 'walkin', MONDAY)).body.appointment;
  assert.deepEqual([a.queue_no, b.queue_no, b.ahead], [1, 2, 1]);
  assert.equal((await book(asha, 'walkin', MONDAY)).status, 409, 'one token each');
  const c = (await book(chitra, 'walkin', MONDAY)).body.appointment;
  assert.equal((await book(dev, 'walkin', MONDAY)).status, 409, 'full');
  assert.equal((await chitra('POST', `/appointments/${c.id}/cancel`)).status, 200);
  assert.equal((await book(dev, 'walkin', MONDAY)).body.appointment.queue_no, 4);

  assert.equal((await docs.walkin('POST', `/doctor/appointments/${a.id}/start`)).status, 200);
  assert.equal((await docs.walkin('POST', `/doctor/appointments/${b.id}/start`)).status, 409, 'one at a time');
  const mine = async () => (await bala('GET', '/appointments')).body.appointments.find((x) => x.id === b.id);
  assert.deepEqual([(await mine()).now_serving, (await mine()).ahead], [1, 1]);
  assert.equal((await docs.walkin('POST', `/doctor/appointments/${a.id}/complete`, { notes: 'Rest.' })).status, 200);
  assert.equal((await mine()).ahead, 0);
  assert.equal((await asha('GET', '/appointments')).body.appointments.find((x) => x.id === a.id).notes, 'Rest.');
});

test('rescheduling frees the old slot; other people cannot touch it', async () => {
  const wed = '2026-01-07';
  const a = (await book(asha, 'instant', wed, 540)).body.appointment;
  assert.equal((await bala('POST', `/appointments/${a.id}/reschedule`, { date: wed, start: 570 })).status, 404);
  assert.equal((await bala('POST', `/appointments/${a.id}/cancel`)).status, 404);
  assert.equal((await asha('POST', `/appointments/${a.id}/reschedule`, { date: wed, start: 570 })).body.appointment.start_min, 570);
  assert.equal((await book(bala, 'instant', wed, 540)).status, 200);
});

test('moving an approved visit asks the doctor again', async () => {
  const a = (await book(dev, 'approval', '2026-01-07', 540)).body.appointment;
  await docs.approval('POST', `/doctor/appointments/${a.id}/accept`);
  assert.equal((await dev('POST', `/appointments/${a.id}/reschedule`, { date: '2026-01-07', start: 600 })).body.appointment.status, 'pending');
});

test('payment: once, only when confirmed, refunded on cancel', async () => {
  const pending = (await book(dev, 'approval', '2026-01-12', 540)).body.appointment;
  assert.equal((await dev('POST', `/appointments/${pending.id}/pay`)).status, 409);
  const a = (await book(dev, 'instant', '2026-01-12', 600)).body.appointment;
  assert.equal((await dev('POST', `/appointments/${a.id}/pay`)).body.appointment.payment_status, 'paid');
  assert.equal((await dev('POST', `/appointments/${a.id}/pay`)).status, 409);
  const done = (await dev('POST', `/appointments/${a.id}/cancel`)).body.appointment;
  assert.deepEqual([done.status, done.payment_status], ['cancelled', 'refunded']);
});

test('reviews: only after a finished visit, once, and shown with first name', async () => {
  const visits = (await asha('GET', '/appointments')).body.appointments;
  const done = visits.find((a) => a.status === 'completed');
  const upcoming = visits.find((a) => a.status === 'confirmed');
  assert.equal((await asha('POST', `/appointments/${upcoming.id}/review`, { rating: 5 })).status, 409);
  assert.equal((await asha('POST', `/appointments/${done.id}/review`, { rating: 6 })).status, 400);
  assert.equal((await asha('POST', `/appointments/${done.id}/review`, { rating: 4, comment: 'Good' })).status, 200);
  assert.equal((await asha('POST', `/appointments/${done.id}/review`, { rating: 1 })).status, 409);
  const page = (await bala('GET', `/doctors/${app.doctors.walkin}`)).body;
  assert.deepEqual([page.doctor.rating, page.reviews[0].first_name], [4, 'asha']);
});

test('video: only where offered, link only while usable; calendar file is in UTC', async () => {
  assert.equal((await book(bala, 'approval', '2026-01-13', 540, { visitType: 'video' })).status, 400);
  const a = (await book(bala, 'instant', '2026-01-13', 540, { visitType: 'video' })).body.appointment;
  assert.match(a.video_url, /^https:\/\/meet\.jit\.si\/CareToken-[0-9a-f]{24}$/);
  const ics = await bala('GET', `/appointments/${a.id}/calendar.ics`);
  assert.match(ics.text, /DTSTART:20260113T033000Z/); // 9:00 in India
  assert.equal((await asha('GET', `/appointments/${a.id}/calendar.ics`)).status, 404);
  assert.equal((await bala('POST', `/appointments/${a.id}/cancel`)).body.appointment.video_url, null);
});

test('days off need an empty day, then close it', async () => {
  assert.equal((await docs.instant('POST', '/doctor/days-off', { date: TUESDAY })).status, 409);
  assert.equal((await docs.instant('POST', '/doctor/days-off', { date: '2026-01-14' })).status, 200);
  assert.equal((await book(dev, 'instant', '2026-01-14', 540)).status, 409);
  assert.equal((await docs.instant('DELETE', '/doctor/days-off/2026-01-14')).status, 200);
  assert.equal((await book(dev, 'instant', '2026-01-14', 540)).status, 200);
});

test('unanswered requests expire, and reminders go out once', async () => {
  const [{ n: before }] = await app.db.query("SELECT count(*)::int AS n FROM appointments WHERE status = 'pending'");
  assert.ok(before > 0);
  await app.db.query("UPDATE appointments SET created_at = now() - interval '1 day'");
  at('2026-01-13', '08:00'); // the only visit in the next day is dev's, on the 14th
  assert.equal(await sendReminders(app.db), 1);
  const [mail] = await app.db.query('SELECT recipient, subject FROM emails ORDER BY id DESC LIMIT 1');
  assert.equal(mail.recipient, 'dev@x.test');
  assert.match(mail.subject, /^Reminder: .*14 January at 9:00 am$/);
  assert.equal(await sendReminders(app.db), 0);
  at('2026-01-20', '08:00');
  assert.equal(await expireRequests(app.db), before);
  at(MONDAY, '10:00');
});
