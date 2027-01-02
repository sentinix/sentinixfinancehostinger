// Actual cash in hand (Cash Management): the physical cash the company holds, worked out only from money that really moved in cash. Pure functions, no database.
//
// Closing physical cash = opening physical cash + actual cash received − actual cash paid.
//
// It never starts from the Final report (services/chitFinalReport.js), which this module does not read or change: that report's total carries what is still owed to
// winners, members' dues and other accounting balances, which are not cash in the drawer. Here only these count, each once:
//   - existing records (read, never copied): Chit collections from members (payments and old advances) and money kept with them (held excess), bad-debt collections,
//     money paid to auction winners (only the part that left as money: never a deduction for the winner's dues, never a payout kept by the company), refunds paid to
//     members who left, excess paid back to excess members, company auction money given out and recovered, and the business expenses (the Expenses menu);
//   - Finance (amounts given, money received, advances paid back, its own expenses) and Property (rent and deposits received, deposits and rent paid back, repairs): the office
//     keeps one cash box for all of them. A day approved before they were counted here keeps the figures it was approved with (see settleOldDays);
//   - Investor Borrowings: money borrowed, interest paid (less TDS) and principal returned;
//   - Cash Management's own entries (CashTxn): other cash received, cash paid, cash expenses, and cash taken to or brought from the bank.
// Each counts only when it was in CASH. UPI and bank are listed apart and never change the physical cash. A record whose mode is not known is not counted: it is
// listed "to verify" until someone says how it was paid (a verification entry, CashTxn kind 'verify', linked to it by sourceKey; one per record, so it is never counted twice).
// Not counted at all: payouts still to pay, members' unpaid dues, expected collections, company auction money not yet received, member balances, bad debt not collected.
// Money in paise.

const MODES = ['cash', 'upi', 'bank'];

// The mode a record says: 'cash' | 'upi' | 'bank', or 'unknown' when it does not say.
function modeOf(m) {
  const s = String(m || '').trim().toLowerCase();
  if (!s) return 'unknown';
  if (MODES.includes(s)) return s;
  // Expenses keep the name of a payment mode from Masters (free text): read it only when it is plain.
  if (/\bcash\b/.test(s)) return 'cash';
  if (/upi|gpay|google ?pay|phone ?pe|paytm|bhim/.test(s)) return 'upi';
  if (/bank|neft|rtgs|imps|cheque|check|transfer|card/.test(s)) return 'bank';
  return 'unknown';
}

// The headings of the day (and of each move): where the money is shown on the dashboard.
const HEADS = {
  collection: { dir: 'in', label: 'Actual cash collections' },
  other_in: { dir: 'in', label: 'Other actual cash receipts' },
  payout: { dir: 'out', label: 'Actual cash payouts' },
  expense: { dir: 'out', label: 'Cash expenses' },
  other_out: { dir: 'out', label: 'Other actual cash payments' }
};

const payoutMoneyPaise = p => (p.mode === 'company' ? 0 : p.amountPaise - (p.deductionPaise || 0));
const refundMoneyPaise = x => Math.max(0, (x.refundPaise || 0) - (x.keptPaise || 0));

// Every money movement in the existing records, as moves: { key, source, sourceId, date, head, dir, mode, amountPaise, groupId, groupName, memberName, what, ref }.
// book: what only the Varavu & Outward report reads (services/daybook.js): the ledger head typed in, or what chooses it.
// deductions: the winners' dues entered as paid from a payout (ChitPayment kind 'deduction', linkId = the payout): only which groups they were for.
// key ('<source>:<id>') names the record once, for verification links and drill-down. Lists hold the records as stored (reversed ones are left out here).
function sourceMoves({ payments = [], deductions = [], deposits = [], badDebts = [], payouts = [], exits = [], paybacks = [], companyEntries = [], expenses = [], loans = [], finPayments = [], finExpenses = [], propPayments = [], propExpenses = [], borrowings = [], investorPayments = [], groupNames = {}, memberNames = {}, clientNames = {}, loanNos = {}, renterNames = {}, propertyNames = {} }) {
  const out = [], held = list => list.filter(x => x.status === 'held');
  const add = (source, id, x) => { if (x.amountPaise > 0 && x.date) out.push({ key: `${source}:${id}`, source, sourceId: id, dir: HEADS[x.head].dir, groupName: groupNames[x.groupId] || '', ...x, mode: x.mode === 'none' ? 'none' : modeOf(x.mode) }); };
  for (const p of held(payments)) if (p.kind === 'payment' || p.kind === 'advance') {
    add('chit_payment', p.id, { date: p.date, head: 'collection', mode: p.mode, amountPaise: p.amountPaise, groupId: p.groupId, memberName: memberNames[p.memberId] || '', what: p.kind === 'advance' ? 'Old advance' : `Collection · month ${p.month}`, ref: p.receiptNo || '' });
    // The late fee taken with it: money received too, on its own line, so the collections stay the instalments.
    add('chit_late_fee', p.id, { date: p.date, head: 'other_in', mode: p.mode, amountPaise: p.lateFeePaise || 0, groupId: p.groupId, memberName: memberNames[p.memberId] || '', what: `Late fee · month ${p.month}`, ref: p.receiptNo || '' });
  }
  for (const d of held(deposits)) if (d.kind === 'deposit')
    add('chit_wallet', d.id, { date: d.date, head: 'collection', mode: d.mode, amountPaise: d.amountPaise, groupId: '', memberName: memberNames[d.memberId] || '', what: 'Collected, kept with the member (excess)', ref: d.receiptNo || '' });
  for (const b of badDebts) for (const e of held(b.entries || []))
    add('chit_bad_debt', `${b.id}:${e.id}`, { date: e.date, head: 'collection', mode: e.mode, amountPaise: e.amountPaise, groupId: '', memberName: b.name || '', what: 'Bad debt collected', ref: e.receiptNo || '' });
  for (const p of held(payouts)) {
    const base = { date: p.date, head: 'payout', groupId: p.groupId, memberName: p.memberName || memberNames[p.memberId] || '', ref: '' };
    add('chit_payout', p.id, { ...base, mode: p.mode, amountPaise: payoutMoneyPaise(p), what: `Paid to auction winner · month ${p.month}` });
    // Settled without money moving: shown so the payout can be traced in full, never counted (mode 'none').
    if (p.mode === 'company') add('chit_payout_kept', p.id, { ...base, mode: 'none', amountPaise: p.amountPaise, what: `Payout kept by the company (no money out) · month ${p.month}` });
    else if (p.deductionPaise > 0) add('chit_payout_deduction', p.id, { ...base, mode: 'none', amountPaise: p.deductionPaise, what: `Deducted from the payout for the winner's dues (no money out) · month ${p.month}`, book: { dues: held(deductions).filter(x => x.linkId === p.id).map(x => ({ groupId: x.groupId, amountPaise: x.amountPaise })) } });
  }
  for (const x of held(exits)) if (x.refundStatus === 'paid')
    add('chit_refund', x.id, { date: x.refundDate, head: 'payout', mode: x.refundMode, amountPaise: refundMoneyPaise(x), groupId: x.groupId, memberName: x.memberName || '', what: 'Refund to a member who left', ref: '' });
  for (const x of held(paybacks))
    add('chit_payback', x.id, { date: x.date, head: 'payout', mode: x.mode, amountPaise: x.amountPaise, groupId: x.groupId, memberName: memberNames[x.memberId] || '', what: 'Excess paid back to an excess member', ref: '' });
  for (const e of held(companyEntries))
    add('chit_company', e.id, { date: e.date, head: e.kind === 'disbursement' ? 'other_out' : 'other_in', mode: e.mode, amountPaise: e.cashPaise, groupId: e.groupId || ((e.allocations || [])[0] || {}).groupId || '', memberName: '',
      what: e.kind === 'disbursement' ? 'Company auction money given out' : 'Company auction money received back', ref: e.ref || '' });
  for (const x of expenses)   // the Expenses menu keeps no status (a wrong one is changed or deleted there); amount in rupees
    add('expense', x.id, { date: x.date, head: 'expense', mode: x.mode, amountPaise: Math.round(Number(x.amount || 0) * 100), groupId: '', memberName: x.payee || '', what: `Expense · ${x.category || ''}`.trim(), ref: '', book: { code: x.code || '', category: x.category || '', note: x.note || '', business: x.module || '' } });
  // Finance: a reversed entry is left out, as everywhere here. An advance used for interest moves no money (its amount is 0).
  for (const l of loans) { const d = l.disbursement || {}; if (d.date && !d.reversedDate)
    add('fin_loan', l.id, { date: d.date, head: 'other_out', mode: d.mode, amountPaise: l.principalPaise, groupId: '', memberName: clientNames[l.clientId] || '', what: `Loan given · ${l.loanNo}`, ref: d.reference || '' }); }
  for (const p of finPayments) if (p.status === 'posted' && (p.kind === 'receipt' || p.kind === 'refund'))
    add('fin_payment', p.id, { date: p.date, head: p.kind === 'refund' ? 'other_out' : 'other_in', mode: p.mode, amountPaise: Math.abs(p.amountPaise), groupId: '', memberName: clientNames[p.clientId] || '',
      what: `${p.kind === 'refund' ? 'Loan advance paid back' : 'Loan collection'} · ${loanNos[p.loanId] || ''}`, ref: p.receiptNo || '', book: { interestPaise: (p.interestPaise || 0) + (p.chargesPaise || 0), principalPaise: p.principalPaise || 0 } });
  for (const x of finExpenses) if (x.status === 'posted')
    add('fin_expense', x.id, { date: x.date, head: 'expense', mode: x.mode, amountPaise: x.amountPaise, groupId: '', memberName: x.payee || '', what: `Finance expense · ${x.category}`, ref: '', book: { category: x.category, note: x.note || '', business: 'finance' } });
  // Property: a part of the deposit used for dues or damages moves no money.
  for (const p of propPayments) if (p.status === 'posted' && PROP_WHAT[p.kind])
    add('prop_payment', p.id, { date: p.date, head: p.kind === 'refund' || p.kind === 'rentback' ? 'other_out' : 'other_in', mode: p.mode, amountPaise: p.amountPaise, groupId: '', memberName: renterNames[p.renterId] || '',
      what: `${PROP_WHAT[p.kind]} · ${propertyNames[p.propertyId] || ''}`, ref: p.receiptNo || '', book: { kind: p.kind } });
  for (const x of propExpenses) if (x.status === 'posted')
    add('prop_expense', x.id, { date: x.date, head: 'expense', mode: x.mode, amountPaise: x.amountPaise, groupId: '', memberName: x.paidTo || '', what: `Property expense · ${x.category} · ${propertyNames[x.propertyId] || ''}`, ref: x.no || '' });
  // Investor Borrowings: money borrowed comes in; interest goes out as an expense, less the TDS kept back (that is deposited later); principal returned goes out apart.
  for (const b of borrowings) if (b.status !== 'reversed')
    add('inv_borrowing', b.id, { date: b.startDate, head: 'other_in', mode: b.mode, amountPaise: b.principalPaise, groupId: '', memberName: b.name, what: `Borrowed from investor · ${b.no}`, ref: b.reference || '' });
  for (const p of investorPayments) if (p.status === 'posted') {
    const x = { date: p.date, mode: p.mode, groupId: '', memberName: p.name, ref: p.voucherNo };
    add('inv_interest', p.id, { ...x, head: 'expense', amountPaise: p.interestPaise - p.tdsPaise, what: `Interest paid to investor · ${p.borrowingNo}${p.tdsPaise ? ' (after TDS)' : ''}`, book: { tdsPaise: p.tdsPaise || 0 } });
    add('inv_principal', p.id, { ...x, head: 'other_out', amountPaise: p.principalPaise, what: `Principal returned to investor · ${p.borrowingNo}` });
  }
  return out;
}
const PROP_WHAT = { rent: 'Rent received', deposit: 'Deposit received', refund: 'Deposit paid back', rentback: 'Rent paid back' };

// The business a move belongs to, for the tag on the screen: 'chit' | 'finance' | 'property' | 'investor' | 'expense' | 'transfer' (cash ↔ bank) | 'cash' (another Cash Management entry).
const isFinance = m => m.source.startsWith('fin_'), isProperty = m => m.source.startsWith('prop_'), isInvestor = m => m.source.startsWith('inv_');
const moduleOf = m => (isFinance(m) ? 'finance' : isProperty(m) ? 'property' : isInvestor(m) ? 'investor' : m.transfer ? 'transfer' : m.source.startsWith('chit_') || m.groupId || m.category === 'commission' ? 'chit' : m.head === 'expense' ? 'expense' : 'cash');

// Days approved before Finance and Property were counted (their snapshot has no `allBusinesses`): the count approved then already settled the cash box, so their cash entries
// of those days are listed but change nothing, until the day is reopened.
function settleOldDays(moves, days) {
  const old = new Set(days.filter(d => d.status === 'verified' && d.snapshot && !d.snapshot.allBusinesses).map(d => d.date));
  return old.size ? moves.map(m => (m.counts && old.has(m.date) && (isFinance(m) || isProperty(m)) ? { ...m, counts: false, settled: true } : m)) : moves;
}

// The office's money at the end of the day of the last move given (moves: up to that day), all businesses together. Cash: what the cash box should hold (rows: the ledger up to that day);
// before the opening cash is entered, every cash entry on record. Bank / UPI: every bank and UPI entry on record, with what was taken to the bank and drawn from it.
// opening: Finance's own opening balances ({ date, cashPaise, bankPaise }, Finance settings): its entries before that date are already inside them.
function moneyNow({ moves, rows = [], opening = {} }) {
  const list = moves.filter(m => !m.pending && !beforeOpening(m, opening)), signed = m => (m.dir === 'in' ? m.amountPaise : -m.amountPaise), sum = (f, g = signed) => list.filter(f).reduce((t, m) => t + g(m), 0);
  const accountPaise = (opening.bankPaise || 0) + sum(m => m.mode === 'upi' || m.mode === 'bank') - sum(m => m.transfer && m.counts);
  const cashPaise = rows.length ? rows[rows.length - 1].expectedPaise : (opening.cashPaise || 0) + sum(m => m.counts);
  return { office: rows.length > 0, cashPaise, accountPaise, totalPaise: cashPaise + accountPaise };
}
const beforeOpening = (m, opening) => !!(opening && opening.date) && isFinance(m) && m.date < opening.date;

// Money in and out as people read it: one line for a receipt that covers several groups or months, the late fee with it. Lines settled without money are left out. about: { key: { time, enteredAt, by } }.
function feed(moves, about = {}) {
  const lines = new Map();
  for (const m of moves) {
    if (m.mode === 'none') continue;
    const x = about[m.key] || {}, together = ['chit_payment', 'chit_late_fee', 'chit_wallet'].includes(m.source) && m.ref, id = together ? `chit|${m.ref}|${m.mode}|${m.memberName}` : m.key;
    const l = lines.get(id) || { id, module: moduleOf(m), source: m.source, dir: m.dir, mode: m.mode, transfer: !!m.transfer, what: together ? 'Collection' : m.what, name: m.memberName || '', groups: [], ref: m.ref || '', time: x.time || m.time || '', at: x.enteredAt || '', by: x.by || '', pending: !!m.pending, toVerify: !!m.toVerify, lateFeePaise: 0, amountPaise: 0 };
    l.amountPaise += m.amountPaise;
    if (together && m.source === 'chit_late_fee') l.lateFeePaise += m.amountPaise;
    if (m.groupName && !l.groups.includes(m.groupName)) l.groups.push(m.groupName);
    lines.set(id, l);
  }
  // The newest first; an entry whose time was not kept goes last.
  return [...lines.values()].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : b.time.localeCompare(a.time) || a.id.localeCompare(b.id)));
}

// Cash Management's own entries as moves. kind: 'received' | 'paid' | 'expense' | 'to_bank' (cash taken to the bank: cash down, the bank up; not an expense) |
// 'from_bank' (cash drawn from the bank: cash up; not income) | 'verify' (says how an existing record was paid; not a move of its own).
const TXN_HEAD = { received: 'other_in', paid: 'other_out', expense: 'expense', to_bank: 'other_out', from_bank: 'other_in' };
const TXN_WHAT = { received: 'Cash received', paid: 'Cash paid out', expense: 'Cash expense', to_bank: 'Cash deposited in the bank', from_bank: 'Cash withdrawn from the bank' };
// Cash taken to the bank or drawn from it: the money only changes place (cash ↔ bank / UPI), so cash and bank together never change.
const isTransfer = t => t.kind === 'to_bank' || t.kind === 'from_bank';
function txnMoves(txns = []) {
  return txns.filter(t => t.kind !== 'verify' && t.status !== 'reversed').map(t => ({
    key: `cash_txn:${t.id}`, source: 'cash_txn', sourceId: t.id, date: t.date, head: t.category === 'collection' && t.kind === 'received' ? 'collection' : t.category === 'payout' && t.kind === 'paid' ? 'payout' : TXN_HEAD[t.kind],
    dir: HEADS[TXN_HEAD[t.kind]].dir, mode: isTransfer(t) ? 'cash' : modeOf(t.mode), amountPaise: t.amountPaise, groupId: t.groupId || '', groupName: t.groupName || '', memberName: t.memberName || '',
    book: { code: t.code || '', note: t.note || '' }, what: (t.category === 'commission' ? 'Commission taken out by the owner' : t.code || TXN_WHAT[t.kind]) + (t.note ? ` · ${t.note}` : ''), ref: t.reference || '', pending: t.status !== 'confirmed', time: t.time || '', category: t.category || '', transfer: isTransfer(t) }));
}

// All moves, each with `counts`: true only when it is confirmed cash. A record of unknown mode takes the mode its verification gives; without one it is "to verify".
// A verification that names a record already marked cash, UPI or bank changes nothing (the record counts once, by its own mode).
function allMoves({ sources = [], txns = [] }) {
  const verified = new Map(txns.filter(t => t.kind === 'verify' && t.status !== 'reversed' && t.sourceKey).map(t => [t.sourceKey, t]));
  const moves = [...sources, ...txnMoves(txns)].map(m => {
    const v = verified.get(m.key);
    const mode = m.mode === 'unknown' && v && v.status === 'confirmed' ? modeOf(v.mode) : m.mode;
    const toVerify = mode === 'unknown';
    return { ...m, mode, verifiedBy: v ? v.approvedBy || v.createdBy || '' : '', toVerify, counts: mode === 'cash' && !m.pending };
  });
  return moves.sort((a, b) => a.date.localeCompare(b.date) || String(a.time || '').localeCompare(String(b.time || '')) || a.key.localeCompare(b.key));
}

// One day's figures from the moves dated that day.
function dayFigures(moves, date) {
  const day = moves.filter(m => m.date === date), f = { collectionsPaise: 0, otherReceiptsPaise: 0, payoutsPaise: 0, expensesPaise: 0, otherPaymentsPaise: 0,
    upiInPaise: 0, bankInPaise: 0, upiOutPaise: 0, bankOutPaise: 0, toVerifyPaise: 0, toVerify: 0, pendingPaise: 0 };
  const field = { collection: 'collectionsPaise', other_in: 'otherReceiptsPaise', payout: 'payoutsPaise', expense: 'expensesPaise', other_out: 'otherPaymentsPaise' };
  for (const m of day) {
    if (m.counts) f[field[m.head]] += m.amountPaise;
    else if (m.toVerify) { f.toVerifyPaise += m.amountPaise; f.toVerify++; }
    else if (m.pending) f.pendingPaise += m.amountPaise;
    else if (m.mode === 'upi' || m.mode === 'bank') f[m.mode + (m.dir === 'in' ? 'In' : 'Out') + 'Paise'] += m.amountPaise;
  }
  f.receiptsPaise = f.collectionsPaise + f.otherReceiptsPaise;
  f.paymentsPaise = f.payoutsPaise + f.expensesPaise + f.otherPaymentsPaise;
  f.netPaise = f.receiptsPaise - f.paymentsPaise;
  return f;
}

const addDay = (d, n = 1) => { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const FIG_KEYS = ['collectionsPaise', 'otherReceiptsPaise', 'payoutsPaise', 'expensesPaise', 'otherPaymentsPaise', 'receiptsPaise', 'paymentsPaise'];

// The days from the verified start to `to`, each carried from the day before:
//   opening = the day before's verified physical count (its closing, as approved), or, when that day is not verified, its expected closing (marked not verified);
//   expected closing = opening + cash receipts − cash payments; difference = counted − expected (+ surplus, − shortage).
// A verified day keeps the figures it was verified with (snapshot): an entry made later for that date does not change it silently; it shows as `changedPaise`
// (what the records now say minus what was verified), to be put right by reopening the day (kept in its corrections). start: { date, openingPaise } or null.
// days: CashDay records by date. Answers rows oldest first; only days from `from` are returned (earlier ones are still walked for the carry).
function ledger({ start, days = [], moves = [], from, to }) {
  if (!start || !start.date || start.date > to) return [];
  const byDate = new Map(days.map(d => [d.date, d])), rows = [];
  let opening = start.openingPaise, openingVerified = !!start.verifiedBy, carriedFrom = 'start';
  for (let date = start.date; date <= to; date = addDay(date)) {
    const d = byDate.get(date) || null, live = dayFigures(moves, date), verified = !!(d && d.status === 'verified');
    const fig = verified && d.snapshot ? { ...live, ...Object.fromEntries(FIG_KEYS.map(k => [k, d.snapshot[k] || 0])) } : live;
    const useOpening = verified && d.snapshot && Number.isFinite(d.snapshot.openingPaise) ? d.snapshot.openingPaise : opening;
    const expectedPaise = useOpening + fig.receiptsPaise - fig.paymentsPaise;
    const counted = d && Number.isFinite(d.countedPaise) && d.status !== 'reopened' ? d.countedPaise : null;
    const row = { date, openingPaise: useOpening, openingVerified: verified ? true : openingVerified, carriedFrom, ...fig, expectedPaise,
      countedPaise: counted, differencePaise: counted == null ? null : counted - expectedPaise,
      status: d ? d.status : 'open', countedBy: d ? d.countedBy || '' : '', approvedBy: d ? d.approvedBy || '' : '', remarks: d ? d.remarks || '' : '', reason: d ? d.reason || '' : '',
      changedPaise: verified && d.snapshot ? (live.receiptsPaise - live.paymentsPaise) - (fig.receiptsPaise - fig.paymentsPaise) : 0,
      liveNetPaise: live.netPaise, corrections: d ? (d.corrections || []).length : 0 };
    if (date >= from) rows.push(row);
    // The next day opens with this day's verified count; otherwise with what this day should have closed with, not yet verified.
    if (verified && counted != null) { opening = counted; openingVerified = true; carriedFrom = date; }
    else { opening = expectedPaise; openingVerified = false; carriedFrom = date; }
  }
  return rows;
}

// Month by month from the ledger rows, with the cash collected and paid out by chit scheme (group) from the moves that count. A month's opening is its first day's,
// its expected closing its last day's; the counted closing is the last day's count when that day was counted.
function monthly(rows, moves) {
  const months = new Map();
  for (const r of rows) {
    const k = r.date.slice(0, 7), m = months.get(k) || { month: k, from: r.date, openingPaise: r.openingPaise, receiptsPaise: 0, paymentsPaise: 0, expensesPaise: 0, differencePaise: 0, days: 0, countedDays: 0, verifiedDays: 0 };
    m.to = r.date; m.receiptsPaise += r.receiptsPaise; m.paymentsPaise += r.paymentsPaise; m.expensesPaise += r.expensesPaise; m.days++;
    m.expectedPaise = r.expectedPaise; m.countedPaise = r.countedPaise; m.lastDayCounted = r.countedPaise != null;
    if (r.countedPaise != null) { m.countedDays++; m.differencePaise += r.differencePaise; }
    if (r.status === 'verified') m.verifiedDays++;
    months.set(k, m);
  }
  return [...months.values()].map(m => {
    const inMonth = moves.filter(x => x.counts && x.date >= m.from && x.date <= m.to && x.groupId), schemes = new Map();
    for (const x of inMonth) {
      const s = schemes.get(x.groupId) || { groupId: x.groupId, groupName: x.groupName, collectedPaise: 0, paidOutPaise: 0 };
      if (x.head === 'collection') s.collectedPaise += x.amountPaise; else if (x.head === 'payout') s.paidOutPaise += x.amountPaise;
      schemes.set(x.groupId, s);
    }
    return { ...m, schemes: [...schemes.values()].sort((a, b) => a.groupName.localeCompare(b.groupName, undefined, { numeric: true })) };
  });
}

// Cash collected and paid out for each scheme, today and in the month: analysis only (the company's cash is the ledger's, from unique moves).
function schemeCash(moves, date, monthFrom = {}) {
  // monthFrom: { groupId: 'YYYY-MM-DD' } the first day of each group's chit month (the day after its last auction date); a group not given runs by the calendar month.
  const calendar = date.slice(0, 8) + '01', out = new Map();
  for (const x of moves) {
    if (!x.counts || !x.groupId || (x.head !== 'collection' && x.head !== 'payout')) continue;
    const s = out.get(x.groupId) || { groupId: x.groupId, collectedTodayPaise: 0, collectedMonthPaise: 0, paidOutTodayPaise: 0, paidOutMonthPaise: 0 };
    const k = x.head === 'collection' ? 'collected' : 'paidOut', from = x.groupId in monthFrom ? monthFrom[x.groupId] : calendar;
    if (x.date === date) s[k + 'TodayPaise'] += x.amountPaise;
    if (x.date >= from && x.date <= date) s[k + 'MonthPaise'] += x.amountPaise;
    out.set(x.groupId, s);
  }
  return out;
}

// A group's chit month on `date`: it starts the day after its last auction date before the day (auction on the 20th: the 21st to the next 20th, the auction day
// included in the month it closes). Before its first auction date, from its start ('' = everything up to the day). auctionDates: the group's dates, oldest first.
function chitMonthFrom(auctionDates = [], date) {
  const last = auctionDates.filter(d => d && d < date).pop();
  return last ? addDay(last) : '';
}

// What each source is, for the breakdown (every amount of the summary traces back to these lines and, through them, to its records).
const SOURCES = {
  chit_payment: 'Chit collections from members (payments and old advances)',
  chit_late_fee: 'Late fees from chit members',
  chit_wallet: 'Collected and kept with the member (excess, Collect from member)',
  chit_bad_debt: 'Bad debt collected',
  chit_payout: 'Payouts to auction winners',
  chit_payout_kept: 'Payouts kept by the company (no money out)',
  chit_payout_deduction: 'Deducted from payouts for the winner\'s dues (no money out)',
  chit_refund: 'Refunds to members who left',
  chit_payback: 'Excess paid back to excess members',
  chit_company: 'Company auctions: money given out and received back',
  fin_loan: 'Finance: loans given',
  fin_payment: 'Finance: received from borrowers, and advances paid back',
  fin_expense: 'Finance expenses',
  prop_payment: 'Property: rent and deposits',
  prop_expense: 'Property: repairs and expenses',
  inv_borrowing: 'Investors: money borrowed',
  inv_interest: 'Investors: interest paid (after TDS)',
  inv_principal: 'Investors: principal returned',
  expense: 'Expenses (Expenses menu)',
  cash_txn: 'Cash Management entries (other receipts, payments, bank transfers)'
};

// A period's consolidated summary: company-wide from the ledger rows (opening of the first day, expected and counted of the last), the categories from the moves in
// the period, optionally for one chit scheme (groupId: only moves of that group; the opening and the balance stay company-wide, as cash is not kept per scheme).
// auctions: the auctions held (ChitAuction), for the commission and other income retained: shown, never added (see below). Answers { company, categories, commission,
// nonCash, breakdown }.
//
// Commission: when a member wins, the winner is paid the chit value less the auction amount, and the members pay their share less the dividend; the commission is never
// paid to anyone, so it stays inside what was collected and not paid out. It is already in the cash (collections − payouts) and is never added again: it is shown
// beside the cash as "retained". The same holds for the last month's interest, the amounts left undivided and the extra winners' discount.
function summarize({ rows = [], moves = [], from, to, groupId = '', auctions = [] }) {
  const inRange = m => m.date >= from && m.date <= to && (!groupId || m.groupId === groupId), list = moves.filter(inRange);
  const sum = f => list.filter(f).reduce((t, m) => t + m.amountPaise, 0);
  const counted = m => m.counts, head = h => m => m.counts && m.head === h;
  const categories = { collectionsPaise: sum(head('collection')), otherReceiptsPaise: sum(head('other_in')), payoutsPaise: sum(head('payout')),
    expensesPaise: sum(head('expense')), otherPaymentsPaise: sum(head('other_out')) };
  categories.receiptsPaise = categories.collectionsPaise + categories.otherReceiptsPaise;
  categories.paymentsPaise = categories.payoutsPaise + categories.expensesPaise + categories.otherPaymentsPaise;
  categories.expensesAndOtherPaise = categories.expensesPaise + categories.otherPaymentsPaise;
  categories.netPaise = categories.receiptsPaise - categories.paymentsPaise;
  const first = rows[0] || null, last = rows[rows.length - 1] || null;
  const company = first && last ? { openingPaise: first.openingPaise, openingVerified: first.openingVerified, receiptsPaise: rows.reduce((t, r) => t + r.receiptsPaise, 0), paymentsPaise: rows.reduce((t, r) => t + r.paymentsPaise, 0),
    expectedPaise: last.expectedPaise, countedPaise: last.countedPaise, differencePaise: last.differencePaise, lastDay: last.date, lastStatus: last.status,
    daysApproved: rows.filter(r => r.status === 'verified').length, days: rows.length } : null;
  const a = auctions.filter(x => x.status === 'held' && x.date >= from && x.date <= to && (!groupId || x.groupId === groupId));
  const held = commissionHeld({ auctions, moves, to, groupId });
  const asum = k => a.reduce((t, x) => t + (x[k] || 0), 0);
  const commission = { commissionPaise: asum('commissionPaise'), interestPaise: asum('interestPaise'), leftoverPaise: asum('leftoverPaise'), auctions: a.length };
  commission.retainedPaise = commission.commissionPaise + commission.interestPaise + commission.leftoverPaise;
  const nonCash = { upiInPaise: sum(m => m.mode === 'upi' && m.dir === 'in' && !m.pending), upiOutPaise: sum(m => m.mode === 'upi' && m.dir === 'out' && !m.pending),
    bankInPaise: sum(m => m.mode === 'bank' && m.dir === 'in' && !m.pending), bankOutPaise: sum(m => m.mode === 'bank' && m.dir === 'out' && !m.pending),
    noMoneyPaise: sum(m => m.mode === 'none'), toVerifyPaise: sum(m => m.toVerify), toVerify: list.filter(m => m.toVerify).length, pendingPaise: sum(m => m.pending), pending: list.filter(m => m.pending).length };
  // Cash taken to the bank comes into the account, cash drawn from it goes out: the other side of those cash moves.
  nonCash.toBankPaise = sum(m => m.transfer && m.counts && m.dir === 'out'); nonCash.fromBankPaise = sum(m => m.transfer && m.counts && m.dir === 'in');
  nonCash.accountNetPaise = nonCash.upiInPaise + nonCash.bankInPaise - nonCash.upiOutPaise - nonCash.bankOutPaise + nonCash.toBankPaise - nonCash.fromBankPaise;
  const lines = new Map();
  for (const m of list) {
    const k = m.source + '|' + m.dir, l = lines.get(k) || { source: m.source, label: SOURCES[m.source] || m.source, dir: m.dir, records: 0, cashPaise: 0, upiPaise: 0, bankPaise: 0, toVerifyPaise: 0, pendingPaise: 0, noMoneyPaise: 0 };
    l.records++;
    if (m.counts) l.cashPaise += m.amountPaise; else if (m.toVerify) l.toVerifyPaise += m.amountPaise; else if (m.pending) l.pendingPaise += m.amountPaise;
    else if (m.mode === 'none') l.noMoneyPaise += m.amountPaise; else if (m.mode === 'upi' || m.mode === 'bank') l[m.mode + 'Paise'] += m.amountPaise;
    lines.set(k, l);
  }
  const breakdown = [...lines.values()].sort((x, y) => (x.dir === y.dir ? 0 : x.dir === 'in' ? -1 : 1) || Object.keys(SOURCES).indexOf(x.source) - Object.keys(SOURCES).indexOf(y.source));
  // Check: the cash lines of the breakdown add up to the categories (nothing counted twice, nothing left out).
  const check = breakdown.reduce((t, l) => t + (l.dir === 'in' ? l.cashPaise : -l.cashPaise), 0) === categories.netPaise;
  // The owner's commission inside the cash, up to the last day: the expected available cash split into the commission held and the rest (the chits' own money).
  if (company && !groupId) { company.commissionHeldPaise = held.balancePaise; company.chitMoneyPaise = company.expectedPaise - held.balancePaise; }
  return { from, to, groupId, company, categories, commission: { ...commission, held }, nonCash, breakdown, check };
}

// The owner's commission held up to `to`: the commission of every auction held up to that day (all time, not only the period), less what the owner has taken out of the
// cash as commission (Cash Management entries, cash paid, category 'commission', confirmed). It is the owner's profit and is already inside the cash in hand (collected and
// not paid out); shown on its own so the owner knows how much of the cash is commission. groupId: one scheme (its commission; withdrawals entered for that scheme).
function commissionHeld({ auctions = [], moves = [], to, groupId = '' }) {
  const a = auctions.filter(x => x.status === 'held' && x.date <= to && (!groupId || x.groupId === groupId));
  const earnedPaise = a.reduce((t, x) => t + (x.commissionPaise || 0), 0);
  const out = moves.filter(m => m.source === 'cash_txn' && m.category === 'commission' && m.counts && m.date <= to && (!groupId || m.groupId === groupId));
  const takenPaise = out.reduce((t, m) => t + m.amountPaise, 0);
  const byScheme = new Map();
  for (const x of a) { const s = byScheme.get(x.groupId) || { groupId: x.groupId, auctions: 0, commissionPaise: 0 }; s.auctions++; s.commissionPaise += x.commissionPaise || 0; byScheme.set(x.groupId, s); }
  return { to, auctions: a.length, earnedPaise, takenPaise, taken: out.length, balancePaise: earnedPaise - takenPaise, firstDate: a.reduce((d, x) => (!d || x.date < d ? x.date : d), ''), byScheme: [...byScheme.values()] };
}

// ---- What each chit scheme still owes and is owed on a day (By chit scheme): outstanding accounting amounts, never cash in hand.

// Unpaid member dues of one group as of `date`, with the existing dues engine (services/chitDues groupLedger, the same as Group dues and the Final report): only auctions and
// payments dated up to the day count; a month owes only once its auction is recorded (Auction Pending and Not Due Yet months owe nothing yet); each member's payments are
// allocated to their own months (partial payments leave the rest overdue; a payment for a later month is an advance, shown apart and not taken off the arrears); reversed
// payments and auctions never count. group: the group as the reports shape it ({ valuePaise, months, auctions: [dates], spares }). Answers the totals and one row per member.
function memberDuesAsOf({ group, members = [], auctions = [], payments = [], date }) {
  const { groupLedger } = require('./chitDues');
  const upTo = list => list.filter(x => (x.date || '') <= date);
  const l = groupLedger({ group, members: members.map(m => ({ id: m.id, name: m.name, phone: m.phone || '', inGroup: true })), auctions: upTo(auctions), payments: upTo(payments), today: date });
  const kind = Object.fromEntries(members.map(m => [m.id, m.kind || 'person'])), co = new Set(members.filter(m => m.isCompany || m.kind === 'seat').map(m => m.id));
  const byId = Object.fromEntries(members.map(m => [m.id, m])), { aheadOfPlan } = require('./chitPlan');
  const every = l.members.map(r => ({ ahead: aheadOfPlan({ group, member: byId[r.memberId], months: r.months, advancePaise: r.advanceBalancePaise, today: date }), memberId: r.memberId, name: r.name, kind: kind[r.memberId], isCompany: co.has(r.memberId), dueSoFarPaise: r.grossDuePaise, paidPaise: r.paidPaise, allocatedPaise: r.allocatedPaise,
    unpaidPaise: r.grossOverduePaise, advancePaise: r.advanceBalancePaise, netOutstandingPaise: r.netOutstandingPaise, overdueMonths: r.overdueMonths, oldestUnpaidDate: r.oldestUnpaidDate,
    unpaidMonths: r.months.filter(c => c.overduePaise > 0).map(c => ({ month: c.month, date: (l.months[c.month - 1] || {}).date || '', duePaise: c.duePaise, paidPaise: c.allocatedPaise, unpaidPaise: c.overduePaise })) }))
    .sort((a, b) => b.unpaidPaise - a.unpaidPaise || a.name.localeCompare(b.name));
  // The company's own member and its seats are the company's, never members' dues (as Dues & shortage and Group dues): left out, their unpaid given apart.
  const rows = every.filter(r => !r.isCompany), company = every.filter(r => r.isCompany);
  const sum = k => rows.reduce((t, r) => t + r[k], 0);
  const { excessByMonth } = require('./chitReport'), ex = excessByMonth({ months: l.months, groupMonths: group.months, memberCount: members.length });
  return { excess: { members: ex.excessMembers, collectedPaise: ex.collectedPaise, duePaise: ex.duePaise }, monthsDue: l.months.filter(m => m.isDue).length, unpaidPaise: sum('unpaidPaise'), advancePaise: sum('advancePaise'), netOutstandingPaise: sum('netOutstandingPaise'), dueSoFarPaise: sum('dueSoFarPaise'),
    allocatedPaise: sum('allocatedPaise'), membersUnpaid: rows.filter(r => r.unpaidPaise > 0).length, members: rows, companyUnpaidPaise: company.reduce((t, r) => t + r.unpaidPaise, 0), companyMembers: company.length };
}

// Payouts still to pay to winners (people) as of `date`: for every standing auction held by then (company auctions apart), the net payable less what was settled by payouts dated up to the day (the money paid,
// the part deducted for the winner's dues, or kept by the company for an auction it took). Paid in parts: the rest is pending. A reversed auction or payout never counts;
// an auction is not paid because it was recorded: only payout entries settle it.
function pendingPayoutsAsOf({ auctions = [], payouts = [], date }) {
  const held = payouts.filter(p => p.status === 'held' && p.date <= date);
  // A company auction (won by the company's own member, or taken by the company in a member's name) owes no payout to a person: its prize stays with the company and
  // is shown under the company auctions (as the Final report keeps it apart from the payouts not given), so it is never a pending payout here.
  const rows = auctions.filter(a => a.status === 'held' && a.date <= date && (a.netPayablePaise || 0) > 0 && !a.companyWin && !a.heldByCompany).map(a => {
    const mine = held.filter(p => p.auctionId === a.id), settled = mine.reduce((t, p) => t + p.amountPaise, 0);
    return { auctionId: a.id, month: a.month, date: a.date, winnerId: a.winnerId, winnerName: a.winnerName || '', type: a.type || 'auction', netPayablePaise: a.netPayablePaise,
      paidCashPaise: mine.reduce((t, p) => t + payoutMoneyPaise(p), 0), deductedPaise: mine.reduce((t, p) => t + (p.mode === 'company' ? 0 : p.deductionPaise || 0), 0),
      keptPaise: mine.filter(p => p.mode === 'company').reduce((t, p) => t + p.amountPaise, 0), settledPaise: settled, pendingPaise: Math.max(0, a.netPayablePaise - settled), payouts: mine.length };
  }).map(r => ({ ...r, status: r.pendingPaise === 0 ? 'paid' : r.settledPaise > 0 ? 'part' : 'pending' })).sort((x, y) => x.month - y.month || x.date.localeCompare(y.date));
  return { pendingPaise: rows.reduce((t, r) => t + r.pendingPaise, 0), pending: rows.filter(r => r.pendingPaise > 0).length, rows };
}

// Refunds to members who left, still to pay on `date` (discontinued by then and not paid by then).
function refundsPendingAsOf({ exits = [], date }) {
  const rows = exits.filter(x => x.status === 'held' && x.date <= date && !(x.refundStatus === 'paid' && x.refundDate && x.refundDate <= date) && (x.refundPaise || 0) > 0)
    .map(x => ({ exitId: x.id, memberName: x.memberName || '', date: x.date, refundPaise: x.refundPaise }));
  return { pendingPaise: rows.reduce((t, r) => t + r.refundPaise, 0), rows };
}

// The company auctions of one group as of `date`, the two kinds the Final report keeps (services/chitFinalReport.js "company"):
//   - taken by the company in a member's name (heldByCompany: nobody else bid): the payout is kept by the company; "given" is what was paid out of it to later winners
//     (payouts with fromHeldId = this auction); nothing is lent, so nothing is to recover;
//   - won by the company's own member (companyWin): "given" is the money lent out of it (company module disbursements, cash out, after interest kept back) and anything
//     paid out on it as a payout; "received" is what came back (principal and interest recovered); "pending" is what is still to recover (principal outstanding + interest
//     due, the company module's own rule, services/chitCompany auctionState).
// For both: prize = the net payable; still with the company = prize − given (never below 0). Only standing auctions, payouts and entries dated up to the day count; a
// reversed entry never counts; an entry allocated to several auctions counts each allocation once on its own auction. auctions, payouts: the group's; entries: ChitCompanyEntry.
function companyAuctionsAsOf({ auctions = [], payouts = [], entries = [], date }) {
  const { auctionState } = require('./chitCompany');
  const outs = payouts.filter(p => p.status === 'held' && p.date <= date), ents = entries.filter(e => e.status === 'held' && e.date <= date);
  const rows = auctions.filter(a => a.status === 'held' && a.date <= date && (a.heldByCompany || a.companyWin)).map(a => {
    const taken = !!a.heldByCompany, prize = a.netPayablePaise || 0;
    const lines = ents.flatMap(e => (e.allocations || []).filter(x => x.auctionId === a.id).map(x => ({ ...x, kind: e.kind, date: e.date })));
    const st = taken ? null : auctionState(a, lines, date);
    const paidFrom = taken ? outs.filter(p => p.fromHeldId === a.id) : outs.filter(p => p.auctionId === a.id && p.mode !== 'company');
    const paidOutPaise = paidFrom.reduce((t, p) => t + payoutMoneyPaise(p), 0), lentPaise = st ? st.cashOutPaise : 0;
    const givenPaise = lentPaise + paidOutPaise, receivedPaise = st ? st.cashInPaise : 0, pendingPaise = st ? st.expectedRecoveryPaise : 0;
    return { auctionId: a.id, ref: (a.company || {}).ref || '', kind: taken ? 'taken' : 'won', month: a.month, date: a.date, winnerName: a.winnerName || '', prizePaise: prize,
      lentPaise, paidOutPaise, givenPaise, receivedPaise, outstandingPaise: st ? st.outstandingPaise : 0, interestDuePaise: st ? st.interestDuePaise : 0, pendingPaise,
      withCompanyPaise: Math.max(0, prize - givenPaise), statusText: st ? st.statusText : (prize - givenPaise > 0 ? 'Kept by the company' : 'Used in full') };
  }).sort((x, y) => x.month - y.month || x.date.localeCompare(y.date));
  const sum = k => rows.reduce((t, r) => t + r[k], 0);
  return { auctions: rows.length, prizePaise: sum('prizePaise'), givenPaise: sum('givenPaise'), receivedPaise: sum('receivedPaise'), pendingPaise: sum('pendingPaise'), withCompanyPaise: sum('withCompanyPaise'), rows };
}

// What is still to pay back to a group's excess members (ticked in Collection) as of `date`: what they paid for the months auctioned, less what was paid back to them
// (the Final report's Excess line, services/chitReport excessAuctionedPaise, on the ledger of that day). group as the reports shape it; ids: the ticked excess members.
function excessToPayAsOf({ group, members = [], auctions = [], payments = [], paybacks = [], ids = [], date }) {
  if (!(ids || []).length) return { toPayPaise: 0, paidBackPaise: 0, members: 0 };
  const { groupLedger } = require('./chitDues'), { excessAuctionedPaise, paidBackPaise } = require('./chitReport');
  const upTo = list => list.filter(x => (x.date || '') <= date);
  const l = groupLedger({ group, members: members.map(m => ({ id: m.id, name: m.name, phone: '', inGroup: true })), auctions: upTo(auctions), payments: upTo(payments), today: date });
  return { toPayPaise: excessAuctionedPaise(l, ids, payments.filter(p => ids.includes(p.memberId)), date, paybacks), paidBackPaise: paidBackPaise(paybacks, date), members: ids.length };
}

// The owner's commission of one scheme on `date` (Commission by scheme): every standing auction held up to the day, month by month, with its commission and the
// running total; the commission per auction going forward (the last auction's, or 3% of the chit value before the first) and what is still to come for the months
// not auctioned yet; what the owner has taken out of the cash for this scheme (Cash Management entries "Commission taken by the owner" with this scheme); and the
// extra members' money collected (members beyond the months: their share is profit too). The commission is already inside the cash: shown, never added to it.
// group: { valuePaise, months }; auctions: the group's; withdrawals: confirmed cash moves of category 'commission' for this group; excess: { members, collectedPaise }.
const DEFAULT_COMMISSION_BP = 300;
function schemeCommission({ group, auctions = [], withdrawals = [], excess = { members: 0, collectedPaise: 0 }, date }) {
  const held = auctions.filter(a => a.status === 'held' && a.date <= date).sort((a, b) => a.month - b.month || a.date.localeCompare(b.date) || new Date(a.createdAt || 0) - new Date(b.createdAt || 0));
  let run = 0;
  const ladder = held.map(a => { run += a.commissionPaise || 0; return { month: a.month, date: a.date, winnerName: a.winnerName || '', company: !!(a.companyWin || a.heldByCompany || a.type === 'company'),
    auctionPaise: a.auctionPaise || 0, netPayablePaise: a.netPayablePaise || 0, commissionPaise: a.commissionPaise || 0, cumulativePaise: run }; });
  const earnedPaise = run, monthsAuctioned = new Set(held.map(a => a.month)).size, remaining = Math.max(0, (group.months || 0) - monthsAuctioned);
  const last = [...held].reverse().find(a => (a.commissionPaise || 0) > 0);
  const perAuctionPaise = last ? last.commissionPaise : Math.round((group.valuePaise || 0) * DEFAULT_COMMISSION_BP / 10000);
  const takenOutPaise = withdrawals.filter(m => m.date <= date).reduce((t, m) => t + m.amountPaise, 0);
  return { months: group.months || 0, monthsAuctioned, remainingMonths: remaining, perAuctionPaise, ratePct: group.valuePaise ? Math.round(perAuctionPaise * 10000 / group.valuePaise) / 100 : 0, perAuctionFrom: last ? 'last auction' : '3% of the chit value',
    earnedPaise, stillToComePaise: remaining * perAuctionPaise, fullTermPaise: earnedPaise + remaining * perAuctionPaise, takenOutPaise, heldPaise: earnedPaise - takenOutPaise,
    excessMembers: excess.members || 0, excessCollectedPaise: excess.collectedPaise || 0, profitSoFarPaise: earnedPaise + (excess.collectedPaise || 0), ladder };
}

module.exports = { isFinance, isProperty, moduleOf, settleOldDays, moneyNow, beforeOpening, feed, schemeCommission, chitMonthFrom, companyAuctionsAsOf, excessToPayAsOf, memberDuesAsOf, pendingPayoutsAsOf, refundsPendingAsOf, SOURCES, summarize, commissionHeld, MODES, HEADS, modeOf, sourceMoves, txnMoves, allMoves, dayFigures, ledger, monthly, schemeCash, addDay, payoutMoneyPaise, refundMoneyPaise };
