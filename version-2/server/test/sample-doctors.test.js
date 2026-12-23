import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addSampleDoctors, DOCTORS } from '../../scripts/add-sample-doctors.js';
import { startApp } from './helpers.js';

test('sample doctors are added once, are bookable and are labelled as samples', async () => {
  const app = await startApp();
  assert.equal(await addSampleDoctors(app.db), DOCTORS.length);
  assert.equal(await addSampleDoctors(app.db), 0, 'a second run adds nobody');
  const patient = await app.login('asha');
  const names = new Set(DOCTORS.map(([name]) => name));
  const listed = (await patient('GET', '/doctors')).body.doctors.filter((d) => names.has(d.name));
  assert.equal(listed.length, DOCTORS.length);
  const [row] = await app.db.query("SELECT count(*)::int AS n FROM doctors d JOIN users u ON u.id = d.user_id WHERE u.email LIKE '%@caretoken.example' AND d.bio LIKE '%not a real doctor%' AND EXISTS (SELECT 1 FROM working_hours w WHERE w.doctor_id = d.id)");
  assert.equal(row.n, DOCTORS.length);
  await app.stop();
});
