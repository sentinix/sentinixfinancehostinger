// The company fund page: where the company's money is and what it owes, from the Cash book (every group and the company auctions), the profit-by-chit rows (each group's collection
// and what is still to pay winners) and the company auctions totals. Pure: the server works out the figures.
import { dateText } from './chitBook.js';
import { paiseINR } from './shared.js';

// pl: GET /chit/pl; book: GET /chit/cashbook for today; company: GET /chit/company. Answers the headline figures and one row per group, running groups first.
export function fundFigures({ pl, book, company }) {
  const availablePaise = book.closing.cashPaise + book.closing.accountPaise, owedPaise = pl.totals.toPayWinnersPaise || 0, ct = (company && company.totals) || {};
  const order = { running: 0, upcoming: 1, completed: 2 };
  const groups = pl.rows.map(x => ({ id: x.group.id, name: x.group.name, number: x.group.number, status: x.group.status, collectedPaise: x.collectedPaise, paidOutPaise: x.paidOutPaise, refundsPaidPaise: x.refundsPaidPaise || 0,
    heldPaise: x.cashHeldPaise, toPayPaise: x.toPayWinnersPaise || 0, schedule: x.schedule || null })).sort((a, b) => (order[a.status] ?? 1) - (order[b.status] ?? 1) || a.name.localeCompare(b.name, undefined, { numeric: true }));
  const sum = k => groups.reduce((t, g) => t + g[k], 0);
  const excessOwedPaise = pl.totals.excessOwedPaise || 0;   // what the members ticked as excess in Collection paid: still to pay them
  return { today: pl.today, refundKeptPaise: pl.totals.refundKeptPaise || 0, excessOwedPaise, cashPaise: book.closing.cashPaise, accountPaise: book.closing.accountPaise, availablePaise, owedPaise, afterOwedPaise: availablePaise - owedPaise - excessOwedPaise,
    company: { lentPaise: ct.lentPaise || 0, recoveredPaise: ct.recoveredPaise || 0, outstandingPaise: ct.outstandingPaise || 0, realizedPaise: ct.realizedPaise || 0, auctions: ct.auctions || 0 },
    groups, totals: { collectedPaise: sum('collectedPaise'), paidOutPaise: sum('paidOutPaise'), refundsPaidPaise: sum('refundsPaidPaise'), heldPaise: sum('heldPaise'), toPayPaise: sum('toPayPaise') } };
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
export function fundTable(f) {
  const T = f.totals;
  return { title: `Company fund · as of ${dateText(f.today)}`,
    subtitle: `Cash ${paiseINR(f.cashPaise)} + account ${paiseINR(f.accountPaise)} = ${paiseINR(f.availablePaise)} available · to pay winners ${paiseINR(f.owedPaise)} · left after paying winners ${paiseINR(f.afterOwedPaise)}`,
    columns: [{ label: 'Group' }, { label: 'Months' }, { label: 'Collected', money: true }, { label: 'Paid out', money: true }, { label: 'Refunds', money: true }, { label: 'In the group', money: true }, { label: 'Still to pay winners', money: true }],
    rows: f.groups.map(g => [`${g.name} · ${g.number}`, scheduleText(g.schedule), g.collectedPaise, g.paidOutPaise, g.refundsPaidPaise, g.heldPaise, g.toPayPaise]),
    foot: ['Total', '', T.collectedPaise, T.paidOutPaise, T.refundsPaidPaise, T.heldPaise, T.toPayPaise] };
}
