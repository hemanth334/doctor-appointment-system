import nodemailer from 'nodemailer';
import { config } from './config.js';
import { formatDate, formatTime } from './time.js';

const { gmailUser, gmailAppPassword } = config;
const from = `CareToken <${gmailUser}>`;
let transport = gmailUser && gmailAppPassword
  ? nodemailer.createTransport({ service: 'gmail', auth: { user: gmailUser, pass: gmailAppPassword }, connectionTimeout: 10000, socketTimeout: 20000 })
  : null;
export const emailIsConnected = () => transport !== null;
/** Tests swap in a pretend mailbox. */
export const setTransport = (t) => { transport = t; };
const MAX_ATTEMPTS = 5;

const when = (a) => (a.queue_no !== null
  ? `${formatDate(a.date)}, token ${a.queue_no}`
  : `${formatDate(a.date)} at ${formatTime(a.start_min)}`);

// Emails never include the reason for the visit or the doctor's notes.
const templates = {
  requested: (a) => [`Request sent to ${a.doctor_name}`, `You asked to see ${a.doctor_name} on ${when(a)}. We'll email you when the doctor replies.`],
  confirmed: (a) => [`Confirmed: ${a.doctor_name}, ${when(a)}`, `Your appointment with ${a.doctor_name} is confirmed for ${when(a)}.`],
  rejected: (a) => [`${a.doctor_name} can't see you at that time`, `Your request for ${when(a)} was not accepted. ${a.status_note} You can pick another time in CareToken.`],
  cancelled: (a) => [`Cancelled: ${a.doctor_name}, ${when(a)}`, `The appointment with ${a.doctor_name} on ${when(a)} is cancelled. ${a.payment_status === 'refunded' ? 'Your payment is marked as refunded.' : ''}`],
  moved: (a) => [`Moved: ${a.doctor_name}, ${when(a)}`, a.status === 'pending'
    ? `You asked to move your appointment with ${a.doctor_name} to ${when(a)}. We'll email you when the doctor replies.`
    : `Your appointment with ${a.doctor_name} is now on ${when(a)}.`],
  reminder: (a) => [`Reminder: ${a.doctor_name}, ${when(a)}`, `This is a reminder of your appointment with ${a.doctor_name} on ${when(a)}. If you can't come, please cancel in CareToken so someone else can have the place.`],
};

/** Saves an email in the same transaction as the change it is about. */
export async function queueEmail(q, kind, appt) {
  const [subject, body] = templates[kind](appt);
  await q.query('INSERT INTO emails (recipient, subject, body, status) VALUES ($1, $2, $3, $4)',
    [appt.patient_email, subject, `Hello ${appt.patient_name},\n\n${body.trim()}\n\nCareToken`,
      transport ? 'queued' : 'not_sent']);
}

export async function sendQueuedEmails(db) {
  if (!transport) return;
  // Claiming moves the next try five minutes on, so another copy of the server skips these.
  const claimed = await db.query(
    `UPDATE emails SET attempts = attempts + 1, next_try_at = now() + interval '5 minutes'
     WHERE id IN (SELECT id FROM emails WHERE status = 'queued' AND next_try_at <= now() ORDER BY id LIMIT 10 FOR UPDATE SKIP LOCKED)
     RETURNING *`);
  for (const mail of claimed) {
    try {
      await transport.sendMail({ from, to: mail.recipient, subject: mail.subject, text: mail.body });
      await db.query("UPDATE emails SET status = 'sent' WHERE id = $1", [mail.id]);
    } catch (err) {
      console.error(`Email ${mail.id} failed:`, err.message);
      if (mail.attempts >= MAX_ATTEMPTS) await db.query("UPDATE emails SET status = 'failed' WHERE id = $1", [mail.id]);
    }
  }
}

/** Security emails go straight out and are never saved, so nobody can read a code in the admin area. */
export const sendDirect = (to, subject, text) => transport.sendMail({ from, to, subject, text: `${text}\n\nCareToken` });
