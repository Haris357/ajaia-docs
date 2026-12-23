import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';

export const SEED_USERS = [
  { id: 'u_alice', email: 'alice@ajaia.test', name: 'Alice Chen' },
  { id: 'u_bob', email: 'bob@ajaia.test', name: 'Bob Martinez' },
  { id: 'u_carol', email: 'carol@ajaia.test', name: 'Carol Okafor' },
];

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id    TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name  TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS documents (
  id         TEXT PRIMARY KEY,
  owner_id   TEXT NOT NULL REFERENCES users(id),
  title      TEXT NOT NULL,
  content    TEXT NOT NULL DEFAULT '',
  version    INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_documents_owner ON documents(owner_id);
CREATE TABLE IF NOT EXISTS document_shares (
  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  user_id     TEXT NOT NULL REFERENCES users(id),
  role        TEXT NOT NULL CHECK (role IN ('viewer', 'editor')),
  created_at  TEXT NOT NULL,
  PRIMARY KEY (document_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_shares_user ON document_shares(user_id);
`;

/** Open (or create) the database, apply the schema and seed demo users. */
export function openDb(path = ':memory:') {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
  db.exec(SCHEMA);
  const insertUser = db.prepare('INSERT OR IGNORE INTO users (id, email, name) VALUES (?, ?, ?)');
  for (const u of SEED_USERS) insertUser.run(u.id, u.email, u.name);
  return db;
}

const now = () => new Date().toISOString();

/**
 * Data access + authorization rules. Every document read/write goes through
 * roleFor(), so access logic lives in exactly one place.
 */
export function createRepo(db) {
  const q = {
    userById: db.prepare('SELECT id, email, name FROM users WHERE id = ?'),
    userByEmail: db.prepare('SELECT id, email, name FROM users WHERE email = ?'),
    users: db.prepare('SELECT id, email, name FROM users ORDER BY name'),
    doc: db.prepare('SELECT * FROM documents WHERE id = ?'),
    share: db.prepare('SELECT role FROM document_shares WHERE document_id = ? AND user_id = ?'),
    owned: db.prepare(`
      SELECT d.id, d.title, d.updated_at, d.owner_id,
             (SELECT COUNT(*) FROM document_shares s WHERE s.document_id = d.id) AS share_count
      FROM documents d WHERE d.owner_id = ? ORDER BY d.updated_at DESC`),
    sharedWith: db.prepare(`
      SELECT d.id, d.title, d.updated_at, d.owner_id, s.role, u.name AS owner_name
      FROM document_shares s
      JOIN documents d ON d.id = s.document_id
      JOIN users u ON u.id = d.owner_id
      WHERE s.user_id = ? ORDER BY d.updated_at DESC`),
    insertDoc: db.prepare(`
      INSERT INTO documents (id, owner_id, title, content, version, created_at, updated_at, updated_by)
      VALUES (?, ?, ?, ?, 1, ?, ?, ?)`),
    updateDoc: db.prepare(`
      UPDATE documents SET title = ?, content = ?, version = version + 1, updated_at = ?, updated_by = ?
      WHERE id = ? AND version = ?`),
    deleteDoc: db.prepare('DELETE FROM documents WHERE id = ?'),
    shares: db.prepare(`
      SELECT u.id AS user_id, u.email, u.name, s.role
      FROM document_shares s JOIN users u ON u.id = s.user_id
      WHERE s.document_id = ? ORDER BY u.name`),
    upsertShare: db.prepare(`
      INSERT INTO document_shares (document_id, user_id, role, created_at) VALUES (?, ?, ?, ?)
      ON CONFLICT (document_id, user_id) DO UPDATE SET role = excluded.role`),
    deleteShare: db.prepare('DELETE FROM document_shares WHERE document_id = ? AND user_id = ?'),
  };

  const repo = {
    getUser: (id) => q.userById.get(id) ?? null,
    getUserByEmail: (email) => q.userByEmail.get(String(email).trim().toLowerCase()) ?? null,
    listUsers: () => q.users.all(),

    /** 'owner' | 'editor' | 'viewer' | null */
    roleFor(docId, userId) {
      const doc = q.doc.get(docId);
      if (!doc) return null;
      if (doc.owner_id === userId) return 'owner';
      return q.share.get(docId, userId)?.role ?? null;
    },

    listDocuments(userId) {
      return { owned: q.owned.all(userId), shared: q.sharedWith.all(userId) };
    },

    createDocument(ownerId, { title, content }) {
      const id = randomUUID();
      const ts = now();
      q.insertDoc.run(id, ownerId, title, content, ts, ts, ownerId);
      return q.doc.get(id);
    },

    getDocument: (id) => q.doc.get(id) ?? null,

    /**
     * Optimistic concurrency: the write only lands if baseVersion matches the
     * stored version. Returns { doc } on success or { conflict: currentDoc }.
     */
    updateDocument(id, userId, { title, content, baseVersion }) {
      const current = q.doc.get(id);
      const result = q.updateDoc.run(
        title ?? current.title,
        content ?? current.content,
        now(),
        userId,
        id,
        baseVersion,
      );
      if (result.changes === 0) return { conflict: q.doc.get(id) };
      return { doc: q.doc.get(id) };
    },

    deleteDocument: (id) => q.deleteDoc.run(id),
    listShares: (docId) => q.shares.all(docId),
    upsertShare: (docId, userId, role) => q.upsertShare.run(docId, userId, role, now()),
    removeShare: (docId, userId) => q.deleteShare.run(docId, userId).changes > 0,
  };
  return repo;
}
