// Small helpers the Chit screens share: money as paise and rupees, reading a CSV file, and who may see the Chit menu.

// Who may open the Chit menu: any of these permissions (the server checks every request; this only decides what to show).
export const CHIT_VIEW = ['auction', 'auctionread', 'auctioncollect', 'auctionpayout', 'chitcollect'];

// Paise as Indian-grouped rupees: 123456789 -> "₹12,34,567.89". Whole-number arithmetic only.
export function paiseINR(p) {
  if (p == null || !Number.isFinite(p)) return '·';
  const neg = p < 0, a = Math.abs(Math.round(p)), whole = String(Math.floor(a / 100)), frac = String(a % 100).padStart(2, '0');
  const last3 = whole.slice(-3), rest = whole.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return (neg ? '-' : '') + '₹' + (rest ? rest + ',' : '') + last3 + '.' + frac;
}
// Rupees typed as text ("12,500.50") as whole paise; null when it is not an amount.
export function parsePaise(text) {
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(text ?? '').trim().replace(/,/g, ''));
  return m ? Number(m[1]) * 100 + Number((m[2] || '').padEnd(2, '0')) : null;
}

// A CSV file as rows of cells (quotes, commas inside quotes and Windows line ends are handled).
export function parseCsv(text) {
  const rows = [];
  let row = [], cell = '', quoted = false;
  const s = String(text || '').replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) {
      if (ch === '"' && s[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') quoted = false; else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && s[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
