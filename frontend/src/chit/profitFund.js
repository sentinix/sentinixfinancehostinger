// Profit & Company Fund: what the company earned from each group and where its money is. Pure: the server works out every figure; this puts them on one line per group.
//   commission      recorded on each auction (never a fixed percentage), with the rate it comes to on the chits auctioned;
//   late fees       taken with receipts; company auctions: the realized gain or loss of the auctions the company took and lent out (Company auctions);
//   other income    last-month interest, amounts that did not divide evenly, a month's extra winners' discount, and what was kept from refunds;
//   excess members  the money collected from members beyond the number of months;   total = all of these.
import { dateText } from './chitBook.js';
import { paiseINR } from './shared.js';

export const COLUMNS = [['commissionPaise', 'Commission', 'கமிஷன்'], ['lateFeePaise', 'Late fees', 'தாமதக் கட்டணம்'], ['companyPaise', 'Company auctions', 'நிறுவன ஏலங்கள்'], ['otherPaise', 'Other income', 'பிற வருமானம்'],
  ['excessPaise', 'Excess members', 'கூடுதல் உறுப்பினர்கள்'], ['totalPaise', 'Total earned', 'மொத்த வருமானம்']];
export const MONEY = [['collectedPaise', 'Collected', 'வசூல்'], ['outPaise', 'Paid out', 'வழங்கியது'], ['heldPaise', 'In the group', 'குழுவில் உள்ளது'], ['toPayPaise', 'Still to pay winners', 'வெற்றியாளர்களுக்கு தர வேண்டியது']];
// Basis points as a percentage: 300 → "3%", 275 → "2.75%".
export const rateText = bp => `${Number((bp / 100).toFixed(2))}%`;
const ORDER = { running: 0, upcoming: 1, completed: 2 };

// pl: GET /chit/pl; book: GET /chit/day-book for today (its balances: the same cash and bank figures as the Day Summary); company: GET /chit/company.
export function profitFund({ pl, book, company }) {
  const won = Object.fromEntries(((company && company.groups) || []).map(g => [g.groupId, g])), ct = (company && company.totals) || {}, sum = (list, k) => list.reduce((t, x) => t + (x[k] || 0), 0);
  const rows = pl.rows.map(x => {
    const auctioned = x.auctions * x.group.valuePaise, otherPaise = x.interestPaise + x.leftoverPaise + x.extraWinnersPaise + x.refundKeptPaise, companyPaise = (won[x.group.id] || {}).realizedPaise || 0;
    return { id: x.group.id, name: x.group.name, number: x.group.number, status: x.settledAt ? 'settled' : x.group.status, schedule: x.schedule || null, auctions: x.auctions, rateBp: auctioned ? Math.round(x.commissionPaise * 10000 / auctioned) : 0,
      commissionPaise: x.commissionPaise, lateFeePaise: x.lateFeePaise || 0, companyPaise, otherPaise, excessPaise: x.excessCollectedPaise || 0, totalPaise: x.profitPaise + companyPaise,
      collectedPaise: x.collectedPaise, outPaise: x.paidOutPaise + (x.refundsPaidPaise || 0) + (x.paidBackPaise || 0), heldPaise: x.cashHeldPaise, toPayPaise: x.toPayWinnersPaise || 0 };
  }).sort((a, b) => (ORDER[a.status] ?? 3) - (ORDER[b.status] ?? 3) || a.name.localeCompare(b.name, undefined, { numeric: true }));
  const { cashPaise, accountPaise, unknownPaise } = book.balances.closing, availablePaise = cashPaise + accountPaise, owedPaise = pl.totals.toPayWinnersPaise || 0, excessOwedPaise = pl.totals.excessOwedPaise || 0;
  return { today: pl.today, rows, totals: Object.fromEntries([...COLUMNS, ...MONEY].map(([k]) => [k, sum(rows, k)])), paidAbovePaise: pl.totals.paidAbovePaise || 0,
    fund: { office: book.balances.office, cashPaise, accountPaise, unknownPaise, availablePaise, owedPaise, excessOwedPaise, afterOwedPaise: availablePaise - owedPaise - excessOwedPaise },
    company: { auctions: ct.auctions || 0, lentPaise: ct.lentPaise || 0, recoveredPaise: ct.recoveredPaise || 0, outstandingPaise: ct.outstandingPaise || 0, realizedPaise: ct.realizedPaise || 0 } };
}

// Where a group is in its months: "Month 7 of 10 · 3 months left · next 15 Nov 2026 · ends 15 May 2027 · 1 auction pending" (or "All 10 months over · ended …").
export function scheduleText(s, L = en => en) {
  if (!s) return '';
  const parts = [];
  if (!s.left) parts.push(L(`All ${s.months} months over · ended ${dateText(s.endDate)}`, `${s.months} மாதங்களும் முடிந்தது · ${dateText(s.endDate)}`));
  else {
    parts.push(L(`Month ${Math.max(1, s.passed)} of ${s.months}`, `மாதம் ${Math.max(1, s.passed)} / ${s.months}`), L(`${s.left} month${s.left === 1 ? '' : 's'} left`, `இன்னும் ${s.left} மாதம்`));
    if (s.nextDate) parts.push(L(`next ${dateText(s.nextDate)}`, `அடுத்தது ${dateText(s.nextDate)}`));
    parts.push(L(`ends ${dateText(s.endDate)}`, `முடிவு ${dateText(s.endDate)}`));
  }
  if (s.auctionPending) parts.push(L(`${s.auctionPending} auction${s.auctionPending === 1 ? '' : 's'} pending`, `${s.auctionPending} ஏலம் பதிவாகவில்லை`));
  return parts.join(' · ');
}

// Print / PDF / Excel: one line per group, then the totals.
export function profitFundTable(f) {
  const cols = [...COLUMNS, ...MONEY];
  return { title: `Profit and company fund · as of ${dateText(f.today)}`,
    subtitle: `Cash ${paiseINR(f.fund.cashPaise)} + bank / UPI ${paiseINR(f.fund.accountPaise)} = ${paiseINR(f.fund.availablePaise)} available · to pay winners ${paiseINR(f.fund.owedPaise)} · left after paying ${paiseINR(f.fund.afterOwedPaise)}`,
    columns: [{ label: 'Group' }, { label: 'Months' }, { label: 'Commission rate' }, ...cols.map(([, label]) => ({ label, money: true }))],
    rows: f.rows.map(g => [`${g.name} · ${g.number}`, scheduleText(g.schedule), g.auctions ? rateText(g.rateBp) : '', ...cols.map(([k]) => g[k])]), foot: ['Total', '', '', ...cols.map(([k]) => f.totals[k])] };
}

// The groups whose months are over, for the Final Report: what came in, what went out, and what is still open before the group can be settled.
export function closedGroups(pl) {
  return pl.rows.filter(x => x.settledAt || x.group.status === 'completed').map(x => {
    const s = x.schedule || {}, outPaise = x.paidOutPaise + (x.refundsPaidPaise || 0) + (x.paidBackPaise || 0);
    const open = (s.auctionPending || s.left ? 1 : 0) + [x.duesOutstandingPaise, x.toPayWinnersPaise, x.refundsPendingPaise, x.excessOwedPaise].filter(p => p > 0).length;
    return { id: x.group.id, name: x.group.name, number: x.group.number, endDate: s.endDate || '', settledAt: x.settledAt || '', auctionPending: s.auctionPending || 0, collectedPaise: x.collectedPaise, outPaise, heldPaise: x.cashHeldPaise,
      duePaise: x.duesOutstandingPaise, toPayPaise: x.toPayWinnersPaise + (x.refundsPendingPaise || 0) + (x.excessOwedPaise || 0), status: x.settledAt ? 'settled' : open ? 'open' : 'ready' };
  }).sort((a, b) => ({ open: 0, ready: 1, settled: 2 })[a.status] - ({ open: 0, ready: 1, settled: 2 })[b.status] || b.endDate.localeCompare(a.endDate) || a.name.localeCompare(b.name));
}
export const CLOSED_STATUS = { open: ['Money still open', 'இன்னும் முடியவில்லை', 'bad'], ready: ['Ready to settle', 'முடிக்கத் தயார்', 'gold'], settled: ['Settled', 'முடிக்கப்பட்டது', 'good'] };
export function closedTable(rows, today) {
  const M = { money: true }, sum = k => rows.reduce((t, g) => t + g[k], 0), keys = ['collectedPaise', 'outPaise', 'heldPaise', 'duePaise', 'toPayPaise'];
  return { title: 'Matured and closed groups', subtitle: `As of ${dateText(today)}`, columns: [{ label: 'Group' }, { label: 'Ended' }, { label: 'Collected', ...M }, { label: 'Paid out', ...M }, { label: 'Left in the group', ...M }, { label: 'Members still owe', ...M }, { label: 'Still to pay', ...M }, { label: 'Status' }],
    rows: rows.map(g => [`${g.name} · ${g.number}`, dateText(g.endDate), ...keys.map(k => g[k]), CLOSED_STATUS[g.status][0] + (g.settledAt ? ' ' + dateText(g.settledAt) : '')]), foot: ['Total', '', ...keys.map(sum), ''] };
}
