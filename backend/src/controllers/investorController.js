// Investor Borrowings (/investors): money borrowed from outside investors, the interest paid to them and the principal returned. Kept apart from Finance, which is only money lent out.
// The cash and the bank read these records (services/cashInHand.js), the interest is an expense on the profit and loss, and the TDS deducted is an entry in the TDS register.
'use strict';
const { InvestorBorrowing, InvestorPayment, TdsEntry } = require('../models');
const V = require('../services/investorBook');
const S = require('../services/investorStore');
const T = require('../services/tds');
const { nextNo, withLock } = require('../services/financeStore');
const { toPaise } = require('../services/money');
const { normalizePhone } = require('../services/phone');
const { newId } = require('../utils/ids');
const { today, isDate } = require('../utils/dates');
const { fail } = require('../utils/http');

const text = (v, max) => String(v == null ? '' : v).replace(/[<>]/g, '').trim().slice(0, max);
const blank = v => String(v == null ? '' : v).trim() === '';
// An amount in rupees as paise; blank is 0.
const amount = (v, what) => { if (blank(v)) return 0; let p; try { p = toPaise(String(v).replace(/[,₹\s]/g, '')); } catch (e) { p = -1; } if (!(p >= 0)) fail(`Enter ${what} as an amount in rupees`); return p; };
const dateOf = (v, what) => { const d = text(v, 10); if (!isDate(d)) fail(`Choose the ${what}`); if (d > today()) fail(`The ${what} cannot be in the future`); return d; };
const modeOf = v => (['cash', 'bank'].includes(v) ? v : fail('Choose Cash or Bank / UPI'));
const reasonOf = b => { const r = text((b || {}).reason, 200); if (r.length < 5) fail('Give a reason (at least 5 letters)'); return r; };
const one = async id => (await InvestorBorrowing.findOne({ id: String(id) }).lean()) || fail('No such investor borrowing', 404);
const paysOf = id => InvestorPayment.find({ borrowingId: id }).sort({ date: 1, _id: 1 }).lean();
const strip = ({ _id, tenantId, lock, requestId, createdAt, updatedAt, ...x }) => x;
const edits = req => req.user.permissions.includes('invborrow');
const view = (req, b, pays, t) => ({ ...strip(b), payoutFrequency: b.payoutFrequency || 'MONTHLY_30D', rateUnit: b.rateUnit || 'month', pan: edits(req) ? b.pan : T.maskPan(b.pan), ...V.standing(b, pays, t) });

const personView = p => ({ id: p.id, name: p.name, phone: p.phone, nos: p.list.map(b => b.no), ids: p.list.map(b => b.id) });
const byName = (a, b) => a.name.localeCompare(b.name);

// GET /investors: the four figures and every borrowing, those with interest late first.
exports.list = async (req, res) => {
  const t = today(), year = T.yearOf(t), from = `${year.slice(0, 4)}-04-01`;
  const [all, payments] = await Promise.all([InvestorBorrowing.find({ status: 'active' }).sort({ _id: 1 }).lean(), InvestorPayment.find({ status: 'posted' }).lean()]), by = new Map();
  for (const p of payments) by.set(p.borrowingId, [...(by.get(p.borrowingId) || []), p]);
  const rows = all.map(b => view(req, b, by.get(b.id) || [], t)), running = rows.filter(r => r.leftPaise > 0), keys = V.investorKeys(all), sum = (l, k) => l.reduce((n, x) => n + x[k], 0), inYear = payments.filter(p => p.date >= from);
  const entryIds = inYear.map(p => p.tdsEntryId).filter(Boolean), unpaid = entryIds.length ? await TdsEntry.find({ id: { $in: entryIds }, status: 'posted', 'challan.date': '' }).select('tdsPaise').lean() : [];
  const order = { late: 0, due: 1, settle: 1, ok: 2, closed: 3 };
  rows.sort((a, b) => order[a.state] - order[b.state] || (a.next ? a.next.to : '9').localeCompare(b.next ? b.next.to : '9') || a.name.localeCompare(b.name));
  const people = [...peopleOf(all).values()].map(p => ({ ...personView(p), start: p.list.map(b => b.startDate).sort()[0] })).sort(byName);
  res.json({ today: t, year, rows, people, cards: { principalPaise: sum(running, 'leftPaise'), investors: new Set(running.map(r => keys.get(r.id))).size, borrowings: running.length, monthlyPaise: sum(running, 'fullPaise'), duePaise: sum(rows, 'duePaise'),
    interestPaidPaise: sum(inYear, 'interestPaise'), tdsPaise: sum(inYear, 'tdsPaise'), tdsToDepositPaise: sum(unpaid, 'tdsPaise') } });
};

// GET /investors/borrowings/:id: one borrowing with every payment, the reversed ones too.
exports.get = async (req, res) => { const b = await one(req.params.id), pays = await paysOf(b.id); res.json({ today: today(), borrowing: view(req, b, pays, today()), payments: pays.map(strip).reverse() }); };

const rangeOf = q => { const from = text(q.from, 10), to = text(q.to, 10); if (!isDate(from) || !isDate(to)) fail('Choose both dates'); if (from > to) fail('The From date is after the To date'); return { from, to: to > today() ? today() : to }; };
// Everyone who lent money, one person once: Map(key -> { id (their first borrowing), name, phone, list }).
function peopleOf(borrowings) {
  const keys = V.investorKeys(borrowings), out = new Map();
  for (const b of borrowings) { const k = keys.get(b.id), p = out.get(k) || { id: b.id, name: b.name, phone: '', pan: '', senior: false, list: [] }; p.list.push(b); p.phone = p.phone || b.phone; p.pan = p.pan || b.pan; p.senior = p.senior || b.senior; out.set(k, p); }
  return out;
}

// GET /investors/transactions?from&to: every entry on the dates, newest first. type: borrowed | interest (what the investor got, after TDS) | principal | tds (kept back, so not money out).
// Money in and out are the same rupees as in Cash Management. The reversed ones are there too, marked; the screen never counts them.
exports.transactions = async (req, res) => {
  const { from, to } = rangeOf(req.query), date = { $gte: from, $lte: to }, [all, pays] = await Promise.all([InvestorBorrowing.find({}).sort({ _id: 1 }).lean(), InvestorPayment.find({ date }).sort({ _id: 1 }).lean()]);
  const people = [...peopleOf(all).values()], who = new Map(people.flatMap(p => p.list.map(b => [b.id, p.id]))), names = new Map(all.map(b => [b.id, b.name]));   // the name as it is now, after a correction
  const line = (x, bid, o) => ({ id: `${x.id}:${o.type}`, who: who.get(bid), name: names.get(bid) || x.name, reference: '', mode: '', note: x.note, by: x.by, reversed: x.status === 'reversed', reason: x.status === 'reversed' ? x.reverseReason : '', inPaise: 0, outPaise: 0, tdsPaise: 0, grossPaise: 0, ...o });
  const rows = all.filter(b => b.startDate >= from && b.startDate <= to).map(b => line(b, b.id, { type: 'borrowed', date: b.startDate, ref: b.no, no: b.no, mode: b.mode, reference: b.reference, inPaise: b.principalPaise }));
  for (const p of pays) {
    const at = { date: p.date, ref: p.voucherNo, no: p.borrowingNo }, how = { ...at, mode: p.mode, reference: p.reference };
    if (p.interestPaise > 0) rows.push(line(p, p.borrowingId, { ...how, type: 'interest', outPaise: p.interestPaise - p.tdsPaise, grossPaise: p.interestPaise }));
    if (p.tdsPaise > 0) rows.push(line(p, p.borrowingId, { ...at, type: 'tds', tdsPaise: p.tdsPaise }));
    if (p.principalPaise > 0) rows.push(line(p, p.borrowingId, { ...how, type: 'principal', outPaise: p.principalPaise }));
  }
  rows.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  res.json({ from, to, rows, people: people.map(personView).sort(byName) });
};

// GET /investors/ledger?who&from&to: one investor's account over all their borrowings (who: the id of any of them), from the first day to today unless other dates are given.
exports.ledger = async (req, res) => {
  const all = await InvestorBorrowing.find({ status: 'active' }).sort({ _id: 1 }).lean(), people = [...peopleOf(all).values()], p = people.find(x => x.list.some(b => b.id === String(req.query.who))) || fail('No such investor', 404), ids = p.list.map(b => b.id);
  const { from, to } = rangeOf({ from: req.query.from || p.list.map(b => b.startDate).sort()[0], to: req.query.to || today() });
  const pays = await InvestorPayment.find({ borrowingId: { $in: ids }, status: 'posted' }).sort({ date: 1, _id: 1 }).lean(), entries = await TdsEntry.find({ id: { $in: pays.map(x => x.tdsEntryId).filter(Boolean) }, status: 'posted', date: { $gte: from, $lte: to } }).sort({ date: 1, _id: 1 }).lean();
  const lines = p.list.flatMap(b => V.ledgerLines(b, pays.filter(x => x.borrowingId === b.id), to, from)).sort(V.byDate), open = { principalPaise: 0, interestPaise: 0 }, rows = [];
  let principal = 0, interest = 0;
  for (const l of lines) {
    principal += l.inPaise - l.principalPaise; interest += l.duePaise - l.interestPaise;
    if (l.date < from) { open.principalPaise = principal; open.interestPaise = interest; } else rows.push({ ...l, paidPaise: l.interestPaise - l.tdsPaise + l.principalPaise, balancePaise: principal, interestOwedPaise: interest });
  }
  const total = (l, k) => l.reduce((n, x) => n + x[k], 0), voucher = new Map(pays.map(x => [x.tdsEntryId, x.voucherNo]));
  res.json({ from, to, today: today(), investor: { ...personView(p), pan: edits(req) ? p.pan : T.maskPan(p.pan), senior: p.senior },
    borrowings: p.list.filter(b => b.startDate <= to).map(b => { const s = V.standing(b, pays.filter(x => x.borrowingId === b.id && x.date <= to), to); return { id: b.id, no: b.no, principalPaise: b.principalPaise, leftPaise: s.leftPaise, rateBp: b.rateBp, rateUnit: b.rateUnit || 'month', payoutFrequency: b.payoutFrequency || 'MONTHLY_30D', payoutPaise: s.payoutPaise, startDate: b.startDate, security: b.security, next: s.next }; }),
    // The strip on top is from the first day up to the To date; the columns' totals are the dates shown.
    summary: { borrowedPaise: total(lines, 'inPaise'), returnedPaise: total(lines, 'principalPaise'), heldPaise: principal, interestPaise: total(lines, 'interestPaise'), tdsPaise: total(lines, 'tdsPaise'), owedPaise: interest },
    open, rows, sums: Object.fromEntries(['inPaise', 'duePaise', 'interestPaise', 'principalPaise', 'paidPaise', 'tdsPaise'].map(k => [k, total(rows, k)])),
    tds: entries.map(e => ({ date: e.date, ref: voucher.get(e.id), section: e.section, grossPaise: e.grossPaise, rateBp: e.rateBp, tdsPaise: e.tdsPaise, depositedOn: (e.challan && e.challan.date) || '' })) });
};

const SECURITY = ['none', 'note', 'cheque', 'both'];
// The rate for 30 days in hundredths of a percent. A rate for a day has up to 3 decimals, so × 30 is always whole.
function rateOf(v, unit) {
  if (unit !== 'day' || blank(v)) return amount(v, 'the rate as a percentage');
  const m = /^(\d{1,3})?(?:\.(\d{1,3}))?$/.exec(String(v).trim());
  return m && (m[1] || m[2]) ? (Number(m[1] || 0) * 1000 + Number((m[2] || '').padEnd(3, '0'))) * 3 : fail('Enter the rate for a day as a percentage, with up to 3 decimals');
}
function readPerson(b) {
  const name = text(b.name, 80), phone = normalizePhone(b.phone), pan = T.code(b.pan), kind = SECURITY.includes(b.security) ? b.security : 'none', details = text(b.securityDetails, 200);
  if (name.length < 2) fail('Enter the investor’s name');
  if (phone && !/^\d{10}$/.test(phone)) fail('Enter a 10-digit phone number');
  if (pan && !T.PAN.test(pan)) fail('A PAN is 5 letters, 4 digits and 1 letter');
  return { name, phone, pan, senior: b.senior === true, security: { kind, details: kind === 'none' ? '' : details }, note: text(b.note, 200) };
}

// POST /investors/borrowings { name, phone?, pan?, senior?, amount, rate, rateUnit?: month | day, payoutFrequency?: MONTHLY_30D | DAILY, startDate, mode: cash | bank, reference?, security?: none | note | cheque | both, securityDetails?, note?, requestId? }
exports.create = async (req, res) => {
  const b = req.body || {}, requestId = text(b.requestId, 64), seen = requestId && await InvestorBorrowing.findOne({ requestId }).lean();
  if (seen) return res.json({ duplicate: true, borrowing: view(req, seen, await paysOf(seen.id), today()) });
  const person = readPerson(b), principalPaise = amount(b.amount, 'the amount borrowed');
  const payoutFrequency = blank(b.payoutFrequency) ? 'MONTHLY_30D' : ['DAILY', 'MONTHLY_30D'].includes(b.payoutFrequency) ? b.payoutFrequency : fail('Choose Monthly or Daily interest'), rateUnit = payoutFrequency === 'DAILY' && b.rateUnit === 'day' ? 'day' : 'month', rateBp = rateOf(b.rate, rateUnit);
  if (!principalPaise) fail('Enter the amount borrowed');
  if (!rateBp) fail(rateUnit === 'day' ? 'Enter the rate for a day, such as 0.05' : 'Enter the rate for 30 days, such as 1.5');
  if (rateBp > 1000) fail(rateUnit === 'day' ? 'The rate is for one day. It cannot be more than 0.333%, which is 10% for 30 days' : 'The rate is for 30 days, not for a year. It cannot be more than 10%');
  const startDate = dateOf(b.startDate, 'start date'), mode = modeOf(b.mode);
  let made;
  try { made = (await InvestorBorrowing.create({ ...person, no: await nextNo('invBorrowSeq', 'IB'), principalPaise, rateBp, rateUnit, payoutFrequency, startDate, mode, reference: mode === 'cash' ? '' : text(b.reference, 80), requestId, by: req.user.username })).toObject(); }
  catch (e) { const dup = e.code === 11000 && requestId && await InvestorBorrowing.findOne({ requestId }).lean(); if (dup) return res.json({ duplicate: true, borrowing: view(req, dup, [], today()) }); throw e; }
  res.locals.audit = { entityId: made.id, next: { no: made.no, name: made.name, principalPaise, rateBp, payoutFrequency, startDate, mode } };
  return res.status(201).json({ borrowing: view(req, made, [], today()) });
};

// PUT /investors/borrowings/:id: who the investor is and the security. The amount, rate, how often it is paid, date and how it was received stay: a wrong one is reversed and recorded again.
exports.update = async (req, res) => {
  const b = await one(req.params.id), v = readPerson(req.body || {}), pick = x => ({ name: x.name, phone: x.phone, pan: x.pan ? T.maskPan(x.pan) : '', senior: x.senior, security: x.security, note: x.note });
  if (b.status !== 'active') fail('This borrowing is reversed', 409);
  await InvestorBorrowing.updateOne({ id: b.id }, { $set: v });
  res.locals.audit = { previous: pick(b), next: pick(v) };
  res.json({ borrowing: view(req, { ...b, ...v }, await paysOf(b.id), today()) });
};

exports.reverse = async (req, res) => {
  const reason = reasonOf(req.body), b = await withLock(String(req.params.id), async x => {
    if (x.status !== 'active') fail('This borrowing is already reversed', 409);
    if (await InvestorPayment.exists({ borrowingId: x.id, status: 'posted' })) fail('Money was paid on this borrowing. Reverse those payments first', 409);
    await InvestorBorrowing.updateOne({ id: x.id }, { $set: { status: 'reversed', reverseReason: reason, reversedBy: req.user.username, reversedDate: today() } });
    return x;
  }, InvestorBorrowing, 'No such investor borrowing');
  res.locals.audit = { reason, previous: { no: b.no, name: b.name, principalPaise: b.principalPaise }, next: { status: 'reversed' } };
  res.json({ ok: true });
};

// What a payment comes to: { date, principalPaise, interestPaise, tdsPaise, s (the standing that day), tds (what the rule says) }. Interest or TDS left out (null) is filled in.
async function plan(b, pays, q, key) {
  const date = dateOf(blank(q.date) ? today() : q.date, 'date paid');
  if (b.status !== 'active') fail('This borrowing is reversed', 409);
  if (date < b.startDate) fail('The money was borrowed after this date');
  const s = V.standing(b, pays, date), principalPaise = amount(q.principal, 'the principal returned');
  const held = V.standing(b, pays, today()).leftPaise;   // a payment dated earlier cannot return what a later one already did
  if (principalPaise > Math.min(held, s.leftPaise)) fail(held > 0 ? `Only ₹${(held / 100).toLocaleString('en-IN')} of principal is left to return` : 'All the principal is already returned');
  const fillPaise = V.interestToFill(s, principalPaise), interestPaise = q.interest == null ? fillPaise : amount(q.interest, 'the interest'), tds = await S.tdsFor({ b, date, interestPaise, key });
  const tdsPaise = q.tds == null ? tds.tdsPaise : amount(q.tds, 'the TDS');
  if (tdsPaise > interestPaise) fail('The TDS cannot be more than the interest');
  return { date, principalPaise, interestPaise, tdsPaise, fillPaise, s, tds };
}

// GET /investors/borrowings/:id/quote?date&principal&interest&tds: the payment window as it is typed. Leave out interest or tds to have it filled in.
exports.quote = async (req, res) => {
  const b = await one(req.params.id), pays = await paysOf(b.id), p = await plan(b, pays, req.query, 'new'), leftPaise = p.s.leftPaise - p.principalPaise, { sources, ...tds } = p.tds;
  res.json({ date: p.date, principalPaise: p.principalPaise, interestPaise: p.interestPaise, tdsPaise: p.tdsPaise, fillPaise: p.fillPaise, payPaise: p.interestPaise - p.tdsPaise + p.principalPaise, standing: p.s, tds,
    owedPaise: Math.max(0, p.s.duePaise + (leftPaise <= 0 ? p.s.runningPaise : 0) - p.s.aheadPaise), after: { leftPaise, fullPaise: V.fullCycle(leftPaise, b.rateBp), payoutPaise: V.payout(b, leftPaise) } });
};

// POST /investors/borrowings/:id/payments { date, interest, tds, principal, mode: cash | bank, reference?, note?, requestId? }
exports.pay = async (req, res) => {
  const q = req.body || {}, requestId = text(q.requestId, 64), mode = modeOf(q.mode), found = async () => { const p = requestId && await InvestorPayment.findOne({ requestId }).lean(); return p ? { duplicate: true, payment: strip(p) } : null; };
  const seen = await found();
  if (seen) return res.json(seen);
  let out;
  try {
    out = await withLock(String(req.params.id), async b => {
      const id = newId('ip'), key = S.SOURCE + id, p = await plan(b, await paysOf(b.id), { ...q, interest: q.interest == null ? '' : q.interest, tds: q.tds == null ? '' : q.tds }, key);
      if (!p.interestPaise && !p.principalPaise) fail('Enter the interest or the principal paid');
      const voucherNo = await nextNo('invPaymentSeq', 'IP'), by = req.user.username, tdsEntryId = p.tdsPaise ? newId('td') : '';
      const made = await InvestorPayment.create({ id, voucherNo, borrowingId: b.id, borrowingNo: b.no, name: b.name, date: p.date, interestPaise: p.interestPaise, tdsPaise: p.tdsPaise, principalPaise: p.principalPaise, mode, reference: mode === 'cash' ? '' : text(q.reference, 80), note: text(q.note, 200), tdsEntryId, requestId, by });
      if (p.tdsPaise) {
        // At least the suggested tax: it also settles the earlier interest the suggestion covered. Any other amount is on this payment alone.
        const whole = p.tds.tdsPaise > 0 && p.tdsPaise >= p.tds.tdsPaise, grossPaise = whole ? p.tds.grossPaise : p.interestPaise;
        try {
          await TdsEntry.create({ id: tdsEntryId, side: 'payable', business: 'common', kind: 'interest', date: p.date, party: b.name, pan: b.pan, section: p.tds.section, grossPaise, rateBp: Math.max(1, Math.round(p.tdsPaise * 10000 / grossPaise)), tdsPaise: p.tdsPaise,
            note: `Investor Borrowings ${b.no}, ${voucherNo}`, sources: whole ? p.tds.sources : [key], sourced: true, by });
        } catch (e) { await InvestorPayment.deleteOne({ id }); if (e.code === 11000) fail('The TDS register changed just now. Try again', 409); throw e; }
      }
      return { b, payment: strip(made.toObject()) };
    }, InvestorBorrowing, 'No such investor borrowing');
  } catch (e) { const dup = e.code === 11000 && await found(); if (dup) return res.json(dup); throw e; }
  const { b, payment } = out;
  res.locals.audit = { entityId: b.id, next: { voucherNo: payment.voucherNo, no: b.no, name: b.name, date: payment.date, interestPaise: payment.interestPaise, tdsPaise: payment.tdsPaise, principalPaise: payment.principalPaise, mode } };
  return res.status(201).json({ payment, borrowing: view(req, b, await paysOf(b.id), today()) });
};

// POST /investors/payments/:id/reverse { reason }: the payment stops counting, and its TDS entry with it. Once that TDS is deposited, its challan must be undone first.
exports.reversePayment = async (req, res) => {
  const reason = reasonOf(req.body), p0 = (await InvestorPayment.findOne({ id: String(req.params.id) }).lean()) || fail('No such payment', 404), set = { status: 'reversed', reverseReason: reason, reversedBy: req.user.username, reversedDate: today() };
  await withLock(p0.borrowingId, async () => {
    if (p0.tdsEntryId) {
      const e = await TdsEntry.findOneAndUpdate({ id: p0.tdsEntryId, status: 'posted', 'challan.date': '' }, { $set: set });
      if (!e && await TdsEntry.exists({ id: p0.tdsEntryId, status: 'posted' })) fail('The TDS of this payment is already deposited. Undo its challan in the TDS register first', 409);
    }
    if (!(await InvestorPayment.updateOne({ id: p0.id, status: 'posted' }, { $set: set })).modifiedCount) fail('This payment is already reversed', 409);
  }, InvestorBorrowing, 'No such investor borrowing');
  res.locals.audit = { reason, previous: { voucherNo: p0.voucherNo, interestPaise: p0.interestPaise, tdsPaise: p0.tdsPaise, principalPaise: p0.principalPaise }, next: { status: 'reversed' } };
  res.json({ ok: true });
};
