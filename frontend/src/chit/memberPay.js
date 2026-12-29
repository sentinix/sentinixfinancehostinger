// Collect from member and Dues: the member's chits, the split of an amount received over them (oldest unpaid month first), the request body, and the dues list
// as a table. Pure: the server checks and records everything.
import { paiseINR, parsePaise } from './shared.js';
import { dateText, MODE_TEXT } from './chitBook.js';
import { lateParts } from './lateFee.js';

export const memberCollectPath = id => (id ? `/chit/collect?m=${encodeURIComponent(id)}` : '/chit/collect');

// The member's chits as cards, from GET /chit/members/:id/dues: value, months, how far it has run, collected so far, due so far, pending (months due and unpaid), and the
// months still open (owed more than paid, a month that is not finalized at its Estimated Share), oldest first, each { key, month, date, isDue, status, openPaise }. running: some month is still to come.
export function chitCards(d) {
  return d.groups.map(g => {
    const open = g.months.filter(m => m.paidPaise < m.duePaise).map(m => ({ key: g.group.id + '|' + m.month, month: m.month, date: m.date, isDue: m.isDue, status: m.status, openPaise: m.duePaise - m.paidPaise }));
    return { groupId: g.group.id, name: g.group.name, number: g.group.number, valuePaise: g.group.valuePaise, months: g.group.months, monthsDue: g.months.filter(m => m.isDue).length,
      running: g.months.some(m => !m.isDue), collectedPaise: g.paidPaise, dueSoFarPaise: g.dueSoFarPaise, pendingPaise: g.shortPaise, overdueMonths: g.overdueMonths, aheadPaise: g.aheadPaise,
      grossDuePaise: g.grossDuePaise, allocatedPaise: g.allocatedPaise, grossOverduePaise: g.grossOverduePaise, advanceBalancePaise: g.advanceBalancePaise, advanceFuturePaise: g.advanceFuturePaise, advancePendingPaise: g.advancePendingPaise,
      advanceOverpaidPaise: g.advanceOverpaidPaise, netOutstandingPaise: g.netOutstandingPaise, futureEstimatedPaise: g.futureEstimatedPaise, auctionPendingEstimatedPaise: g.auctionPendingEstimatedPaise, auctionPendingMonths: g.auctionPendingMonths,
      toFinishPaise: open.reduce((t, m) => t + m.openPaise, 0), open, monthRows: g.months, extraGraceDays: g.extraGraceDays, graceNote: g.graceNote, plan: g.plan, lateMonths: g.months.filter(m => (m.late || {}).dueDate).map(m => ({ month: m.month, ...m.late })) };
  }).sort((a, b) => (b.running - a.running) || (b.pendingPaise - a.pendingPaise) || a.name.localeCompare(b.name));
}
// An amount paid to one chit, over its open months oldest first. Answers { parts: [{ key, month, date, paise }], overPaise } (overPaise: more than every open month).
// first: a month number to pay first (the collector's choice); the rest then go oldest first.
// Money collected on or after a month's auction date is for a later month: such a month (not the last) is paid only when chosen on purpose (first).
// The rule that skipped months whose auction date had come is switched off: money goes to the months chosen or due, as before (date is accepted and ignored).
export const lateMonth = () => false;
// date (the day it is collected): a month is collected from its auction date to the day before the next one (month 1 before the first auction). Money never goes on its
// own into a month whose collection has not started (its auction date is after the day); what is left over stays in the month being collected, above its due (its excess,
// moved on to the next month automatically once that month's auction date comes). A month chosen on purpose (first) is paid all the same. No date: as before.
const started = (m, date) => m.month === 1 || !m.date || m.date <= date;
export function spreadChit(card, paise, first, date = '') {
  let left = Math.max(0, paise || 0);
  const parts = [], pick = first ? card.open.find(m => m.month === Number(first)) : null, rest = card.open.filter(x => x !== pick && !lateMonth(card, x, date) && (!date || started(x, date)));
  for (const m of pick ? [pick, ...rest] : rest) { if (!left) break; const p = Math.min(left, m.openPaise); parts.push({ key: m.key, month: m.month, date: m.date, paise: p }); left -= p; }
  // The rest stays in the month being collected (the latest month whose collection has started), not in a month still to come.
  const rows = card.monthRows || [], cur = date && left > 0 ? [...rows].reverse().find(m => started(m, date)) : null;
  const advancePaise = cur ? left : 0;   // paid ahead: above what is open now
  if (cur) { const x = parts.find(q => q.month === cur.month); if (x) x.paise += left; else parts.push({ key: (card.groupId || (card.open[0] || {}).key || '').split('|')[0] + '|' + cur.month, month: cur.month, date: cur.date, paise: left }); left = 0; }
  return { parts, overPaise: left, advancePaise };
}
// The amount received split over the chits: months already due first, oldest date first across every chit; then each chit's next month (paying one month ahead);
// what is still left is an advance in the running chit whose next month comes first, up to all it has left to pay, then the next one. Nothing is held outside the chits.
// Answers { byChit: { groupId: paise }, leftPaise } (leftPaise: more than all the chits have left to pay).
export function splitOverChits(cards, paise, date = '') {
  let left = Math.max(0, paise || 0);
  const byChit = {}, give = (c, p) => { byChit[c.groupId] = (byChit[c.groupId] || 0) + p; left -= p; };
  const due = cards.flatMap(c => c.open.filter(m => m.isDue && !lateMonth(c, m, date)).map(m => ({ c, m }))).sort((a, b) => a.m.date.localeCompare(b.m.date) || a.c.name.localeCompare(b.c.name));
  for (const { c, m } of due) { if (!left) break; give(c, Math.min(left, m.openPaise)); }
  const next = cards.map(c => ({ c, m: c.open.find(m => !m.isDue && !lateMonth(c, m, date)) })).filter(x => x.m).sort((a, b) => a.m.date.localeCompare(b.m.date) || a.c.name.localeCompare(b.c.name));
  for (const { c, m } of next) { if (!left) break; give(c, Math.min(left, m.openPaise)); }
  for (const { c } of next) { if (!left) break; const room = c.toFinishPaise - (byChit[c.groupId] || 0); if (room > 0) give(c, Math.min(left, room)); }
  return { byChit, leftPaise: left };
}
// The rupees typed for each chit as paise; a box that is not an amount counts as nothing and is reported.
export function chitPaise(cards, typed) {
  const out = {}, bad = [];
  for (const c of cards) {
    const t = String(typed[c.groupId] ?? '').trim();
    if (!t) continue;
    const p = parsePaise(t);
    if (p === null) bad.push(c); else if (p > 0) out[c.groupId] = p;
  }
  return { paise: out, bad };
}
// What every chit's amount pays for, month by month: the allocations sent to the server, and the first chit given more than all its open months.
export function chitAllocations(cards, paiseByChit, firstByChit = {}, date = '') {
  const allocations = [];
  let over = null;
  for (const c of cards) {
    const p = paiseByChit[c.groupId];
    if (!p) continue;
    const s = spreadChit(c, p, firstByChit[c.groupId], date);
    if (s.overPaise && !over) over = { card: c, overPaise: s.overPaise };
    for (const x of s.parts) allocations.push({ groupId: c.groupId, month: x.month, paise: x.paise, ...(lateMonth(c, x, date) ? { late: true, name: c.name } : {}) });
  }
  return { allocations, over };
}

// The late fees of the receipt (chit/lateFee.js): the months that money received now goes into, past their last day on its date. An old held amount pays first, in the same order as the server uses it, and has none.
export function lateOf(cards, allocations, excessPaise, date) {
  let old = excessPaise;
  const parts = [];
  for (const a of allocations) { const used = Math.min(old, a.paise), c = cards.find(x => x.groupId === a.groupId); old -= used; if (a.paise > used) parts.push({ months: c.lateMonths, month: a.month, name: cards.length > 1 ? c.name : '' }); }
  return lateParts(parts, date);
}

// The totals under the form: money received + old held amount used, what the months take, and what is not in any chit yet (or how much the months are over).
export function splitSummary({ amount, useExcess }, paiseByKey) {
  const cash = parsePaise(amount) || 0, excess = parsePaise(useExcess) || 0;
  const allocated = Object.values(paiseByKey).reduce((t, p) => t + p, 0);
  return { cashPaise: cash, excessPaise: excess, allocatedPaise: allocated, leftPaise: Math.max(0, cash + excess - allocated), overPaise: Math.max(0, allocated - cash - excess) };
}

// What is wrong with the form before it is sent, or ''.
export function memberPayProblem(f, s, walletPaise, bad = [], over = null, L = en => en) {
  if (bad.length) return L(`Enter the amount for ${bad[0].name} as money`, `${bad[0].name}-க்கான தொகையை சரியாக உள்ளிடவும்`);
  if (over) return L(`${over.card.name} has only ${paiseINR(over.card.toFinishPaise)} left to pay in all its months`, `${over.card.name}-இல் எல்லா மாதங்களிலும் ${paiseINR(over.card.toFinishPaise)} மட்டுமே பாக்கி`);
  if (String(f.amount || '').trim() && parsePaise(f.amount) === null) return L('Enter the amount received as money, such as 15,000', 'பெற்ற தொகையை சரியாக உள்ளிடவும், எ.கா. 15,000');
  if (!s.cashPaise && !s.excessPaise) return L('Enter the amount received', 'பெற்ற தொகையை உள்ளிடவும்');
  if (s.excessPaise > walletPaise) return L(`Only ${paiseINR(walletPaise)} of the old amount is left`, `பழைய தொகையில் ${paiseINR(walletPaise)} மட்டுமே உள்ளது`);
  if (s.overPaise) return L(`The chits add up to ${paiseINR(s.overPaise)} more than what is received`, `சீட்டுகளின் மொத்தம் பெற்றதை விட ${paiseINR(s.overPaise)} அதிகம்`);
  if (s.leftPaise) return L(`${paiseINR(s.leftPaise)} is not in any chit yet. Add it to a chit, or correct the amount received`, `${paiseINR(s.leftPaise)} இன்னும் எந்த சீட்டிலும் இல்லை. ஒரு சீட்டில் சேர்க்கவும், அல்லது பெற்ற தொகையை திருத்தவும்`);
  return '';
}

export const memberPayBody = (f, allocations) => ({
  ...(allocations.some(a => a.late) ? { earlier: true } : {}),
  amount: String(f.amount || '').replace(/,/g, '').trim(), useExcess: String(f.useExcess || '').replace(/,/g, '').trim(), mode: f.mode, date: f.date, note: f.note,
  allocations: allocations.map(a => ({ groupId: a.groupId, month: a.month, amount: String(a.paise / 100) }))
});

// One old entry of money held outside the chits, in words.
export function walletLabel(w) {
  if (w.kind === 'deposit') return `Kept from payment${w.receiptNo ? ' ' + w.receiptNo : ''}${w.mode ? ' · ' + (MODE_TEXT[w.mode] || w.mode) : ''}`;
  if (w.kind === 'move_in') return `Excess moved from ${w.other ? `${w.other.groupName} · Month ${w.other.month}` : 'a group'}`;
  if (w.kind === 'apply') return `Used for ${w.other ? `${w.other.groupName} · Month ${w.other.month}` : 'a group'}`;
  return w.kind;
}

// The dues list (GET /chit/dues) as a table for Print / PDF / Excel.
// The months a member is short in a group, to check against the paper: "M3 15 Aug 2026 ₹95,150.00; M4 15 Sep 2026 ₹95,150.00".
export const monthsShortText = pending => (pending || []).map(m => `M${m.month}${m.date ? ' ' + dateText(m.date) : ''} ${paiseINR(m.pendingPaise)}`).join('; ');
// Whether the member has taken the auction in a group: "Won month 5 (10 Oct 2026) · paid out ₹4,00,000.00 · to pay ₹50,000.00", or "Not won yet".
export const wonText = (won, L = en => en) => (!(won || []).length ? L('Not won yet', 'இன்னும் ஏலம் எடுக்கவில்லை')
  : won.map(a => L(`Won month ${a.month}${a.date ? ` (${dateText(a.date)})` : ''} · paid out ${paiseINR(a.paidOutPaise)}${a.toPayPaise ? ` · to pay ${paiseINR(a.toPayPaise)}` : ''}`,
    `மாதம் ${a.month} ஏலம் எடுத்தார்${a.date ? ` (${dateText(a.date)})` : ''} · வழங்கியது ${paiseINR(a.paidOutPaise)}${a.toPayPaise ? ` · வழங்க வேண்டியது ${paiseINR(a.toPayPaise)}` : ''}`)).join('; '));
export function duesTable(r, rows = r.rows) {
  const sum = k => rows.reduce((t, x) => t + (x[k] || 0), 0), old = sum('walletPaise');   // money held outside the chits from before, only while there is any
  return {
    title: 'Dues and shortage · every member', subtitle: `As of ${dateText(r.today)} · finalized months only; an advance pays an earlier short month of its group on its own`,
    columns: [{ label: 'Member' }, { label: 'Phone' }, { label: 'Groups' }, { label: 'Months short', num: true }, { label: 'Gross due', money: true }, { label: 'Allocated', money: true }, { label: 'Gross overdue', money: true }, { label: 'Advance balance', money: true }, { label: 'Net outstanding', money: true }, { label: 'Estimated Share (not counted)', money: true }, ...(old ? [{ label: 'Old amount not in any chit', money: true }] : [])],
    rows: rows.map(x => [x.name, x.phone, x.groups.map(g => `${g.name}${g.seatId ? ` [place of ${g.placeOf || "a member who left"}]` : ""}${g.shortPaise ? ` (${paiseINR(g.shortPaise)}${(g.pending || []).length ? ': ' + monthsShortText(g.pending) : ''})` : ''}${g.won ? ` [${wonText(g.won)}]` : ''}`).join(', '), x.overdueMonths, x.grossDuePaise, x.allocatedPaise, x.grossOverduePaise, x.advanceBalancePaise, x.netOutstandingPaise, (x.futureEstimatedPaise || 0) + (x.auctionPendingEstimatedPaise || 0), ...(old ? [x.walletPaise] : [])]),
    foot: ['Total', '', '', sum('overdueMonths'), sum('grossDuePaise'), sum('allocatedPaise'), sum('grossOverduePaise'), sum('advanceBalancePaise'), sum('netOutstandingPaise'), sum('futureEstimatedPaise') + sum('auctionPendingEstimatedPaise'), ...(old ? [old] : [])]
  };
}
// WhatsApp text for the dues list, ready to paste: a numbered line per member with what they are short, each group with its months, and the total.
// duesGroupLines: the groups a member is short in, one line each ("10 L G Group ₹7,900.00 (M1 05-10-2026 ₹7,900.00)").
const duesGroupLines = x => (x.groups || []).filter(g => g.shortPaise > 0).map(g => `${g.name}${g.seatId ? ` (place of ${g.placeOf || 'a member who left'})` : ''} ${paiseINR(g.shortPaise)}${(g.pending || []).length ? ` (${monthsShortText(g.pending)})` : ''}`);
export function duesListText(r, rows = r.rows) {
  const total = rows.reduce((t, x) => t + (x.shortPaise || 0), 0), fee = rows.reduce((t, x) => t + (x.lateFeePaise || 0), 0), lines = [`Dues and shortage · as of ${dateText(r.today)}`, ''];
  rows.forEach((x, i) => {
    lines.push(`${i + 1}. ${x.name}${x.phone ? ` · ${String(x.phone).length === 10 ? `${String(x.phone).slice(0, 5)} ${String(x.phone).slice(5)}` : x.phone}` : ''} · ${paiseINR(x.shortPaise)}${x.overdueMonths ? ` (${x.overdueMonths} month${x.overdueMonths === 1 ? '' : 's'})` : ''}`);
    for (const g of duesGroupLines(x)) lines.push(`   ${g}`);
  });
  lines.push('', `Total ${paiseINR(total)} · ${rows.length} member${rows.length === 1 ? '' : 's'}`);
  if (fee) lines.push(`Late fees if paid today: ${paiseINR(fee)}`);
  return lines.join('\n');
}
// The message to one member: what they are short as of the day, group by group.
export function duesMemberText(r, x) {
  const lines = [`Hello ${x.name},`, `Your chit dues as of ${dateText(r.today)}: ${paiseINR(x.shortPaise)}${x.overdueMonths ? ` (${x.overdueMonths} month${x.overdueMonths === 1 ? '' : 's'})` : ''}.`];
  for (const g of duesGroupLines(x)) lines.push(`• ${g}`);
  if (x.lateFeePaise) lines.push(`Late fee if paid today: ${paiseINR(x.lateFeePaise)}.`);
  lines.push('Please pay at the earliest. Thank you.');
  return lines.join('\n');
}
// Members matching a search: any word of the name starting with what is typed, the name containing it, or (2 digits or more) the phone number containing those digits.
export function matchMember(m, q) {
  const s = String(q || '').trim().toLowerCase();
  if (!s) return true;
  const digits = s.replace(/\D/g, '');
  if (digits.length >= 2 && digits.length === s.replace(/[\s+-]/g, '').length) return String(m.phone || '').replace(/\D/g, '').includes(digits);
  return String(m.name || '').toLowerCase().includes(s);
}
// Suggestions while typing, best first: names starting with it, then a word of the name starting with it, then the rest that match. At most `limit`.
export function suggestMembers(members, q, limit = 8) {
  const s = String(q || '').trim().toLowerCase();
  const rank = m => { const n = String(m.name || '').toLowerCase(); return !s ? 0 : n.startsWith(s) ? 0 : n.split(/\s+/).some(w => w.startsWith(s)) ? 1 : 2; };
  return members.filter(m => matchMember(m, q)).map(m => [rank(m), m]).sort((a, b) => a[0] - b[0] || a[1].name.localeCompare(b[1].name)).slice(0, limit).map(x => x[1]);
}
