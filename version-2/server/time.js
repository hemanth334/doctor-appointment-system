import { config } from './config.js';

export const SLOT_MINUTES = 30;
export const BOOKING_DAYS = 14;

let clock = () => new Date();
/** Tests use this to pin the time. */
export const setClock = (fn) => { clock = fn; };

function parts(instant) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: config.timeZone, hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).formatToParts(instant).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) };
}

/** Today's date and the minutes since midnight, at the clinic. */
export const clinicNow = () => parts(clock());

export function addDays(date, n) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export const weekday = (date) => new Date(`${date}T00:00:00Z`).getUTCDay();
export const isRealDate = (s) => {
  const d = new Date(`${s}T00:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s);
};

/** The instant at which a clinic date and time happens. */
export function toInstant(date, minutes) {
  const guess = new Date(`${date}T00:00:00Z`).getTime() + minutes * 60000;
  const seen = parts(new Date(guess));
  const seenMs = new Date(`${seen.date}T00:00:00Z`).getTime() + seen.minutes * 60000;
  return new Date(guess - (seenMs - guess));
}

export function formatTime(min) {
  const h = Math.floor(min / 60);
  return `${h % 12 || 12}:${String(min % 60).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
}
export const formatDate = (date) => new Intl.DateTimeFormat('en-IN', {
  timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long',
}).format(new Date(`${date}T00:00:00Z`));
