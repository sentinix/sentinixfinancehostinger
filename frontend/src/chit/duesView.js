// How the dues figures are named on every Chit screen. The server (services/chitDues) works out the numbers; every screen shows them with the same words:
// Gross Due (finalized months), Payments Allocated, Gross Overdue, Advance Balance (unallocated), Net Outstanding (after advances) and the Estimated Share of months not finalized.
import { paiseINR } from './shared.js';

// A month that is not finalized: "Not Due Yet" (its date has not come) or "Auction Pending" (its date has passed, no auction recorded); '' for a finalized month.
export const statusText = (L, st) => (st === 'not_due' ? L('Not Due Yet', 'இன்னும் தவணை வரவில்லை') : st === 'auction_pending' ? L('Auction Pending', 'ஏலம் பதிவாகவில்லை') : '');
export const estimatedText = L => L('Estimated Share', 'மதிப்பிடப்பட்ட பங்கு');
export const isFinalized = m => m.status === 'finalized' || (m.status == null && m.isDue);
// What a month shows in its "owed" cell: the due for a finalized month; for the others the Estimated Share, which is in no total.
export const owedCell = (L, m) => (isFinalized(m) ? paiseINR(m.duePaise) : `${estimatedText(L)} ${paiseINR(m.estimatedSharePaise != null ? m.estimatedSharePaise : m.duePaise)}`);

// The six figures for a member, a group or everyone. f: { grossDuePaise, allocatedPaise, grossOverduePaise, advanceBalancePaise, netOutstandingPaise, futureEstimatedPaise,
// auctionPendingEstimatedPaise, advanceFuturePaise?, advancePendingPaise?, advanceOverpaidPaise?, auctionPendingMonths? }.
export function duesFigures(L, f) {
  const adv = [f.advanceFuturePaise > 0 && `${L('Not Due Yet', 'இன்னும் தவணை வரவில்லை')} ${paiseINR(f.advanceFuturePaise)}`, f.advancePendingPaise > 0 && `${L('Auction Pending', 'ஏலம் பதிவாகவில்லை')} ${paiseINR(f.advancePendingPaise)}`,
    f.advanceOverpaidPaise > 0 && `${L('above a due', 'தவணைக்கு மேல்')} ${paiseINR(f.advanceOverpaidPaise)}`].filter(Boolean).join(' · ');
  const est = [f.futureEstimatedPaise > 0 && `${L('Not Due Yet', 'இன்னும் தவணை வரவில்லை')} ${paiseINR(f.futureEstimatedPaise)}`, f.auctionPendingEstimatedPaise > 0 && `${L('Auction Pending', 'ஏலம் பதிவாகவில்லை')} ${paiseINR(f.auctionPendingEstimatedPaise)}`].filter(Boolean).join(' · ');
  return [
    { key: 'gross', label: L('Gross due (finalized months)', 'மொத்த நிலுவை (முடிவான மாதங்கள்)'), value: paiseINR(f.grossDuePaise) },
    { key: 'alloc', label: L('Payments allocated to them', 'அவற்றுக்கு ஒதுக்கிய தொகை'), value: paiseINR(f.allocatedPaise), tone: 'pos' },
    { key: 'over', label: L('Gross overdue', 'மொத்த தாமதம்'), value: paiseINR(f.grossOverduePaise), tone: f.grossOverduePaise ? 'neg' : 'pos' },
    { key: 'adv', label: L('Advance balance (unallocated)', 'முன்பணம் (ஒதுக்காதது)'), value: paiseINR(f.advanceBalancePaise), sub: adv },
    { key: 'net', label: L('Net outstanding after advances', 'முன்பணம் கழித்த நிலுவை'), value: paiseINR(f.netOutstandingPaise), tone: f.netOutstandingPaise ? 'neg' : 'pos' },
    { key: 'est', label: L('Estimated Share, not counted', 'மதிப்பிடப்பட்ட பங்கு, கணக்கில் இல்லை'), value: paiseINR((f.futureEstimatedPaise || 0) + (f.auctionPendingEstimatedPaise || 0)), sub: est }
  ];
}

// The finalized months a member is still short for, one line each (group, month, date, due, paid, pending), oldest date first: the lines that add up to Gross overdue.
// groups: the member's groups as the server sends them (months carry overduePaise, or shortPaise on the dues screen).
export function pendingMonths(groups = []) {
  return groups.flatMap(g => g.months.map(m => ({ groupId: g.group.id, groupName: g.group.name, number: g.group.number, month: m.month, date: m.date, duePaise: m.duePaise, paidPaise: m.paidPaise, pendingPaise: (m.overduePaise != null ? m.overduePaise : m.shortPaise) || 0 })))
    .filter(x => x.pendingPaise > 0).sort((a, b) => a.date.localeCompare(b.date) || a.groupName.localeCompare(b.groupName) || a.month - b.month);
}
