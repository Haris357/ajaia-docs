import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, IMPORT_ACCEPT } from '../api.js';

const formatDate = (iso) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export default function DocumentList() {
  const [docs, setDocs] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef(null);
  const navigate = useNavigate();

  const load = () =>
    api.listDocuments().then(setDocs).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  const create = async () => {
    setBusy(true);
    try {
      const doc = await api.createDocument();
      navigate(`/d/${doc.id}`, { state: { focusTitle: true } });
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  };

  const importFile = async (file) => {
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      const doc = await api.importDocument(file);
      navigate(`/d/${doc.id}`);
    } catch (e) {
      setError(e.message);
      setBusy(false);
    } finally {
      if (fileInput.current) fileInput.current.value = '';
    }
  };

  const remove = async (doc) => {
    if (!window.confirm(`Delete "${doc.title}"? This cannot be undone.`)) return;
    try {
      await api.deleteDocument(doc.id);
      load();
    } catch (e) {
      setError(e.message);
    }
  };

  return (
    <main
      className={`page ${dragging ? 'dragging' : ''}`}
      onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
      onDragLeave={(e) => { if (e.currentTarget === e.target) setDragging(false); }}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        importFile(e.dataTransfer.files?.[0]);
      }}
    >
      <div className="page-head">
        <h1>Documents</h1>
        <div className="actions">
          <button className="btn" onClick={() => fileInput.current?.click()} disabled={busy}>
            Import file
          </button>
          <button className="btn btn-primary" onClick={create} disabled={busy}>
            + New document
          </button>
          <input
            ref={fileInput}
            type="file"
            accept={IMPORT_ACCEPT}
            hidden
            onChange={(e) => importFile(e.target.files?.[0])}
          />
        </div>
      </div>
      <p className="muted small">
        Import turns a <strong>.txt</strong>, <strong>.md</strong> or <strong>.docx</strong> file (max 5 MB) into
        a new editable document. You can also drop a file anywhere on this page. Images and complex
        layout (tables, columns) are not imported.
      </p>
      {error && <p className="error" role="alert">{error}</p>}

      {!docs ? (
        <p className="muted">Loading…</p>
      ) : (
        <>
          <Section
            title="My documents"
            empty="You don't own any documents yet. Create one or import a file."
            docs={docs.owned}
            render={(d) => (
              <>
                <span className="badge badge-owner">Owner</span>
                {d.share_count > 0 && (
                  <span className="muted small">Shared with {d.share_count}</span>
                )}
                <button className="btn btn-ghost btn-sm" onClick={() => remove(d)} aria-label={`Delete ${d.title}`}>
                  Delete
                </button>
              </>
            )}
          />
          <Section
            title="Shared with me"
            empty="Nothing has been shared with you yet."
            docs={docs.shared}
            render={(d) => (
              <>
                <span className={`badge badge-${d.role}`}>{d.role === 'editor' ? 'Can edit' : 'View only'}</span>
                <span className="muted small">from {d.owner_name}</span>
              </>
            )}
          />
        </>
      )}
      {dragging && <div className="drop-hint">Drop a .txt, .md or .docx file to import it</div>}
    </main>
  );
}

function Section({ title, docs, empty, render }) {
  return (
    <section className="doc-section">
      <h2>{title} <span className="muted small">({docs.length})</span></h2>
      {docs.length === 0 ? (
        <p className="empty">{empty}</p>
      ) : (
        <ul className="doc-list">
          {docs.map((d) => (
            <li key={d.id} className="doc-row">
              <Link to={`/d/${d.id}`} className="doc-link">
                <span className="doc-icon" aria-hidden>▤</span>
                <span className="doc-title">{d.title}</span>
              </Link>
              <span className="muted small doc-date">Edited {formatDate(d.updated_at)}</span>
              <span className="doc-meta">{render(d)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
