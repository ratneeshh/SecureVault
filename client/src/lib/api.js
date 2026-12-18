export class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// Every state-changing request needs the X-Requested-With header (the server's CSRF guard).
const BASE_HEADERS = { 'X-Requested-With': 'SecureVault' };

export async function api(path, { method = 'GET', body } = {}) {
  const headers = { ...BASE_HEADERS };
  let payload;
  if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  let res;
  try {
    res = await fetch(`/api${path}`, { method, headers, body: payload, credentials: 'same-origin' });
  } catch {
    throw new ApiError(0, 'Cannot reach the server. Check that the API is running.');
  }
  let data = null;
  try { data = await res.json(); } catch { /* empty body */ }
  if (!res.ok) throw new ApiError(res.status, data?.error || 'Request failed');
  return data;
}

// XHR instead of fetch so we can report upload progress.
export function uploadFile(file, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/files');
    xhr.setRequestHeader('X-Requested-With', 'SecureVault');
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress?.(e.loaded / e.total); };
    xhr.onload = () => {
      let d = null;
      try { d = JSON.parse(xhr.responseText); } catch { /* ignore */ }
      if (xhr.status >= 200 && xhr.status < 300) resolve(d);
      else reject(new ApiError(xhr.status, d?.error || 'Upload failed'));
    };
    xhr.onerror = () => reject(new ApiError(0, 'Cannot reach the server. Check that the API is running.'));
    const form = new FormData();
    form.append('file', file);
    xhr.send(form);
  });
}

export function formatBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(1)} GB`;
}

export const formatDate = (d) =>
  new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(d));
