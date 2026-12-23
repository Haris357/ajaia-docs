# Ajaia Docs

A lightweight collaborative document editor: create, format, import, share and co-edit documents in the browser.

**Live app:** https://ajaia-docs-mjej.onrender.com. There is no password: pick a demo user on the sign-in screen.

| Demo user | Email | Starts with |
|---|---|---|
| Alice Chen | alice@ajaia.test | Owns "Q1 Planning Notes", which is shared with Bob (editor) and Carol (viewer) |
| Bob Martinez | bob@ajaia.test | Owns "Bob's scratchpad" (private), and can edit Alice's doc |
| Carol Okafor | carol@ajaia.test | Can view Alice's doc but not edit it |

To try sharing, open the app in two browsers (or one normal and one private window) and sign in as different users.

## Features

- **Documents.** Create, rename (click the title), edit, delete (owner only) and reopen documents. Changes autosave about 0.8 s after you stop typing, and <kbd>Ctrl/Cmd+S</kbd> saves immediately. A status line shows *Saving… / All changes saved / Couldn't save (Retry)*.
- **Rich text** (TipTap): bold, italic, underline, strikethrough, Heading 1–3, bulleted and numbered lists, quotes and dividers. Markdown-style shortcuts work too (`# `, `- `, `1. `).
- **File import.** Upload a **.txt, .md or .docx** file (max 5 MB) and it becomes a new editable document. Headings, bold, italic, underline and lists are kept. Images, tables and complex layout are **not** imported. Use the **Import file** button or drop a file on the documents page. Sample files are in [`samples/`](samples/).
- **Sharing.** The owner shares by email with **Can edit** or **Can view** access, and can change or revoke it. The documents page separates **My documents** from **Shared with me**, with role badges.
- **Collaboration safety.** Every save carries the version it was based on. If someone else saved in between, you get a conflict banner (*load theirs* or *keep mine*) instead of silently losing work. Open documents check for other people's changes every 8 s and apply them when you aren't typing.
- **Export** a document to Markdown.

## Run locally

Requires **Node.js 20+** (Node 24 recommended). Locally, data is kept in a SQLite file through `@libsql/client`, so no database server is needed.

```bash
npm install
npm run dev        # API on :3001 + Vite on :5173 → open http://localhost:5173
```

Production mode (one process serves the API and the built client):

```bash
npm run build
npm start          # → http://localhost:3001
```

Tests:

```bash
npm test
```

Configuration (all optional):

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3001` | HTTP port |
| `DATABASE_URL` | `file:` URL of `./data/docs.db` | Local SQLite file, or `libsql://…` for a hosted Turso database. Created and seeded on first boot |
| `DATABASE_AUTH_TOKEN` | none | Turso token (only needed for `libsql://` URLs) |
| `SESSION_SECRET` | dev value | Signs the session cookie. **Set it in production.** |

To reset the local data, delete the `data/` folder.

## Deployment

The live app runs on two free tiers, so nobody pays to run or review it:

- **Render** (free web service) builds and runs the [`Dockerfile`](Dockerfile), configured by [`render.yaml`](render.yaml).
- **Turso** (free libSQL database) stores the data. Render's free disk is wiped on restarts, so the data has to live outside the container. libSQL is SQLite-compatible, so the code and SQL are the same locally and in production.

To reproduce:

1. Create a database at [turso.tech](https://turso.tech). Copy its `libsql://…` URL and create a database token.
2. In Render: **New → Blueprint**, pick this repo, and enter `DATABASE_URL` and `DATABASE_AUTH_TOKEN` when prompted. `SESSION_SECRET` is generated automatically.
3. The schema and demo data are created on first boot.

The free Render instance sleeps after about 15 minutes idle, so the first request after that takes up to a minute. No data is lost.

## Project layout

```
server/      Express API: app.js (routes + access checks), db.js (schema + repository), content.js (sanitizing + import)
client/src/  React app: pages/ (Login, DocumentList, EditorPage), components/ (Toolbar, ShareDialog)
tests/       API tests (Vitest + Supertest) for documents, access control, conflicts and import
samples/     Example .md / .txt / .docx files for trying import
```

See [ARCHITECTURE.md](ARCHITECTURE.md) for design decisions and [AI_WORKFLOW.md](AI_WORKFLOW.md) for how AI tools were used.
