# Architecture note

## Shape of the system

```
Browser (React + TipTap)  ──JSON/multipart──▶  Express API  ──▶  libSQL / SQLite (local file in dev, Turso in prod)
        ▲                                         │
        └────── static build served by the same process
```

The app is a single Node process in a single Docker image. For an internal tool at this scale, one deploy unit and one database file mean fewer moving parts to set up, review and keep running. The database is libSQL, which is SQLite-compatible: a local file in development and tests, and a free hosted Turso database in production. The free container host (Render) has no persistent disk, so data must live outside it.

## What I prioritized, and why

1. **The editing loop has to feel trustworthy.** A doc editor fails worst when it loses work. That's why I put time into:
   - debounced autosave with a visible status, so users can see whether their work is saved;
   - <kbd>Ctrl+S</kbd> to save immediately, plus a warning before leaving with unsaved changes;
   - automatic retry when the network or server fails;
   - **optimistic concurrency.** Every save sends the `baseVersion` it was based on. The server uses `UPDATE … WHERE version = ?`, and if no row changed it returns `409` with the current document. The UI then offers *load theirs* or *keep mine*. Two people editing the same doc never silently overwrite each other.
2. **Access control lives in one place.** `repo.roleFor(doc, user)` returns `owner | editor | viewer | null`, and one middleware (`loadDoc(minRole)`) guards every document route. A user with no access gets a **404**, not a 403, so other users can't find out which document IDs exist. Roles go beyond "has access": editors can edit but can't reshare or delete, and viewers get a read-only editor.
3. **Stored HTML is treated as untrusted.** Documents are shown to other users, so the server runs every write through `sanitize-html`, not just imports. The allowlist mirrors what the editor can represent (headings, emphasis, lists, links, quotes), and links are restricted to http/https/mailto.
4. **Import should create a usable document, not just accept a file.** `.docx` goes through `mammoth`, `.md` through `marked` and `.txt` through paragraph splitting. Each result is sanitized and becomes a new document named after the file. Unsupported or broken files get a specific `422` message, and the UI states the supported types and size limit.

## Key decisions and tradeoffs

| Decision | Why | Cost / what I'd revisit |
|---|---|---|
| Store **sanitized HTML**, not ProseMirror JSON | Import pipelines and export produce or consume HTML, and it is easy to inspect and test | Tied to the editor's HTML schema. JSON would be safer for future CRDT work |
| **Version-number conflicts**, not real-time CRDT (Yjs) | Prevents lost writes with ~30 lines of code and is fully testable; real-time sync means a websocket server and a different persistence model | No character-level merging: concurrent editors see a conflict and choose a version |
| **8 s polling** for others' changes | Shows "someone changed this" with no extra infrastructure | Not instant. A websocket or SSE channel is the natural next step |
| **Mocked auth** (choose a seeded user; identity in a signed, httpOnly cookie) | The brief allows it, and it makes the sharing flow quick to review | No passwords or sign-up. A real deployment would use SSO/OIDC |
| **libSQL (SQLite) via `@libsql/client`** | Zero setup locally (a file) and a free, persistent hosted option (Turso) with the same SQL. Reviewers never need to pay for anything | Each query is a network round trip in prod. Fine at this scale; Postgres would suit heavier relational use |
| **Share by email with existing users only** | Keeps the sharing model honest without an invitation system | Can't invite someone who doesn't have an account yet |

## Deliberately out of scope

Real-time co-editing cursors, comments and suggestions, version history, images and tables, folders and search, invitations for unknown emails, real authentication, and mobile-specific layout work beyond basic responsiveness.

## Testing

`tests/api.test.js` (Vitest + Supertest, against an in-memory database) covers:
- create, rename, edit and reopen, with formatting preserved
- sanitizing of stored HTML
- title validation
- 409 conflict detection
- owner/editor/viewer permissions and revoking access
- 404 hiding for documents you can't access
- share validation
- import of .md, .txt and a real .docx, plus rejection of unsupported or corrupt files

The UI flows were checked by hand in Chrome: formatting, autosave and reload, sharing, a viewer's read-only state, remote changes being picked up, the conflict banner, and import.

## With another 2–4 hours

1. Replace polling with SSE and show who is viewing (presence avatars).
2. Version history: keep a snapshot every N saves (the `version` column already exists) and let users restore one.
3. Playwright end-to-end tests for the two-user sharing and conflict flows.
4. Attach the original uploaded file to the document, and support image paste with object storage.
