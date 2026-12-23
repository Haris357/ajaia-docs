import sanitizeHtml from 'sanitize-html';
import mammoth from 'mammoth';
import { marked } from 'marked';

export const MAX_TITLE_LENGTH = 200;
export const MAX_CONTENT_BYTES = 1_000_000; // ~1 MB of HTML per document
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
export const IMPORT_TYPES = {
  '.txt': 'Plain text',
  '.md': 'Markdown',
  '.markdown': 'Markdown',
  '.docx': 'Word document',
};

/**
 * Allowlist that mirrors what the editor can represent. Stored HTML is
 * rendered for other users, so it is sanitized on every write, not just import.
 */
const SANITIZE_OPTIONS = {
  allowedTags: [
    'p', 'br', 'h1', 'h2', 'h3', 'strong', 'b', 'em', 'i', 'u', 's', 'code', 'pre',
    'blockquote', 'ul', 'ol', 'li', 'a', 'hr',
  ],
  allowedAttributes: { a: ['href', 'target', 'rel'], ol: ['start'] },
  allowedSchemes: ['http', 'https', 'mailto'],
  transformTags: {
    // Collapse deeper headings to the levels the editor exposes.
    h4: 'h3', h5: 'h3', h6: 'h3',
    a: sanitizeHtml.simpleTransform('a', { rel: 'noopener noreferrer nofollow', target: '_blank' }),
  },
};

export const sanitizeContent = (html) => sanitizeHtml(String(html ?? ''), SANITIZE_OPTIONS);

const escapeHtml = (s) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function textToHtml(text) {
  return text
    .replace(/\r\n?/g, '\n')
    .split(/\n{2,}/)
    .map((para) => para.trim())
    .filter(Boolean)
    .map((para) => `<p>${escapeHtml(para).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

export function extensionOf(filename) {
  const m = /\.[^.]+$/.exec(String(filename).toLowerCase());
  return m ? m[0] : '';
}

export function titleFromFilename(filename) {
  const base = String(filename).replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
  return (base || 'Imported document').slice(0, MAX_TITLE_LENGTH);
}

export class ImportError extends Error {}

/** Convert an uploaded file buffer into sanitized editor HTML. */
export async function fileToHtml(filename, buffer) {
  const ext = extensionOf(filename);
  if (!(ext in IMPORT_TYPES)) {
    throw new ImportError(
      `Unsupported file type "${ext || 'none'}". Supported: ${Object.keys(IMPORT_TYPES).join(', ')}`,
    );
  }
  let html;
  if (ext === '.docx') {
    try {
      ({ value: html } = await mammoth.convertToHtml({ buffer }, { styleMap: ['u => u'] }));
    } catch {
      throw new ImportError('Could not read this .docx file. Is it a valid Word document?');
    }
  } else {
    const text = buffer.toString('utf8');
    if (text.includes('\u0000')) throw new ImportError('File does not look like text.');
    html = ext === '.txt' ? textToHtml(text) : await marked.parse(text);
  }
  const clean = sanitizeContent(html);
  if (!clean.trim()) throw new ImportError('The file has no importable content.');
  return clean;
}
