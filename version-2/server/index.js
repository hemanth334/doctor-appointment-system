import { createApp } from './app.js';
import { sendReminders } from './appointments.js';
import { closeStaleRequests, tidyUp } from './background.js';
import { config } from './config.js';
import { LOCAL_DIR, openDb } from './db.js';
import { closeStreams } from './events.js';
import { ensureAdmin } from './first-admin.js';
import { sendQueuedEmails } from './mail.js';
import { seedDemo } from './seed.js';

const db = await openDb({ url: config.databaseUrl, dir: LOCAL_DIR });

const [{ n: userCount }] = await db.query('SELECT count(*)::int AS n FROM users');
if (userCount === 0 && config.demo) {
  await seedDemo(db);
  console.log('Added sample doctors, patients and bookings.');
}
await ensureAdmin(db);

const server = createApp(db).listen(config.port, config.host, (err) => {
  if (err) { console.error(`Could not start on port ${config.port}: ${err.message}`); process.exit(1); }
  console.log(`CareToken server: http://localhost:${config.port}`);
});

const every = (seconds, job) => {
  const run = () => job().catch((err) => console.error('Background job failed:', err));
  run();
  return setInterval(run, seconds * 1000);
};
const jobs = [
  every(15, () => sendQueuedEmails(db)),
  every(60, () => closeStaleRequests(db)),
  every(300, () => sendReminders(db)),
  every(3600, () => tidyUp(db)),
];

const stop = () => {
  jobs.forEach(clearInterval);
  closeStreams();
  server.close(async () => { await db.close(); process.exit(0); });
  setTimeout(() => process.exit(1), 5000).unref();
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
