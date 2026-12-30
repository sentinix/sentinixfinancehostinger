// The Chit day collection and payout summary (Chit → Day report): the money the chits received and paid out between two dates, by group and entry by entry, and how it
// takes the office cash from its opening to its closing. Pure functions, no database.
//
// It works out no money of its own: the entries are the moves of services/cashInHand.js (sourceMoves + allMoves) and the opening and closing are its ledger's, so the
// report always says the same as Cash Management. Money whose mode is not known is kept apart (never guessed to be cash); an amount settled without money (dues taken
// off a payout, a payout kept by the company) is listed and never added.
const { dividendAuction } = require('./chitAuction');
const { beforeOpening } = require('./cashInHand');

const CHIT_SOURCES = ['chit_payment', 'chit_late_fee', 'chit_wallet', 'chit_bad_debt', 'chit_payout', 'chit_payout_kept', 'chit_payout_deduction', 'chit_refund', 'chit_payback', 'chit_company'];
const isChit = m => CHIT_SOURCES.includes(m.source);
// Which column of the group table a move belongs to. Everything received from members is a collection, their late fees apart; money of the company's own auctions is not.
const COLUMN = { chit_payment: 'collected', chit_late_fee: 'lateFee', chit_wallet: 'collected', chit_bad_debt: 'collected', chit_payout: 'prize', chit_refund: 'otherOut', chit_payback: 'otherOut' };
const columnOf = m => (m.mode === 'none' ? 'noMoney' : COLUMN[m.source] || (m.dir === 'in' ? 'otherIn' : 'otherOut'));
const bucketOf = m => (m.counts ? 'cash' : m.mode === 'upi' || m.mode === 'bank' ? m.mode : 'unknown');

const split = () => ({ cashPaise: 0, upiPaise: 0, bankPaise: 0, unknownPaise: 0, totalPaise: 0 });
const blank = () => ({ collected: split(), lateFee: split(), otherIn: split(), prize: split(), otherOut: split(), noMoneyPaise: 0, receipts: new Set(), winners: new Set() });
function addMove(t, m, about) {
  const col = columnOf(m);
  if (col === 'noMoney') { t.noMoneyPaise += m.amountPaise; return; }
  t[col][bucketOf(m) + 'Paise'] += m.amountPaise; t[col].totalPaise += m.amountPaise;
  // One receipt can cover several groups and months: it is one receipt. An entry with no number counts by itself.
  if (col === 'collected') t.receipts.add(m.ref || m.key);
  if (col === 'prize') t.winners.add([m.groupId, (about[m.key] || {}).month, m.memberName].join('|'));   // one winner paid in two parts is one winner
}
const closeRow = t => ({ ...t, receipts: t.receipts.size, winners: t.winners.size, inPaise: t.collected.totalPaise + t.lateFee.totalPaise + t.otherIn.totalPaise, outPaise: t.prize.totalPaise + t.otherOut.totalPaise,
  netPaise: t.collected.totalPaise + t.lateFee.totalPaise + t.otherIn.totalPaise - t.prize.totalPaise - t.otherOut.totalPaise });

// The auctions held in the period, by group: the commission, and the dividend each member gets (a month with two winners gives the dividend of one of them only).
// auctions: every standing auction of those groups, whatever its date (the month's first one is needed to know which gives the dividend).
function auctionFigures(auctions, from, to) {
  const out = new Map(), held = auctions.filter(a => a.status === 'held');
  for (const a of held) {
    if (a.date < from || a.date > to) continue;
    const x = out.get(a.groupId) || { auctions: 0, commissionPaise: 0, dividendPaise: 0 }, first = dividendAuction(held.filter(b => b.groupId === a.groupId && b.month === a.month));
    x.auctions++; x.commissionPaise += a.commissionPaise || 0; if (first && first.id === a.id) x.dividendPaise += a.dividendPaise || 0;
    out.set(a.groupId, x);
  }
  return out;
}

// The office cash over the period, from the rows of cashInHand.ledger (all days from `from` to `to`; null when the opening cash was entered later than `from`, or never):
//   opening + chit cash in − chit cash out + other cash in − other cash out − cash taken to the bank + cash drawn from it − (entries changed after a day was approved) + (counted more or less than expected) = closing.
// Other cash is what is not a chit entry: expenses and Cash Management's own entries. moves: every move, chit or not. The closing is what the last day should hold.
function drawerFigures({ rows, moves, from, to }) {
  if (!rows.length || rows[0].date !== from || rows[rows.length - 1].date !== to) return null;
  const last = rows[rows.length - 1], cash = moves.filter(m => m.counts && m.date >= from && m.date <= to);
  const sum = (dir, chit) => cash.filter(m => m.dir === dir && !m.transfer && isChit(m) === chit).reduce((t, m) => t + m.amountPaise, 0);
  return { openingPaise: rows[0].openingPaise, openingVerified: rows[0].openingVerified, chitInPaise: sum('in', true), chitOutPaise: sum('out', true), otherInPaise: sum('in', false), otherOutPaise: sum('out', false),
    changedPaise: rows.reduce((t, r) => t + r.changedPaise, 0), countDifferencePaise: rows.slice(1).reduce((t, r, i) => t + r.openingPaise - rows[i].expectedPaise, 0),
    closingPaise: last.expectedPaise, countedPaise: last.countedPaise, differencePaise: last.differencePaise, status: last.status };
}

// moves: cashInHand.allMoves; about: { key: { time, enteredOn, by, month } } what a move does not carry; groups: [{ id, name, number, valuePaise }].
// groupId: one group only (its own money; the office cash is never one group's). Answers { rows, groups, totals }.
function dayBook({ moves, about = {}, auctions = [], groups = [], from, to, groupId = '' }) {
  const list = moves.filter(m => isChit(m) && m.date >= from && m.date <= to && (!groupId || m.groupId === groupId));
  const late = m => (about[m.key] || {}).enteredAt || '\uffff';   // the order it was entered; an entry with no time kept goes last in its day
  list.sort((a, b) => a.date.localeCompare(b.date) || (late(a) < late(b) ? -1 : late(a) > late(b) ? 1 : 0) || a.key.localeCompare(b.key));
  const byGroup = new Map(), total = blank(), of = id => { if (!byGroup.has(id)) byGroup.set(id, blank()); return byGroup.get(id); };
  for (const m of list) { addMove(of(m.groupId || ''), m, about); addMove(total, m, about); }
  const won = auctionFigures(auctions.filter(a => !groupId || a.groupId === groupId), from, to);
  for (const id of won.keys()) of(id);
  const info = Object.fromEntries(groups.map(g => [g.id, g])), none = { auctions: 0, commissionPaise: 0, dividendPaise: 0 };
  const table = [...byGroup].map(([id, t]) => { const g = info[id] || {}; return { groupId: id, name: g.name || '', number: g.number || '', valuePaise: g.valuePaise || 0, ...closeRow(t), ...(won.get(id) || none) }; })
    .sort((a, b) => !a.groupId - !b.groupId || b.valuePaise - a.valuePaise || a.name.localeCompare(b.name, undefined, { numeric: true }));
  const sum = k => table.reduce((t, g) => t + g[k], 0);
  return {
    rows: list.map(m => { const x = about[m.key] || {}; return { key: m.key, date: m.date, time: x.time || '', enteredOn: x.enteredOn && x.enteredOn !== m.date ? x.enteredOn : '', source: m.source, dir: m.dir, voucher: m.ref || '', memberName: m.memberName || '',
      groupId: m.groupId || '', groupName: m.groupName || '', month: x.month || 0, mode: m.mode, by: x.by || '', enteredBy: x.enteredBy || '', amountPaise: m.amountPaise }; }),
    groups: table, totals: { ...closeRow(total), auctions: sum('auctions'), commissionPaise: sum('commissionPaise') }
  };
}

// The money in hand day by day: what each day brought in and paid out, and the cash and the bank / UPI balance it ended with. Money whose mode is not known is kept apart.
// rows: the ledger rows of the office cash over the whole period, when the reader may see it (see drawerFigures): the cash is then the office's own, expenses and all, and
// already without what went to the bank. Without them both balances are the chits' own money, received less paid out since the first entry.
// banked ([{ date, amountPaise }], + taken to the bank, − drawn from it): moved from one balance to the other in both cases, so the two together do not change; never for one
// group, as the cash is not kept by group. otherCashPaise: what else changed the office cash that day (expenses, Finance, Property, other entries, a count); otherAccountPaise: the same for the bank. Days on which nothing moved are left out.
function balances({ moves, rows = null, banked = [], from, to, groupId = '', opening: own = {} }) {
  const list = moves.filter(m => isChit(m) && m.mode !== 'none' && m.date <= to && (!groupId || m.groupId === groupId)), office = !!(rows && rows.length);
  const bal = { cashPaise: 0, accountPaise: 0, unknownPaise: 0 }, byDay = new Map(), side = m => { const b = bucketOf(m); return b === 'cash' ? 'cash' : b === 'unknown' ? 'unknown' : 'account'; };
  const dayOf = date => { if (!byDay.has(date)) byDay.set(date, { date, cashInPaise: 0, accountInPaise: 0, unknownInPaise: 0, cashOutPaise: 0, accountOutPaise: 0, unknownOutPaise: 0, bankedPaise: 0, otherAccountPaise: 0 }); return byDay.get(date); };
  for (const m of list) {
    if (m.date < from) bal[side(m) + 'Paise'] += m.dir === 'in' ? m.amountPaise : -m.amountPaise;
    else dayOf(m.date)[side(m) + (m.dir === 'in' ? 'In' : 'Out') + 'Paise'] += m.amountPaise;
  }
  const cashOn = office ? Object.fromEntries(rows.map(r => [r.date, r])) : {};
  if (!groupId) for (const b of banked) if (b.date < from) { bal.accountPaise += b.amountPaise; bal.cashPaise -= b.amountPaise; } else if (b.date <= to) dayOf(b.date).bankedPaise += b.amountPaise;
  if (office) {
    bal.cashPaise = rows[0].openingPaise;
    // The bank is the whole office's too: Finance, Property, expenses and Cash Management's own bank and UPI entries, as on the cards of Cash Management (cashInHand moneyNow).
    if (own.bankPaise) { if (!own.date || own.date < from) bal.accountPaise += own.bankPaise; else if (own.date <= to) dayOf(own.date).otherAccountPaise += own.bankPaise; }
    for (const m of moves) if (!isChit(m) && (m.mode === 'upi' || m.mode === 'bank') && !m.pending && m.date <= to && !beforeOpening(m, own)) {
      const p = m.dir === 'in' ? m.amountPaise : -m.amountPaise;
      if (m.date < from) bal.accountPaise += p; else dayOf(m.date).otherAccountPaise += p;
    }
    for (const r of rows) if (r.receiptsPaise || r.paymentsPaise) dayOf(r.date);
  }
  const opening = { ...bal };
  const days = [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date)).map(d => {
    const before = bal.cashPaise; bal.cashPaise = office ? cashOn[d.date].expectedPaise : bal.cashPaise + d.cashInPaise - d.cashOutPaise - d.bankedPaise;
    bal.accountPaise += d.accountInPaise - d.accountOutPaise + d.bankedPaise + d.otherAccountPaise; bal.unknownPaise += d.unknownInPaise - d.unknownOutPaise;
    return { ...d, otherCashPaise: bal.cashPaise - before - d.cashInPaise + d.cashOutPaise + d.bankedPaise, inPaise: d.cashInPaise + d.accountInPaise + d.unknownInPaise, outPaise: d.cashOutPaise + d.accountOutPaise + d.unknownOutPaise, cashPaise: bal.cashPaise, accountPaise: bal.accountPaise };
  });
  if (office) bal.cashPaise = rows[rows.length - 1].expectedPaise;   // a count can change the cash carried into a day on which nothing moved
  return { office, opening, closing: { ...bal }, days };
}

// Cash ↔ bank transfers (Cash Management entries 'to_bank' and 'from_bank'). bankedOf: the approved ones, as `balances` wants them. transferFigures: those of a period, with
// the ones still waiting for approval apart (they change no balance yet).
const bankedOf = txns => txns.filter(t => t.status === 'confirmed' && (t.kind === 'to_bank' || t.kind === 'from_bank')).map(t => ({ date: t.date, amountPaise: t.kind === 'to_bank' ? t.amountPaise : -t.amountPaise }));
function transferFigures(txns, from, to) {
  const list = txns.filter(t => (t.kind === 'to_bank' || t.kind === 'from_bank') && t.status !== 'reversed' && t.date >= from && t.date <= to), sum = f => list.filter(f).reduce((s, t) => s + t.amountPaise, 0), done = t => t.status === 'confirmed';
  return { toBankPaise: sum(t => done(t) && t.kind === 'to_bank'), fromBankPaise: sum(t => done(t) && t.kind === 'from_bank'), pending: list.filter(t => !done(t)).length, pendingPaise: sum(t => !done(t)) };
}

module.exports = { dayBook, drawerFigures, balances, bankedOf, transferFigures, auctionFigures, CHIT_SOURCES };
