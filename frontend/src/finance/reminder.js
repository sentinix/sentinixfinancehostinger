// The WhatsApp message to a borrower from the Finance overview. Pure: every figure comes from the server (GET /finance/home); nothing is worked out a second way.
import { waNumber } from '../auction/collection.js';
import { plain, waLink } from '../chit/waStatement.js';
import { inr, dateText } from './fin.js';
import { T } from './i18n.js';

export function reminderText(r, { business, today }) {
  const out = [`*${T(r.principalDuePaise > 0 ? 'LOAN PAYMENT REMINDER' : 'MONTHLY INTEREST REMINDER')}*`, T('As of {0}', [dateText(today)]), '', T('Dear {0},', [`*${plain(r.client ? r.client.name : '')}* (${r.loanNo})`]),
    `${T('Principal balance')}: *${inr(r.principalOutPaise)}*`];
  if (r.duePaise > 0) {
    const parts = [r.interestPendingPaise > 0 && [T('Interest due'), r.interestPendingPaise], r.chargesPendingPaise > 0 && [T('Charges'), r.chargesPendingPaise],
      r.principalDuePaise > 0 && [T('Principal to be returned (end date {0})', [dateText(r.maturityDate)]), r.principalDuePaise], r.advancePaise > 0 && [T('Less: already paid ahead'), -r.advancePaise]].filter(Boolean);
    for (const [k, v] of parts) out.push(`${k}: ${parts.length > 1 ? inr(v) : `*${inr(v)}*`}`);
    if (parts.length > 1) out.push(`*${T('Total to pay now')}: ${inr(r.duePaise)}*`);
    out.push(`${T('Due date')}: ${dateText(r.dueDate)}`);
  } else if (r.dueDate) {
    out.push(`${T('Next interest due on {0}', [dateText(r.dueDate)])}: *${inr(r.nextDuePaise)}*`);
    if (r.advancePaise > 0) out.push(`${T('Already paid ahead')}: ${inr(r.advancePaise)}`);
  }
  out.push('', T('Kindly arrange payment at your convenience.'), '', `— *${plain(business)}*`, `_${T('Please ignore if already paid. Thank you!')}_`);
  return out.join('\n');
}
// The link that opens WhatsApp on the borrower's number with the message filled in; the person presses send there.
export const reminderLink = (r, o) => waLink(waNumber(r.client && r.client.phone), reminderText(r, o)).href;

// The confirmation sent to a borrower whose loan is closed. d: GET /finance/payments/:id/receipt, the closing receipt.
export function closingText({ payment: p, client: c, loan: l, business }) {
  const z = p.closing, line = (k, v) => `${T(k)}: ${inr(v)}`;
  return [`*${T('LOAN CLOSED')}*`, '', T('Dear {0},', [`*${plain(c.name)}* (${l.loanNo})`]), T('Your loan was closed on {0}.', [dateText(p.date)]), '',
    line('Principal closed', z.principalPaise), z.priorInterestPaise > 0 && line('Unpaid interest from before', z.priorInterestPaise),
    `${z.chargedDays > 0 ? T('Interest for {0} days', [z.chargedDays]) : T('Interest up to the closing date')}: ${inr(z.currentInterestPaise)}`,
    z.rebatePaise > 0 && line('Less: rebate', z.rebatePaise), z.chargesPaise > 0 && line('Charges', z.chargesPaise), z.advancePaise > 0 && line('Less: already paid ahead', z.advancePaise), p.tdsPaise > 0 && line('Less: TDS you deducted', p.tdsPaise),
    `*${T('Amount received')}: ${inr(p.amountPaise)}*`, `${T('Receipt')}: ${p.receiptNo}`, '', T('Nothing more is owed on this loan. Thank you!'), '', `— *${plain(business)}*`].filter(x => x !== false).join('\n');
}
export const closingLink = d => waLink(waNumber(d.client && d.client.phone), closingText(d)).href;
