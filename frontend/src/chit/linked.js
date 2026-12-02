// What deleting an entry deletes with it (GET /chit/payments/:pid/linked or /chit/wallet/:wid/linked), as one line to read before confirming.
import { paiseINR } from './shared.js';

export function linkedText(r, L = en => en) {
  if (!r || (r.parts.length <= 1 && !r.keptPaise && !r.usedExcessPaise)) return '';
  const amt = p => (p < 0 ? '−' + paiseINR(-p) : paiseINR(p));
  const parts = r.parts.map(x => L(`${x.groupName} Month ${x.month} ${amt(x.amountPaise)}`, `${x.groupName} மாதம் ${x.month} ${amt(x.amountPaise)}`)).join(r.parts.some(x => x.amountPaise < 0) ? ' and ' : ' + ');
  const kept = r.keptPaise ? L(` + ${paiseINR(r.keptPaise)} kept with the member`, ` + உறுப்பினரிடம் வைத்த ${paiseINR(r.keptPaise)}`) : '';
  const used = r.usedExcessPaise ? L(` (${paiseINR(r.usedExcessPaise)} of it from held excess, which goes back to the member)`, ` (இதில் ${paiseINR(r.usedExcessPaise)} வைத்திருந்த கூடுதல் தொகையிலிருந்து; அது உறுப்பினருக்குத் திரும்பும்)`) : '';
  const move = r.parts.some(x => x.kind === 'move_out' || x.kind === 'move_in');
  const rec = move ? L('the move', 'இந்த மாற்றம்') : r.receiptNo ? L(`receipt ${r.receiptNo}`, `ரசீது ${r.receiptNo}`) : L('this payment', 'இந்தப் பணம்');
  return L(`This deletes ${rec} whole: ${parts}${kept}${used}.`, `இது ${rec} முழுவதையும் நீக்கும்: ${parts}${kept}${used}.`);
}
