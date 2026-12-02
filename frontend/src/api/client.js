// API client. In development Vite forwards /api to the backend (see vite.config.js).
// When the backend is hosted elsewhere, set VITE_API_URL to its address, with or without /api,
// e.g. https://api.nellaifruits.in or https://api.nellaifruits.in/api
const raw = (import.meta.env.VITE_API_URL || '').trim().replace(/\/+$/, '');
export const API_BASE = raw ? (raw.endsWith('/api') ? raw : raw + '/api') : '/api';

// The sign-in token lives in this browser only. Signing out removes it.
const KEY = 'nf-token';
export const getToken = () => { try { return localStorage.getItem(KEY) || ''; } catch (e) { return ''; } };
export const setToken = t => { try { t ? localStorage.setItem(KEY, t) : localStorage.removeItem(KEY); } catch (e) { /* private mode */ } };

// App.jsx sets this so an expired or revoked session sends the user back to the sign-in page.
let onSignedOut = () => {};
export const whenSignedOut = fn => { onSignedOut = fn; };

// A file from the API (the full backup): saved by the browser under the name the server gives it.
export async function apiDownload(path, fallbackName) {
  const token = getToken();
  let res;
  try { res = await fetch(API_BASE + path, { headers: token ? { Authorization: 'Bearer ' + token } : {} }); }
  catch (e) { throw new Error('Cannot reach the server at ' + API_BASE + '. Check that the backend is running.'); }
  if (!res.ok) {
    const json = await res.json().catch(() => ({}));
    if (res.status === 401) { setToken(''); onSignedOut(json.error); }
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

// The credit limit: when a bill would take a customer past it and the Vegetable admin may allow it, this asks for the reason (CreditOverrideHost)
// and sends the bill again with it. The asker answers the reason, or null if the person cancels.
let askCreditOverride = null;
export const whenCreditOverrideNeeded = fn => { askCreditOverride = fn; };

export async function api(path, method = 'GET', body) {
  const token = getToken();
  let deletePassword = '', creditOverride = '';
  for (;;) {
    let res;
    try {
      res = await fetch(API_BASE + path, {
        method,
        headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(deletePassword ? { 'X-Delete-Password': deletePassword } : {}), ...(creditOverride ? { 'X-Credit-Override': encodeURIComponent(creditOverride) } : {}) },
        body: body ? JSON.stringify(body) : undefined
      });
    } catch (e) {
      throw new Error('Cannot reach the server at ' + API_BASE + '. Check that the backend is running.');
    }
    const json = await res.json().catch(() => ({}));
    if (res.status === 401 && path !== '/auth/login') { setToken(''); onSignedOut(json.error); }
    if (res.status === 403 && json.code === 'delete_password' && askDeletePassword) {
      const given = await askDeletePassword({ wrong: !!json.wrong });
      if (given == null) { const err = new Error('Nothing was deleted: the delete password was not entered'); err.status = 403; err.cancelled = true; throw err; }
      deletePassword = given;
      continue;
    }
    if (res.status === 409 && json.code === 'credit_limit' && json.canOverride && !creditOverride && askCreditOverride && method !== 'GET') {
      const given = await askCreditOverride(json);
      if (given != null) { creditOverride = given; continue; }
    }
    if (!res.ok) { const err = new Error(json.error || `Request failed (${res.status})`); err.status = res.status; err.data = json; throw err; }
    return json;
  }
}
