// Finance reports and the client ledger. Every report is one table: { key, title, columns: [{ key, label, type }], rows, totals }, with
// money in paise. All are read from the same posted records and the same calculation (services/financeBook.js) as the screens, so a
// report total always reconciles with the ledger. Filters: from, to (the date range; balances are as of `to`), clientId, loanId,
// status, mode, staff.
const { FinClient, FinPayment, FinExpense, User } = require('../models');
const B = require('../services/financeBook');
const I = require('../services/financeInterest');
const S = require('../services/financeStore');
const { portfolio } = require('./financeController');
const { today } = require('../utils/dates');
const { fail } = require('../utils/http');

const M = (key, label, extra = {}) => ({ key, label, type: 'money', ...extra });
const T = (key, label, extra = {}) => ({ key, label, type: 'text', ...extra });
const D = (key, label) => ({ key, label, type: 'date' });
const N = (key, label, extra = {}) => ({ key, label, type: 'num', ...extra });
const CLIENT = [T('clientName', 'Borrower'), T('shopNo', 'Shop'), T('phone', 'Phone')];
const METHOD = { cycle30: '30-Day Standard Cycle', flat: 'Flat (original principal)', reducing: 'On outstanding principal', daily: 'Daily simple interest' };
const MODE = { cash: 'Cash', upi: 'UPI', bank: 'Bank transfer', other: 'Other' };
const STATUS = { draft: 'Draft', pending: 'Pending Approval', active: 'Active', overdue: 'Overdue', closed: 'Closed', cancelled: 'Cancelled' };
const account = mode => (mode === 'cash' ? 'cash' : 'bank');
const cl = c => ({ clientId: c ? c.id : '', clientNo: c ? c.clientNo : '', clientName: c ? c.name : '', shopNo: c ? c.shopNo : '', phone: c ? c.phone : '' });
const monthOf = d => d.slice(0, 7);

// The reports, by category, in the order the screen lists them.
const LIST = [
  ['Borrower reports', [['client-master', 'Borrower master'], ['client-history', 'Borrower finance history'], ['client-status', 'Active and inactive borrowers']]],
  ['Finance reports', [['register', 'Finance register'], ['disbursements', 'Finance disbursements'], ['principal-outstanding', 'Principal still out'], ['closures', 'Loan closure and settlement'], ['maturity', 'Loan maturity']]],
  ['Interest reports', [['interest-accrual', 'Monthly interest accrual'], ['interest-collection', 'Interest collection'], ['pending-interest', 'Pending interest'], ['interest-income', 'Interest income: accrued vs collected']]],
  ['Collection reports', [['daily-collection', 'Daily collection'], ['monthly-collection', 'Monthly collection'], ['principal-recovery', 'Principal recovery'], ['client-ledger', 'Borrower ledger'], ['payment-methods', 'Payment method summary'], ['staff-collection', 'Staff-wise collection'], ['reversals', 'Payment reversals and adjustments']]],
  ['Overdue reports', [['overdue-loans', 'Overdue loans'], ['overdue-interest', 'Overdue interest'], ['overdue-principal', 'Overdue principal'], ['client-pending', 'Borrower-wise total pending']]],
  ['Cash and financial reports', [['cashbook', 'Cash and bank book'], ['expenses', 'Finance expenses'], ['profit-loss', 'Profit and loss']]]
];
const TITLE = Object.fromEntries(LIST.flatMap(([, rs]) => rs));

exports.list = (req, res) => res.json({ categories: LIST.map(([name, rs]) => ({ name, reports: rs.map(([key, title]) => ({ key, title })) })) });

// The rows of one client's (or one loan's) ledger, merged over their loans, with the opening balances before `from`.
function clientLedgerRows(views, recs, { loanId, from, to }) {
  const per = views.filter(v => !loanId || v.id === loanId).flatMap(v => B.ledgerRows(v, recs.get(v.id)));
  per.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  let pr = 0, it = 0, ch = 0, ad = 0;
  const opening = { principal: 0, interest: 0, charges: 0, advance: 0 }, rows = [];
  for (const e of per) {
    pr += e.givenPaise - e.principalRepaidPaise; it += e.interestChargedPaise - e.interestPaidPaise; ch += e.chargesPaise - e.chargesPaidPaise; ad += e.advancePaise;
    const row = { ...e, principalOutPaise: pr, interestOutPaise: it, chargesOutPaise: ch, advanceBalPaise: ad, totalPendingPaise: Math.max(0, pr + it + ch - ad) };
    if (from && e.date < from) Object.assign(opening, { principal: pr, interest: it, charges: ch, advance: ad });
    else if (!to || e.date <= to) rows.push(row);
  }
  return { opening, rows };
}

// GET /finance/clients/:id/ledger?loanId=&from=&to=
exports.clientLedger = async (req, res) => {
  const c = (await FinClient.findOne({ id: String(req.params.id) }).lean()) || fail('No such borrower', 404);
  const { views, recs } = await portfolio({ clientId: c.id });
  const loanId = String(req.query.loanId || ''), from = I.isDate(req.query.from) ? req.query.from : '', to = I.isDate(req.query.to) ? req.query.to : '';
  const vs = views.filter(v => (v.status === 'active' || v.status === 'closed' || (v.status === 'cancelled' && v.disbursement.date)) && (!loanId || v.id === loanId));
  const { opening, rows } = clientLedgerRows(vs, recs, { loanId, from, to });
  const live = vs.filter(v => v.status !== 'cancelled'), s = k => live.reduce((t, v) => t + v.balances[k], 0);
  res.json({ client: cl(c), loans: views.map(v => ({ id: v.id, loanNo: v.loanNo, status: v.displayStatus, principalPaise: v.principalPaise })), opening, rows,
    summary: { givenPaise: s('disbursedPaise'), principalRepaidPaise: s('principalRepaidPaise'), principalOutPaise: s('principalOutPaise'), interestAccruedPaise: s('interestChargedPaise'),
      interestCollectedPaise: s('interestPaidPaise'), interestPendingPaise: s('interestPendingPaise'), chargesPendingPaise: s('chargesPendingPaise'), advancePaise: s('advancePaise'), totalPendingPaise: s('totalPendingPaise'),
      lastPaymentDate: live.map(v => v.balances.lastPaymentDate).sort().pop() || '', nextDueDate: live.filter(v => v.nextDue).map(v => v.nextDue.dueDate).sort()[0] || '',
      status: loanId ? (vs[0] ? vs[0].displayStatus : '') : live.some(v => v.displayStatus === 'overdue') ? 'overdue' : live.some(v => v.status === 'active') ? 'active' : live.length ? 'closed' : '' } });
};

function totalsOf(columns, rows) {
  const t = {};
  for (const c of columns) if ((c.type === 'money' || c.sum) && c.total !== false) t[c.key] = rows.reduce((s, r) => s + (Number(r[c.key]) || 0), 0);
  return t;
}

// GET /finance/reports/:key
exports.report = async (req, res) => {
  const key = String(req.params.key), q = req.query, t = today();
  if (key === 'profit-loss' && !req.user.permissions.includes('plview')) fail('You do not have permission to see the profit and loss', 403);
  if (!TITLE[key]) fail('No such report', 404);
  const from = I.isDate(q.from) ? q.from : '', to = I.isDate(q.to) ? q.to : t, inRange = d => !!d && (!from || d >= from) && d <= to;
  const { views, recs, clients, settings } = await portfolio({});
  const clientOk = id => !q.clientId || id === q.clientId, loanOk = id => !q.loanId || id === q.loanId;
  const vs = views.filter(v => clientOk(v.clientId) && loanOk(v.id));
  const asOf = v => B.balances(v, recs.get(v.id), to), odOf = v => B.overdue(v, recs.get(v.id), to, v.graceDays || 0);
  const loanStatus = v => (to < t ? (B.disbursedOn(v, to) ? 'active' : v.status) : v.displayStatus);
  const statusOk = v => !q.status || loanStatus(v) === q.status || v.status === q.status;
  const base = v => ({ loanId: v.id, loanNo: v.loanNo, ...cl(v.client) });
  // Every payment entry that stands as of `to`, with its loan.
  const entries = vs.flatMap(v => recs.get(v.id).payments.filter(p => B.live(p, to)).map(p => ({ ...p, v })));
  const receipts = entries.filter(p => p.kind === 'receipt' && inRange(p.date) && (!q.mode || p.mode === q.mode) && (!q.staff || p.by === q.staff || String(p.collectedBy || '').toLowerCase().includes(q.staff.toLowerCase())));
  let columns = [], rows = [], note = '';

  switch (key) {
    case 'client-master':
    case 'client-status': {
      const all = (await FinClient.find({ mergedInto: '' }).sort({ name: 1 }).lean()).filter(c => clientOk(c.id) && (!q.status || c.status === q.status));
      const byClient = c => vs.filter(v => v.clientId === c.id && v.status === 'active');
      if (key === 'client-master') {
        columns = [T('clientNo', 'Borrower ID'), ...CLIENT, T('status', 'Status'), N('activeLoans', 'Active finance', { sum: true })];
        rows = all.map(c => ({ ...cl(c), status: c.status === 'active' ? 'Active' : 'Inactive', activeLoans: byClient(c).length }));
      } else {
        columns = [T('status', 'Status'), N('clients', 'Borrowers', { sum: true }), N('activeLoans', 'Active loans', { sum: true }), M('principalOutPaise', 'Principal still out')];
        rows = ['active', 'inactive'].map(s => { const list = all.filter(c => c.status === s), ls = list.flatMap(byClient);
          return { status: s === 'active' ? 'Active' : 'Inactive', clients: list.length, activeLoans: ls.length, principalOutPaise: ls.reduce((x, v) => x + asOf(v).principalOutPaise, 0) }; });
      }
      break;
    }
    case 'client-history':
    case 'client-pending': {
      const byC = new Map();
      for (const v of vs.filter(x => B.disbursedOn(x, to) || x.status === 'closed')) { if (!byC.has(v.clientId)) byC.set(v.clientId, []); byC.get(v.clientId).push(v); }
      const list = [...byC.entries()].map(([id, ls]) => {
        const bs = ls.map(asOf), s = k => bs.reduce((x, b) => x + b[k], 0);
        return { ...cl(clients.get(id)), loans: ls.length, givenPaise: s('disbursedPaise'), principalRepaidPaise: s('principalRepaidPaise'), principalOutPaise: s('principalOutPaise'),
          interestChargedPaise: s('interestChargedPaise'), interestPaidPaise: s('interestPaidPaise'), interestPendingPaise: s('interestPendingPaise'), chargesPendingPaise: s('chargesPendingPaise'),
          advancePaise: s('advancePaise'), totalPendingPaise: s('totalPendingPaise'), overduePaise: ls.reduce((x, v) => x + odOf(v).overduePaise, 0), lastPaymentDate: bs.map(b => b.lastPaymentDate).sort().pop() || '' };
      });
      if (key === 'client-history') {
        columns = [...CLIENT, N('loans', 'Loans', { sum: true }), M('givenPaise', 'Amount given'), M('principalRepaidPaise', 'Principal repaid'), M('principalOutPaise', 'Principal still out'),
          M('interestChargedPaise', 'Interest charged'), M('interestPaidPaise', 'Interest collected'), M('interestPendingPaise', 'Interest pending'), D('lastPaymentDate', 'Last payment')];
        rows = list;
      } else {
        columns = [...CLIENT, M('principalOutPaise', 'Principal still out'), M('interestPendingPaise', 'Interest pending'), M('chargesPendingPaise', 'Charges pending'), M('advancePaise', 'Advance held'),
          M('totalPendingPaise', 'Total pending'), M('overduePaise', 'Of which overdue'), D('lastPaymentDate', 'Last payment')];
        rows = list.filter(r => r.totalPendingPaise > 0 || r.advancePaise > 0).sort((a, b) => b.totalPendingPaise - a.totalPendingPaise);
      }
      break;
    }
    case 'register':
      columns = [T('loanNo', 'Loan number'), ...CLIENT, M('principalPaise', 'Amount given'), T('rate', 'Rate'), T('method', 'Method'), D('dateGiven', 'Date given'), D('interestStartDate', 'Interest from'), D('maturityDate', 'Maturity'), T('status', 'Status')];
      rows = vs.filter(statusOk).filter(v => !from || v.dateGiven >= from).filter(v => v.dateGiven <= to)
        .map(v => ({ ...base(v), principalPaise: v.principalPaise, rate: v.rate ? `${I.pctText(v.rate.rateBp)} a ${v.rate.ratePeriod}` : '', method: METHOD[v.method], dateGiven: v.dateGiven, interestStartDate: v.interestStartDate, maturityDate: v.maturityDate, status: v.closeKind === 'foreclosed' && loanStatus(v) === 'closed' ? 'Closed (Foreclosed)' : STATUS[loanStatus(v)] }));
      break;
    case 'disbursements':
      columns = [D('date', 'Date given'), T('loanNo', 'Loan number'), ...CLIENT, M('principalPaise', 'Amount given'), T('mode', 'Paid by'), T('by', 'Approved by')];
      rows = vs.filter(v => inRange(B.disbursedOn(v, to))).map(v => ({ ...base(v), date: v.disbursement.date, principalPaise: v.principalPaise, mode: MODE[v.disbursement.mode] || '', by: v.disbursement.by }))
        .sort((a, b) => (a.date < b.date ? -1 : 1));
      break;
    case 'principal-outstanding':
      columns = [T('loanNo', 'Loan number'), ...CLIENT, D('dateGiven', 'Date given'), M('givenPaise', 'Amount given'), M('principalRepaidPaise', 'Principal repaid'), M('principalOutPaise', 'Principal still out'), D('maturityDate', 'Maturity')];
      rows = vs.filter(v => B.disbursedOn(v, to)).map(v => { const b = asOf(v); return { ...base(v), dateGiven: v.dateGiven, givenPaise: b.disbursedPaise, principalRepaidPaise: b.principalRepaidPaise, principalOutPaise: b.principalOutPaise, maturityDate: v.maturityDate }; })
        .filter(r => r.principalOutPaise > 0);
      note = `As of ${to}.`;
      break;
    case 'closures':
      columns = [D('closedDate', 'Closed on'), T('loanNo', 'Loan number'), ...CLIENT, M('principalPaise', 'Amount given'), M('interestPaidPaise', 'Interest collected'), M('collectedPaise', 'Total received'), T('note', 'How')];
      rows = vs.filter(v => v.status === 'closed' && inRange(v.closedDate)).map(v => { const b = v.balances; return { ...base(v), closedDate: v.closedDate, principalPaise: v.principalPaise, interestPaidPaise: b.interestPaidPaise, collectedPaise: b.collectedPaise, note: v.closeNote }; });
      break;
    case 'maturity':
      columns = [D('maturityDate', 'Maturity'), T('loanNo', 'Loan number'), ...CLIENT, M('principalOutPaise', 'Principal still out'), M('interestPendingPaise', 'Interest pending'), T('status', 'Status')];
      rows = vs.filter(v => v.maturityDate && inRange(v.maturityDate) && ['active', 'closed'].includes(v.status)).map(v => { const b = asOf(v); return { ...base(v), maturityDate: v.maturityDate, principalOutPaise: b.principalOutPaise, interestPendingPaise: b.interestPendingPaise, status: STATUS[v.displayStatus] }; })
        .sort((a, b) => (a.maturityDate < b.maturityDate ? -1 : 1));
      break;
    case 'interest-accrual':
      columns = [T('month', 'Month'), D('date', 'Charged on'), T('loanNo', 'Loan number'), ...CLIENT, T('period', 'Period'), M('basePaise', 'On principal', { total: false }), T('rate', 'Rate'), M('amountPaise', 'Interest'), T('formula', 'Working')];
      for (const v of vs) {
        const r = recs.get(v.id);
        for (const a of r.accruals.filter(x => B.live(x, to) && inRange(x.date)))
          rows.push({ ...base(v), month: monthOf(a.date), date: a.date, period: `${a.periodNo}: ${a.from} to ${a.to}${a.early ? ' (to settlement)' : ''}`, basePaise: a.basePaise, rate: `${I.pctText(a.rateBp)} a ${a.ratePeriod}`, amountPaise: a.amountPaise, formula: a.formula });
        for (const j of r.adjustments.filter(x => B.live(x, to) && inRange(x.date) && x.interestPaise))
          rows.push({ ...base(v), month: monthOf(j.date), date: j.date, period: j.periodNo ? `${j.periodNo}` : '', basePaise: null, rate: '', amountPaise: j.interestPaise, formula: `${j.kind.replace(/_/g, ' ')}: ${j.reason}` });
      }
      rows.sort((a, b) => (a.date < b.date ? -1 : 1));
      note = 'Interest charged on each due date; waivers and recalculations are listed as their own lines, so the total is the net interest charged.';
      break;
    case 'interest-collection':
      columns = [D('date', 'Date'), T('receiptNo', 'Receipt'), T('loanNo', 'Loan number'), ...CLIENT, M('interestPaise', 'Interest collected'), T('mode', 'Paid by')];
      rows = entries.filter(p => p.interestPaise > 0 && inRange(p.date) && (!q.mode || p.mode === q.mode)).map(p => ({ ...base(p.v), date: p.date, receiptNo: p.receiptNo || '(advance used)', interestPaise: p.interestPaise, mode: MODE[p.mode] || 'Advance' }))
        .sort((a, b) => (a.date < b.date ? -1 : 1));
      break;
    case 'pending-interest':
      columns = [T('loanNo', 'Loan number'), ...CLIENT, M('interestPendingPaise', 'Interest pending'), M('advancePaise', 'Advance held'), M('interestOverduePaise', 'Overdue'), D('since', 'Unpaid since'), N('daysOverdue', 'Days overdue')];
      rows = vs.filter(v => B.disbursedOn(v, to)).map(v => { const b = asOf(v), o = odOf(v); return { ...base(v), interestPendingPaise: b.interestPendingPaise, advancePaise: b.advancePaise, interestOverduePaise: o.interestOverduePaise, since: o.interestDueSince, daysOverdue: o.interestOverduePaise ? o.daysOverdue : 0 }; })
        .filter(r => r.interestPendingPaise > 0).sort((a, b) => b.interestPendingPaise - a.interestPendingPaise);
      note = `As of ${to}.`;
      break;
    case 'interest-income': {
      const by = new Map(), row = m => { if (!by.has(m)) by.set(m, { month: m, accruedPaise: 0, adjustedPaise: 0, collectedPaise: 0 }); return by.get(m); };
      for (const v of vs) {
        const r = recs.get(v.id);
        for (const a of r.accruals.filter(x => B.live(x, to) && inRange(x.date))) row(monthOf(a.date)).accruedPaise += a.amountPaise;
        for (const j of r.adjustments.filter(x => B.live(x, to) && inRange(x.date))) row(monthOf(j.date)).adjustedPaise += j.interestPaise;
      }
      for (const p of entries.filter(p2 => inRange(p2.date))) row(monthOf(p.date)).collectedPaise += p.interestPaise;
      columns = [T('month', 'Month'), M('accruedPaise', 'Interest accrued'), M('adjustedPaise', 'Waivers and corrections'), M('netPaise', 'Net interest charged'), M('collectedPaise', 'Interest collected (cash)'), M('gapPaise', 'Charged, not yet collected')];
      rows = [...by.values()].sort((a, b) => (a.month < b.month ? -1 : 1)).map(r => ({ ...r, netPaise: r.accruedPaise + r.adjustedPaise, gapPaise: r.accruedPaise + r.adjustedPaise - r.collectedPaise }));
      note = 'Accrued interest is income earned; collected interest is cash received. They are shown apart and never added together.';
      break;
    }
    case 'daily-collection':
    case 'monthly-collection': {
      const by = new Map(), k = key === 'daily-collection' ? (d => d) : monthOf;
      for (const p of receipts) {
        const id = k(p.date);
        if (!by.has(id)) by.set(id, { period: id, receipts: 0, cashPaise: 0, upiPaise: 0, bankPaise: 0, otherPaise: 0, totalPaise: 0, principalPaise: 0, interestPaise: 0, chargesPaise: 0, advancePaise: 0 });
        const r = by.get(id);
        r.receipts++; r[p.mode + 'Paise'] += p.amountPaise; r.totalPaise += p.amountPaise; r.principalPaise += p.principalPaise; r.interestPaise += p.interestPaise; r.chargesPaise += p.chargesPaise; r.advancePaise += p.advancePaise;
      }
      columns = [T('period', key === 'daily-collection' ? 'Date' : 'Month'), N('receipts', 'Receipts', { sum: true }), M('cashPaise', 'Cash'), M('upiPaise', 'UPI'), M('bankPaise', 'Bank'), M('otherPaise', 'Other'), M('totalPaise', 'Total received'),
        M('principalPaise', 'To principal'), M('interestPaise', 'To interest'), M('chargesPaise', 'To charges'), M('advancePaise', 'Held as advance')];
      rows = [...by.values()].sort((a, b) => (a.period < b.period ? -1 : 1));
      break;
    }
    case 'principal-recovery':
      columns = [D('date', 'Date'), T('receiptNo', 'Receipt'), T('loanNo', 'Loan number'), ...CLIENT, M('principalPaise', 'Principal recovered'), T('mode', 'Paid by')];
      rows = entries.filter(p => p.principalPaise > 0 && inRange(p.date)).map(p => ({ ...base(p.v), date: p.date, receiptNo: p.receiptNo || '(advance used)', principalPaise: p.principalPaise, mode: MODE[p.mode] || 'Advance' })).sort((a, b) => (a.date < b.date ? -1 : 1));
      note = 'Principal recovered is the borrower’s own money coming back. It is not income.';
      break;
    case 'client-ledger': {
      if (!q.clientId && !q.loanId) { columns = [T('message', '')]; note = 'Choose a borrower (or a loan) to see the ledger.'; break; }
      const which = vs.filter(v => B.disbursedOn(v) || v.status === 'closed' || (v.status === 'cancelled' && v.disbursement.date));
      const led = clientLedgerRows(which, recs, { loanId: q.loanId, from, to });
      columns = [D('date', 'Date'), T('loanNo', 'Loan number'), T('ref', 'Ref'), T('description', 'Description'), M('givenPaise', 'Amount given'), M('interestChargedPaise', 'Interest charged'), M('principalRepaidPaise', 'Principal repaid'),
        M('interestPaidPaise', 'Interest paid'), M('chargesPaise', 'Charges'), M('principalOutPaise', 'Principal still out', { total: false }), M('interestOutPaise', 'Interest outstanding', { total: false }),
        M('advanceBalPaise', 'Advance', { total: false }), M('totalPendingPaise', 'Total pending', { total: false })];
      rows = led.rows;
      if (from) rows.unshift({ date: from, description: 'Opening balance', principalOutPaise: led.opening.principal, interestOutPaise: led.opening.interest, advanceBalPaise: led.opening.advance, totalPendingPaise: Math.max(0, led.opening.principal + led.opening.interest + led.opening.charges - led.opening.advance) });
      break;
    }
    case 'payment-methods':
    case 'staff-collection': {
      const names = new Map((await User.find({ username: { $in: [...new Set(receipts.filter(p => !p.collectedBy).map(p => p.by))] } }).select('username name').lean()).map(u => [u.username, u.name]));   // receipts from before the collection person was kept
      const by = new Map(), k = key === 'payment-methods' ? (p => MODE[p.mode] || p.mode) : (p => p.collectedBy || names.get(p.by) || p.by || '(unknown)');
      for (const p of receipts) { const id = k(p); if (!by.has(id)) by.set(id, { name: id, receipts: 0, totalPaise: 0, principalPaise: 0, interestPaise: 0 }); const r = by.get(id); r.receipts++; r.totalPaise += p.amountPaise; r.principalPaise += p.principalPaise; r.interestPaise += p.interestPaise; }
      columns = [T('name', key === 'payment-methods' ? 'Paid by' : 'Collection person'), N('receipts', 'Receipts', { sum: true }), M('totalPaise', 'Total received'), M('principalPaise', 'To principal'), M('interestPaise', 'To interest')];
      rows = [...by.values()].sort((a, b) => b.totalPaise - a.totalPaise);
      if (key === 'staff-collection') note = 'Each payment is counted for the person who collected it. Receipts from before the collection person was kept count for the user who recorded them.';
      break;
    }
    case 'reversals':
      columns = [D('date', 'Date'), T('what', 'What'), T('ref', 'Ref'), T('loanNo', 'Loan number'), ...CLIENT, M('amountPaise', 'Amount', { total: false }), T('reason', 'Reason'), T('by', 'By')];
      for (const v of vs) {
        const r = recs.get(v.id);
        for (const p of r.payments.filter(x => x.status === 'reversed' && inRange(x.reversedDate) && !['advance_applied', 'tds'].includes(x.kind)))
          rows.push({ ...base(v), date: p.reversedDate, what: p.kind === 'refund' ? 'Refund reversed' : 'Payment reversed', ref: p.receiptNo, amountPaise: p.amountPaise, reason: p.reverseReason, by: p.reversedBy });
        for (const j of r.adjustments.filter(x => x.kind !== 'interest_recalc')) {
          const amt = j.interestPaise || j.chargesPaise, label = { charge: 'Charge added', waiver_interest: 'Interest waived', waiver_charge: 'Charge waived', interest_correction: 'Interest corrected' }[j.kind];
          if (inRange(j.date)) rows.push({ ...base(v), date: j.date, what: label, ref: '', amountPaise: amt, reason: j.reason, by: j.by });
          if (j.status === 'reversed' && inRange(j.reversedDate)) rows.push({ ...base(v), date: j.reversedDate, what: label + ' (reversed)', ref: '', amountPaise: -amt, reason: j.reverseReason, by: j.reversedBy });
        }
        for (const j of r.adjustments.filter(x => x.kind === 'interest_recalc' && inRange(x.date))) rows.push({ ...base(v), date: j.date, what: 'Interest recalculated (system)', ref: '', amountPaise: j.interestPaise, reason: j.reason, by: j.by });
        if (v.disbursement.reversedDate && inRange(v.disbursement.reversedDate)) rows.push({ ...base(v), date: v.disbursement.reversedDate, what: 'Disbursement reversed', ref: v.loanNo, amountPaise: -v.principalPaise, reason: v.disbursement.reverseReason, by: v.disbursement.reversedBy });
      }
      rows.sort((a, b) => (a.date < b.date ? -1 : 1));
      break;
    case 'overdue-loans':
    case 'overdue-interest':
    case 'overdue-principal': {
      const pick = { 'overdue-loans': o => o.overduePaise, 'overdue-interest': o => o.interestOverduePaise + o.chargesOverduePaise, 'overdue-principal': o => o.principalOverduePaise }[key];
      columns = [T('loanNo', 'Loan number'), ...CLIENT, ...(key !== 'overdue-principal' ? [M('interestOverduePaise', 'Interest overdue')] : []), ...(key !== 'overdue-interest' ? [M('principalOverduePaise', 'Principal overdue'), D('maturityDate', 'Maturity')] : []),
        ...(key === 'overdue-loans' ? [M('overduePaise', 'Total overdue')] : []), M('totalPendingPaise', 'Total pending'), D('since', 'Overdue since'), N('daysOverdue', 'Days overdue'), D('lastPaymentDate', 'Last payment')];
      rows = vs.filter(v => B.disbursedOn(v, to) && (v.status === 'active' || to < t)).map(v => { const o = odOf(v), b = asOf(v);
        return { ...base(v), interestOverduePaise: o.interestOverduePaise + o.chargesOverduePaise, principalOverduePaise: o.principalOverduePaise, maturityDate: v.maturityDate, overduePaise: o.overduePaise, value: pick(o),
          totalPendingPaise: b.totalPendingPaise, since: o.overdueSince, daysOverdue: o.daysOverdue, lastPaymentDate: b.lastPaymentDate }; })
        .filter(r => r.value > 0).sort((a, b) => b.daysOverdue - a.daysOverdue);
      note = `As of ${to}, after each loan’s grace days.`;
      break;
    }
    case 'cashbook': {
      // Every movement of money, in date order, with the cash and bank balances after it. Opening balances come from Finance settings.
      const moves = [];
      for (const v of views) {
        const d = v.disbursement || {};
        if (d.date) moves.push({ date: d.date, what: 'Amount given', ref: v.loanNo, ...cl(v.client), acc: account(d.mode), outPaise: v.principalPaise });
        if (d.date && d.reversedDate) moves.push({ date: d.reversedDate, what: 'Amount given: reversed', ref: v.loanNo, ...cl(v.client), acc: account(d.mode), inPaise: v.principalPaise });
        for (const p of recs.get(v.id).payments.filter(x => !['advance_applied', 'tds'].includes(x.kind))) {
          const label = p.kind === 'refund' ? 'Advance refunded' : 'Received';
          moves.push({ date: p.date, what: label, ref: p.receiptNo, ...cl(v.client), acc: account(p.mode), [p.amountPaise >= 0 ? 'inPaise' : 'outPaise']: Math.abs(p.amountPaise) });
          if (p.status === 'reversed') moves.push({ date: p.reversedDate, what: label + ': reversed', ref: p.receiptNo, ...cl(v.client), acc: account(p.mode), [p.amountPaise >= 0 ? 'outPaise' : 'inPaise']: Math.abs(p.amountPaise) });
        }
      }
      for (const x of await FinExpense.find().lean()) {
        moves.push({ date: x.date, what: `Expense: ${x.category}`, ref: x.payee, clientName: '', acc: x.mode, outPaise: x.amountPaise });
        if (x.status === 'reversed') moves.push({ date: x.reversedDate, what: `Expense reversed: ${x.category}`, ref: x.payee, clientName: '', acc: x.mode, inPaise: x.amountPaise });
      }
      moves.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
      const od = settings.openingDate || '';
      let cash = settings.openingCashPaise || 0, bank = settings.openingBankPaise || 0;
      const counted = moves.filter(m => !od || m.date >= od);
      for (const m of counted.filter(m2 => from && m2.date < from)) { const dl = (m.inPaise || 0) - (m.outPaise || 0); if (m.acc === 'cash') cash += dl; else bank += dl; }
      columns = [D('date', 'Date'), T('what', 'Entry'), T('ref', 'Ref'), T('clientName', 'Borrower'), M('cashInPaise', 'Cash in'), M('cashOutPaise', 'Cash out'), M('bankInPaise', 'Bank in'), M('bankOutPaise', 'Bank out'),
        M('cashBalPaise', 'Cash balance', { total: false }), M('bankBalPaise', 'Bank balance', { total: false })];
      rows = [{ date: from || od || '', what: 'Opening balance', ref: '', clientName: '', cashBalPaise: cash, bankBalPaise: bank }];
      for (const m of counted.filter(m2 => inRange(m2.date))) {
        const ci = m.acc === 'cash' ? m.inPaise || 0 : 0, co = m.acc === 'cash' ? m.outPaise || 0 : 0, bi = m.acc !== 'cash' ? m.inPaise || 0 : 0, bo = m.acc !== 'cash' ? m.outPaise || 0 : 0;
        cash += ci - co; bank += bi - bo;
        rows.push({ date: m.date, what: m.what, ref: m.ref, clientName: m.clientName, cashInPaise: ci, cashOutPaise: co, bankInPaise: bi, bankOutPaise: bo, cashBalPaise: cash, bankBalPaise: bank });
      }
      rows.push({ date: to, what: 'Closing balance', ref: '', clientName: '', cashBalPaise: cash, bankBalPaise: bank });
      note = `Opening balance + money in − money out = closing balance. Cash is cash only; UPI, bank transfer and other go to the bank. ${od ? `Opening balances are as of ${od} (Finance settings).` : 'No opening balances are set in Finance settings.'}`;
      break;
    }
    case 'expenses':
      columns = [D('date', 'Date'), T('category', 'For'), T('payee', 'Paid to'), T('mode', 'Paid from'), M('amountPaise', 'Amount'), T('note', 'Note')];
      rows = (await FinExpense.find({ status: 'posted' }).sort({ date: 1 }).lean()).filter(x => inRange(x.date)).map(x => ({ date: x.date, category: x.category, payee: x.payee, mode: x.mode === 'cash' ? 'Cash' : 'Bank', amountPaise: x.amountPaise, note: x.note }));
      break;
    case 'profit-loss': {
      let interestCol = 0, chargesCol = 0, accrued = 0, adjusted = 0, charges = 0, principal = 0;
      for (const p of entries.filter(x => inRange(x.date))) { interestCol += p.interestPaise; chargesCol += p.chargesPaise; principal += p.principalPaise; }
      for (const v of vs) {
        const r = recs.get(v.id);
        for (const a of r.accruals.filter(x => B.live(x, to) && inRange(x.date))) accrued += a.amountPaise;
        for (const j of r.adjustments.filter(x => B.live(x, to) && inRange(x.date))) { adjusted += j.interestPaise; charges += j.chargesPaise; }
      }
      const exp = (await FinExpense.find({ status: 'posted' }).lean()).filter(x => inRange(x.date)), cats = new Map();
      for (const x of exp) cats.set(x.category, (cats.get(x.category) || 0) + x.amountPaise);
      const expTotal = exp.reduce((s, x) => s + x.amountPaise, 0);
      columns = [T('item', 'Item'), M('cashPaise', 'Cash basis (received)', { total: false }), M('accrualPaise', 'Accrual basis (charged)', { total: false })];
      rows = [
        { item: 'Interest income', cashPaise: interestCol, accrualPaise: accrued + adjusted },
        { item: 'Charges and fees', cashPaise: chargesCol, accrualPaise: charges },
        { item: 'Total income', cashPaise: interestCol + chargesCol, accrualPaise: accrued + adjusted + charges },
        ...[...cats.entries()].sort().map(([c, a]) => ({ item: `Expense: ${c}`, cashPaise: -a, accrualPaise: -a })),
        { item: 'Total expenses', cashPaise: -expTotal, accrualPaise: -expTotal },
        { item: 'Net profit', cashPaise: interestCol + chargesCol - expTotal, accrualPaise: accrued + adjusted + charges - expTotal },
        { item: 'Principal recovered (not income, for reference)', cashPaise: principal, accrualPaise: null }
      ];
      note = 'Cash basis counts interest and charges actually received; accrual basis counts what was charged (net of waivers). Principal repaid is the borrower returning the amount given: it is never income.';
      break;
    }
    default: break;
  }
  res.json({ key, title: TITLE[key], from, to, columns, rows, totals: key === 'cashbook' || key === 'profit-loss' ? {} : totalsOf(columns, rows), note });
};

exports.LIST = LIST;
