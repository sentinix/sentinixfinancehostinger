// The audit trail on the screen: readable action text, before/after values, filters for the request, and the CSV export.
// Pure functions (no React), tested in test/audit-trail.test.js.

const IST = { timeZone: 'Asia/Kolkata' };
export const when = at => new Date(at).toLocaleString('en-IN', { ...IST, day: '2-digit', month: '2-digit', year: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' }).replace(/\//g, '-');

// "payment_reversed" → "Payment reversed" when the server did not send a label.
export const humanize = code => { const t = String(code || '').replace(/_/g, ' ').trim(); return t ? t[0].toUpperCase() + t.slice(1) : ''; };
export const labelOf = (row, actions = []) => { const a = actions.find(x => x.action === row.action); return (a && a.label) || row.label || humanize(row.action); };

// Query string for GET /audit/search from the filter form; empty fields are left out.
export function searchQuery(f, page = 1, limit = 50) {
  const q = new URLSearchParams();
  for (const k of ['from', 'to', 'user', 'action', 'entityType', 'entityId', 'q']) { const v = String(f[k] || '').trim(); if (v) q.set(k, v); }
  if (page > 1) q.set('page', page);
  if (limit !== 50) q.set('limit', limit);
  return q.toString();
}
export const filterProblem = f => (f.from && f.to && f.from > f.to ? 'The from date is after the to date' : '');

const show = v => (v === null || v === undefined || v === '' ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v));
// Rows for the before/after table: every key that appears on either side.
export function changeRows(previous, next) {
  const p = previous && typeof previous === 'object' ? previous : {}, n = next && typeof next === 'object' ? next : {};
  return [...new Set([...Object.keys(p), ...Object.keys(n)])].map(k => ({ field: k, before: show(p[k]), after: show(n[k]), changed: show(p[k]) !== show(n[k]) }));
}
export const hasChange = row => !!((row.previous && Object.keys(row.previous).length) || (row.next && Object.keys(row.next).length));
export const approvalText = a => (!a ? '' : a.by ? `Approved by ${a.by}${a.permission ? ' (' + a.permission + ')' : ''}` : 'Approved');

const CSV_COLUMNS = ['When', 'User', 'User ID', 'Action', 'Entity type', 'Entity ID', 'Previous values', 'New values', 'Reason', 'Approval'];
const cell = v => { const t = String(v ?? ''); return /[",\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
export function auditCsv(rows, actions = []) {
  const lines = [CSV_COLUMNS.join(',')];
  for (const r of rows) lines.push([when(r.at), r.by, r.userId, labelOf(r, actions), r.entityType, r.entityId, r.previous ? JSON.stringify(r.previous) : '', r.next ? JSON.stringify(r.next) : '', r.reason, approvalText(r.approval)].map(cell).join(','));
  return lines.join('\r\n');
}
