export const money = n => (Math.round(n || 0) < 0 ? '−' : '') + '₹' + Math.abs(Math.round(n || 0)).toLocaleString('en-IN');
export const toDate = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
// DD-MM-YYYY (10-11-2026), never the month as a word.
const dmy = d => String(d.getDate()).padStart(2, '0') + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + d.getFullYear();
export const fmtDate = s => s ? dmy(toDate(s)) : '';
export const formData = e => Object.fromEntries(new FormData(e.target));

// Lookups shared by every page.
export function lookups(data) {
  const members = Object.fromEntries(data.members.map(m => [m.id, m]));
  const blocks = Object.fromEntries(data.blocks.map(b => [b.id, b]));
  const memberOf = c => members[c.memberId] || {};
  const blockOf = c => blocks[memberOf(c).blockId] || { name: 'No block', collector: 'Unassigned' };
  return { memberOf, blockOf };
}

export function download(filename, text, type = 'text/csv') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// The time now as 'HH:MM' (for a time field's starting value).
export const nowHM = () => { const d = new Date(); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
// A receipt's time as the server writes it ('8:30 am') to a time field's 'HH:MM'; '' when it is not in that form.
export const to24 = t => { const m = /^(\d{1,2}):(\d{2})\s*(am|pm)$/i.exec(String(t || '').trim()); if (!m) return ''; const h = (Number(m[1]) % 12) + (m[3].toLowerCase() === 'pm' ? 12 : 0); return String(h).padStart(2, '0') + ':' + m[2]; };
