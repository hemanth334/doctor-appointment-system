import { CalendarCheck, ChartColumn, CircleUser, Moon, Stethoscope, Sun, Ticket } from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { api, AppContext, homeFor, useApp, useLiveStream } from './lib.js';
import Account from './pages/Account.jsx';
import Appointments from './pages/Appointments.jsx';
import Auth from './pages/Auth.jsx';
import Doctor from './pages/Doctor.jsx';
import Doctors from './pages/Doctors.jsx';
import Home from './pages/Home.jsx';

const Desk = lazy(() => import('./pages/Desk.jsx'));
const Admin = lazy(() => import('./pages/Admin.jsx'));

function Only({ role, children }) {
  const { user } = useApp();
  if (user.role !== role) return <Navigate to={homeFor(user)} replace />;
  return children;
}

function ThemeButton() {
  const [theme, setTheme] = useState(document.documentElement.dataset.theme);
  const next = theme === 'dark' ? 'light' : 'dark';
  return (
    <button className="icon-btn" aria-label={`Use ${next} theme`} onClick={() => {
      document.documentElement.dataset.theme = next;
      try { localStorage.setItem('theme', next); } catch { /* storage blocked */ }
      setTheme(next);
    }}>{theme === 'dark' ? <Sun size={20} /> : <Moon size={20} />}</button>
  );
}

export default function App() {
  const [session, setSession] = useState(null);
  const [failed, setFailed] = useState('');
  const [note, setNote] = useState(null);
  const timer = useRef();
  const location = useLocation();
  useLiveStream(session?.user ? session.config : null);

  const toast = useCallback((text, bad = false) => {
    clearTimeout(timer.current);
    setNote({ text, bad });
    timer.current = setTimeout(() => setNote(null), bad ? 7000 : 4000);
  }, []);
  const refresh = useCallback(async () => {
    try {
      const [{ user }, config] = await Promise.all([api('GET', '/auth/me'), api('GET', '/config')]);
      setSession({ user, config });
      setFailed('');
      return user;
    } catch (err) { setFailed(err.message); return null; }
  }, []);
  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => { // a session that ended elsewhere brings you back to the login page
    window.addEventListener('caretoken-logged-out', refresh);
    return () => window.removeEventListener('caretoken-logged-out', refresh);
  }, [refresh]);
  // If the server is still starting, keep trying quietly.
  useEffect(() => {
    if (session || !failed) return undefined;
    const again = setInterval(refresh, 2000);
    return () => clearInterval(again);
  }, [session, failed, refresh]);
  useEffect(() => { window.scrollTo(0, 0); }, [location.pathname]);
  const value = useMemo(() => session && { ...session, refresh, toast }, [session, refresh, toast]);

  if (!value) return <main className="page"><div className="empty">{failed ? <><p>{failed}</p><button className="btn" onClick={refresh}>Try again</button></> : <p role="status">Loading</p>}</div></main>;

  const { user } = value;
  const links = user?.role === 'doctor' ? [['/desk', 'My desk', CalendarCheck]]
    : user?.role === 'admin' ? [['/admin', 'Clinic', ChartColumn], ['/doctors', 'Doctors', Stethoscope]]
      : [['/', 'Free times', Ticket], ['/doctors', 'Doctors', Stethoscope], ['/appointments', 'Appointments', CalendarCheck]];

  return (
    <AppContext value={value}>
      <a className="skip" href="#main">Skip to content</a>
      <header className="top">
        <Link to={user && user.role !== 'patient' ? homeFor(user) : '/'} className="brand"><img src="/icon.svg" alt="" width="30" height="30" />CareToken</Link>
        {user && <nav aria-label="Main" className="nav">
          {[...links, ['/account', 'Account', CircleUser]].map(([to, label, Icon]) => (
            <NavLink key={to} to={to} end={to === '/'}><Icon size={20} aria-hidden /><span>{label}</span></NavLink>
          ))}
        </nav>}
        <ThemeButton />
      </header>
      <main id="main" className="page" tabIndex={-1}>
        <Suspense fallback={<div className="loading" role="status">Loading</div>}>
          {!user ? (
            <Routes>
              <Route path="/signup" element={<Auth mode="signup" />} />
              <Route path="/signup/code" element={<Auth mode="signup-code" />} />
              <Route path="/forgot" element={<Auth mode="forgot" />} />
              <Route path="/forgot/code" element={<Auth mode="forgot-code" />} />
              <Route path="*" element={<Auth />} />
            </Routes>
          ) : <Routes>
            <Route path="/" element={<Only role="patient"><Home /></Only>} />
            <Route path="/doctors" element={<Doctors />} />
            <Route path="/doctors/:id" element={<Doctor />} />
            {['/login', '/signup', '/signup/code', '/forgot', '/forgot/code'].map((path) => <Route key={path} path={path} element={<Auth />} />)}
            <Route path="/appointments" element={<Only role="patient"><Appointments /></Only>} />
            <Route path="/account" element={<Account />} />
            <Route path="/desk" element={<Only role="doctor"><Desk /></Only>} />
            <Route path="/admin" element={<Only role="admin"><Admin /></Only>} />
            <Route path="*" element={<div className="empty"><h1>This page doesn't exist</h1><Link className="btn" to="/">Go to the first page</Link></div>} />
          </Routes>}
        </Suspense>
      </main>
      <div className="toast-area" role="status" aria-live="polite">{note && <div className={note.bad ? 'toast bad' : 'toast'}>{note.text}</div>}</div>
    </AppContext>
  );
}
