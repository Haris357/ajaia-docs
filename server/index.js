import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { openDb, createRepo } from './db.js';
import { createApp } from './app.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// Local SQLite file by default; set DATABASE_URL=libsql://... (+ DATABASE_AUTH_TOKEN) for Turso.
const dbUrl = process.env.DATABASE_URL ?? pathToFileURL(join(root, 'data', 'docs.db')).href;
const port = Number(process.env.PORT ?? 3001);
const sessionSecret = process.env.SESSION_SECRET ?? 'dev-only-secret';

if (process.env.NODE_ENV === 'production' && !process.env.SESSION_SECRET) {
  console.warn('SESSION_SECRET is not set; using an insecure default.');
}

const db = await openDb(dbUrl, process.env.DATABASE_AUTH_TOKEN);
const repo = createRepo(db);
await seedDemoContent(repo);

const app = createApp(repo, { sessionSecret, clientDir: join(root, 'dist') });
app.listen(port, () => console.log(`Ajaia Docs listening on http://localhost:${port} (db: ${dbUrl.replace(/\/\/.*@/, '//')})`));

/** First boot only: give reviewers one owned and one shared document to look at. */
async function seedDemoContent(repo) {
  if ((await repo.listDocuments('u_alice')).owned.length > 0) return;
  const doc = await repo.createDocument('u_alice', {
    title: 'Q1 Planning Notes',
    content:
      '<h1>Q1 Planning Notes</h1><p>This document is <strong>owned by Alice</strong> and shared with ' +
      'Bob as an <em>editor</em> and Carol as a <u>viewer</u>.</p><h2>Goals</h2><ul>' +
      '<li>Ship the document editor MVP</li><li>Collect feedback from two teams</li></ul>' +
      '<h2>Open questions</h2><ol><li>Do we need comments in v1?</li><li>Which file types matter most?</li></ol>',
  });
  await repo.upsertShare(doc.id, 'u_bob', 'editor');
  await repo.upsertShare(doc.id, 'u_carol', 'viewer');
  await repo.createDocument('u_bob', {
    title: "Bob's scratchpad",
    content: '<p>A private document. Only Bob can see this until he shares it.</p>',
  });
}
