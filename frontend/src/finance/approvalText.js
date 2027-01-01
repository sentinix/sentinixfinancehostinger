// A Finance receipt or Not paid remark waiting in Approvals, in words.
import { dateText, inr, MODES } from './fin.js';
import { T } from './i18n.js';
const remark = c => c.action === 'finance_remark';
export const financeTitle = (L, c) => `${c.name} · ${c.ref} · ${remark(c) ? L('Not paid', 'செலுத்தவில்லை') : c.next.settlement ? L('Loan closed early', 'கடன் முன்கூட்டியே முடிப்பு') : L('Receipt', 'ரசீது')}`;
// [what, before, after]; before is '' for a plain detail.
export function financeLines(L, c) {
  const n = c.next, p = c.previous || {}, money = (k, v) => v > 0 && [k, '', inr(v)];
  if (remark(c)) return [[L('Date of visit', 'சென்ற தேதி'), '', dateText(n.date)], [L('Remark', 'குறிப்பு'), '', n.note], n.remindOn && [L('Ask again on', 'மீண்டும் கேட்கும் நாள்'), '', dateText(n.remindOn)], [L('Collection person', 'வசூலித்தவர்'), '', n.collectedBy]].filter(Boolean);
  return [[L('Collection date', 'வசூல் தேதி'), '', dateText(n.date)], [L('Received', 'பெற்றது'), '', `${inr(n.amountPaise)} · ${T((MODES.find(m => m[0] === n.mode) || ['', n.mode])[1])}${n.reference ? ` · ${n.reference}` : ''}`],
    money(L('Interest', 'வட்டி'), n.interestPaise), money(L('Principal returned', 'திருப்பிய அசல்'), n.principalPaise), money(L('Charges', 'கட்டணம்'), n.chargesPaise), money(L('Paid ahead', 'முன்பணம்'), n.advancePaise), money('TDS', n.tdsPaise),
    n.principalPaise > 0 && [L('Principal still out', 'மீதி அசல்'), inr(p.principalOutPaise), inr(n.principalOutPaise)], [L('Collection person', 'வசூலித்தவர்'), '', n.collectedBy]].filter(Boolean);
}
