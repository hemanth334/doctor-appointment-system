import { createHash } from 'node:crypto';
import { fail } from './errors.js';

// Keys are hashed so the table never holds email or network addresses.
const hashed = (key) => createHash('sha256').update(key).digest('hex');

/** Counts one try and refuses once there are more than `max` in the window. */
export async function countTry(db, key, max, minutes) {
  const [{ count }] = await db.query(
    `INSERT INTO rate_limits (key, count, reset_at) VALUES ($1, 1, now() + make_interval(mins => $2::int))
     ON CONFLICT (key) DO UPDATE SET
       count = CASE WHEN rate_limits.reset_at < now() THEN 1 ELSE rate_limits.count + 1 END,
       reset_at = CASE WHEN rate_limits.reset_at < now() THEN excluded.reset_at ELSE rate_limits.reset_at END
     RETURNING count`, [hashed(key), minutes]);
  if (count > max) fail(429, `Too many attempts. Wait ${minutes === 60 ? 'an hour' : `${minutes} minutes`} and try again.`);
}
/** Gives a try back, for example after a correct password. */
export const returnTry = (db, key) => db.query('UPDATE rate_limits SET count = greatest(count - 1, 0) WHERE key = $1', [hashed(key)]);
