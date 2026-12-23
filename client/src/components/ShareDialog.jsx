import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';

export default function ShareDialog({ doc, onClose, onSharesChange }) {
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('editor');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [users, setUsers] = useState([]);
  const dialog = useRef(null);
  const emailInput = useRef(null);

  useEffect(() => {
    dialog.current?.showModal();
    emailInput.current?.focus(); // showModal would otherwise focus the close button
    api.users().then((r) => setUsers(r.users)).catch(() => {});
  }, []);

  const run = async (fn) => {
    setBusy(true);
    setError('');
    try {
      const { shares } = await fn();
      onSharesChange(shares);
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const submit = async (e) => {
    e.preventDefault();
    if (await run(() => api.share(doc.id, email, role))) setEmail('');
  };

  const suggestions = users.filter(
    (u) => u.id !== doc.owner.id && !doc.shares.some((s) => s.user_id === u.id),
  );

  return (
    <dialog ref={dialog} className="dialog" onClose={onClose} aria-labelledby="share-title">
      <div className="dialog-head">
        <h2 id="share-title">Share “{doc.title}”</h2>
        <button className="btn btn-ghost" onClick={() => dialog.current.close()} aria-label="Close">✕</button>
      </div>

      <form className="share-form" onSubmit={submit}>
        <input
          type="email"
          placeholder="Email, e.g. bob@ajaia.test"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          list="share-users"
          required
          ref={emailInput}
        />
        <datalist id="share-users">
          {suggestions.map((u) => <option key={u.id} value={u.email}>{u.name}</option>)}
        </datalist>
        <select value={role} onChange={(e) => setRole(e.target.value)} aria-label="Access level">
          <option value="editor">Can edit</option>
          <option value="viewer">Can view</option>
        </select>
        <button className="btn btn-primary" disabled={busy}>Share</button>
      </form>
      {error && <p className="error" role="alert">{error}</p>}

      <h3 className="small muted">People with access</h3>
      <ul className="share-list">
        <li>
          <span className="avatar">{doc.owner.name[0]}</span>
          <span className="share-who">{doc.owner.name}<span className="muted small">{doc.owner.email}</span></span>
          <span className="muted small">Owner</span>
        </li>
        {doc.shares.map((s) => (
          <li key={s.user_id}>
            <span className="avatar">{s.name[0]}</span>
            <span className="share-who">{s.name}<span className="muted small">{s.email}</span></span>
            <select
              value={s.role}
              disabled={busy}
              aria-label={`Access level for ${s.name}`}
              onChange={(e) => run(() => api.share(doc.id, s.email, e.target.value))}
            >
              <option value="editor">Can edit</option>
              <option value="viewer">Can view</option>
            </select>
            <button
              className="btn btn-ghost btn-sm"
              disabled={busy}
              onClick={() => run(() => api.unshare(doc.id, s.user_id))}
            >
              Remove
            </button>
          </li>
        ))}
      </ul>
      <p className="muted small">Demo accounts: alice@, bob@ and carol@ajaia.test</p>
    </dialog>
  );
}
