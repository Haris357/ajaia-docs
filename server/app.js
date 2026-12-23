import express from 'express';
import cookieParser from 'cookie-parser';
import multer from 'multer';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  sanitizeContent, fileToHtml, titleFromFilename, ImportError,
  MAX_TITLE_LENGTH, MAX_CONTENT_BYTES, MAX_UPLOAD_BYTES, IMPORT_TYPES,
} from './content.js';

const SESSION_COOKIE = 'sid';
const ROLES = ['viewer', 'editor'];

class HttpError extends Error {
  constructor(status, message, extra) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

const toDocDto = async (doc, role, repo) => ({
  id: doc.id,
  title: doc.title,
  content: doc.content,
  version: Number(doc.version),
  createdAt: doc.created_at,
  updatedAt: doc.updated_at,
  updatedBy: doc.updated_by ? await repo.getUser(doc.updated_by) : null,
  owner: await repo.getUser(doc.owner_id),
  role,
  shares: role === 'owner' ? await repo.listShares(doc.id) : undefined,
});

function validateTitle(title, { required = false } = {}) {
  if (title === undefined && !required) return undefined;
  if (typeof title !== 'string') throw new HttpError(400, 'Title must be a string.');
  const t = title.trim();
  if (!t) throw new HttpError(400, 'Title cannot be empty.');
  if (t.length > MAX_TITLE_LENGTH) {
    throw new HttpError(400, `Title must be at most ${MAX_TITLE_LENGTH} characters.`);
  }
  return t;
}

function validateContent(content) {
  if (content === undefined) return undefined;
  if (typeof content !== 'string') throw new HttpError(400, 'Content must be an HTML string.');
  if (Buffer.byteLength(content) > MAX_CONTENT_BYTES) {
    throw new HttpError(413, 'Document is too large to save (limit is about 1 MB).');
  }
  return sanitizeContent(content);
}

export function createApp(repo, { sessionSecret = 'dev-secret', clientDir } = {}) {
  const app = express();
  const secure = process.env.NODE_ENV === 'production';
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));
  app.use(cookieParser(sessionSecret));

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
  });

  // --- auth (mocked: pick a seeded user; identity kept in a signed cookie) ---
  const currentUser = async (req) => {
    const id = req.signedCookies?.[SESSION_COOKIE];
    return id ? repo.getUser(id) : null;
  };
  const requireUser = async (req, _res, next) => {
    req.user = await currentUser(req);
    if (!req.user) throw new HttpError(401, 'Please sign in.');
    next();
  };

  /** Loads the document and enforces a minimum role. 404 (not 403) hides existence. */
  const ROLE_RANK = { viewer: 1, editor: 2, owner: 3 };
  const loadDoc = (minRole) => async (req, _res, next) => {
    const role = await repo.roleFor(req.params.id, req.user.id);
    if (!role) throw new HttpError(404, 'Document not found.');
    if (ROLE_RANK[role] < ROLE_RANK[minRole]) {
      throw new HttpError(403, `You need ${minRole} access to do that.`);
    }
    req.doc = await repo.getDocument(req.params.id);
    req.role = role;
    next();
  };

  const api = express.Router();

  api.get('/health', (_req, res) => res.json({ ok: true }));

  api.get('/session', async (req, res) => res.json({ user: await currentUser(req) }));

  api.post('/session', async (req, res) => {
    const user = await repo.getUser(req.body?.userId);
    if (!user) throw new HttpError(400, 'Unknown user.');
    res.cookie(SESSION_COOKIE, user.id, {
      signed: true, httpOnly: true, sameSite: 'lax', secure, maxAge: 7 * 24 * 3600 * 1000,
    });
    res.json({ user });
  });

  api.delete('/session', (_req, res) => {
    res.clearCookie(SESSION_COOKIE);
    res.status(204).end();
  });

  // Public on purpose: the login screen lists demo accounts.
  api.get('/users', async (_req, res) => res.json({ users: await repo.listUsers() }));

  api.get('/documents', requireUser, async (req, res) => {
    res.json(await repo.listDocuments(req.user.id));
  });

  api.post('/documents', requireUser, async (req, res) => {
    const title = validateTitle(req.body?.title) ?? 'Untitled document';
    const content = validateContent(req.body?.content) ?? '';
    const doc = await repo.createDocument(req.user.id, { title, content });
    res.status(201).json(await toDocDto(doc, 'owner', repo));
  });

  api.post('/documents/import', requireUser, (req, res, next) => {
    upload.single('file')(req, res, async (err) => {
      try {
        if (err?.code === 'LIMIT_FILE_SIZE') {
          throw new HttpError(413, `File is too large (max ${MAX_UPLOAD_BYTES / 1024 / 1024} MB).`);
        }
        if (err) throw new HttpError(400, err.message);
        if (!req.file) throw new HttpError(400, 'No file was uploaded (field name "file").');
        // multer decodes filenames as latin1; recover UTF-8 names.
        const name = Buffer.from(req.file.originalname, 'latin1').toString('utf8');
        const content = await fileToHtml(name, req.file.buffer);
        const doc = await repo.createDocument(req.user.id, { title: titleFromFilename(name), content });
        res.status(201).json(await toDocDto(doc, 'owner', repo));
      } catch (e) {
        next(e instanceof ImportError ? new HttpError(422, e.message) : e);
      }
    });
  });

  api.get('/import-types', (_req, res) => res.json({ types: IMPORT_TYPES, maxBytes: MAX_UPLOAD_BYTES }));

  api.get('/documents/:id', requireUser, loadDoc('viewer'), async (req, res) => {
    res.json(await toDocDto(req.doc, req.role, repo));
  });

  api.patch('/documents/:id', requireUser, loadDoc('editor'), async (req, res) => {
    const title = validateTitle(req.body?.title);
    const content = validateContent(req.body?.content);
    const baseVersion = req.body?.baseVersion;
    if (!Number.isInteger(baseVersion)) throw new HttpError(400, 'baseVersion (integer) is required.');
    if (title === undefined && content === undefined) throw new HttpError(400, 'Nothing to update.');

    const result = await repo.updateDocument(req.doc.id, req.user.id, { title, content, baseVersion });
    if (result.conflict) {
      throw new HttpError(409, 'This document was changed by someone else since you loaded it.', {
        current: await toDocDto(result.conflict, req.role, repo),
      });
    }
    res.json(await toDocDto(result.doc, req.role, repo));
  });

  api.delete('/documents/:id', requireUser, loadDoc('owner'), async (req, res) => {
    await repo.deleteDocument(req.doc.id);
    res.status(204).end();
  });

  api.put('/documents/:id/shares', requireUser, loadDoc('owner'), async (req, res) => {
    const { email, role = 'editor' } = req.body ?? {};
    if (!ROLES.includes(role)) throw new HttpError(400, `Role must be one of: ${ROLES.join(', ')}.`);
    if (typeof email !== 'string' || !email.trim()) throw new HttpError(400, 'Email is required.');
    const target = await repo.getUserByEmail(email);
    if (!target) throw new HttpError(404, `No user with email ${email.trim()}.`);
    if (target.id === req.doc.owner_id) throw new HttpError(400, 'The owner already has full access.');
    await repo.upsertShare(req.doc.id, target.id, role);
    res.json({ shares: await repo.listShares(req.doc.id) });
  });

  api.delete('/documents/:id/shares/:userId', requireUser, loadDoc('owner'), async (req, res) => {
    if (!(await repo.removeShare(req.doc.id, req.params.userId))) {
      throw new HttpError(404, 'That user does not have access.');
    }
    res.json({ shares: await repo.listShares(req.doc.id) });
  });

  api.use((_req, _res, next) => next(new HttpError(404, 'Not found.')));

  app.use('/api', api);

  // Serve the built SPA in production.
  if (clientDir && existsSync(clientDir)) {
    app.use(express.static(clientDir, { index: false, maxAge: '1h' }));
    app.get('/{*splat}', (_req, res) => res.sendFile(join(clientDir, 'index.html')));
  }

  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err.type === 'entity.parse.failed') err = new HttpError(400, 'Malformed JSON body.');
    if (err.type === 'entity.too.large') err = new HttpError(413, 'Request body too large.');
    const status = err.status ?? 500;
    if (status >= 500) console.error(err);
    res.status(status).json({
      error: status >= 500 ? 'Something went wrong on our side.' : err.message,
      ...err.extra,
    });
  });

  return app;
}
