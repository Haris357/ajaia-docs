# Ajaia Docs

A lightweight collaborative document editor: create, format, import, share and co-edit documents in the browser.

**Live app:** `<LIVE_URL>`. There is no password: pick a demo user on the sign-in screen.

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

Requires **Node.js 22.13+** (Node 24 recommended). The app uses the built-in `node:sqlite` module, so there are no native modules to compile.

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
| `DATABASE_PATH` | `./data/docs.db` | SQLite file (created automatically, with seed data on first boot) |
| `SESSION_SECRET` | dev value | Signs the session cookie. **Set it in production.** |

To reset the local data, delete the `data/` folder.

## Deployment

A single Docker image ([`Dockerfile`](Dockerfile)) is deployed on Railway ([`railway.json`](railway.json)), with a volume mounted at `/data` so the SQLite database survives redeploys. Steps to reproduce:

```bash
railway login && railway init
railway up                                  # builds the Dockerfile
railway volume add --mount-path /data
railway variables --set SESSION_SECRET=<random string>
railway domain                              # get a public URL
```

Any host that runs a Docker container with a persistent disk will also work (Fly.io, Render with a disk, a VM).

## Project layout

```
server/      Express API: app.js (routes + access checks), db.js (schema + repository), content.js (sanitizing + import)
client/src/  React app: pages/ (Login, DocumentList, EditorPage), components/ (Toolbar, ShareDialog)
tests/       API tests (Vitest + Supertest) for documents, access control, conflicts and import
samples/     Example .md / .txt / .docx files for trying import
```

See [ARCHITECTURE.md](ARCHITECTURE.md) for design decisions and [AI_WORKFLOW.md](AI_WORKFLOW.md) for how AI tools were used.
