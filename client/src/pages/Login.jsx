import { useEffect, useState } from 'react';
import { api } from '../api.js';

export default function Login({ onSignIn }) {
  const [users, setUsers] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(null);

  useEffect(() => {
    api.users().then((r) => setUsers(r.users)).catch((e) => setError(e.message));
  }, []);

  const pick = async (id) => {
    setBusy(id);
    setError('');
    try {
      await onSignIn(id);
    } catch (e) {
      setError(e.message);
      setBusy(null);
    }
  };

  return (
    <main className="login">
      <div className="login-card">
        <h1><span className="brand-mark" aria-hidden>▤</span> Ajaia Docs</h1>
        <p className="muted">
          Demo sign-in: choose a seeded account. To test sharing, open the app in a second browser
          (or a private window) and sign in as someone else.
        </p>
        <ul className="user-picker">
          {users.map((u) => (
            <li key={u.id}>
              <button className="user-option" onClick={() => pick(u.id)} disabled={busy !== null}>
                <span className="avatar">{u.name[0]}</span>
                <span>
                  <strong>{u.name}</strong>
                  <span className="muted small">{u.email}</span>
                </span>
                {busy === u.id && <span className="muted small">Signing in…</span>}
              </button>
            </li>
          ))}
        </ul>
        {error && <p className="error">{error}</p>}
      </div>
    </main>
  );
}
