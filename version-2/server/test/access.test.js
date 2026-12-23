import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { config } from '../config.js';
import { startApp, TUESDAY } from './helpers.js';

let app;
before(async () => { app = await startApp(); });
after(() => app.stop());

test('session cookie is hidden from scripts, and logging out ends it', async () => {
  const r = await app.client()('POST', '/auth/login', { email: 'asha@x.test', password: 'password123' });
  assert.match(r.headers.get('set-cookie'), /HttpOnly.*SameSite=Lax/i);
  const me = app.client(r.cookie);
  assert.equal((await me('GET', '/auth/me')).body.user.name, 'asha');
  await me('POST', '/auth/logout');
  assert.equal((await me('GET', '/auth/me')).body.user, null);
  assert.equal((await app.client()('POST', '/auth/login', { email: 'asha@x.test', password: 'wrong' })).status, 400);
});

test('each area is closed to everyone else', async () => {
  const [patient, doctor, admin] = await Promise.all(['asha', 'doc-instant', 'boss'].map(app.login));
  const guest = app.client();
  for (const [path, ok] of [['/appointments', patient], ['/doctor/desk', doctor], ['/doctor/schedule', doctor],
    ['/admin/overview', admin], ['/admin/doctors', admin], ['/admin/appointments', admin], ['/admin/emails', admin]]) {
    assert.equal((await guest('GET', path)).status, 401, path);
    for (const who of [patient, doctor, admin]) assert.equal((await who('GET', path)).status, who === ok ? 200 : 403, path);
  }
});

test('nothing about the clinic is visible before logging in', async () => {
  for (const path of ['/doctors', `/doctors/${app.doctors.instant}`, '/events']) assert.equal((await app.client()('GET', path)).status, 401, path);
  assert.equal((await app.client()('GET', '/cron/daily')).status, 404);
});

test('the admin list leaves out medical details', async () => {
  const [patient, admin] = await Promise.all(['asha', 'boss'].map(app.login));
  await patient('POST', '/appointments', { doctorId: app.doctors.instant, date: TUESDAY, start: 540, reason: 'secret-reason' });
  assert.doesNotMatch((await admin('GET', '/admin/appointments')).text, /secret-reason/);
  assert.doesNotMatch((await admin('GET', '/admin/emails')).text, /secret-reason/);
});

test('admin adds a doctor who can log in, and hiding them stops bookings', async () => {
  const [patient, admin] = await Promise.all(['bala', 'boss'].map(app.login));
  const profile = { name: 'Dr. New', specialization: 'ENT', experience: 3, fee: 300, booking_mode: 'instant', offers_video: false };
  assert.equal((await admin('POST', '/admin/doctors', { ...profile, email: 'dr@x.test', password: 'password123' })).status, 201);
  const id = (await admin('GET', '/admin/doctors')).body.doctors.find((d) => d.name === 'Dr. New').id;
  assert.equal((await (await app.login('dr'))('GET', '/doctor/desk')).status, 200);
  assert.equal((await admin('PATCH', `/admin/doctors/${id}`, { ...profile, active: false })).status, 200);
  assert.equal((await patient('GET', `/doctors/${id}`)).status, 404);
  assert.equal((await patient('POST', '/appointments', { doctorId: id, date: TUESDAY, start: 540 })).status, 409);
});

test('schedule rules: overlapping or backwards sessions are refused', async () => {
  const doctor = await app.login('doc-instant');
  const save = (hours) => doctor('PUT', '/doctor/schedule', { booking_mode: 'instant', offers_video: true, daily_capacity: 3, bio: '', languages: '', hours });
  assert.equal((await save([{ weekday: 1, start_min: 540, end_min: 720 }, { weekday: 1, start_min: 690, end_min: 780 }])).status, 400);
  assert.equal((await save([{ weekday: 1, start_min: 720, end_min: 540 }])).status, 400);
  assert.equal((await save([{ weekday: 1, start_min: 540, end_min: 720 }, { weekday: 1, start_min: 960, end_min: 1080 }])).status, 200);
});

test('demo sign-in is shut when demo mode is off, and test payments when they are off', async () => {
  config.demo = false; config.testPayments = false;
  assert.equal((await app.client()('POST', '/auth/demo', { as: 'admin' })).status, 404);
  const patient = await app.login('chitra');
  const a = (await patient('POST', '/appointments', { doctorId: app.doctors.instant, date: '2026-01-12', start: 540 })).body.appointment;
  assert.equal((await patient('POST', `/appointments/${a.id}/pay`)).status, 409);
  config.demo = true; config.testPayments = true;
});

test('changing the password signs out other devices', async () => {
  const [one, two] = [await app.login('dev'), await app.login('dev')];
  assert.equal((await one('POST', '/auth/password', { current: 'nope', next: 'another-one' })).status, 400);
  assert.equal((await one('POST', '/auth/password', { current: 'password123', next: 'another-one' })).status, 200);
  assert.equal((await one('GET', '/auth/me')).body.user.name, 'dev');
  assert.equal((await two('GET', '/auth/me')).body.user, null);
});

test('repeated wrong passwords are slowed down', async () => {
  const strict = await startApp({ loginLimit: 3 });
  const codes = [];
  for (let i = 0; i < 5; i += 1) codes.push((await strict.client()('POST', '/auth/login', { email: 'asha@x.test', password: 'wrong' })).status);
  await strict.stop();
  assert.deepEqual(codes, [400, 400, 400, 429, 429]);
});
