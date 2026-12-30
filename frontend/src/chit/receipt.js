// A printed receipt for a payment collected in the Chit menu (the print window also offers Save as PDF).
import { paiseINR } from './shared.js';
import { printPage } from './exportTable.js';
import { dateText, phoneText, MODE_TEXT } from './chitBook.js';

const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// The amount at the top is everything received; with a late fee, its two parts under it.
const feeRows = (r, row) => (r.lateFeePaise ? row('Instalment', esc(paiseINR(r.amountPaise))) + row('Late fee', esc(paiseINR(r.lateFeePaise))) + row('Total received', `<b>${esc(paiseINR(r.amountPaise + r.lateFeePaise))}</b>`) : '');
export function receiptHtml(r) {
  const row = (k, v) => `<tr><td class="k">${esc(k)}</td><td>${v}</td></tr>`;
  if (r.kind === 'collection') return collectionHtml(r, row);
  const bal = r.balancePaise == null ? '' : r.balancePaise < 0 ? `Still to pay ${esc(paiseINR(-r.balancePaise))}` : r.balancePaise > 0 ? `Excess ${esc(paiseINR(r.balancePaise))}` : 'Fully paid';
  return `<style>.rc{max-width:520px;border:1px solid #0F172A;border-radius:8px;padding:16px 20px}.rc h1{text-align:center}.rc .amt{font-size:24px;font-weight:700;text-align:center;margin:10px 0}
.rc table{margin-top:6px}.rc td{border:0;padding:3px 0;font-size:13px}.rc td.k{color:#64748B;width:42%}.rc .sig{margin-top:36px;display:flex;justify-content:space-between;font-size:12px;color:#64748B}
.rc .void{color:#B91C1C;font-weight:700;text-align:center;border:2px solid #B91C1C;padding:4px;margin:8px 0}</style>
<div class="rc"><h1>${esc(r.business)}</h1><div class="sub" style="text-align:center">Chit payment receipt</div>
${r.status === 'reversed' ? `<div class="void">REVERSED: ${esc(r.reverseReason)}</div>` : ''}
<table>${row('Receipt no.', `<b>${esc(r.receiptNo)}</b>`)}${row('Date', esc(dateText(r.date)))}</table>
<div class="amt">${esc(paiseINR(r.amountPaise + (r.lateFeePaise || 0)))}</div>
<table>${feeRows(r, row)}${row('Received from', `<b>${esc(r.member.name)}</b>${r.member.phone ? ' · ' + esc(phoneText(r.member.phone)) : ''}`)}
${row('Group', `${esc(r.group.name)} · ${esc(r.group.number)} (${esc(paiseINR(r.group.valuePaise))}, ${r.group.months} months)`)}
${row('For', `Month ${r.month}${r.monthDate ? ' · ' + esc(dateText(r.monthDate)) : ''}${r.kind === 'advance' ? ' · advance' : ''}`)}
${row('Paid by', esc(MODE_TEXT[r.mode] || r.mode || '—'))}${r.note ? row('Note', esc(r.note)) : ''}
${r.owedPaise != null ? row('Owed for the month', esc(paiseINR(r.owedPaise))) + row('Paid for the month', esc(paiseINR(r.paidPaise))) + row('Balance', `<b>${bal}</b>`) : ''}
${r.by ? row('Collected by', esc(r.by)) : ''}</table>
<div class="sig"><span>Member's signature</span><span>For ${esc(r.business)}</span></div></div>`;
}
// A payment collected from a member and split over months of several groups (Collect from member): the amount once, then each group month it paid for.
function collectionHtml(r, row) {
  const part = x => `<tr><td>${esc(x.groupName)} · ${esc(x.groupNumber)}</td><td>Month ${x.month}${x.monthDate ? ' · ' + esc(dateText(x.monthDate)) : ''}</td>` +
    `<td class="r">${esc(paiseINR(x.cashPaise + x.excessPaise))}${x.excessPaise ? `<br><span class="k">${esc(paiseINR(x.excessPaise))} from the old amount</span>` : ''}${x.lateFeePaise ? `<br><span class="k">+ late fee ${esc(paiseINR(x.lateFeePaise))}</span>` : ''}</td></tr>`;
  return `<style>.rc{max-width:560px;border:1px solid #0F172A;border-radius:8px;padding:16px 20px}.rc h1{text-align:center}.rc .amt{font-size:24px;font-weight:700;text-align:center;margin:10px 0}
.rc table{margin-top:6px;width:100%}.rc td{border:0;padding:3px 0;font-size:13px}.rc td.k,.rc .k{color:#64748B}.rc td.k{width:42%}.rc td.r{text-align:right}.rc .parts td{border-top:1px solid #E2E8F0;padding:4px 0}
.rc .sig{margin-top:36px;display:flex;justify-content:space-between;font-size:12px;color:#64748B}.rc .void{color:#B91C1C;font-weight:700;text-align:center;border:2px solid #B91C1C;padding:4px;margin:8px 0}</style>
<div class="rc"><h1>${esc(r.business)}</h1><div class="sub" style="text-align:center">Chit payment receipt</div>
${r.status === 'reversed' ? `<div class="void">REVERSED: ${esc(r.reverseReason)}</div>` : ''}
<table>${r.receiptNo ? row('Receipt no.', `<b>${esc(r.receiptNo)}</b>`) : ''}${row('Date', esc(dateText(r.date)))}</table>
<div class="amt">${esc(paiseINR(r.amountPaise + (r.lateFeePaise || 0)))}</div>
<table>${feeRows(r, row)}${row('Received from', `<b>${esc(r.member.name)}</b>${r.member.phone ? ' · ' + esc(phoneText(r.member.phone)) : ''}`)}
${r.amountPaise ? row('Paid by', esc(MODE_TEXT[r.mode] || r.mode || '—')) : ''}${r.note ? row('Note', esc(r.note)) : ''}</table>
${r.parts.length ? `<table class="parts"><tr><td class="k">Group</td><td class="k">For</td><td class="k r">Amount</td></tr>${r.parts.map(part).join('')}</table>` : ''}
<table>${r.excessUsedPaise ? row('Old amount used', esc(paiseINR(r.excessUsedPaise))) : ''}${r.keptPaise ? row('Not put in any chit', `<b>${esc(paiseINR(r.keptPaise))}</b>`) : ''}
${r.heldNowPaise > 0 ? row('Old amount not in any chit now', esc(paiseINR(r.heldNowPaise))) : ''}${r.by ? row('Collected by', esc(r.by)) : ''}</table>
<div class="sig"><span>Member's signature</span><span>For ${esc(r.business)}</span></div></div>`;
}
// r: what GET /api/chit/payments/:id/receipt answers (or a collection's receipt).
export const printReceipt = r => printPage(`Receipt ${r.receiptNo}`, receiptHtml(r));
