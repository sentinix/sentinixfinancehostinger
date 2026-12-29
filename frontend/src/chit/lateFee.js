// The optional late fee of a chit group (server: services/chitLateFee.js). Pure helpers: the server works out the dates and the fees and checks them again when a receipt is saved; this only adds them up
// for the receipt's date and words them. months: [{ month, dueDate (the last day without a fee), feePaise (what a receipt dated after it adds), chargedPaise }], empty while the group has no late fee.
import { paiseINR, parsePaise } from './shared.js';
import { bpText, dateText } from './chitBook.js';

const money = p => paiseINR(p).replace(/\.00$/, '');
export const isLate = (x, date) => !!x && !!x.dueDate && date > x.dueDate && x.feePaise > 0;
// The late fees of a receipt. parts: [{ months, month }], one for each month money received goes into. Answers [{ month, dueDate, feePaise }] of the late ones.
export const lateParts = (parts, date) => parts.map(p => ({ ...(p.months || []).find(x => x.month === p.month), name: p.name || '' })).filter(x => isLate(x, date));
export const feeTotal = list => list.reduce((t, x) => t + x.feePaise, 0);
// How a total that includes a late fee is made up: "instalment ₹98,000 + late fee ₹500".
export const splitText = (paise, feePaise, L = en => en) => L(`instalment ${money(paise)} + late fee ${money(feePaise)}`, `தவணை ${money(paise)} + தாமதக் கட்டணம் ${money(feePaise)}`);
export const withFee = e => e.amountPaise + (e.lateFeePaise || 0);

// ---- The settings on the group form, as typed. Off: only that is sent, so what was set before is kept.
export const blankLateFee = () => ({ enableLateFee: false, cutoffDaysAfterAuction: '5', groupGraceDays: '0', lateFeeType: 'flat', lateFeeValue: '' });
export const lateFeeForm = g => ({ enableLateFee: !!g.enableLateFee, cutoffDaysAfterAuction: String(g.cutoffDaysAfterAuction ?? 5), groupGraceDays: String(g.groupGraceDays ?? 0), lateFeeType: g.lateFeeType || 'flat', lateFeeValue: g.lateFeeValue ? String(g.lateFeeValue / 100) : '' });
export const lateFeeBody = f => (!f.enableLateFee ? { enableLateFee: false } : { enableLateFee: true, cutoffDaysAfterAuction: String(f.cutoffDaysAfterAuction).trim() || '0', groupGraceDays: String(f.groupGraceDays).trim() || '0', lateFeeType: f.lateFeeType, lateFeeValue: String(f.lateFeeValue).replace(/,/g, '').trim() });
const daysOk = v => /^\d*$/.test(String(v).trim()) && Number(v) <= 365;
export function lateFeeProblem(f, L = en => en) {
  if (!f.enableLateFee) return '';
  if (!daysOk(f.cutoffDaysAfterAuction)) return L('Enter the days after the auction as a whole number (0 to 365)', 'ஏலத்துக்குப் பின் நாட்களை முழு எண்ணாக உள்ளிடவும் (0 முதல் 365)');
  if (!daysOk(f.groupGraceDays)) return L('Enter the grace days as a whole number (0 to 365)', 'சலுகை நாட்களை முழு எண்ணாக உள்ளிடவும் (0 முதல் 365)');
  const v = parsePaise(f.lateFeeValue);
  if (!v || v <= 0) return f.lateFeeType === 'percent' ? L('Enter the late fee percentage', 'தாமதக் கட்டண சதவீதத்தை உள்ளிடவும்') : L('Enter the late fee amount', 'தாமதக் கட்டணத் தொகையை உள்ளிடவும்');
  if (f.lateFeeType === 'percent' && v > 10000) return L('The late fee cannot be more than 100%', 'தாமதக் கட்டணம் 100%-க்கு மேல் இருக்க முடியாது');
  if (f.lateFeeType === 'flat' && v > (parsePaise(f.value) || Infinity)) return L('The late fee cannot be more than the chit value', 'தாமதக் கட்டணம் சீட்டு மதிப்பை விட அதிகமாக இருக்க முடியாது');
  return '';
}
// "₹500, from 6 days after the auction" for a group (settings as the server keeps them).
export function lateFeeLine(g, L = en => en) {
  if (!g.enableLateFee) return L('Off', 'இல்லை');
  const days = g.cutoffDaysAfterAuction + g.groupGraceDays, fee = g.lateFeeType === 'percent' ? L(`${bpText(g.lateFeeValue)}% of the unpaid instalment`, `செலுத்தாத தவணையில் ${bpText(g.lateFeeValue)}%`) : money(g.lateFeeValue);
  return L(`${fee}, once a month, when paid more than ${days} day${days === 1 ? '' : 's'} after the auction`, `${fee}, மாதம் ஒருமுறை, ஏலத்துக்குப் பின் ${days} நாட்களுக்கு மேல் ஆனால்`);
}
export const dueText = (x, L = en => en) => L(`pay by ${dateText(x.dueDate)}`, `${dateText(x.dueDate)}-க்குள் செலுத்தவும்`);
