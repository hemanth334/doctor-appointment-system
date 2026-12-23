import { createHash, randomBytes, randomInt } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { checkPassword, endOtherSessions, endSession, hashPassword, readCookie, requireRole, startSession } from '../auth.js';
import { later } from '../background.js';
import { config } from '../config.js';
import { fail } from '../errors.js';
import { countTry, returnTry } from '../limits.js';
import { emailIsConnected, sendDirect } from '../mail.js';
import { DEMO_LOGINS } from '../seed.js';

export const nameField = z.string().trim().min(2, 'Enter your full name.').max(80);
export const emailField = z.string().trim().toLowerCase().max(200).pipe(z.email('Enter a valid email address.'));
export const passwordField = z.string().min(8, 'Use at least 8 characters for the password.').max(200);
export const phoneField = z.string().trim().regex(/^(\+?[0-9 ]{7,16})?$/, 'Enter a valid phone number.').default('');
const codeField = z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code from the email.');

const CHECK_COOKIE = 'caretoken_check';
const CODE_MINUTES = 10;
const MAX_GUESSES = 5;
const RESEND_SECONDS = 60;
const sha256 = (s) => createHash('sha256').update(s).digest('hex');
const checkCookie = { httpOnly: true, sameSite: 'lax', secure: config.production, path: '/api/auth' };

export function authRoutes(db, { loginLimit = 20, codeLimit = 6 } = {}) {
  const router = Router();
  // Compared against when the email is unknown, so both cases take equally long.
  const dummyHash = hashPassword('not a real password');

  /** Emails a code. The reply never says whether the address has an account. */
  function deliver({ purpose, email, code, exists }) {
    if (!emailIsConnected()) return code ? { devCode: code } : {}; // only reachable outside production
    later(async () => {
      if (purpose === 'signup' && exists) {
        await sendDirect(email, 'You already have a CareToken account', 'Someone, probably you, tried to create an account with this email. You already have one, so just log in. If you forgot the password, choose "Forgot password" on the login page.\n\nIf this wasn\'t you, you can ignore this email.');
      } else if (code) {
        await sendDirect(email, `${code} is your CareToken code`, `${code} is your code to ${purpose === 'signup' ? 'finish creating your account' : 'choose a new password'}. It works for ${CODE_MINUTES} minutes.\n\nNever share it. The clinic will not ask you for it. If you didn't ask for this, you can ignore this email.`);
      }
    });
    return {};
  }
  const requireEmail = () => {
    if ((config.production || config.hosted) && !emailIsConnected()) fail(503, "The clinic's email isn't set up yet, so codes can't be sent. Contact the clinic.");
  };

  /** Starts a check. The code only works together with a secret kept in this browser's cookie. */
  async function beginCheck(req, res, purpose, email, account = {}) {
    requireEmail();
    await countTry(db, `code-ip:${req.ip}`, codeLimit * 5, 60);
    await countTry(db, `code-email:${email}`, codeLimit, 60);
    const passwordHash = account.password ? await hashPassword(account.password) : '';
    const [user] = await db.query('SELECT id FROM users WHERE email = $1', [email]);
    const token = randomBytes(32).toString('base64url');
    const code = (purpose === 'signup') !== Boolean(user) ? String(randomInt(1000000)).padStart(6, '0') : null;
    await db.query(
      `INSERT INTO email_checks (token_hash, purpose, email, name, phone, password_hash, code_hash, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, now() + interval '${CODE_MINUTES} minutes')`,
      [sha256(token), purpose, email, account.name || '', account.phone || '', passwordHash, code && sha256(`${token}:${code}`)]);
    res.cookie(CHECK_COOKIE, token, { ...checkCookie, maxAge: 60 * 60000 });
    res.json({ sent: true, ...deliver({ purpose, email, code, exists: Boolean(user) }) });
  }

  /** Uses up one guess, then returns the check if the code is right. */
  async function useCode(q, token, purpose, code) {
    const [check] = await q.query(
      `UPDATE email_checks SET attempts = attempts + 1
       WHERE token_hash = $1 AND purpose = $2 AND expires_at > now() AND attempts < ${MAX_GUESSES} RETURNING *`, [sha256(token), purpose]);
    if (!check) return { problem: 'That code has expired. Ask for a new one.' };
    if (check.code_hash !== sha256(`${token}:${code}`)) return { problem: check.attempts >= MAX_GUESSES ? 'Too many wrong codes. Ask for a new one.' : "That code isn't right. Check the email and try again." };
    return { check };
  }
  const finishCheck = (q, res, token) => {
    res.clearCookie(CHECK_COOKIE, checkCookie);
    return q.query('DELETE FROM email_checks WHERE token_hash = $1', [sha256(token)]);
  };

  router.get('/me', (req, res) => res.json({ user: req.user || null }));

  router.post('/signup', async (req, res) => {
    const body = z.object({ name: nameField, email: emailField, phone: phoneField, password: passwordField }).parse(req.body);
    await beginCheck(req, res, 'signup', body.email, body);
  });
  router.post('/signup/verify', async (req, res) => {
    const { code } = z.object({ code: codeField }).parse(req.body);
    const token = readCookie(req, CHECK_COOKIE) || '';
    const { check, problem } = await useCode(db, token, 'signup', code);
    if (problem) fail(400, problem);
    const [user] = await db.query(
      `INSERT INTO users (name, email, phone, password_hash, role) VALUES ($1, $2, $3, $4, 'patient')
       ON CONFLICT (email) DO NOTHING RETURNING id`, [check.name, check.email, check.phone, check.password_hash]);
    await finishCheck(db, res, token);
    if (!user) fail(409, 'This account is already set up. Log in instead.');
    await startSession(db, res, user.id);
    res.status(201).json({ ok: true });
  });

  router.post('/forgot', async (req, res) => {
    const { email } = z.object({ email: emailField }).parse(req.body);
    await beginCheck(req, res, 'reset', email);
  });
  router.post('/reset', async (req, res) => {
    const { code, password } = z.object({ code: codeField, password: passwordField }).parse(req.body);
    const token = readCookie(req, CHECK_COOKIE) || '';
    const { check, problem } = await useCode(db, token, 'reset', code);
    if (problem) fail(400, problem);
    const [user] = await db.query('UPDATE users SET password_hash = $2 WHERE email = $1 RETURNING id', [check.email, await hashPassword(password)]);
    await db.query('DELETE FROM sessions WHERE user_id = $1', [user.id]); // log out whoever knew the old password
    await finishCheck(db, res, token);
    await startSession(db, res, user.id);
    if (emailIsConnected()) later(() => sendDirect(check.email, 'Your CareToken password was changed', 'Your password was just changed and other devices were logged out.\n\nIf this wasn\'t you, choose "Forgot password" on the login page straight away.'));
    res.json({ ok: true });
  });

  router.post('/resend', async (req, res) => {
    requireEmail();
    const token = readCookie(req, CHECK_COOKIE) || '';
    const [check] = await db.query(
      `SELECT *, extract(epoch FROM now() - sent_at)::int AS age FROM email_checks
       WHERE token_hash = $1 AND expires_at > now() - interval '50 minutes'`, [sha256(token)]);
    if (!check) fail(400, 'This took too long. Start again.');
    if (check.age < RESEND_SECONDS) fail(429, `Wait ${RESEND_SECONDS - check.age} seconds before asking for another code.`);
    await countTry(db, `code-email:${check.email}`, codeLimit, 60);
    const code = check.code_hash ? String(randomInt(1000000)).padStart(6, '0') : null;
    await db.query(
      `UPDATE email_checks SET code_hash = $2, attempts = 0, sent_at = now(), expires_at = now() + interval '${CODE_MINUTES} minutes' WHERE token_hash = $1`,
      [sha256(token), code && sha256(`${token}:${code}`)]);
    res.json({ sent: true, ...deliver({ purpose: check.purpose, email: check.email, code, exists: !code }) });
  });

  router.post('/login', async (req, res) => {
    const { email, password } = z.object({ email: emailField, password: z.string().min(1, 'Enter your password.').max(200) }).parse(req.body);
    const keys = [`login-ip:${req.ip}`, `login-email:${email}`];
    await countTry(db, keys[0], loginLimit, 15);
    await countTry(db, keys[1], loginLimit * 2, 15);
    const [user] = await db.query('SELECT id, password_hash FROM users WHERE email = $1', [email]);
    const ok = await checkPassword(password, user?.password_hash || await dummyHash);
    if (!user || !ok) fail(400, "That email and password don't match.");
    await Promise.all(keys.map((k) => returnTry(db, k)));
    await startSession(db, res, user.id);
    res.json({ ok: true });
  });

  router.post('/demo', async (req, res) => {
    if (!config.demo) fail(404, 'Not found.');
    const { as } = z.object({ as: z.enum(Object.keys(DEMO_LOGINS)) }).parse(req.body);
    const [user] = await db.query('SELECT id FROM users WHERE email = $1', [DEMO_LOGINS[as]]);
    if (!user) fail(404, 'The demo accounts are missing. Run "npm run reset-demo".');
    await startSession(db, res, user.id);
    res.json({ ok: true });
  });

  router.post('/logout', async (req, res) => { await endSession(db, req, res); res.json({ ok: true }); });

  router.patch('/me', requireRole(), async (req, res) => {
    const body = z.object({ name: nameField, phone: phoneField }).parse(req.body);
    await db.query('UPDATE users SET name = $2, phone = $3 WHERE id = $1', [req.user.id, body.name, body.phone]);
    res.json({ ok: true });
  });

  router.post('/password', requireRole(), async (req, res) => {
    const { current, next } = z.object({ current: z.string().max(200), next: passwordField }).parse(req.body);
    const key = `password:${req.user.id}`;
    await countTry(db, key, 10, 15);
    const [row] = await db.query('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
    if (!await checkPassword(current, row.password_hash)) fail(400, 'Your current password is not right.');
    await returnTry(db, key);
    await db.query('UPDATE users SET password_hash = $2 WHERE id = $1', [req.user.id, await hashPassword(next)]);
    await endOtherSessions(db, req);
    res.json({ ok: true });
  });
  return router;
}
