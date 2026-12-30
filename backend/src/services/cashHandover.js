// Agent cash handover (Cash Management): what each person collected for the chits and Finance on a day, how much of it is cash still with them, and reading a count of notes.
// Pure functions, no database. The entries are the moves of services/cashInHand.js, so the cash here is the same cash Cash Management and the Day report count:
// a receipt whose payment mode is not recorded is shown apart, never guessed to be cash. Money in paise.
const NOTES = [500, 200, 100, 50, 20, 10];
const COLLECTED = ['chit_payment', 'chit_late_fee', 'chit_wallet', 'chit_bad_debt', 'fin_payment'];   // money taken from members and borrowers; everything else in the cash is the office's own
const MAX_NOTES = 100000;

const moduleOf = m => (m.source === 'fin_payment' ? 'finance' : 'chit');
const isCollection = m => COLLECTED.includes(m.source) && m.dir === 'in' && !m.pending;

// { counts: { '500': 3 }, coins: '12.50' } → { counts, coinsPaise, countedPaise, error }. An empty box is 0.
function readCount({ counts = {}, coins = '' } = {}) {
  const out = {}; let total = 0;
  for (const n of NOTES) {
    const s = String(counts && counts[n] != null ? counts[n] : '').trim();
    if (s && !(/^\d+$/.test(s) && Number(s) <= MAX_NOTES)) return { error: `Enter how many ₹${n} notes there are as a whole number` };
    out[n] = Number(s || 0); total += out[n] * n * 100;
  }
  const c = String(coins == null ? '' : coins).replace(/,/g, '').trim();
  if (c && !/^\d{1,7}(\.\d{1,2})?$/.test(c)) return { error: 'Enter the coins as an amount in rupees' };
  const [r, p = ''] = (c || '0').split('.'), coinsPaise = Number(r) * 100 + Number(p.padEnd(2, '0'));
  return { counts: out, coinsPaise, countedPaise: total + coinsPaise };
}

// One person's receipts: one line for each receipt number and mode (a receipt shared over several groups or months is one receipt). about: { key: { time, enteredAt } };
// covered: Map key → the approved handover it is in.
function receiptsOf(moves, about, covered) {
  const by = new Map();
  for (const m of moves) {
    const id = `${m.ref || m.key}|${m.mode}|${m.memberName}`, x = about[m.key] || {};
    const r = by.get(id) || { id, receiptNo: m.ref || '', mode: m.mode, memberName: m.memberName, module: moduleOf(m), groups: [], what: m.source === 'chit_bad_debt' ? 'bad_debt' : '', time: x.time || '', enteredBy: x.enteredBy || '', enteredOn: x.enteredOn && x.enteredOn !== m.date ? x.enteredOn : '', at: x.enteredAt || '\uffff', amountPaise: 0, waitingPaise: 0, handover: '' };
    r.amountPaise += m.amountPaise;
    const of = moduleOf(m) === 'finance' ? String(m.what || '').split(' · ')[1] : m.groupName;   // the loan number, or the chit group
    if (of && !r.groups.includes(of)) r.groups.push(of);
    if (m.counts) { const h = covered.get(m.key); if (h) r.handover = h.no; else r.waitingPaise += m.amountPaise; }
    by.set(id, r);
  }
  return [...by.values()].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.receiptNo.localeCompare(b.receiptNo, undefined, { numeric: true }))).map(({ at, ...r }) => r);
}

// One person's day: the cash still with them (waiting), what they already handed over, and the money that never was in their hands (UPI, bank) or has no mode.
function personDay(moves, about, covered) {
  const receipts = receiptsOf(moves, about, covered), sum = (list, k) => list.reduce((t, x) => t + x[k], 0);
  const cash = receipts.filter(r => r.mode === 'cash'), account = receipts.filter(r => r.mode === 'upi' || r.mode === 'bank'), unknown = receipts.filter(r => r.mode === 'unknown');
  const waiting = moves.filter(m => m.counts && !covered.has(m.key));
  return { receipts, waiting: waiting.map(m => ({ key: m.key, amountPaise: m.amountPaise })), waitingPaise: sum(waiting, 'amountPaise'), waitingReceipts: cash.filter(r => r.waitingPaise > 0).length,
    cashPaise: sum(cash, 'amountPaise'), cashReceipts: cash.length, accountPaise: sum(account, 'amountPaise'), accountReceipts: account.length, unknownPaise: sum(unknown, 'amountPaise'), unknownReceipts: unknown.length, totalPaise: sum(receipts, 'amountPaise') };
}

// What the receipts of an approved handover say now, less what they said when it was approved: 0 unless one was corrected, reversed or is no longer cash.
function changedPaise(handover, moveByKey) {
  let diff = 0;
  for (const l of handover.lines || []) { const m = moveByKey.get(l.key); diff += (m && m.counts ? m.amountPaise : 0) - l.amountPaise; }
  return diff;
}

module.exports = { NOTES, moduleOf, isCollection, readCount, personDay, changedPaise };
