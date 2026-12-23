import { createClient } from '@libsql/client';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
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

/**
 * Open the database: a local SQLite file (`file:...`, `:memory:`) in development
 * and tests, or a hosted libSQL/Turso database (`libsql://...`) in production.
 * Applies the schema and seeds the demo users.
 */
export async function openDb(url = ':memory:', authToken) {
  if (url.startsWith('file:')) {
    const path = url.startsWith('file:///') ? fileURLToPath(url) : url.slice('file:'.length);
    mkdirSync(dirname(path), { recursive: true });
  }
  const db = createClient({ url, authToken });
  await db.executeMultiple(SCHEMA);
  await db.batch(
    SEED_USERS.map((u) => ({
      sql: 'INSERT OR IGNORE INTO users (id, email, name) VALUES (?, ?, ?)',
      args: [u.id, u.email, u.name],
    })),
    'write',
  );
  return db;
}

const now = () => new Date().toISOString();

/** libSQL rows are array-like; convert to plain objects so they serialize as JSON objects. */
const plain = (rs) => rs.rows.map((row) => Object.fromEntries(rs.columns.map((c, i) => [c, row[i]])));

/**
 * Data access + authorization rules. Every document read/write goes through
 * roleFor(), so access logic lives in exactly one place.
 */
export function createRepo(db) {
  const all = async (sql, args = []) => plain(await db.execute({ sql, args }));
  const one = async (sql, args = []) => (await all(sql, args))[0] ?? null;

  const repo = {
    getUser: (id) => one('SELECT id, email, name FROM users WHERE id = ?', [id ?? null]),
    getUserByEmail: (email) =>
      one('SELECT id, email, name FROM users WHERE email = ?', [String(email).trim().toLowerCase()]),
    listUsers: () => all('SELECT id, email, name FROM users ORDER BY name'),

    /** 'owner' | 'editor' | 'viewer' | null */
    async roleFor(docId, userId) {
      const row = await one(
        `SELECT d.owner_id, s.role FROM documents d
         LEFT JOIN document_shares s ON s.document_id = d.id AND s.user_id = ?
         WHERE d.id = ?`,
        [userId, docId],
      );
      if (!row) return null;
      if (row.owner_id === userId) return 'owner';
      return row.role ?? null;
    },

    async listDocuments(userId) {
      const [owned, shared] = await Promise.all([
        all(
          `SELECT d.id, d.title, d.updated_at, d.owner_id,
                  (SELECT COUNT(*) FROM document_shares s WHERE s.document_id = d.id) AS share_count
           FROM documents d WHERE d.owner_id = ? ORDER BY d.updated_at DESC`,
          [userId],
        ),
        all(
          `SELECT d.id, d.title, d.updated_at, d.owner_id, s.role, u.name AS owner_name
           FROM document_shares s
           JOIN documents d ON d.id = s.document_id
           JOIN users u ON u.id = d.owner_id
           WHERE s.user_id = ? ORDER BY d.updated_at DESC`,
          [userId],
        ),
      ]);
      return { owned, shared };
    },

    async createDocument(ownerId, { title, content }) {
      const id = randomUUID();
      const ts = now();
      await db.execute({
        sql: `INSERT INTO documents (id, owner_id, title, content, version, created_at, updated_at, updated_by)
              VALUES (?, ?, ?, ?, 1, ?, ?, ?)`,
        args: [id, ownerId, title, content, ts, ts, ownerId],
      });
      return repo.getDocument(id);
    },

    getDocument: (id) => one('SELECT * FROM documents WHERE id = ?', [id]),

    /**
     * Optimistic concurrency: the write only lands if baseVersion matches the
     * stored version (checked atomically in the UPDATE). Returns { doc } or { conflict: currentDoc }.
     */
    async updateDocument(id, userId, { title, content, baseVersion }) {
      const result = await db.execute({
        sql: `UPDATE documents
              SET title = COALESCE(?, title), content = COALESCE(?, content),
                  version = version + 1, updated_at = ?, updated_by = ?
              WHERE id = ? AND version = ?`,
        args: [title ?? null, content ?? null, now(), userId, id, baseVersion],
      });
      const doc = await repo.getDocument(id);
      return result.rowsAffected === 0 ? { conflict: doc } : { doc };
    },

    async deleteDocument(id) {
      // Explicit share cleanup: remote libSQL connections don't guarantee foreign_keys=ON.
      await db.batch(
        [
          { sql: 'DELETE FROM document_shares WHERE document_id = ?', args: [id] },
          { sql: 'DELETE FROM documents WHERE id = ?', args: [id] },
        ],
        'write',
      );
    },

    listShares: (docId) =>
      all(
        `SELECT u.id AS user_id, u.email, u.name, s.role
         FROM document_shares s JOIN users u ON u.id = s.user_id
         WHERE s.document_id = ? ORDER BY u.name`,
        [docId],
      ),

    upsertShare: (docId, userId, role) =>
      db.execute({
        sql: `INSERT INTO document_shares (document_id, user_id, role, created_at) VALUES (?, ?, ?, ?)
              ON CONFLICT (document_id, user_id) DO UPDATE SET role = excluded.role`,
        args: [docId, userId, role, now()],
      }),

    async removeShare(docId, userId) {
      const r = await db.execute({
        sql: 'DELETE FROM document_shares WHERE document_id = ? AND user_id = ?',
        args: [docId, userId],
      });
      return r.rowsAffected > 0;
    },
  };
  return repo;
}
