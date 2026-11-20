// Thin fetch wrapper. All data shown in the UI comes from these calls (i.e. from the database).
const KEY = 'codepulse.token';

export const session = {
  get token() { return localStorage.getItem(KEY); },
  set token(t) { if (t) localStorage.setItem(KEY, t); else localStorage.removeItem(KEY); },
};

export class ApiError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

async function request(method, url, { body, form, raw } = {}) {
  const headers = {};
  if (session.token) headers.Authorization = `Bearer ${session.token}`;
  let payload;
  if (form) payload = form;
  else if (body !== undefined) { headers['content-type'] = 'application/json'; payload = JSON.stringify(body); }
  let res;
  try { res = await fetch(`/api${url}`, { method, headers, body: payload }); }
  catch (_) { throw new ApiError('Cannot reach the CodePulse server. Is it running?', 0); }
  if (res.status === 401 && session.token) { session.token = null; window.dispatchEvent(new Event('codepulse:logout')); }
  if (raw) return res;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.error || `Request failed (${res.status})`, res.status);
  return data;
}

export const api = {
  get: (u) => request('GET', u),
  post: (u, body) => request('POST', u, { body: body ?? {} }),
  patch: (u, body) => request('PATCH', u, { body }),
  del: (u) => request('DELETE', u),
  upload: (u, form) => request('POST', u, { form }),
};

/** Download an authenticated file (report, Mermaid, ...). */
export async function download(url, fallbackName) {
  const res = await request('GET', url, { raw: true });
  if (!res.ok) { const d = await res.json().catch(() => ({})); throw new ApiError(d.error || 'Download failed', res.status); }
  const cd = res.headers.get('content-disposition') || '';
  const name = (/filename="([^"]+)"/.exec(cd) || [])[1] || fallbackName;
  saveBlob(await res.blob(), name);
}

export function saveBlob(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
