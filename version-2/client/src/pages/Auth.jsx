import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { api, homeFor, useAction, useApp } from '../lib.js';
import { Field } from '../ui.jsx';

const DEMO = [['patient', 'Patient', "Has a token in today's queue"], ['doctor', 'Doctor with a queue', 'Calls the next token'], ['approvals', 'Doctor who approves', 'Has requests waiting'], ['admin', 'Clinic admin', 'Doctors, bookings and reports']];

/** The first thing anyone sees: the clinic's front door. Nothing else opens until you are in. */
export default function Auth({ mode = 'login' }) {
  const { user, config } = useApp();
  const { pathname, search } = useLocation();
  const [params] = useSearchParams();
  const asked = params.get('next') || (['/', '/login', '/signup', '/forgot', '/signup/code', '/forgot/code'].includes(pathname) ? '' : pathname + search);
  // Only ever go to a page of this app, never to another site.
  const next = /^\/(?![/\\])/.test(asked) ? asked : '';
  if (user) return <Navigate to={user.role === 'patient' && next ? next : homeFor(user)} replace />;
  const link = (to) => `${to}${next ? `?next=${encodeURIComponent(next)}` : ''}`;
  const View = { login: LogIn, signup: SignUp, forgot: Forgot, 'signup-code': Code, 'forgot-code': Code }[mode];
  return (
    <div className="landing">
      <section className="welcome">
        <h1>Book the doctor, not the whole morning.</h1>
        <p>See every free time at the clinic, take a token, and follow the queue from home.</p>
      </section>
      <div className="door"><View key={mode} link={link} purpose={mode === 'signup-code' ? 'signup' : 'reset'} /></div>
      {config.demo && mode === 'login' && <Demo />}
    </div>
  );
}

/** Runs a form's request, keeps its error beside the form, then reloads who is logged in. */
function useForm() {
  const { refresh, toast } = useApp();
  const [run, busy] = useAction();
  const [error, setError] = useState('');
  const send = (path, body, done) => run(async () => {
    setError('');
    let result;
    try { result = await api('POST', path, body); } catch (err) { setError(err.message); return; }
    if (done) done(result);
    else await refresh();
  });
  return { send, busy, error, toast, problem: error && <p className="warn" role="alert">{error}</p> };
}

function LogIn({ link }) {
  const { send, busy, problem } = useForm();
  const [form, setForm] = useState({ email: '', password: '' });
  const set = (e) => setForm({ ...form, [e.target.name]: e.target.value });
  return (
    <form onSubmit={(e) => { e.preventDefault(); send('/auth/login', form); }}>
      <h2>Log in</h2>
      <Field label="Email"><input name="email" type="email" required autoComplete="email" value={form.email} onChange={set} /></Field>
      <Field label="Password"><input name="password" type="password" required autoComplete="current-password" value={form.password} onChange={set} /></Field>
      {problem}
      <button className="btn primary wide" disabled={busy}>Log in</button>
      <p className="between"><Link to={link('/signup')}>Create an account</Link><Link to={link('/forgot')} state={{ email: form.email }}>Forgot password</Link></p>
    </form>
  );
}

function SignUp({ link }) {
  const { send, busy, problem } = useForm();
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: '', email: '', phone: '', password: '' });
  const set = (e) => setForm({ ...form, [e.target.name]: e.target.value });
  return (
    <form onSubmit={(e) => { e.preventDefault(); send('/auth/signup', form, (r) => navigate(link('/signup/code'), { state: { email: form.email, devCode: r.devCode } })); }}>
      <h2>Create your account</h2>
      <Field label="Full name"><input name="name" required minLength={2} maxLength={80} autoComplete="name" value={form.name} onChange={set} /></Field>
      <Field label="Email" hint="We'll send a code here to check it's really you."><input name="email" type="email" required autoComplete="email" value={form.email} onChange={set} /></Field>
      <Field label="Phone (optional)" hint="So the clinic can call you if plans change."><input name="phone" type="tel" autoComplete="tel" value={form.phone} onChange={set} /></Field>
      <Field label="Password" hint="At least 8 characters."><input name="password" type="password" required minLength={8} autoComplete="new-password" value={form.password} onChange={set} /></Field>
      {problem}
      <button className="btn primary wide" disabled={busy}>Email me a code</button>
      <p>Already have an account? <Link to={link('/login')}>Log in</Link></p>
    </form>
  );
}

function Forgot({ link }) {
  const { send, busy, problem } = useForm();
  const navigate = useNavigate();
  const [email, setEmail] = useState(useLocation().state?.email || '');
  return (
    <form onSubmit={(e) => { e.preventDefault(); send('/auth/forgot', { email }, (r) => navigate(link('/forgot/code'), { state: { email, devCode: r.devCode } })); }}>
      <h2>Forgot password</h2>
      <p>Enter your account's email. We'll send a code so you can choose a new password.</p>
      <Field label="Email"><input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
      {problem}
      <button className="btn primary wide" disabled={busy}>Email me a code</button>
      <p><Link to={link('/login')}>Back to log in</Link></p>
    </form>
  );
}

function Code({ link, purpose }) {
  const { send, busy, problem, toast } = useForm();
  const { state } = useLocation(); // kept by the browser, so it survives switching to the mail app
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [devCode, setDevCode] = useState(state?.devCode);
  const [wait, setWait] = useState(60);
  const signup = purpose === 'signup';
  useEffect(() => {
    if (!wait) return undefined;
    const timer = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);
  const start = link(signup ? '/signup' : '/forgot');
  if (!state?.email) return <Navigate to={start} replace />;
  return (
    <form onSubmit={(e) => { e.preventDefault(); send(signup ? '/auth/signup/verify' : '/auth/reset', signup ? { code } : { code, password }); }}>
      <h2>{signup ? 'Check your email' : 'Choose a new password'}</h2>
      <p>{signup ? 'We sent a 6-digit code to ' : 'If there is an account for this email, a 6-digit code is on its way to '}<strong className="wrap">{state.email}</strong>. It works for 10 minutes. Look in spam if you can't see it.</p>
      {devCode && <p className="test-note">Email isn't connected on this computer yet, so here is the code: <strong>{devCode}</strong></p>}
      <Field label="Code"><input className="code" required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} title="6 digits" autoFocus value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} /></Field>
      {!signup && <Field label="New password" hint="At least 8 characters. Other devices will be logged out."><input type="password" required minLength={8} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>}
      {problem}
      <button className="btn primary wide" disabled={busy}>{signup ? 'Create account' : 'Save new password'}</button>
      <p className="between"><Link to={start}>Change email</Link>
        <button type="button" className="link" disabled={busy || wait > 0} onClick={() => send('/auth/resend', undefined, (r) => { setWait(60); setCode(''); setDevCode(r.devCode); toast('New code sent'); })}>{wait ? `Send again in ${wait}s` : 'Send a new code'}</button></p>
    </form>
  );
}

function Demo() {
  const { send, busy, problem } = useForm();
  return (
    <section className="demo"><h2>Sample accounts</h2><p>Only on this computer. They never appear on the live site.</p>{problem}
      <ul>{DEMO.map(([as, label, help]) => <li key={as}><button className="demo-btn" disabled={busy} onClick={() => send('/auth/demo', { as })}><strong>{label}</strong><span>{help}</span></button></li>)}</ul>
    </section>
  );
}
