import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { Placeholder } from '@tiptap/extensions';
import TurndownService from 'turndown';
import { api } from '../api.js';
import Toolbar from '../components/Toolbar.jsx';
import ShareDialog from '../components/ShareDialog.jsx';

const AUTOSAVE_MS = 800;
const POLL_MS = 8000;
const RETRY_MS = 5000;

export default function EditorPage() {
  const { id } = useParams();
  const [doc, setDoc] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    setDoc(null);
    setError(null);
    api.getDocument(id).then(setDoc).catch(setError);
  }, [id]);

  if (error) {
    return (
      <main className="page center-col">
        <h1>{error.status === 404 ? 'Document not found' : 'Could not open document'}</h1>
        <p className="muted">
          {error.status === 404
            ? "It may have been deleted, or it hasn't been shared with you."
            : error.message}
        </p>
        <Link className="btn" to="/">Back to documents</Link>
      </main>
    );
  }
  if (!doc) return <div className="center muted">Loading document…</div>;
  return <DocumentEditor key={doc.id} initialDoc={doc} />;
}

function DocumentEditor({ initialDoc }) {
  const location = useLocation();
  const navigate = useNavigate();
  // Select the title only right after "New document"; history state would otherwise survive a reload.
  const [focusTitle] = useState(Boolean(location.state?.focusTitle));
  useEffect(() => {
    if (location.state?.focusTitle) navigate(location.pathname, { replace: true, state: null });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [meta, setMeta] = useState(initialDoc); // everything except live content
  const [title, setTitle] = useState(initialDoc.title);
  const [status, setStatus] = useState('saved'); // saved | dirty | saving | error | conflict
  const [saveError, setSaveError] = useState('');
  const [conflict, setConflict] = useState(null);
  const [remoteNotice, setRemoteNotice] = useState(null);
  const [sharing, setSharing] = useState(false);

  const canEdit = initialDoc.role !== 'viewer';
  const isOwner = initialDoc.role === 'owner';

  // Refs hold the authoritative save state so async callbacks never see stale values.
  const versionRef = useRef(initialDoc.version);
  const titleRef = useRef(initialDoc.title);
  const dirtyRef = useRef(false);
  const savingRef = useRef(false);
  const queuedRef = useRef(false);
  const conflictRef = useRef(false);
  const timerRef = useRef(null);
  const editorRef = useRef(null);

  const save = useCallback(async () => {
    clearTimeout(timerRef.current);
    const editor = editorRef.current;
    if (!editor || !dirtyRef.current || conflictRef.current) return;
    if (savingRef.current) {
      queuedRef.current = true;
      return;
    }
    savingRef.current = true;
    dirtyRef.current = false;
    setStatus('saving');
    try {
      const trimmed = titleRef.current.trim();
      const updated = await api.updateDocument(initialDoc.id, {
        title: trimmed || undefined,
        content: editor.getHTML(),
        baseVersion: versionRef.current,
      });
      versionRef.current = updated.version;
      setMeta(updated);
      setSaveError('');
      setStatus(dirtyRef.current ? 'dirty' : 'saved');
    } catch (e) {
      if (e.status === 409) {
        conflictRef.current = true;
        dirtyRef.current = true;
        setConflict(e.body.current);
        setStatus('conflict');
      } else {
        dirtyRef.current = true;
        setSaveError(e.message);
        setStatus('error');
        if (e.status === 0 || e.status >= 500) timerRef.current = setTimeout(save, RETRY_MS);
      }
    } finally {
      savingRef.current = false;
      if (queuedRef.current) {
        queuedRef.current = false;
        save();
      }
    }
  }, [initialDoc.id]);

  const markDirty = useCallback(() => {
    dirtyRef.current = true;
    setRemoteNotice(null);
    if (!conflictRef.current) setStatus('dirty');
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(save, AUTOSAVE_MS);
  }, [save]);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        link: { openOnClick: false, autolink: true },
      }),
      Placeholder.configure({ placeholder: canEdit ? 'Start writing…' : '' }),
    ],
    content: initialDoc.content,
    editable: canEdit,
    onUpdate: markDirty,
  });
  editorRef.current = editor;

  const applyRemote = useCallback((remote) => {
    editorRef.current?.commands.setContent(remote.content, { emitUpdate: false });
    versionRef.current = remote.version;
    titleRef.current = remote.title;
    setTitle(remote.title);
    setMeta(remote);
    dirtyRef.current = false;
    conflictRef.current = false;
    setConflict(null);
    setRemoteNotice(null);
    setStatus('saved');
  }, []);

  const keepMine = () => {
    versionRef.current = conflict.version;
    conflictRef.current = false;
    setConflict(null);
    dirtyRef.current = true;
    save();
  };

  // Lightweight collaboration: poll for changes made by other people.
  useEffect(() => {
    const tick = async () => {
      if (document.hidden || savingRef.current || conflictRef.current) return;
      try {
        const remote = await api.getDocument(initialDoc.id);
        if (remote.version <= versionRef.current) return;
        if (!dirtyRef.current && !editorRef.current?.isFocused) {
          applyRemote(remote);
          setRemoteNotice({ kind: 'applied', by: remote.updatedBy?.name });
        } else if (!dirtyRef.current) {
          setRemoteNotice({ kind: 'available', by: remote.updatedBy?.name, remote });
        }
      } catch {
        /* transient; next tick retries */
      }
    };
    const handle = setInterval(tick, POLL_MS);
    return () => clearInterval(handle);
  }, [initialDoc.id, applyRemote]);

  // Ctrl/Cmd+S saves immediately; warn before leaving with unsaved changes.
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        save();
      }
    };
    const onUnload = (e) => {
      if (dirtyRef.current || savingRef.current) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('beforeunload', onUnload);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('beforeunload', onUnload);
      clearTimeout(timerRef.current);
      if (dirtyRef.current) save(); // flush when navigating away in-app
    };
  }, [save]);

  const onTitleChange = (value) => {
    setTitle(value);
    titleRef.current = value;
    if (value.trim()) markDirty();
  };
  const onTitleBlur = () => {
    if (!title.trim()) {
      setTitle(meta.title);
      titleRef.current = meta.title;
    }
  };

  const exportMarkdown = () => {
    const md = new TurndownService({ headingStyle: 'atx', bulletListMarker: '-' }).turndown(editor.getHTML());
    const blob = new Blob([`# ${titleRef.current}\n\n${md}\n`], { type: 'text/markdown' });
    const a = Object.assign(document.createElement('a'), {
      href: URL.createObjectURL(blob),
      download: `${titleRef.current.replace(/[^\w\- ]+/g, '').trim() || 'document'}.md`,
    });
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <main className="editor-page">
      <div className="doc-header">
        <Link to="/" className="btn btn-ghost" aria-label="Back to documents">←</Link>
        <div className="doc-header-main">
          <input
            className="title-input"
            value={title}
            onChange={(e) => onTitleChange(e.target.value)}
            onBlur={onTitleBlur}
            onKeyDown={(e) => e.key === 'Enter' && editor?.commands.focus('start')}
            readOnly={!canEdit}
            maxLength={200}
            aria-label="Document title"
            autoFocus={focusTitle}
            onFocus={(e) => focusTitle && e.target.select()}
          />
          <div className="doc-subline small muted">
            {isOwner ? (
              <span className="badge badge-owner">Owner</span>
            ) : (
              <span className={`badge badge-${meta.role}`}>
                {meta.role === 'editor' ? 'Can edit' : 'View only'} · shared by {meta.owner.name}
              </span>
            )}
            <SaveStatus status={status} error={saveError} meta={meta} canEdit={canEdit} onRetry={save} />
          </div>
        </div>
        <div className="actions">
          <button className="btn" onClick={exportMarkdown} disabled={!editor}>Export .md</button>
          {isOwner && (
            <button className="btn btn-primary" onClick={() => setSharing(true)}>
              Share{meta.shares?.length ? ` (${meta.shares.length})` : ''}
            </button>
          )}
        </div>
      </div>

      {conflict && (
        <div className="banner banner-warn" role="alert">
          <span>
            <strong>{conflict.updatedBy?.name ?? 'Someone'}</strong> saved a newer version while you were
            editing. Your latest changes are not saved yet.
          </span>
          <span className="actions">
            <button className="btn btn-sm" onClick={() => applyRemote(conflict)}>Discard mine, load theirs</button>
            <button className="btn btn-sm btn-primary" onClick={keepMine}>Keep mine (overwrite)</button>
          </span>
        </div>
      )}
      {remoteNotice?.kind === 'available' && (
        <div className="banner banner-info">
          <span>{remoteNotice.by ?? 'Someone'} updated this document.</span>
          <button className="btn btn-sm" onClick={() => applyRemote(remoteNotice.remote)}>Load latest</button>
        </div>
      )}
      {remoteNotice?.kind === 'applied' && (
        <div className="banner banner-info">
          <span>Showing the latest changes from {remoteNotice.by ?? 'a collaborator'}.</span>
          <button className="btn btn-ghost btn-sm" onClick={() => setRemoteNotice(null)}>Dismiss</button>
        </div>
      )}

      {canEdit && editor && <Toolbar editor={editor} />}
      {!canEdit && (
        <div className="banner banner-info">You have view-only access. Ask {meta.owner.name} for edit access.</div>
      )}
      <div className="paper" onClick={() => canEdit && !editor?.isFocused && editor?.commands.focus()}>
        <EditorContent editor={editor} className="prose" />
      </div>

      {sharing && (
        <ShareDialog
          doc={meta}
          onClose={() => setSharing(false)}
          onSharesChange={(shares) => setMeta((m) => ({ ...m, shares }))}
        />
      )}
    </main>
  );
}

function SaveStatus({ status, error, meta, canEdit, onRetry }) {
  if (!canEdit) return <span>Last edited {new Date(meta.updatedAt).toLocaleString()}</span>;
  switch (status) {
    case 'saving':
      return <span>Saving…</span>;
    case 'dirty':
      return <span>Unsaved changes</span>;
    case 'conflict':
      return <span className="text-warn">Not saved: conflict</span>;
    case 'error':
      return (
        <span className="text-error">
          Couldn’t save: {error}{' '}
          <button className="link-btn" onClick={onRetry}>Retry</button>
        </span>
      );
    default:
      return (
        <span>
          All changes saved
          {meta.updatedBy && ` · last edit by ${meta.updatedBy.name}`}
        </span>
      );
  }
}
