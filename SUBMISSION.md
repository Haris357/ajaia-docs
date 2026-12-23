# Submission: Ajaia Docs

**Candidate:** Haris Imran
**Live app:** https://ajaia-docs-mjej.onrender.com (no password; pick Alice, Bob or Carol on the sign-in screen)
**Walkthrough video:** see [VIDEO_URL.txt](VIDEO_URL.txt)

## Included

| Item | Location |
|---|---|
| Source code | `server/` (API), `client/` (React app), `tests/`, `package.json`, `vite.config.js` |
| Setup and run instructions | [README.md](README.md) |
| Architecture note | [ARCHITECTURE.md](ARCHITECTURE.md) |
| AI workflow note | [AI_WORKFLOW.md](AI_WORKFLOW.md) |
| Walkthrough video URL | [VIDEO_URL.txt](VIDEO_URL.txt) |
| Deployment config | `Dockerfile`, `.dockerignore`, `render.yaml` (Render free tier + Turso free database) |
| Automated tests | `tests/api.test.js` (12 tests, `npm test`) |
| Sample import files | `samples/` (.md, .txt, .docx) |

## Test accounts

| User | Email | Seeded access |
|---|---|---|
| Alice Chen | alice@ajaia.test | Owner of "Q1 Planning Notes" |
| Bob Martinez | bob@ajaia.test | Editor on Alice's doc; owns a private doc |
| Carol Okafor | carol@ajaia.test | Viewer on Alice's doc |

## Status

**Working end to end:**
- create, rename, edit, autosave, reopen and delete documents
- rich text: bold, italic, underline, strike, H1–H3, bulleted and numbered lists, quote, divider
- importing .txt, .md and .docx files as new documents
- sharing by email with editor or viewer roles, plus changing and revoking access
- separate owned and shared lists
- conflict detection on concurrent edits
- polling-based pickup of other users' changes
- Markdown export
- persistence in SQLite locally and Turso (hosted libSQL) in production

**Stretch items done:** role-based permissions (viewer/editor) and export to Markdown.

**Not built (deliberately):**
- real-time character-level co-editing
- comments and suggestions
- version history
- images and tables
- real authentication

**Next 2–4 hours:**
1. SSE/websocket change feed and presence indicators
2. version history built on the existing `version` column
3. Playwright two-user end-to-end tests
4. storing the original uploaded file as an attachment
