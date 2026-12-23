import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { config } from './config.js';
import { fail } from './errors.js';

const scrypt = promisify(scryptCb);
const COOKIE = 'caretoken_session';
const SESSION_DAYS = 7;
const sha256 = (s) => createHash('sha256').update(s).digest('hex');

export async function hashPassword(password) {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await scrypt(password, salt, 64)).toString('hex')}`;
}
export async function checkPassword(password, stored) {
  const [salt, hash] = stored.split(':');
  return timingSafeEqual(await scrypt(password, Buffer.from(salt, 'hex'), 64), Buffer.from(hash, 'hex'));
}

const cookieOptions = { httpOnly: true, sameSite: 'lax', secure: config.production, path: '/' };
export const readCookie = (req, name) => req.headers.cookie?.split(/;\s*/)
  .find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1);
const readToken = (req) => readCookie(req, COOKIE);

export async function startSession(db, res, userId) {
  const token = randomBytes(32).toString('base64url');
  // Only a hash is stored, so a leaked database can't be used to sign in.
  await db.query(
    `INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + interval '${SESSION_DAYS} days')`,
    [sha256(token), userId]);
  res.cookie(COOKIE, token, { ...cookieOptions, maxAge: SESSION_DAYS * 86400000 });
}
export async function endSession(db, req, res) {
  const token = readToken(req);
  if (token) await db.query('DELETE FROM sessions WHERE token_hash = $1', [sha256(token)]);
  res.clearCookie(COOKIE, cookieOptions);
}
export const endOtherSessions = (db, req) => db.query(
  'DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2', [req.user.id, sha256(readToken(req))]);

export const loadUser = (db) => async (req, _res, next) => {
  const token = readToken(req);
  if (token) {
    [req.user] = await db.query(
      `SELECT u.id, u.name, u.email, u.phone, u.role, d.id AS doctor_id
       FROM sessions s JOIN users u ON u.id = s.user_id LEFT JOIN doctors d ON d.user_id = u.id
       WHERE s.token_hash = $1 AND s.expires_at > now()`, [sha256(token)]);
  }
  next();
};
export const requireRole = (...roles) => (req, _res, next) => {
  if (!req.user) fail(401, 'Log in to continue.');
  if (roles.length && !roles.includes(req.user.role)) fail(403, "Your account can't do that.");
  next();
};
