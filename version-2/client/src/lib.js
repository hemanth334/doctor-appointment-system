import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

export async function api(method, path, body) {
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body && JSON.stringify(body),
    });
  } catch { throw new Error("Can't reach the clinic's server. Check your connection and try again."); }
  const data = await res.json().catch(() => null);
  if (res.status === 401) window.dispatchEvent(new Event('caretoken-logged-out'));
  if (!res.ok || !data) throw new Error(data?.error || "Can't reach the clinic's server. Try again in a moment.");
  return data;
}

export const AppContext = createContext(null);
export const useApp = () => useContext(AppContext);

const CHANGE = 'caretoken-change';
const CHECK_SECONDS = 8;
/**
 * Keeps open pages current while they are visible. One long-running server can push changes;
 * the hosted site runs as many short-lived copies, so there the page asks every few seconds.
 */
export function useLiveStream(config) {
  const on = Boolean(config);
  const live = Boolean(config?.live);
  useEffect(() => {
    if (!on) return undefined;
    if (!live) {
      const check = () => { if (!document.hidden) window.dispatchEvent(new Event(CHANGE)); };
      const timer = setInterval(check, CHECK_SECONDS * 1000);
      document.addEventListener('visibilitychange', check);
      return () => { clearInterval(timer); document.removeEventListener('visibilitychange', check); };
    }
    let source;
    let retry;
    const tell = () => window.dispatchEvent(new Event(CHANGE));
    const sync = () => {
      clearTimeout(retry);
      source?.close();
      source = null;
      if (document.hidden) return;
      source = new EventSource('/api/events');
      source.onopen = tell; // also covers anything missed while disconnected
      source.onmessage = tell;
      // Browsers reconnect after a dropped line, but give up after an error page.
      source.onerror = () => { if (source?.readyState === EventSource.CLOSED) { clearTimeout(retry); retry = setTimeout(sync, 3000); } };
    };
    sync();
    document.addEventListener('visibilitychange', sync);
    return () => { document.removeEventListener('visibilitychange', sync); clearTimeout(retry); source?.close(); };
  }, [on, live]);
}

/** Loads data and reloads it whenever a booking changes anywhere. */
export function useData(path) {
  const [state, setState] = useState({ path, data: null, error: '' });
  const latest = useRef(0);
  const reload = useCallback(async () => {
    const turn = ++latest.current;
    try {
      const data = await api('GET', path);
      if (turn === latest.current) setState({ path, data, error: '' });
    } catch (err) {
      if (turn === latest.current) setState((s) => ({ path, data: s.path === path ? s.data : null, error: err.message }));
    }
  }, [path]);
  useEffect(() => {
    let timer;
    const soon = () => { clearTimeout(timer); timer = setTimeout(reload, 150); };
    reload();
    window.addEventListener(CHANGE, soon);
    return () => { latest.current += 1; clearTimeout(timer); window.removeEventListener(CHANGE, soon); };
  }, [reload]);
  return state.path === path ? { ...state, reload } : { data: null, error: '', reload };
}

/** Runs an action once at a time and reports the result. */
export function useAction() {
  const { toast } = useApp();
  const [busy, setBusy] = useState(false);
  const run = async (work, success) => {
    if (busy) return false;
    setBusy(true);
    try {
      const result = await work();
      if (success) toast(success);
      return result ?? true;
    } catch (err) {
      toast(err.message, true);
      return false;
    } finally { setBusy(false); }
  };
  return [run, busy];
}

const fmt = (options) => {
  const f = new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', ...options });
  return (date) => f.format(new Date(`${date}T00:00:00Z`));
};
export const longDate = fmt({ weekday: 'long', day: 'numeric', month: 'long' });
export const shortDate = fmt({ weekday: 'short', day: 'numeric', month: 'short' });
export const dayName = fmt({ weekday: 'short' });
export const dayNumber = fmt({ day: 'numeric' });
export const dayMonth = fmt({ day: 'numeric', month: 'short' });
export function addDays(date, n) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export const relativeDay = (date, today, format = shortDate) => (
  date === today ? 'Today' : date === addDays(today, 1) ? 'Tomorrow' : format(date));
export function time(min) {
  const h = Math.floor(min / 60);
  return `${h % 12 || 12}:${String(min % 60).padStart(2, '0')} ${h % 24 < 12 ? 'am' : 'pm'}`;
}
export const rupees = (n) => `₹${n.toLocaleString('en-IN')}`;
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export const MODES = {
  instant: { label: 'Book instantly', help: 'Patients pick a free time and it is confirmed straight away.' },
  approval: { label: 'Doctor confirms', help: 'Patients ask for a time and you accept or decline.' },
  walkin: { label: 'Walk-in token', help: 'Patients pick a day and get a queue number.' },
};
export const STATUS = {
  pending: 'Waiting for doctor', confirmed: 'Confirmed', in_progress: 'In the room', completed: 'Finished',
  cancelled: 'Cancelled', rejected: 'Not accepted', no_show: 'Missed',
};
export const homeFor = (user) => ({ doctor: '/desk', admin: '/admin' }[user?.role] || '/');
