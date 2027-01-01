// API client. In development Vite forwards /api to the backend (see vite.config.js).
// When the backend is hosted elsewhere, set VITE_API_URL to its address, with or without /api,
// e.g. https://api.nellaifruits.in or https://api.nellaifruits.in/api
const raw = (import.meta.env.VITE_API_URL || '').trim().replace(/\/+$/, '');
export const API_BASE = raw ? (raw.endsWith('/api') ? raw : raw + '/api') : '/api';

// The sign-in is an HTTP-only cookie the server sets and clears: nothing here can read it, and the browser sends it by itself. (The token older versions kept is removed.)
const credentials = raw ? 'include' : 'same-origin';
try { localStorage.removeItem('nf-token'); } catch (e) { /* private mode */ }
// Before anyone is signed in a 401 is an answer about the password or the code, not the end of a session.
const SIGNING_IN = ['/auth/login', '/auth/2fa/verify-login'];

// App.jsx sets this so an expired or revoked session sends the user back to the sign-in page.
let onSignedOut = () => {};
export const whenSignedOut = fn => { onSignedOut = fn; };

// A file from the API (the full backup): saved by the browser under the name the server gives it.
export async function apiDownload(path, fallbackName) {
  let res;
  try { res = await fetch(API_BASE + path, { credentials }); }
  catch (e) { throw new Error('Cannot reach the server at ' + API_BASE + '. Check that the backend is running.'); }
  if (!res.ok) {
    const json = await res.json().catch(() => ({}));
    if (res.status === 401) onSignedOut(json.error);
    throw new Error(json.error || `Download failed (${res.status})`);
  }
  let blob;
  try { blob = await res.blob(); } catch (e) { throw new Error('The download was cut off. Try again.'); }
  const m = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = m ? m[1] : fallbackName; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  return blob.size;
}

// The delete password: when the server answers that a delete needs it, this asks for it (DeletePasswordHost) and sends the request again.
// The asker answers the password, or null if the person cancels.
let askDeletePassword = null;
export const whenDeletePasswordNeeded = fn => { askDeletePassword = fn; };

export async function api(path, method = 'GET', body) {
  let deletePassword = '';
  for (;;) {
    let res;
    try {
      res = await fetch(API_BASE + path, {
        method, credentials,
        headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(deletePassword ? { 'X-Delete-Password': deletePassword } : {}) },
        body: body ? JSON.stringify(body) : undefined
      });
    } catch (e) {
      throw new Error('Cannot reach the server at ' + API_BASE + '. Check that the backend is running.');
    }
    const json = await res.json().catch(() => ({}));
    if (res.status === 401 && !SIGNING_IN.includes(path)) onSignedOut(json.error);
    if (res.status === 403 && json.code === 'delete_password' && askDeletePassword) {
      const given = await askDeletePassword({ wrong: !!json.wrong });
      if (given == null) { const err = new Error('Nothing was deleted: the delete password was not entered'); err.status = 403; err.cancelled = true; throw err; }
      deletePassword = given;
      continue;
    }
    if (!res.ok) { const err = new Error(json.error || `Request failed (${res.status})`); err.status = res.status; err.data = json; throw err; }
    return json;
  }
}
