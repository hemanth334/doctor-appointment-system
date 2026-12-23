import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { config } from '../config.js';
import { ensureAdmin } from '../first-admin.js';
import { sendQueuedEmails, setTransport } from '../mail.js';
import { startApp, TUESDAY } from './helpers.js';

let app;
let inbox = [];
let broken = false;
before(async () => { app = await startApp({ loginLimit: 1000, codeLimit: 1000 }); });
beforeEach(() => {
  inbox = []; broken = false;
  setTransport({ sendMail: async (m) => { if (broken) throw new Error('mailbox down'); inbox.push(m); } });
});
after(() => { setTransport(null); return app.stop(); });

const settle = async (n) => { for (let i = 0; i < 100 && inbox.length < n; i += 1) await new Promise((r) => { setTimeout(r, 20); }); };
const codeFor = async (n = 1) => { await settle(n); return inbox[n - 1].subject.match(/^\d{6}/)?.[0]; };
const wrong = (code) => (code === '111111' ? '222222' : '111111');
const person = (email) => ({ name: 'New Person', email, password: 'longenough', role: 'admin' });
const begin = async (path, body) => { const r = await app.client()('POST', path, body); return { r, me: app.client(r.cookie) }; };
const exists = async (email) => (await app.db.query('SELECT role, password_hash FROM users WHERE email = $1', [email]))[0];
const login = (email, password) => app.client()('POST', '/auth/login', { email, password });

test('no account exists until the emailed code is entered, and it is always a patient', async () => {
  const { r, me } = await begin('/auth/signup', person('New@x.test'));
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.body, { sent: true });
  assert.match(r.headers.get('set-cookie'), /HttpOnly/);
  const code = await codeFor();
  assert.equal(inbox[0].to, 'new@x.test');
  assert.equal(await exists('new@x.test'), undefined);
  assert.equal((await login('new@x.test', 'longenough')).status, 400);
  assert.equal((await me('GET', '/doctors')).status, 401);
  assert.equal((await me('POST', '/auth/signup/verify', { code: wrong(code) })).status, 400);
  assert.equal((await app.client()('POST', '/auth/signup/verify', { code })).status, 400, 'the code alone, from another browser, is useless');
  const done = await me('POST', '/auth/signup/verify', { code });
  assert.equal(done.status, 201, done.text);
  const user = await exists('new@x.test');
  assert.equal(user.role, 'patient');
  assert.doesNotMatch(user.password_hash, /longenough/);
  assert.equal((await login('new@x.test', 'longenough')).status, 200);
  assert.equal((await me('POST', '/auth/signup/verify', { code })).status, 400, 'a code works once');
});

test('five wrong guesses kill a code, and old codes expire', async () => {
  const { me } = await begin('/auth/signup', person('guess@x.test'));
  const code = await codeFor();
  for (let i = 0; i < 5; i += 1) assert.equal((await me('POST', '/auth/signup/verify', { code: wrong(code) })).status, 400);
  assert.equal((await me('POST', '/auth/signup/verify', { code })).status, 400);
  const late = await begin('/auth/signup', person('late@x.test'));
  const lateCode = await codeFor(2);
  await app.db.query("UPDATE email_checks SET expires_at = now() - interval '1 second' WHERE email = 'late@x.test'");
  assert.equal((await late.me('POST', '/auth/signup/verify', { code: lateCode })).status, 400);
  assert.equal(await exists('late@x.test'), undefined);
});

test('a new code can be sent after a minute and replaces the old one', async () => {
  const { me } = await begin('/auth/signup', person('again@x.test'));
  const first = await codeFor();
  assert.equal((await me('POST', '/auth/resend')).status, 429);
  await app.db.query("UPDATE email_checks SET sent_at = now() - interval '2 minutes' WHERE email = 'again@x.test'");
  assert.equal((await me('POST', '/auth/resend')).status, 200);
  const second = await codeFor(2);
  if (first !== second) assert.equal((await me('POST', '/auth/signup/verify', { code: first })).status, 400);
  assert.equal((await me('POST', '/auth/signup/verify', { code: second })).status, 201);
});

test('signing up or resetting never reveals who has an account', async () => {
  const taken = await begin('/auth/signup', person('asha@x.test'));
  await settle(1);
  assert.deepEqual([taken.r.status, taken.r.body], [200, { sent: true }]);
  assert.match(inbox[0].subject, /already have/);
  assert.equal((await login('asha@x.test', 'password123')).status, 200, 'the real password still works');
  const unknown = await begin('/auth/forgot', { email: 'nobody@x.test' });
  assert.deepEqual([unknown.r.status, unknown.r.body], [200, { sent: true }]);
  assert.equal((await unknown.me('POST', '/auth/reset', { code: '123456', password: 'whatever1' })).status, 400);
  await new Promise((r) => { setTimeout(r, 100); });
  assert.equal(inbox.length, 1, 'strangers are not emailed');
});

test('forgot password: new password works, old one and old sessions do not', async () => {
  const old = await app.login('bala');
  const { me } = await begin('/auth/forgot', { email: 'bala@x.test' });
  const code = await codeFor();
  assert.equal((await me('POST', '/auth/signup/verify', { code })).status, 400, 'a reset code cannot create an account');
  assert.equal((await me('POST', '/auth/reset', { code, password: 'short' })).status, 400);
  assert.equal((await me('POST', '/auth/reset', { code, password: 'brand-new-one' })).status, 200);
  assert.equal((await old('GET', '/auth/me')).body.user, null);
  assert.equal((await login('bala@x.test', 'password123')).status, 400);
  assert.equal((await login('bala@x.test', 'brand-new-one')).status, 200);
  await settle(2);
  assert.match(inbox[1].subject, /password was changed/);
});

test('the first admin sets a password through forgot password', async () => {
  config.adminEmail = 'owner@x.test';
  await ensureAdmin(app.db); await ensureAdmin(app.db);
  const { me } = await begin('/auth/forgot', { email: 'owner@x.test' });
  assert.equal((await me('POST', '/auth/reset', { code: await codeFor(), password: 'owner-pass-1' })).status, 200);
  const owner = app.client((await login('owner@x.test', 'owner-pass-1')).cookie);
  assert.equal((await owner('GET', '/admin/overview')).status, 200);
  config.adminEmail = '';
});

test('codes are never saved where an admin could read them', async () => {
  await begin('/auth/forgot', { email: 'chitra@x.test' });
  const code = await codeFor();
  const admin = await app.login('boss');
  assert.ok(!(await admin('GET', '/admin/emails')).text.includes(code));
  assert.ok(!JSON.stringify(await app.db.query('SELECT * FROM email_checks')).includes(`"${code}"`));
});

test('booking emails are sent right away, once, and retried if the mailbox is down', async () => {
  broken = true;
  const patient = await app.login('chitra');
  assert.equal((await patient('POST', '/appointments', { doctorId: app.doctors.instant, date: TUESDAY, start: 540 })).status, 200);
  const status = async () => (await app.db.query('SELECT status, attempts FROM emails ORDER BY id DESC LIMIT 1'))[0];
  for (let i = 0; i < 100 && (await status()).attempts < 1; i += 1) await new Promise((r) => { setTimeout(r, 20); });
  assert.deepEqual(await status(), { status: 'queued', attempts: 1 });
  broken = false;
  await app.db.query('UPDATE emails SET next_try_at = now()');
  await Promise.all([sendQueuedEmails(app.db), sendQueuedEmails(app.db)]);
  assert.equal((await status()).status, 'sent');
  assert.equal(inbox.length, 1);
  assert.match(inbox[0].subject, /^Confirmed: doc-instant/);
});

test('too many codes for one address are refused; production without email says so', async () => {
  const strict = await startApp({ loginLimit: 1000, codeLimit: 2 });
  const statuses = [];
  for (let i = 0; i < 3; i += 1) statuses.push((await strict.client()('POST', '/auth/forgot', { email: 'asha@x.test' })).status);
  assert.deepEqual(statuses, [200, 200, 429]);
  setTransport(null);
  const local = await strict.client()('POST', '/auth/forgot', { email: 'bala@x.test' });
  assert.match(local.body.devCode, /^\d{6}$/);
  config.production = true;
  const live = await strict.client()('POST', '/auth/forgot', { email: 'dev@x.test' });
  config.production = false;
  assert.equal(live.status, 503);
  assert.equal(live.body.devCode, undefined);
  await strict.stop();
});
