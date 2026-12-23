import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { readFileSync } from 'node:fs';
import { openDb, createRepo } from '../server/db.js';
import { createApp } from '../server/app.js';

let app;

beforeEach(async () => {
  app = createApp(createRepo(await openDb(':memory:')), { sessionSecret: 'test' });
});

/** A supertest agent that keeps cookies, signed in as a seeded user. */
async function signIn(userId) {
  const agent = request.agent(app);
  await agent.post('/api/session').send({ userId }).expect(200);
  return agent;
}

async function createDoc(agent, body = { title: 'Plan', content: '<p>hello</p>' }) {
  const res = await agent.post('/api/documents').send(body).expect(201);
  return res.body;
}

describe('auth', () => {
  it('rejects unauthenticated access', async () => {
    await request(app).get('/api/documents').expect(401);
  });

  it('rejects unknown users', async () => {
    await request(app).post('/api/session').send({ userId: 'nope' }).expect(400);
  });
});

describe('documents', () => {
  it('creates, renames, edits and reopens a document with formatting intact', async () => {
    const alice = await signIn('u_alice');
    const doc = await createDoc(alice);
    expect(doc.role).toBe('owner');

    const html = '<h2>Heading</h2><p><strong>b</strong> <em>i</em> <u>u</u></p><ol><li>one</li></ol>';
    const saved = await alice
      .patch(`/api/documents/${doc.id}`)
      .send({ title: 'Renamed', content: html, baseVersion: doc.version })
      .expect(200);
    expect(saved.body.version).toBe(doc.version + 1);

    const reopened = await alice.get(`/api/documents/${doc.id}`).expect(200);
    expect(reopened.body.title).toBe('Renamed');
    expect(reopened.body.content).toBe(html);
  });

  it('sanitizes stored HTML', async () => {
    const alice = await signIn('u_alice');
    const doc = await createDoc(alice, {
      content: '<p onclick="x()">hi</p><script>alert(1)</script><a href="javascript:alert(1)">x</a>',
    });
    expect(doc.content).not.toMatch(/script|onclick|javascript:/);
    expect(doc.content).toContain('<p>hi</p>');
  });

  it('validates titles', async () => {
    const alice = await signIn('u_alice');
    await alice.post('/api/documents').send({ title: '   ' }).expect(400);
    await alice.post('/api/documents').send({ title: 'x'.repeat(201) }).expect(400);
  });

  it('detects conflicting writes instead of silently overwriting', async () => {
    const alice = await signIn('u_alice');
    const doc = await createDoc(alice);
    await alice.patch(`/api/documents/${doc.id}`).send({ content: '<p>v2</p>', baseVersion: 1 }).expect(200);

    const stale = await alice
      .patch(`/api/documents/${doc.id}`)
      .send({ content: '<p>stale</p>', baseVersion: 1 })
      .expect(409);
    expect(stale.body.current.content).toBe('<p>v2</p>');
  });
});

describe('sharing and access control', () => {
  it('separates owned and shared documents and enforces roles', async () => {
    const alice = await signIn('u_alice');
    const bob = await signIn('u_bob');
    const carol = await signIn('u_carol');
    const doc = await createDoc(alice);

    // Not shared yet: other users cannot even see that it exists.
    await bob.get(`/api/documents/${doc.id}`).expect(404);

    await alice.put(`/api/documents/${doc.id}/shares`).send({ email: 'BOB@ajaia.test', role: 'editor' }).expect(200);
    await alice.put(`/api/documents/${doc.id}/shares`).send({ email: 'carol@ajaia.test', role: 'viewer' }).expect(200);

    const bobList = (await bob.get('/api/documents').expect(200)).body;
    expect(bobList.owned).toHaveLength(0);
    expect(bobList.shared.map((d) => [d.id, d.role, d.owner_name])).toEqual([[doc.id, 'editor', 'Alice Chen']]);

    // Editor can edit but cannot reshare or delete.
    await bob.patch(`/api/documents/${doc.id}`).send({ content: '<p>bob</p>', baseVersion: 1 }).expect(200);
    await bob.put(`/api/documents/${doc.id}/shares`).send({ email: 'carol@ajaia.test' }).expect(403);
    await bob.delete(`/api/documents/${doc.id}`).expect(403);

    // Viewer can read but not write.
    const asCarol = await carol.get(`/api/documents/${doc.id}`).expect(200);
    expect(asCarol.body.role).toBe('viewer');
    expect(asCarol.body.shares).toBeUndefined();
    await carol.patch(`/api/documents/${doc.id}`).send({ content: '<p>c</p>', baseVersion: 2 }).expect(403);

    // Revoking access removes it.
    await alice.delete(`/api/documents/${doc.id}/shares/u_bob`).expect(200);
    await bob.get(`/api/documents/${doc.id}`).expect(404);
  });

  it('rejects invalid share requests', async () => {
    const alice = await signIn('u_alice');
    const doc = await createDoc(alice);
    const url = `/api/documents/${doc.id}/shares`;
    await alice.put(url).send({ email: 'nobody@ajaia.test' }).expect(404);
    await alice.put(url).send({ email: 'alice@ajaia.test' }).expect(400);
    await alice.put(url).send({ email: 'bob@ajaia.test', role: 'admin' }).expect(400);
  });
});

describe('file import', () => {
  it('turns a markdown file into a new editable document', async () => {
    const alice = await signIn('u_alice');
    const res = await alice
      .post('/api/documents/import')
      .attach('file', Buffer.from('# Title\n\nSome **bold** text\n\n- a\n- b\n'), 'meeting_notes.md')
      .expect(201);
    expect(res.body.title).toBe('meeting notes');
    expect(res.body.content).toContain('<h1>Title</h1>');
    expect(res.body.content).toContain('<strong>bold</strong>');
    expect(res.body.content).toContain('<ul>');
  });

  it('converts a .docx keeping headings, emphasis and lists', async () => {
    const alice = await signIn('u_alice');
    const res = await alice
      .post('/api/documents/import')
      .attach('file', readFileSync('samples/vendor-review.docx'), 'vendor-review.docx')
      .expect(201);
    const html = res.body.content;
    expect(html).toContain('<h1>Vendor Review</h1>');
    expect(html).toContain('<strong>Word</strong>');
    expect(html).toContain('<u>underlined</u>');
    expect(html).toMatch(/<ol><li>Request pricing<\/li>/);
  });

  it('escapes plain text and keeps paragraphs', async () => {
    const alice = await signIn('u_alice');
    const res = await alice
      .post('/api/documents/import')
      .attach('file', Buffer.from('line <b>one</b>\n\nline two'), 'notes.txt')
      .expect(201);
    expect(res.body.content).toBe('<p>line &lt;b&gt;one&lt;/b&gt;</p><p>line two</p>');
  });

  it('rejects unsupported and broken files with a clear message', async () => {
    const alice = await signIn('u_alice');
    const pdf = await alice.post('/api/documents/import').attach('file', Buffer.from('%PDF'), 'x.pdf').expect(422);
    expect(pdf.body.error).toMatch(/Unsupported file type/);
    await alice.post('/api/documents/import').attach('file', Buffer.from('not a zip'), 'x.docx').expect(422);
    await alice.post('/api/documents/import').expect(400);
  });
});
