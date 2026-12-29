// Profit by chit and Pending members: pure helpers over GET /chit/pl and GET /chit/dues, and their tables for Print / PDF / Excel. Money in paise.
import { dateText } from './chitBook.js';
import { paiseINR as money } from './shared.js';

// Profit by chit: one row per group, most profit first. Profit = commission + last-month interest + undivided amounts + extra winners' discount + what was kept from refunds + late fees + the excess members' money collected.
const PROFIT_COLS = [['Profit', 'profitPaise'], ['Excess collected', 'excessCollectedPaise'], ['Commission', 'commissionPaise'], ['Interest', 'interestPaise'],
  ['Undivided', 'leftoverPaise'], ['Extra winners', 'extraWinnersPaise'], ['Kept from refunds', 'refundKeptPaise'], ['Late fees', 'lateFeePaise'], ['Paid above due', 'paidAbovePaise']];
// The late fees only once some have been taken.
export const profitCols = totals => PROFIT_COLS.filter(([, k]) => k !== 'lateFeePaise' || totals.lateFeePaise > 0);
export const profitRows = r => [...r.rows].sort((a, b) => b.profitPaise - a.profitPaise || a.group.name.localeCompare(b.group.name, undefined, { numeric: true }));
export function profitTable(r) {
  const rows = profitRows(r), cols = profitCols(r.totals);
  return {
    title: 'Profit by chit', subtitle: `As of ${dateText(r.today)}`,
    columns: [{ label: 'Group' }, { label: 'Members / months' }, { label: 'Excess members', num: true }, ...cols.map(([label]) => ({ label, money: true }))],
    rows: rows.map(x => [`${x.group.name} · ${x.group.number}`, `${x.group.memberCount} / ${x.group.months}`, x.excessMembers, ...cols.map(([, k]) => x[k] || 0)]),
    foot: ['Total', '', r.totals.excessMembers, ...cols.map(([, k]) => r.totals[k] || 0)]
  };
}

// Pending members: everyone who owes for a month already due (the company's own member and its seats left out: never pending). red: 2 or more due months unpaid, across their chits. Red ones first,
// then the most owed.
export const RED_MONTHS = 2;
export const isRed = x => x.overdueMonths >= RED_MONTHS;
// all: every member (not only those owing), each with all their groups.
export const pendingRows = (rows, all = false) => rows.filter(x => x.kind !== 'seat' && !x.isCompany && (all ? (x.groups || []).length > 0 : x.shortPaise > 0))
  .sort((a, b) => (isRed(b) - isRed(a)) || b.shortPaise - a.shortPaise || a.name.localeCompare(b.name));
// Each pending month by its auction date (the month number when there is none), and the auctions the member has taken in that group: date, auction amount,
// payout paid (and what is still to pay), or "Auction not taken".
export const pendingMonthText = m => `${m.date ? dateText(m.date) : 'M' + m.month} ${money(m.pendingPaise)}`;
export const wonText = g => (!Array.isArray(g.won) ? '' : !g.won.length ? 'Auction not taken'
  : g.won.map(w => `Auction taken ${dateText(w.date)} · auction ${money(w.auctionPaise || 0)} · payout paid ${money(w.paidOutPaise || 0)}${w.toPayPaise > 0 ? ` (${money(w.toPayPaise)} to pay)` : ''}`).join('; '));
export const pendingGroups = x => x.groups.filter(g => g.shortPaise > 0).map(g => `${g.name} (${g.overdueMonths} mo${(g.pending || []).length ? ': ' + g.pending.map(pendingMonthText).join(', ') : ''}${wonText(g) ? '; ' + wonText(g) : ''})`).join(', ');
// The auction filter of Pending members: 'taken' keeps only the groups where the member has taken the auction (prized: they have had their money, follow them up
// first), 'not' only the groups not taken yet; 'all' changes nothing. Each member's pending and months are then those groups' only; members left with none drop out.
export const wonIn = g => Array.isArray(g.won) && g.won.length > 0;
export function byAuction(rows, mode = 'all', all = false) {
  if (mode !== 'taken' && mode !== 'not') return rows;
  return rows.map(x => { const groups = x.groups.filter(g => (mode === 'taken' ? wonIn(g) : !wonIn(g)));
    return { ...x, groups, shortPaise: groups.reduce((t, g) => t + (g.shortPaise || 0), 0), overdueMonths: groups.reduce((t, g) => t + (g.overdueMonths || 0), 0) }; })
    .filter(x => x.groups.length && (all || x.shortPaise > 0))
    .sort((a, b) => (isRed(b) - isRed(a)) || b.shortPaise - a.shortPaise || a.name.localeCompare(b.name));
}
export const AUCTION_FILTER_TEXT = { taken: 'auction taken only', not: 'auction not taken only' };
export const shownGroups = (x, all = false) => x.groups.filter(g => all || g.shortPaise > 0);
const paidOf = x => x.groups.reduce((t, g) => t + (g.paidPaise || 0), 0);
export function pendingTable(r, rows, all = false, auction = 'all') {
  return {
    title: all ? 'All members' : 'Pending members', subtitle: `As of ${dateText(r.today)}${AUCTION_FILTER_TEXT[auction] ? ' · ' + AUCTION_FILTER_TEXT[auction] : ''} · red: ${RED_MONTHS} or more months pending`,
    // One line per chit (group) the member owes on; the member's number, name, phone, total and follow-up on their first line.
    columns: [{ label: 'No.', num: true }, { label: 'Member' }, { label: 'Phone', nowrap: true }, { label: 'Group', nowrap: true }, { label: 'Pending months (date · amount)', lines: true, nowrap: true }, { label: 'Months', num: true },
      { label: 'Paid', money: true }, { label: 'Group pending', money: true }, { label: 'Auction taken' }, { label: 'Auction amount', money: true }, { label: 'Payout paid', money: true },
      { label: 'Total paid', money: true }, { label: 'Total pending', money: true }, { label: 'Follow up' }],
    rows: rows.flatMap((x, i) => shownGroups(x, all).map((g, j) => {
      const won = Array.isArray(g.won) ? g.won : [], sum = k => won.reduce((t, w) => t + (w[k] || 0), 0);
      return [j ? '' : i + 1, j ? '' : x.name, j ? '' : x.phone, g.name, (g.pending || []).map(pendingMonthText).join('\n'), g.overdueMonths, g.paidPaise || 0, g.shortPaise,
        won.length ? won.map(w => dateText(w.date) + (w.toPayPaise > 0 ? ` (${money(w.toPayPaise)} to pay)` : '')).join('\n') : 'Not taken', won.length ? sum('auctionPaise') : '', won.length ? sum('paidOutPaise') : '',
        j ? '' : paidOf(x), j ? '' : x.shortPaise, j ? '' : isRed(x) ? 'RED · follow up now' : ''];
    })),
    foot: ['', 'Total', '', '', '', rows.reduce((t, x) => t + x.overdueMonths, 0), rows.reduce((t, x) => t + paidOf(x), 0), rows.reduce((t, x) => t + x.shortPaise, 0), '', '', '',
      rows.reduce((t, x) => t + paidOf(x), 0), rows.reduce((t, x) => t + x.shortPaise, 0), `${rows.filter(isRed).length} red`]
  };
}

// The excess members' money month by month, for every chit with members beyond its months: each month's collected amount (and what was due), from GET /chit/pl.
export const excessRows = r => profitRows(r).filter(x => x.excessMembers > 0 && x.excessByMonth);
export const excessMonths = rows => Math.max(0, ...rows.map(x => x.excessByMonth.length));
export function excessTable(r) {
  const rows = excessRows(r), n = excessMonths(rows);
  return {
    title: 'Excess members’ money by month', subtitle: `As of ${dateText(r.today)} · collected each month (due in brackets when short)`,
    columns: [{ label: 'Group' }, { label: 'Extra members', num: true }, ...Array.from({ length: n }, (_, i) => ({ label: `M${i + 1}` })), { label: 'Collected', money: true }, { label: 'Due so far', money: true }],
    rows: rows.map(x => [`${x.group.name} · ${x.group.number}`, x.excessMembers,
      ...Array.from({ length: n }, (_, i) => { const m = x.excessByMonth[i]; return !m ? '' : !m.isDue ? (m.status === 'auction_pending' ? 'Auction Pending' : m.status === 'not_due' ? 'Not Due Yet' : '—') : money(m.collectedPaise) + (m.shortPaise ? ` (${money(m.duePaise)})` : ''); }),
      x.excessCollectedPaise, x.excessMembersPaise]),
    foot: ['Total', rows.reduce((t, x) => t + x.excessMembers, 0), ...Array.from({ length: n }, () => ''), rows.reduce((t, x) => t + x.excessCollectedPaise, 0), rows.reduce((t, x) => t + x.excessMembersPaise, 0)]
  };
}
