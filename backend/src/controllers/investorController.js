// Investor Borrowings (/investors): money borrowed from outside investors, the interest paid to them and the principal returned. Kept apart from Finance, which is only money lent out.
// The cash and the bank read these records (services/cashInHand.js), the interest is an expense on the profit and loss, and the TDS deducted is an entry in the TDS register.
'use strict';
const { InvestorBorrowing, InvestorPayment, TdsEntry, DateUnlock } = require('../models');
const V = require('../services/investorBook');
const S = require('../services/investorStore');
const T = require('../services/tds');
const { nextNo, withLock } = require('../services/financeStore');
const { toPaise } = require('../services/money');
const { normalizePhone } = require('../services/phone');
const { newId } = require('../utils/ids');
const { today, isDate } = require('../utils/dates');
const { dateAllowed, assertDate, canAsk } = require('../services/pastDate');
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
const TERMS = b => ({ rateBp: b.rateBp, rateUnit: b.rateUnit || 'month', payoutFrequency: b.payoutFrequency || 'MONTHLY_30D' });
// The rate and schedule are today's; coming: the ones already set to begin later.
const view = (req, b, pays, t) => ({ ...strip(b), ...TERMS(V.termsAt(b, t)), coming: b.termsFrom > t ? { ...TERMS(b), from: b.termsFrom } : null, pan: edits(req) ? b.pan : T.maskPan(b.pan), ...V.standing(b, pays, t) });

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
exports.get = async (req, res) => { const b = await one(req.params.id), pays = await paysOf(b.id); res.json({ today: today(), borrowing: view(req, b, pays, today()), termStarts: V.termStarts(b, pays, today()), payments: pays.map(strip).reverse() }); };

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
  const line = (x, bid, o) => ({ borrowingId: bid, paymentId: x.borrowingId ? x.id : '', edited: x.editedByName || x.editedBy || '', id: `${x.id}:${o.type}`, who: who.get(bid), name: names.get(bid) || x.name, reference: '', mode: '', note: x.note, by: x.by, reversed: x.status === 'reversed', reason: x.status === 'reversed' ? x.reverseReason : '', inPaise: 0, outPaise: 0, tdsPaise: 0, grossPaise: 0, ...o });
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
    borrowings: p.list.filter(b => b.startDate <= to).map(b => { const s = V.standing(b, pays.filter(x => x.borrowingId === b.id && x.date <= to), to); return { id: b.id, no: b.no, principalPaise: b.principalPaise, leftPaise: s.leftPaise, ...TERMS(V.termsAt(b, to)), payoutPaise: s.payoutPaise, startDate: b.startDate, security: b.security, next: s.next }; }),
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
function readTerms(b) {
  const payoutFrequency = blank(b.payoutFrequency) ? 'MONTHLY_30D' : ['DAILY', 'MONTHLY_30D'].includes(b.payoutFrequency) ? b.payoutFrequency : fail('Choose Monthly or Daily interest'), rateUnit = payoutFrequency === 'DAILY' && b.rateUnit === 'day' ? 'day' : 'month', rateBp = rateOf(b.rate, rateUnit);
  if (!rateBp) fail(rateUnit === 'day' ? 'Enter the rate for a day, such as 0.05' : 'Enter the rate for 30 days, such as 1.5');
  if (rateBp > 1000) fail(rateUnit === 'day' ? 'The rate is for one day. It cannot be more than 0.333%, which is 10% for 30 days' : 'The rate is for 30 days, not for a year. It cannot be more than 10%');
  return { payoutFrequency, rateUnit, rateBp };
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
  if (!principalPaise) fail('Enter the amount borrowed');
  const { payoutFrequency, rateUnit, rateBp } = readTerms(b), startDate = dateOf(b.startDate, 'start date'), mode = modeOf(b.mode);
  let made;
  try { made = (await InvestorBorrowing.create({ ...person, no: await nextNo('invBorrowSeq', 'IB'), principalPaise, rateBp, rateUnit, payoutFrequency, startDate, mode, reference: mode === 'cash' ? '' : text(b.reference, 80), requestId, by: req.user.username })).toObject(); }
  catch (e) { const dup = e.code === 11000 && requestId && await InvestorBorrowing.findOne({ requestId }).lean(); if (dup) return res.json({ duplicate: true, borrowing: view(req, dup, [], today()) }); throw e; }
  res.locals.audit = { entityId: made.id, next: { no: made.no, name: made.name, principalPaise, rateBp, payoutFrequency, startDate, mode } };
  return res.status(201).json({ borrowing: view(req, made, [], today()) });
};

// Changes to what is recorded. Each takes (id, what was typed, who, dry) and answers { id, ref, name, dates, previous, next, done }: previous and next are what the activity log and the
// Owner's approval show, dates the days it touches. dry: only checked, nothing is saved.
const CHANGES = {};
const ROUTE = { borrowing_edit: 'PUT /investors/borrowings/:id', borrowing_delete: 'POST /investors/borrowings/:id/reverse', payment_edit: 'PUT /investors/payments/:id', payment_delete: 'POST /investors/payments/:id/reverse' };
const locked = (id, dry, fn) => (dry ? one(id).then(fn) : withLock(String(id), fn, InvestorBorrowing, 'No such investor borrowing'));
// by: { username, id, name } of the one whose change it is. Written out in full, because after an approval that is not the one signed in (services/actor.js).
const mark = (k, by) => ({ [k]: by.username, [k + 'Id']: by.id || '', [k + 'Name']: by.name || '' });
const gone = (by, reason) => ({ status: 'reversed', reverseReason: reason, ...mark('reversedBy', by), reversedDate: today() });

// { name, phone, pan, senior, security, securityDetails, note, and when sent: amount, startDate, mode, reference, rate, rateUnit, payoutFrequency, termsFrom (the day a new rate or schedule begins; V.termStarts) }
CHANGES.borrowing_edit = (id, q, by, dry) => locked(id, dry, async b => {
  if (b.status !== 'active') fail('This borrowing is reversed', 409);
  const pays = await paysOf(b.id), live = V.posted(pays), set = readPerson(q), sent = k => q[k] !== undefined;
  if (sent('amount')) { set.principalPaise = amount(q.amount, 'the amount borrowed'); if (!set.principalPaise) fail('Enter the amount borrowed'); if (set.principalPaise < live.reduce((n, p) => n + p.principalPaise, 0)) fail('More principal than this is already returned. Correct those payments first', 409); }
  if (sent('startDate')) {
    set.startDate = dateOf(q.startDate, 'start date');
    if (live.some(p => p.date < set.startDate)) fail('A payment is recorded before this start date. Correct it first', 409);
    if (set.startDate !== b.startDate && (b.pastTerms || []).length) fail('The rate or schedule was changed during this borrowing, so its start date cannot be changed', 409);
  }
  if (sent('mode')) { set.mode = modeOf(q.mode); set.reference = set.mode === 'cash' ? '' : text(q.reference, 80); }
  if (sent('rate') || sent('payoutFrequency')) {
    const now = readTerms({ ...q, rate: sent('rate') ? q.rate : b.rateUnit === 'day' ? b.rateBp / 3000 : b.rateBp / 100 }), had = TERMS(b), from = text(q.termsFrom, 10);
    if (Object.keys(had).some(k => had[k] !== now[k])) {
      const may = V.termStarts(b, pays, today()), start = set.startDate || b.startDate, at = from && from !== b.startDate ? from : start;
      if (!from) fail('Choose from which day the new rate or schedule counts');
      if (at !== start && !(may.any ? isDate(at) && at >= may.from && at <= may.to : may.days.includes(at))) fail(may.any ? 'Choose a day from the last change up to today' : 'A new rate or schedule begins on the first day of a 30-day cycle');
      if (at !== start && start !== b.startDate) fail('Change the start date first, then the rate');
      Object.assign(set, now, at === start ? { termsFrom: '', pastTerms: [] } : { termsFrom: at, pastTerms: at === b.termsFrom ? b.pastTerms : [...(b.pastTerms || []), { from: b.termsFrom || b.startDate, ...had }] });
    }
  }
  const pick = x => ({ name: x.name, phone: x.phone, pan: x.pan ? T.maskPan(x.pan) : '', senior: !!x.senior, principalPaise: x.principalPaise, startDate: x.startDate, mode: x.mode, reference: x.reference || '', ...TERMS(x), termsFrom: x.termsFrom || '', security: { kind: x.security.kind, details: x.security.details || '' }, note: x.note || '' });
  const next = { ...b, ...set }, out = { id: b.id, ref: b.no, name: b.name, dates: [b.startDate, next.startDate], previous: pick(b), next: pick(next), panChanged: b.pan !== next.pan };
  if (dry) return out;
  await InvestorBorrowing.updateOne({ id: b.id }, { $set: set });
  // The TDS not deposited yet is filed under the corrected name and PAN.
  const entries = live.map(p => p.tdsEntryId).filter(Boolean);
  if (entries.length && (b.pan !== next.pan || b.name !== next.name)) await TdsEntry.updateMany({ id: { $in: entries }, status: 'posted', 'challan.date': '' }, { $set: { party: next.name, pan: next.pan } });
  return { ...out, done: { borrowing: next, pays } };
});

CHANGES.borrowing_delete = (id, q, by, dry) => { const reason = reasonOf(q); return locked(id, dry, async b => {
  if (b.status !== 'active') fail('This borrowing is already reversed', 409);
  if (await InvestorPayment.exists({ borrowingId: b.id, status: 'posted' })) fail('Money was paid on this borrowing. Delete those payments first', 409);
  if (!dry) await InvestorBorrowing.updateOne({ id: b.id }, { $set: gone(by, reason) });
  return { id: b.id, ref: b.no, name: b.name, dates: [b.startDate], previous: { no: b.no, name: b.name, date: b.startDate, principalPaise: b.principalPaise, mode: b.mode, status: 'posted' }, next: { status: 'reversed' } };
}); };

// What a payment comes to: { date, principalPaise, interestPaise, tdsPaise, s (the standing that day), tds (what the rule says) }. Interest or TDS left out (null) is filled in.
// entryId: sent only for a correction: the TDS entry of that payment, '' for none. The payment is then not among pays, and what is owed is as it was on its date.
async function plan(b, pays, q, key, entryId) {
  const date = dateOf(blank(q.date) ? today() : q.date, 'date paid');
  if (b.status !== 'active') fail('This borrowing is reversed', 409);
  if (date < b.startDate) fail('The money was borrowed after this date');
  const known = entryId === undefined ? pays : pays.filter(x => x.date <= date), s = V.standing(b, known, date), principalPaise = amount(q.principal, 'the principal returned');
  const held = V.standing(b, pays, today()).leftPaise;   // a payment dated earlier cannot return what a later one already did
  if (principalPaise > Math.min(held, s.leftPaise)) fail(held > 0 ? `Only ₹${(held / 100).toLocaleString('en-IN')} of principal is left to return` : 'All the principal is already returned');
  const fillPaise = V.interestToFill(b, known, s, principalPaise, date), interestPaise = q.interest == null ? fillPaise : amount(q.interest, 'the interest'), tds = await S.tdsFor({ b, date, interestPaise, key, entryId });
  const tdsPaise = q.tds == null ? tds.tdsPaise : amount(q.tds, 'the TDS');
  if (tdsPaise > interestPaise) fail('The TDS cannot be more than the interest');
  return { date, principalPaise, interestPaise, tdsPaise, fillPaise, s, tds, known };
}

// The challan date of a payment's own TDS, '' when it is not deposited.
const depositedOn = async p => { const e = p.tdsEntryId && await TdsEntry.findOne({ id: p.tdsEntryId, status: 'posted' }).select('challan').lean(); return (e && e.challan && e.challan.date) || ''; };
// Other TDS worked out on this payment's interest too (the payment that crossed the yearly limit): it stays as deducted, so the person is told to look at it. '' or its note.
const alsoIn = async p => { const e = await TdsEntry.findOne({ sources: S.SOURCE + p.id, status: 'posted', id: { $ne: p.tdsEntryId || '-' } }).select('note tdsPaise').lean(); return e ? e.note || 'the TDS register' : ''; };

// GET /investors/borrowings/:id/quote?edit= (the payment being corrected)&date&principal&interest&tds: the payment window as it is typed. Leave out interest or tds to have it filled in.
exports.quote = async (req, res) => {
  const b = await one(req.params.id), all = await paysOf(b.id), old = req.query.edit ? all.find(x => x.id === String(req.query.edit) && x.status === 'posted') || fail('No such payment', 404) : null, pays = old ? all.filter(x => x !== old) : all, now = V.termsAt(b, blank(req.query.date) ? today() : text(req.query.date, 10));
  const p = await plan(b, pays, req.query, old ? S.SOURCE + old.id : 'new', old ? old.tdsEntryId : undefined), leftPaise = p.s.leftPaise - p.principalPaise, { sources, ...tds } = p.tds;
  res.json({ date: p.date, principalPaise: p.principalPaise, interestPaise: p.interestPaise, tdsPaise: p.tdsPaise, fillPaise: p.fillPaise, payPaise: p.interestPaise - p.tdsPaise + p.principalPaise, standing: p.s, tds,
    owedPaise: V.withReturn(b, p.known, p.principalPaise, p.date).duePaise, split: V.splitOf(b, p.known, p.principalPaise, p.date), after: { leftPaise, fullPaise: V.fullCycle(leftPaise, now.rateBp), payoutPaise: V.payout(now, leftPaise) },
    ...(old ? { deposited: await depositedOn(old), alsoIn: await alsoIn(old) } : {}) });
};

// The TDS register's entry of a payment. At least the suggested tax: it also settles the earlier interest the suggestion covered. Any other amount is on this payment alone.
function entryOf(b, p, voucherNo, key) {
  const whole = p.tds.tdsPaise > 0 && p.tdsPaise >= p.tds.tdsPaise, grossPaise = whole ? p.tds.grossPaise : p.interestPaise;
  return { side: 'payable', business: 'common', kind: 'interest', date: p.date, party: b.name, pan: b.pan, section: p.tds.section, grossPaise, rateBp: Math.max(1, Math.round(p.tdsPaise * 10000 / grossPaise)), tdsPaise: p.tdsPaise,
    note: `Investor Borrowings ${b.no}, ${voucherNo}`, sources: whole ? p.tds.sources : [key] };
}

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
        try { await TdsEntry.create({ id: tdsEntryId, ...entryOf(b, p, voucherNo, key), sourced: true, by });
        } catch (e) { await InvestorPayment.deleteOne({ id }); if (e.code === 11000) fail('The TDS register changed just now. Try again', 409); throw e; }
      }
      return { b, payment: strip(made.toObject()) };
    }, InvestorBorrowing, 'No such investor borrowing');
  } catch (e) { const dup = e.code === 11000 && await found(); if (dup) return res.json(dup); throw e; }
  const { b, payment } = out;
  res.locals.audit = { entityId: b.id, next: { voucherNo: payment.voucherNo, no: b.no, name: b.name, date: payment.date, interestPaise: payment.interestPaise, tdsPaise: payment.tdsPaise, principalPaise: payment.principalPaise, mode } };
  return res.status(201).json({ payment, borrowing: view(req, b, await paysOf(b.id), today()) });
};

const paid = async id => (await InvestorPayment.findOne({ id: String(id) }).lean()) || fail('No such payment', 404);
const payView = p => ({ voucherNo: p.voucherNo, no: p.borrowingNo, name: p.name, date: p.date, interestPaise: p.interestPaise, tdsPaise: p.tdsPaise, principalPaise: p.principalPaise, mode: p.mode, reference: p.reference || '', note: p.note || '' });
const DEPOSITED = 'The TDS of this payment is already deposited. Undo its challan in the TDS register first';

// { date, interest, tds, principal, mode, reference, note }. The voucher number stays. The balances, Cash Management, Varavu & Outward and the profit and loss are worked out from the payment,
// so they follow by themselves; its TDS entry is a record of its own and is changed first, then put back if the payment cannot be saved.
CHANGES.payment_edit = async (id, q, by, dry) => { const found = await paid(id); return locked(found.borrowingId, dry, async b => {
  const old = await paid(id), key = S.SOURCE + old.id, mode = modeOf(q.mode);
  if (old.status !== 'posted') fail('This payment is already reversed', 409);
  const p = await plan(b, (await paysOf(b.id)).filter(x => x.id !== old.id), { ...q, interest: q.interest == null ? '' : q.interest, tds: q.tds == null ? '' : q.tds }, key, old.tdsEntryId);
  if (!p.interestPaise && !p.principalPaise) fail('Enter the interest or the principal paid, or delete this payment');
  const set = { date: p.date, interestPaise: p.interestPaise, tdsPaise: p.tdsPaise, principalPaise: p.principalPaise, mode, reference: mode === 'cash' ? '' : text(q.reference, 80), note: text(q.note, 200) };
  const taxed = ['date', 'interestPaise', 'tdsPaise'].some(k => old[k] !== set[k]), own = old.tdsEntryId ? await TdsEntry.findOne({ id: old.tdsEntryId, status: 'posted' }).lean() : null;
  if (taxed && own && own.challan && own.challan.date) fail(DEPOSITED + '. Until then only the principal, how it was paid and the remarks can be changed', 409);
  const out = { id: old.id, ref: old.voucherNo, name: b.name, dates: [old.date, p.date], previous: payView({ ...old, name: b.name }), next: payView({ ...old, ...set, name: b.name }), alsoIn: taxed ? await alsoIn(old) : '' };
  if (dry) return out;
  let undo = async () => {};
  if (taxed) {
    const openOwn = { id: old.tdsEntryId, status: 'posted', 'challan.date': '' }, clash = e => { if (e.code === 11000) fail('TDS on this interest is already in the TDS register. Leave the TDS here at 0, or reverse that entry first', 409); throw e; };
    if (own) {
      const entry = p.tdsPaise ? entryOf(b, p, old.voucherNo, key) : gone(by, `${old.voucherNo} corrected: no TDS`);
      if (!(await TdsEntry.updateOne(openOwn, { $set: entry }).catch(clash)).modifiedCount) fail(DEPOSITED, 409);
      undo = () => TdsEntry.updateOne({ id: own.id }, { $set: { ...Object.fromEntries(['date', 'party', 'pan', 'section', 'grossPaise', 'rateBp', 'tdsPaise', 'note', 'sources', 'status'].map(k => [k, own[k]])), reverseReason: '', reversedBy: '', reversedDate: '' } });
      if (!p.tdsPaise) set.tdsEntryId = '';
    } else if (p.tdsPaise) {
      set.tdsEntryId = newId('td');
      await TdsEntry.create({ id: set.tdsEntryId, ...entryOf(b, p, old.voucherNo, key), sourced: true, ...mark('by', by) }).catch(clash);
      undo = () => TdsEntry.deleteOne({ id: set.tdsEntryId });
    }
  }
  try { if (!(await InvestorPayment.updateOne({ id: old.id, status: 'posted' }, { $set: { ...set, ...mark('editedBy', by), editedDate: today() } })).matchedCount) fail('This payment is already reversed', 409); }
  catch (e) { await undo(); throw e; }
  return { ...out, done: { payment: strip({ ...old, ...set }), borrowing: b, pays: await paysOf(b.id) } };
}); };

// { reason }: the payment stops counting, and its TDS entry with it. Once that TDS is deposited, its challan must be undone first.
CHANGES.payment_delete = async (id, q, by, dry) => { const reason = reasonOf(q), found = await paid(id); return locked(found.borrowingId, dry, async b => {
  const old = await paid(id), set = gone(by, reason);
  if (old.status !== 'posted') fail('This payment is already reversed', 409);
  if (await depositedOn(old)) fail(DEPOSITED, 409);
  const out = { id: old.id, ref: old.voucherNo, name: b.name, dates: [old.date], previous: { ...payView({ ...old, name: b.name }), status: 'posted' }, next: { status: 'reversed' }, alsoIn: await alsoIn(old) };
  if (dry) return out;
  if (old.tdsEntryId && !(await TdsEntry.findOneAndUpdate({ id: old.tdsEntryId, status: 'posted', 'challan.date': '' }, { $set: set })) && await TdsEntry.exists({ id: old.tdsEntryId, status: 'posted' })) fail(DEPOSITED, 409);
  await InvestorPayment.updateOne({ id: old.id, status: 'posted' }, { $set: set });
  return out;
}); };

const MIN_REASON = 3;
// Makes the change at once for the Owner, for an entry of today, or for a day the Owner opened. Anyone else who may ask sends it to Approvals with what it was and what it will be, and a reason.
const change = action => async (req, res) => {
  const q = req.body || {}, u = req.user, d = await CHANGES[action](req.params.id, q, u, true), shut = [];
  for (const day of d.dates) if (!(await dateAllowed(u, 'investors', day))) shut.push(day);
  if (shut.length) {
    const date = shut.sort()[0], reason = text(q.reason, 200);
    if (!canAsk(u, 'investors')) await assertDate(u, 'investors', date, 'Entries');
    if (reason.length < MIN_REASON) fail(`This entry is of a past date (${date.split('-').reverse().join('-')}), so the Owner must approve the change. Give a reason and send it.`, 403, { code: 'ask_owner', date });
    if (await DateUnlock.exists({ business: 'investors', status: 'pending', 'change.id': d.id })) fail('A change to this entry is already waiting for the Owner', 409);
    const { requestId, ...body } = q, x = await DateUnlock.create({ business: 'investors', date, reason, requestedBy: u.username, requestedName: u.name || u.username, requestedOn: today(), change: { action, id: d.id, ref: d.ref, name: d.name, previous: d.previous, next: d.next, panChanged: !!d.panChanged, body } });
    res.locals.audit = { as: 'POST /date-unlocks', entityId: x.id, reason, previous: d.previous, next: d.next };
    return res.status(202).json({ asked: true });
  }
  const r = await CHANGES[action](req.params.id, q, u, false), done = r.done || {};
  res.locals.audit = { entityId: r.id, reason: text(q.reason, 200), previous: r.previous, next: r.next };
  return res.json({ ok: true, alsoIn: r.alsoIn || '', ...(done.payment ? { payment: done.payment } : {}), ...(done.borrowing ? { borrowing: view(req, done.borrowing, done.pays, today()) } : {}) });
};
exports.update = change('borrowing_edit');
exports.reverse = change('borrowing_delete');
exports.editPayment = change('payment_edit');
exports.reversePayment = change('payment_delete');

// The Owner approved a change (controllers/dateUnlockController.js): made now, if the entry is still as it was when it was asked. Answers what the activity log keeps.
exports.applyChange = async (c, askedBy, owner) => {
  const d = await CHANGES[c.action](c.id, c.body, askedBy, true);
  const same = (a, b) => Object.keys({ ...a, ...b }).every(k => JSON.stringify(a[k]) === JSON.stringify(b[k]));
  if (!same(d.previous, c.previous)) fail('This entry was changed after the request was sent. Reject it, and ask for the change again', 409);
  const r = await CHANGES[c.action](c.id, c.body, askedBy, false);
  return { as: ROUTE[c.action], entityId: r.id, previous: r.previous, next: r.next, approval: { by: owner, requestedBy: askedBy.username } };
};
