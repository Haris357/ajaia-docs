export class ApiError extends Error {
  constructor(status, body) {
    super(body?.error ?? `Request failed (${status})`);
    this.status = status;
    this.body = body;
  }
}

async function request(method, url, body) {
  const init = { method, credentials: 'same-origin', headers: {} };
  if (body instanceof FormData) init.body = body;
  else if (body !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(`/api${url}`, init);
  } catch {
    throw new ApiError(0, { error: 'Network error: check your connection.' });
  }
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data);
  return data;
}

export const api = {
  session: () => request('GET', '/session'),
  signIn: (userId) => request('POST', '/session', { userId }),
  signOut: () => request('DELETE', '/session'),
  users: () => request('GET', '/users'),
  listDocuments: () => request('GET', '/documents'),
  createDocument: (body = {}) => request('POST', '/documents', body),
  importDocument: (file) => {
    const form = new FormData();
    form.append('file', file);
    return request('POST', '/documents/import', form);
  },
  getDocument: (id) => request('GET', `/documents/${id}`),
  updateDocument: (id, body) => request('PATCH', `/documents/${id}`, body),
  deleteDocument: (id) => request('DELETE', `/documents/${id}`),
  share: (id, email, role) => request('PUT', `/documents/${id}/shares`, { email, role }),
  unshare: (id, userId) => request('DELETE', `/documents/${id}/shares/${userId}`),
};

export const IMPORT_ACCEPT = '.txt,.md,.markdown,.docx';
