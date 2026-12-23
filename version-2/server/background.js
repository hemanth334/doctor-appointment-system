import { waitUntil } from '@vercel/functions';
import { expireRequests, sendReminders } from './appointments.js';
import { config } from './config.js';
import { announceChange } from './events.js';
import { sendQueuedEmails } from './mail.js';

/** Runs work after the reply has gone out. On Vercel the function must be told to stay awake for it. */
export function later(work) {
  const promise = work().catch((err) => console.error('Background work failed:', err.message));
  if (config.hosted) waitUntil(promise);
}

export async function closeStaleRequests(db) {
  if (await expireRequests(db)) announceChange();
}
export const tidyUp = (db) => Promise.all([
  db.query('DELETE FROM sessions WHERE expires_at < now()'),
  db.query("DELETE FROM email_checks WHERE expires_at < now() - interval '1 day'"),
  db.query('DELETE FROM rate_limits WHERE reset_at < now()'),
]);
export async function dailyJobs(db) {
  await closeStaleRequests(db);
  await sendReminders(db);
  await sendQueuedEmails(db);
  await tidyUp(db);
}
