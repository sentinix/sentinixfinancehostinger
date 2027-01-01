// Where each page was opened from, so a page's own Back link returns there (the list page, the member, the filters it was on) instead of
// a fixed list. Kept per history entry (React Router's location.key) in the tab's session storage: a refresh keeps it, the browser's Back
// and Forward find the same entry again. Pure functions here (tested); the hook and the link are in components/BackLink.jsx.
export const TRAIL_KEY = 'gk:backTrail';
const MAX = 200;   // the newest entries only

// The trail after moving to `to` (its key) from `prev` ({ key, path }), by React Router's navigation type:
// PUSH: opened from the page before; REPLACE: takes the place of the page before, so it keeps where that one came from (a form saved and
// replaced by the saved record goes back to the list the form was opened from); POP (Back, Forward, refresh): unchanged.
export function nextTrail(trail, type, to, prev) {
  if (!to || !to.key || !prev || type === 'POP' || to.key === prev.key) return trail;
  const from = type === 'REPLACE' ? trail[prev.key] : prev.path;
  if (!from || trail[to.key] === from) return trail;
  const out = { ...trail, [to.key]: from }, keys = Object.keys(out);
  for (const k of keys.slice(0, Math.max(0, keys.length - MAX))) delete out[k];
  return out;
}
// Where Back goes from `path`: the page it came from, unless that is the very same address; else the fallback (the module's list).
export function backFrom(trail, key, path, fallback) {
  const from = trail && key ? trail[key] : '';
  return from && from !== path && from.startsWith('/') ? from : fallback;
}
