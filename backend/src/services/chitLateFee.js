// The optional late fee of a chit group, and the extra days given to one member. Pure (no database), integer paise.
//
// A group has it off (enableLateFee false) until it is turned on in Group settings; off, nobody owes a late fee whatever else is set. On:
//   the last day to pay a month without a fee = the auction date + cutoffDaysAfterAuction + groupGraceDays + the member's own extraGraceDays (group.memberGrace, one entry for
//   each member's place, for every month until it is changed). A receipt dated after that day carries the fee; one dated on it does not.
// The auction date is the month's date, or the day its auction was really held when that is later (nobody can know what to pay before the auction).
// A member who pays daily or weekly pays through the month, so their last day is never before the last day of its collection month (./chitPlan) + the same grace days.
// The fee is charged once for each late month, with the first receipt that pays towards it after the last day: a flat amount, or a percentage of what is still unpaid of
// that month then. It is kept on the payment beside the instalment (ChitPayment.lateFeePaise, never inside amountPaise), so what members owe and have paid, the advances
// and the shortages (./chitDues) do not change with it. It is the company's income. Never for the company's own member or a place it took over.
'use strict';
const { addDays } = require('../utils/dates');
const { planOf, cycleOf } = require('./chitPlan');

const text = v => String(v == null ? '' : v).trim();
const DEFAULTS = { enableLateFee: false, cutoffDaysAfterAuction: 5, groupGraceDays: 0, lateFeeType: 'flat', lateFeeValue: 0 };   // lateFeeValue: paise (flat) or basis points (percent)
const MAX_DAYS = 365;

const settingsOf = g => Object.fromEntries(Object.entries(DEFAULTS).map(([k, v]) => [k, g[k] ?? v]));
const graceOf = (group, memberId) => { const x = (group.memberGrace || []).find(m => m.memberId === memberId); return { extraGraceDays: (x && x.extraGraceDays) || 0, graceNote: (x && x.graceNote) || '' }; };
const lateFeeOf = payments => payments.reduce((t, p) => t + (p.status === 'held' ? p.lateFeePaise || 0 : 0), 0);
const feeFor = (s, unpaidPaise) => (unpaidPaise <= 0 ? 0 : s.lateFeeType === 'percent' ? Math.round(unpaidPaise * s.lateFeeValue / 10000) : s.lateFeeValue);

// One member's months of a group. months: the member's months from groupLedger; auctions, payments: the group's (every status). Answers { extraGraceDays, graceNote,
// months: { [month]: { dueDate, feePaise, chargedPaise } } }: dueDate the last day without a fee; feePaise what a receipt dated after it adds now (0 once charged or paid up).
// Only months whose auction is recorded are in it, and none while the late fee is off.
function memberLateFees({ group, member, months, auctions, payments }) {
  const s = settingsOf(group), grace = graceOf(group, member.id), out = {}, monthly = planOf(group, member) === 'monthly', extra = s.groupGraceDays + grace.extraGraceDays;
  if (!s.enableLateFee || member.isCompany || member.kind === 'seat') return { ...grace, months: out };
  for (const c of months) {
    if (!c.isDue || !(c.duePaise > 0)) continue;
    const base = auctions.filter(a => a.status === 'held' && a.month === c.month).reduce((d, a) => (a.date > d ? a.date : d), group.auctions[c.month - 1] || '');
    const chargedPaise = lateFeeOf(payments.filter(p => p.memberId === member.id && p.month === c.month));
    const usual = addDays(base, s.cutoffDaysAfterAuction + extra), spread = monthly ? '' : addDays(cycleOf(group, c.month).end, extra);
    out[c.month] = { dueDate: spread > usual ? spread : usual, feePaise: chargedPaise ? 0 : feeFor(s, c.overduePaise), chargedPaise };
  }
  return { ...grace, months: out };
}
// The fee a receipt of this date adds for a month (0: not late, already charged, paid up, or no late fee).
const feeOn = (late, month, date) => { const x = late.months[month]; return x && date > x.dueDate ? x.feePaise : 0; };
// Every month's fee if it were all paid on this date.
const feesOn = (late, date) => Object.keys(late.months).reduce((t, m) => t + feeOn(late, m, date), 0);

// The fees of one receipt. parts: [{ month, late }] in the order they are saved (late: memberLateFees of that part's group, null when no money received goes into it); askedPaise: the late fee the
// screen shows (0: not applied). Answers { fees: one for each part, duePaise: what the rules add, skippedPaise: due but not applied, changed: the screen shows another amount than the rules give }.
function planFees(parts, date, askedPaise) {
  const due = parts.map(p => (p.late ? feeOn(p.late, p.month, date) : 0)), duePaise = due.reduce((t, x) => t + x, 0);
  return { fees: askedPaise ? due : due.map(() => 0), duePaise, skippedPaise: askedPaise ? 0 : duePaise, changed: askedPaise > 0 && askedPaise !== duePaise };
}

// The late fee part of a group's settings, from the screen: { enableLateFee, cutoffDaysAfterAuction, groupGraceDays, lateFeeType, lateFeeValue (₹ or %) }. One left out is not in
// the answer (a group keeps what it has). hundredths(text): the value in paise or basis points, throwing when it is not a number.
function readLateFee(b, errors, hundredths) {
  const out = {}, sent = k => b[k] !== undefined && b[k] !== null;
  if (sent('enableLateFee')) out.enableLateFee = b.enableLateFee === true;
  if (!out.enableLateFee) return out;   // off: the rest is hidden on the screen and stays as it was
  const days = (k, what) => { if (!sent(k)) return; const t = text(b[k]) || '0', n = Number(t); if (!/^\d+$/.test(t) || n > MAX_DAYS) errors.push(`Enter ${what} as a whole number of days (0 to ${MAX_DAYS})`); else out[k] = n; };
  days('cutoffDaysAfterAuction', 'the cutoff after the auction');
  days('groupGraceDays', 'the grace days of the group');
  const percent = b.lateFeeType === 'percent';
  if (!percent && b.lateFeeType !== 'flat') { errors.push('Choose the late fee as an amount or a percentage'); return out; }
  let v = 0;
  try { v = hundredths(b.lateFeeValue); } catch (e) { v = 0; }
  if (!(v > 0) || (percent && v > 10000)) errors.push(percent ? 'Enter the late fee as a percentage above 0 and up to 100' : 'Enter the late fee as an amount above zero');
  else { out.lateFeeType = b.lateFeeType; out.lateFeeValue = v; }
  return out;
}

// body: { extraGraceDays, graceNote }. Answers { value, errors }.
function readGrace(body) {
  const b = body || {}, errors = [], days = text(b.extraGraceDays) || '0', graceNote = text(b.graceNote);
  if (!/^\d+$/.test(days) || Number(days) > MAX_DAYS) errors.push(`Enter the extra grace as a whole number of days (0 to ${MAX_DAYS})`);
  if (graceNote.length > 200) errors.push('The note can have at most 200 letters');
  return { value: { extraGraceDays: Number(days), graceNote }, errors };
}

module.exports = { settingsOf, graceOf, lateFeeOf, memberLateFees, feeOn, feesOn, planFees, readLateFee, readGrace };
