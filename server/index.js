import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { openDb, createRepo } from './db.js';
import { createApp } from './app.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dbPath = process.env.DATABASE_PATH ?? join(root, 'data', 'docs.db');
const port = Number(process.env.PORT ?? 3001);
const sessionSecret = process.env.SESSION_SECRET ?? 'dev-only-secret';

if (process.env.NODE_ENV === 'production' && !process.env.SESSION_SECRET) {
  console.warn('SESSION_SECRET is not set; using an insecure default.');
}

const db = openDb(dbPath);
const repo = createRepo(db);
seedDemoContent(repo);

const app = createApp(repo, { sessionSecret, clientDir: join(root, 'dist') });
app.listen(port, () => console.log(`Ajaia Docs listening on http://localhost:${port} (db: ${dbPath})`));

/** First boot only: give reviewers one owned and one shared document to look at. */
function seedDemoContent(repo) {
  if (repo.listDocuments('u_alice').owned.length > 0) return;
  const doc = repo.createDocument('u_alice', {
    title: 'Q1 Planning Notes',
    content:
      '<h1>Q1 Planning Notes</h1><p>This document is <strong>owned by Alice</strong> and shared with ' +
      'Bob as an <em>editor</em> and Carol as a <u>viewer</u>.</p><h2>Goals</h2><ul>' +
      '<li>Ship the document editor MVP</li><li>Collect feedback from two teams</li></ul>' +
      '<h2>Open questions</h2><ol><li>Do we need comments in v1?</li><li>Which file types matter most?</li></ol>',
  });
  repo.upsertShare(doc.id, 'u_bob', 'editor');
  repo.upsertShare(doc.id, 'u_carol', 'viewer');
  repo.createDocument('u_bob', {
    title: "Bob's scratchpad",
    content: '<p>A private document. Only Bob can see this until he shares it.</p>',
  });
}
