// Agent cash handover (Cash Management), from GET /cash/handover: reading the count typed on the screen, and the slip to print and sign. Money in paise. What must be
// handed over is always the server's figure; only the notes typed here are added up here.
import { dateText } from '../chit/chitBook.js';
import { parsePaise } from '../chit/shared.js';
import { getBusiness, printPage, tableHtml } from '../chit/exportTable.js';
import { modeName } from '../chit/dayBook.js';

export const HANDOVER_VIEW = ['cashview', 'cashentry', 'cashcount', 'cashapprove', 'cashcorrect', 'auction', 'chitcollect'];
const en = e => e;
// Whole rupees without the .00; the minus is a true minus sign.
export const rupees = p => (p < 0 ? '−' : '') + '₹' + (Math.abs(p) / 100).toLocaleString('en-IN', Math.abs(p) % 100 ? { minimumFractionDigits: 2 } : {});

// The boxes as typed → { countedPaise, started, valid }. started: something was typed (an untouched form is "not counted", never a shortage of everything).
export function readCount(notes, counts, coins) {
  let countedPaise = 0, valid = true, started = false;
  for (const n of notes) { const s = String(counts[n] ?? '').trim(); if (!s) continue; started = true; if (/^\d{1,6}$/.test(s)) countedPaise += Number(s) * n * 100; else valid = false; }
  const c = String(coins ?? '').trim();
  if (c) { started = true; const p = parsePaise(c); if (p == null) valid = false; else countedPaise += p; }
  return { countedPaise, started, valid };
}
export const countsOf = h => ({ counts: Object.fromEntries(Object.entries(h.counts || {}).filter(([, n]) => n > 0).map(([k, n]) => [k, String(n)])), coins: h.coinsPaise ? String(h.coinsPaise / 100) : '' });

export function difference(p, L = en) {
  if (p == null) return { key: 'none', label: L('Not counted yet', 'இன்னும் எண்ணவில்லை') };
  return p === 0 ? { key: 'ok', label: L('Exact', 'சரியாக உள்ளது') } : p < 0 ? { key: 'short', label: L('Shortage', 'பற்றாக்குறை') } : { key: 'extra', label: L('Extra', 'அதிகம்') };
}
export const signed = p => (p > 0 ? '+' : '') + rupees(p);
export const bizName = (b, L = en) => ({ finance: L('Finance', 'நிதி'), veg: L('Vegetables', 'காய்கறி'), property: L('Property', 'சொத்து') })[b] || b;
export const groupsText = r => (r.what === 'bad_debt' ? '' : r.groups.join(', '));
export const stamp = iso => (iso ? new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');

const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// One count on the slip: a handover already approved, or the one being filled in (no number; marked not approved, so it is never taken for a signed one).
function countHtml(x, notes, L) {
  const M = { money: true }, rows = notes.filter(n => Number(x.counts[n]) > 0).map(n => [`₹${n} × ${Number(x.counts[n])}`, n * Number(x.counts[n]) * 100]);
  if (x.coinsPaise) rows.push([L('Coins', 'நாணயங்கள்'), x.coinsPaise]);
  rows.push([L('Cash to hand over', 'ஒப்படைக்க வேண்டிய ரொக்கம்'), x.expectedPaise], [difference(x.countedPaise - x.expectedPaise, L).label, x.countedPaise - x.expectedPaise]);
  const line = x.no ? `${x.no} · ${L('approved by', 'ஒப்புதல்')} ${x.approvedByName} · ${stamp(x.approvedAt)}` : L('NOT APPROVED YET', 'இன்னும் ஒப்புதல் இல்லை');
  return `<h2 style="margin-top:16px">${esc(line)}</h2>${tableHtml({ columns: [{ label: L('Notes', 'நோட்டுகள்') }, { label: L('Amount', 'தொகை'), ...M }], rows: [...rows.slice(0, -2), [L('Cash counted', 'எண்ணிய ரொக்கம்'), x.countedPaise], ...rows.slice(-2)] }, true)}${x.note ? `<div class="sub" style="margin-top:6px">${esc(L('Reason', 'காரணம்'))}: ${esc(x.note)}</div>` : ''}`;
}
// draft: the count on the screen, when it is not approved yet.
export function slipHtml(r, draft, L = en) {
  const a = r.agent, M = { money: true }, counts = [...a.handovers.filter(h => h.status === 'approved'), ...(draft ? [draft] : [])];
  const list = { columns: [{ label: L('Receipt no.', 'ரசீது எண்'), nowrap: true }, { label: L('Time', 'நேரம்'), nowrap: true }, { label: L('Member', 'உறுப்பினர்') }, { label: L('Chit group', 'சீட்டுக் குழு') }, { label: L('Mode', 'முறை') }, { label: L('Amount', 'தொகை'), ...M }],
    rows: a.receipts.map(x => [x.receiptNo, x.enteredOn ? dateText(x.enteredOn) : x.time, x.memberName, groupsText(x), modeName(x.mode, L), x.amountPaise]), foot: [L('Total', 'மொத்தம்'), '', '', '', '', a.totalPaise] };
  const sign = [`${L('Collection agent', 'வசூல் முகவர்')}: ${a.name}`, L('Office cashier', 'அலுவலக காசாளர்')];
  return `<h1>${esc(getBusiness())}</h1><h2>${esc(L('Agent cash handover', 'முகவர் ரொக்க ஒப்படைப்பு'))}</h2><div class="sub">${esc(a.name)}${a.noLogin ? '' : ` (${esc(a.username)})`} · ${esc(L('collections of', 'வசூல் தேதி'))} ${esc(dateText(r.date))}</div>
${counts.map(x => countHtml(x, r.notes, L)).join('')}<h2 style="margin-top:16px">${esc(L('Receipts', 'ரசீதுகள்'))}</h2>${tableHtml(list, true)}
<div style="display:grid;grid-template-columns:1fr 1fr;gap:48px;padding-top:64px;break-inside:avoid">${sign.map(s => `<div style="border-top:1px solid #0F172A;padding-top:6px;text-align:center;font-size:13px">${esc(s)}</div>`).join('')}</div>`;
}
export const printSlip = (r, draft, L) => printPage(L('Agent cash handover', 'முகவர் ரொக்க ஒப்படைப்பு'), slipHtml(r, draft, L), { big: true });
