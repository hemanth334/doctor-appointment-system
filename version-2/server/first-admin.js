import { randomBytes } from 'node:crypto';
import { hashPassword } from './auth.js';
import { config } from './config.js';

/**
 * Creates the admin named in ADMIN_EMAIL. Its password is random and thrown away: the owner
 * picks their own with "Forgot password", which also proves the address is theirs.
 */
export async function ensureAdmin(db) {
  if (!config.adminEmail) return;
  const [made] = await db.query(
    `INSERT INTO users (name, email, password_hash, role) VALUES ('Clinic admin', $1, $2, 'admin')
     ON CONFLICT (email) DO NOTHING RETURNING id`, [config.adminEmail, await hashPassword(randomBytes(32).toString('hex'))]);
  if (made) console.log('Created the admin account. Use "Forgot password" to choose its password.');
}
