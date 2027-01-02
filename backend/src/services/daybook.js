// The Varavu (money in) & Outward (money out) report: every movement of money under the office's own ledger heads. Pure functions, no database.
// The movements are Cash Management's (services/cashInHand.js sourceMoves), so a rupee is in this report once and never differs from there. Only the head is added here.
// A head marked `auto` comes by itself from its own screen and can never be typed in by hand: that money would count twice.
'use strict';
const { kindOf } = require('./tdsSuggest');

// [code, module, entry]. entry: 'auto' (from its own screen only) | 'cash' (typed here: a Cash Management entry, never in the profit and loss) | 'expense' (typed here: an Expenses entry, in the profit and loss).
const IN = [['V-CHIT', 'chit', 'auto'], ['02ND Chit', 'chit', 'auto'], ['OTHER-CHIT', 'chit', 'cash'], ['V-INT', 'finance', 'auto'], ['FINANCE-RE', 'finance', 'auto'], ['OTHER-FINANCE', 'investor', 'auto'],
  ['EX-OTHER-INT-E', 'investor', 'cash'], ['INV-RETURN', 'investor', 'cash'], ['V-RENT', 'property', 'auto'], ['V-SHARE', 'office', 'cash'], ['TRANSFER-A', 'office', 'auto'], ['ADVANCE', 'office', 'cash']];
const OUT = [['CHIT-SET', 'chit', 'auto'], ['CHIT-EXCE RTN', 'chit', 'cash'], ['EX-COMPANY-CHIT', 'chit', 'cash'], ['EX-OTHER-CHIT', 'chit', 'cash'], ['FINANCE', 'finance', 'auto'], ['EX-OTHER-INT', 'investor', 'auto'],
  ['OTHER-FINANCE-RTN', 'investor', 'auto'], ['INV', 'investor', 'cash'], ['EX-EMI', 'expense', 'expense'], ['EX-OFFICE', 'expense', 'expense'], ['EX-SALARY', 'expense', 'expense'], ['EX-GIFT', 'expense', 'expense'],
  ['EX-ANNI', 'partner', 'cash'], ['EX-ANNA', 'partner', 'cash'], ['EX-ANNA HOUSE', 'partner', 'cash'], ['COM- VEG CASH', 'partner', 'cash']];
const HEADS = Object.fromEntries([...IN.map(h => ['in', ...h]), ...OUT.map(h => ['out', ...h])].map(([dir, code, module, entry]) => [code, { code, dir, module, entry }]));
// PARTNER: what a login without Partner Accounts sees in place of a partner head (hidePartners): the money, so the cash still tallies, but not whose account or why. Never typed in.
HEADS.PARTNER = { code: 'PARTNER', dir: 'out', module: 'partner', entry: 'auto' };
const isPartner = code => (HEADS[code] || {}).module === 'partner';
const hidePartners = data => ({ ...data, moves: data.moves.map(m => (isPartner((m.book || {}).code) ? { ...m, memberName: '', ref: '', groupId: '', groupName: '', what: 'Partner account', book: { code: 'PARTNER', note: '' } } : m)),
  txns: data.txns.map(t => (isPartner(t.code) ? { ...t, code: 'PARTNER', memberId: '', memberName: '', groupId: '', groupName: '', reference: '', note: '', edits: [] } : t)) });
// The heads a Cashier types and sees: never the partners' (their share capital too) or the investors'.
const counterHead = code => !!HEADS[code] && code !== 'V-SHARE' && !['partner', 'investor'].includes(HEADS[code].module);
const EXPENSE_CODES = OUT.filter(h => h[2] === 'expense').map(h => h[0]);
const MODULES = ['chit', 'finance', 'investor', 'property', 'expense', 'partner', 'office'];

// The heads a Cash Management entry of that kind may carry.
const fitsTxn = (code, kind) => { const h = HEADS[code]; return !!h && (kind === 'expense' ? h.entry === 'expense' : h.entry === 'cash' && h.dir === (kind === 'received' ? 'in' : kind === 'paid' ? 'out' : '')); };

// The head of an expense that carries none, by the words of its category, then of its note. Agents' commission goes with the salaries, as on the office's sheet.
function expenseCode(category, payee = '', note = '') {
  const of = s => (/\bemi\b/i.test(s) ? 'EX-EMI' : /\bgifts?\b|பரிசு/i.test(s) ? 'EX-GIFT' : /salar|\bwages?\b|payroll|\bstaff\b|சம்பள/i.test(s) ? 'EX-SALARY' : '');
  const kind = kindOf(category, payee, note);
  return of(String(category || '')) || (kind === 'interest' ? 'EX-OTHER-INT' : kind === 'commission' ? 'EX-SALARY' : '') || 'EX-OFFICE';
}

// The head of each source of money. Only expenses, loan receipts and Cash Management's own entries need more than this.
const SOURCE_CODE = { chit_payment: 'V-CHIT', chit_late_fee: 'V-CHIT', chit_wallet: 'V-CHIT', chit_bad_debt: 'V-CHIT', chit_payout: 'CHIT-SET', chit_refund: 'CHIT-EXCE RTN', chit_payback: 'CHIT-EXCE RTN',
  fin_loan: 'FINANCE', inv_borrowing: 'OTHER-FINANCE', inv_interest: 'EX-OTHER-INT', inv_principal: 'OTHER-FINANCE-RTN' };
const moduleOfSource = s => (s.startsWith('chit_') ? 'chit' : s.startsWith('fin_') ? 'finance' : s.startsWith('prop_') ? 'property' : s.startsWith('inv_') ? 'investor' : '');

// One movement as [code, module, amount] lines: one, but for a loan receipt, which is interest (with charges), principal and what was left over as an advance. code '': no head of the sheets fits.
function headsOf(m, second) {
  const b = m.book || {}, own = moduleOfSource(m.source), one = (code, module) => [[code, module || own || (HEADS[code] || {}).module || '', m.amountPaise]];
  if (m.source === 'expense' || m.source === 'fin_expense') return one(b.code || expenseCode(b.category, m.memberName, b.note), 'expense').map(x => (x[0] === 'EX-OTHER-INT' ? [x[0], 'investor', x[2]] : x));
  if (m.source === 'prop_expense') return one('EX-OFFICE');
  if (m.source === 'prop_payment') return one(b.kind === 'rent' ? 'V-RENT' : b.kind === 'deposit' ? 'ADVANCE' : '');
  if (m.source === 'fin_payment') {
    if (m.dir === 'out') return one('');
    const interest = Math.min(m.amountPaise, b.interestPaise || 0), principal = Math.min(m.amountPaise - interest, b.principalPaise || 0);
    return [['V-INT', own, interest], ['FINANCE-RE', own, principal], ['ADVANCE', own, m.amountPaise - interest - principal]].filter(x => x[2] > 0);
  }
  if (m.source === 'chit_company') return one(m.dir === 'in' ? 'OTHER-CHIT' : 'EX-COMPANY-CHIT');
  if (m.source === 'cash_txn') {
    if (m.transfer) return one('TRANSFER-A');
    const code = b.code || (m.head === 'expense' ? expenseCode('', '', b.note) : m.head === 'collection' ? 'V-CHIT' : m.head === 'payout' ? 'CHIT-SET' : '');
    return one(code === 'V-CHIT' && second.has(m.groupId) ? '02ND Chit' : code);
  }
  const code = SOURCE_CODE[m.source] || '';
  return one(code === 'V-CHIT' && second.has(m.groupId) ? '02ND Chit' : code);
}

// A winner's payout that kept back their dues, in full: the prize settled goes out and the dues come in, so the collections and the prizes are whole and the net is the money really paid.
// adjustedPaise: the part of a line that moved no money; Cash Management never counts it. pay: the payout's move (undefined when all of it went to the dues), kept: its deduction's.
// The dues are one line; two only when some are of a 02ND Chit group and some are not.
function settlement(pay, kept, second) {
  const ded = kept.amountPaise, paid = pay ? pay.amountPaise : 0, who = kept.memberName + (kept.groupName ? ` (${kept.groupName})` : ''), by = new Map(), add = (groupId, p) => { const c = second.has(groupId) ? '02ND Chit' : 'V-CHIT'; if (p > 0) by.set(c, (by.get(c) || 0) + p); };
  let left = ded;
  for (const x of (kept.book || {}).dues || []) { const p = Math.min(left, x.amountPaise); add(x.groupId, p); left -= p; }
  add(kept.groupId, left);
  const base = { module: 'chit', date: kept.date, party: kept.memberName || '', groupId: kept.groupId || '', groupName: kept.groupName || '', ref: '', sourceId: kept.sourceId, auto: true, transfer: false, pending: false, counts: true, note: '', gross: true };
  return [{ ...base, id: pay ? pay.key : kept.key + ':out', dir: 'out', code: 'CHIT-SET', amountPaise: paid + ded, adjustedPaise: ded, mode: pay ? pay.mode : 'none', what: `Gross Prize Settlement — ${who}`, source: 'chit_payout' },
    ...[...by].map(([code, p], i) => ({ ...base, id: kept.key + (i ? ':' + i : ''), dir: 'in', code, amountPaise: p, adjustedPaise: p, mode: 'none', what: `Shortage/Dues adjusted from Winner Payout — ${who}`, source: 'chit_payout_deduction' }))];
}

// The lines of the report, newest day first. moves: allMoves(); second: Set of the ids of the groups kept under 02ND Chit. counts false: waiting for approval, or a cash ↔ bank transfer
// (the same money in another place). A move settled without money is not in the report,
// but with `gross` (the report itself; the Today page shows only money that moved) the dues kept back from a prize are (settlement).
function lines(moves, second = new Set(), gross = false) {
  const of = source => new Map(gross ? moves.filter(m => m.source === source).map(m => [m.sourceId, m]) : []), paid = of('chit_payout'), kept = of('chit_payout_deduction');
  return moves.flatMap(m => {
    const k = ['chit_payout', 'chit_payout_deduction'].includes(m.source) && kept.get(m.sourceId);
    if (k) return m === k && paid.has(m.sourceId) ? [] : settlement(paid.get(m.sourceId), k, second);
    return m.mode === 'none' ? [] : headsOf(m, second).map(([code, module, amountPaise], i) => ({
    id: m.key + (i ? ':' + i : ''), date: m.date, dir: m.dir, code, module, amountPaise, mode: m.mode, party: m.memberName || '', what: m.what, groupId: m.groupId || '', groupName: m.groupName || '', ref: m.ref || '',
    source: m.source, sourceId: m.sourceId, auto: !['expense', 'cash_txn'].includes(m.source) || !!m.transfer, transfer: !!m.transfer, pending: !!m.pending, counts: !m.pending && !m.transfer, note: (m.book || {}).note || '' }));
  }).reverse();
}

// Money in, out and the difference for each module, and a row for the lines of no module when there are any, so the rows always add up to the total.
function summary(list) {
  const of = f => { const l = list.filter(x => x.counts && f(x)), add = d => l.filter(x => x.dir === d).reduce((t, x) => t + x.amountPaise, 0), inPaise = add('in'), outPaise = add('out'); return { inPaise, outPaise, netPaise: inPaise - outPaise }; };
  const rows = MODULES.map(module => ({ module, ...of(x => x.module === module) })), rest = of(x => !x.module);
  return { rows: rest.inPaise || rest.outPaise ? [...rows, { module: '', ...rest }] : rows, total: of(() => true) };
}

module.exports = { isPartner, hidePartners, counterHead, IN, OUT, HEADS, MODULES, EXPENSE_CODES, fitsTxn, expenseCode, headsOf, lines, summary };
