import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, useAction, useApp } from '../lib.js';
import { Field } from '../ui.jsx';

export default function Account() {
  const { user, refresh } = useApp();
  const navigate = useNavigate();
  const [run, busy] = useAction();
  const [name, setName] = useState(user.name);
  const [phone, setPhone] = useState(user.phone);
  const [pass, setPass] = useState({ current: '', next: '' });
  return (
    <div className="narrow">
      <h1>Your account</h1><p className="muted">{user.email}</p>
      <form onSubmit={(e) => { e.preventDefault(); run(async () => { await api('PATCH', '/auth/me', { name, phone }); await refresh(); }, 'Details saved'); }}>
        <Field label="Full name"><input required minLength={2} maxLength={80} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Phone"><input type="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
        <button className="btn primary" disabled={busy}>Save details</button>
      </form>
      <form onSubmit={async (e) => { e.preventDefault(); if (await run(() => api('POST', '/auth/password', pass), 'Password changed. Other devices are logged out.')) setPass({ current: '', next: '' }); }}>
        <h2>Change password</h2>
        <Field label="Current password"><input type="password" required autoComplete="current-password" value={pass.current} onChange={(e) => setPass({ ...pass, current: e.target.value })} /></Field>
        <Field label="New password" hint="At least 8 characters."><input type="password" required minLength={8} autoComplete="new-password" value={pass.next} onChange={(e) => setPass({ ...pass, next: e.target.value })} /></Field>
        <button className="btn" disabled={busy}>Change password</button>
      </form>
      <button className="btn" disabled={busy} onClick={() => run(async () => { await api('POST', '/auth/logout'); await refresh(); navigate('/'); }, 'Logged out')}>Log out</button>
    </div>
  );
}
