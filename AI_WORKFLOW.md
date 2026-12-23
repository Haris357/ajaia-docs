# AI workflow note

## Tools used

- **Claude Code (Claude Opus) in VS Code** was my main pair-programmer. I used it to scaffold the project, write first drafts of the server, client and tests, run the test suite, and drive a real Chrome browser to check UI flows.
- I made the product decisions: scope, data model, conflict strategy and what to leave out. I reviewed each piece of generated code before keeping it.

## Where AI materially sped things up

- **Boilerplate and wiring:** the Express routes, the Vite/React setup, the TipTap toolbar and the CSS. This was a few minutes of generation, then review, instead of an hour of typing.
- **The test suite:** I described the behaviours to pin down (role matrix, 404 hiding, 409 conflicts, import edge cases). The AI wrote the Supertest cases, and I checked that each assertion tests the behaviour and not the implementation.
- **Browser checks:** the agent clicked through the real UI (create → format → reload → share → switch to the viewer account → import), and it simulated a second user editing the doc through the API to trigger the conflict banner. That flow is tedious to repeat by hand.
- **Sample files:** it generated a real `.docx` with python-docx, so import is tested against an actual Word file rather than a mock.
- **Walkthrough video:** it scripted headless Chrome to capture each step of the real app, then built the video with HyperFrames and a local AI voice. Capturing those screenshots exposed one more bug: after reloading a newly created document, the title was selected again. That is fixed.

## What I changed or rejected

- **Underline was lost on .docx import.** The first version of the import used `mammoth` with default settings and passed a quick look. Running a real Word file through it showed that underline was dropped silently, because mammoth ignores it by default. I added an explicit `u => u` style map and a regression test that uses the sample `.docx`.
- **Share dialog focus bug.** The generated dialog used React `autoFocus` on the email field, but `<dialog>.showModal()` moves focus to the first focusable element (the close button). Typing an email after opening the dialog went nowhere. The browser test caught this, and I fixed it by focusing the input explicitly after `showModal()`.
- **Windows-only dev script bug.** The first `npm run dev` script used `cmd1 & cmd2`, which runs both processes on macOS and Linux but runs them one after the other under Windows' cmd, so Vite never started. I replaced it with `concurrently`.
- **Rejected suggestions:**
  - `better-sqlite3`: a native build step that often breaks on Windows and in slim containers. I first used Node's built-in `node:sqlite`. When the planned host (Railway) turned out to need a paid plan, I moved to `@libsql/client` so the same SQLite code could run against a free hosted Turso database. Because all queries already went through one repository module, this was a contained change, and the same tests confirmed it.
  - Returning 403 for documents a user can't see: this reveals which IDs exist, so the API returns 404.
  - Sanitizing only at import time: every write is sanitized, because shared HTML is shown to other users.
- **Scope pushback:** a real-time CRDT (Yjs + websockets) was an obvious "impressive" option. I chose version-based conflict detection plus polling, because it prevents lost work, is testable, and fits the time box. The tradeoff is explained in ARCHITECTURE.md.

## How I verified correctness and quality

1. **Automated:** 12 API tests (Vitest + Supertest, in-memory DB) on every change, covering permissions, conflicts, sanitizing, validation and import.
2. **Manual, in a real browser:**
   - formatting shortcuts and toolbar
   - autosave, then a hard reload to confirm the content persisted
   - sharing errors (unknown email)
   - the viewer's read-only state
   - remote changes appearing via polling
   - the conflict banner and *keep mine*
   - Markdown import
   - no console errors
3. **Reading the code:** I read every generated function before keeping it, paying most attention to the access checks (`roleFor` and `loadDoc`) and to the save queue in the editor. The save queue is where concurrency bugs would hide: refs are used instead of state, so async callbacks never see stale versions.
