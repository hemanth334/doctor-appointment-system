import { createApp } from '../app.js';
import { hashPassword } from '../auth.js';
import { openDb } from '../db.js';
import { setClock } from '../time.js';

// Monday 5 January 2026, 10:00 in India.
export const MONDAY = '2026-01-05';
export const TUESDAY = '2026-01-06';
export const at = (date, time) => setClock(() => new Date(`${date}T${time}:00+05:30`));

let hash;
/** A running app on its own in-memory database, with one doctor of each kind. */
export async function startApp(options = { loginLimit: 1000 }) {
  at(MONDAY, '10:00');
  hash ??= await hashPassword('password123');
  const db = await openDb({ url: process.env.TEST_DATABASE_URL });
  const server = createApp(db, options).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}/api`;

  const addUser = async (name, role) => (await db.query(
    'INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, $4) RETURNING id', [name, `${name.toLowerCase()}@x.test`, hash, role]))[0].id;
  const doctors = {};
  for (const mode of ['instant', 'approval', 'walkin']) {
    const [{ id }] = await db.query(
      `INSERT INTO doctors (user_id, specialization, experience, fee, booking_mode, offers_video, daily_capacity)
       VALUES ($1, 'General', 5, 500, $2, $3, 3) RETURNING id`, [await addUser(`doc-${mode}`, 'doctor'), mode, mode === 'instant']);
    for (const d of [1, 2, 3]) await db.query('INSERT INTO working_hours (doctor_id, weekday, start_min, end_min) VALUES ($1, $2, 540, 720)', [id, d]);
    doctors[mode] = id;
  }
  for (const n of ['asha', 'bala', 'chitra', 'dev']) await addUser(n, 'patient');
  await addUser('boss', 'admin');

  const client = (cookie = '') => async (method, path, body) => {
    const res = await fetch(base + path, {
      method, headers: { cookie, ...(body && { 'content-type': 'application/json' }) }, body: body && JSON.stringify(body),
    });
    const text = await res.text();
    let json; try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, body: json, text, cookie: res.headers.get('set-cookie')?.split(';')[0], headers: res.headers };
  };
  const login = async (name) => {
    const r = await client()('POST', '/auth/login', { email: `${name}@x.test`, password: 'password123' });
    if (r.status !== 200) throw new Error(`login failed: ${r.text}`);
    return client(r.cookie);
  };
  return { db, base, doctors, client, login, stop: async () => { server.closeAllConnections(); server.close(); await db.close(); } };
}
