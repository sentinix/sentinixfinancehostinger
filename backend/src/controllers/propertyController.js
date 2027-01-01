// Property management: properties (shops, houses…) let to renters on agreements with rent and maintenance due daily or monthly, the deposit (collected,
// held, settled at move-out), rent collection (receipts), the money spent on the properties (repairs…), and the reports (pending, payments, deposits, expenses,
// property summary, renter statement). What is due is worked out from the agreement (services/propBook.js), never stored.
const { PropProperty, PropTenant: PropRenter, PropAgreement, PropPayment, PropExpense } = require('../models');
const P = require('../services/propBook');
const { nextNo } = require('../services/financeStore');
const { text, strip, money, dateOf, modeOf, reasonOf, phoneOf, rangeOf } = require('../services/formInput');
const { today, isDate, addDays } = require('../utils/dates');
const { fail } = require('../utils/http');
const stamp = () => new Date().toISOString();
const modeIn = v => modeOf(v || 'cash');   // blank: cash
const KINDS = ['shop', 'house', 'other'];
const nameOf = r => [r.code || r.renterNo, r.name].filter(Boolean).join(' · ');

const property404 = async id => (await PropProperty.findOne({ id: String(id || '') }).lean()) || fail('No such property', 404);
const renter404 = async id => (await PropRenter.findOne({ id: String(id || '') }).lean()) || fail('No such renter', 404);
const agreement404 = async id => (await PropAgreement.findOne({ id: String(id || '') }).lean()) || fail('No such agreement', 404);
const maps = async (agreements) => {
  const [props, renters] = await Promise.all([PropProperty.find({ id: { $in: agreements.map(a => a.propertyId) } }).lean(), PropRenter.find({ id: { $in: agreements.map(a => a.renterId) } }).lean()]);
  return { prop: new Map(props.map(p => [p.id, p])), renter: new Map(renters.map(r => [r.id, r])) };
};
const paymentsBy = async ids => { const m = new Map(ids.map(id => [id, []])); for (const p of await PropPayment.find({ agreementId: { $in: ids } }).sort({ date: 1, _id: 1 }).lean()) (m.get(p.agreementId) || []).push(p); return m; };
// An agreement for the screens: its property, renter and account (as of `upTo`).
const agreementRow = (a, m, pays, upTo = today()) => {
  const p = m.prop.get(a.propertyId) || {}, r = m.renter.get(a.renterId) || {}, acc = P.accountOf(a, pays, upTo);
  return { ...strip(a), property: p.name || '', propertyCode: p.code || '', kind: p.kind || '', building: p.building || '', renter: r.name || '', renterNo: r.renterNo || '', phone: r.phone || '',
    duePaise: acc.duePaise, paidPaise: acc.paidPaise, pendingPaise: acc.pendingPaise, pendingCount: acc.pendingCount, oldestPendingDate: acc.oldestPendingDate, advancePaise: acc.advancePaise, deposit: acc.deposit };
};

// ---------------- Properties and renters
exports.listProperties = async (req, res) => {
  const [props, active] = await Promise.all([PropProperty.find({}).sort({ code: 1, name: 1 }).lean(), PropAgreement.find({ status: 'active' }).lean()]);
  const m = await maps(active), by = new Map(active.map(a => [a.propertyId, a])), pays = await paymentsBy(active.map(a => a.id));
  res.json({ properties: props.map(p => { const a = by.get(p.id); return { ...strip(p), agreementId: a ? a.id : '', renter: a ? (m.renter.get(a.renterId) || {}).name || '' : '', cycle: a ? a.cycle : '', rentPaise: a ? a.rentPaise : 0, advanceHeldPaise: a ? P.depositOf(a, pays.get(a.id)).heldPaise : 0, let: !!a }; }) });
};
const readProperty = b => {
  const name = text(b.name, 80); if (!name) fail('Give the property a name (for example Shop 12)');
  const kind = KINDS.includes(b.kind) ? b.kind : 'shop';
  return { code: text(b.code, 20).toUpperCase(), name, kind, building: text(b.building, 80), address: text(b.address, 200), note: text(b.note, 200) };
};
exports.createProperty = async (req, res) => {
  const v = readProperty(req.body || {});
  if (v.code && await PropProperty.exists({ code: v.code })) fail(`Code ${v.code} is already used`, 409);
  const p = (await PropProperty.create({ ...v, createdBy: req.user.username })).toObject();
  res.locals.audit = { entityId: p.id, next: v };
  res.status(201).json(strip(p));
};
exports.updateProperty = async (req, res) => {
  const p = await property404(req.params.id), b = req.body || {}, v = readProperty({ ...p, ...b });
  if (v.code && v.code !== p.code && await PropProperty.exists({ code: v.code, id: { $ne: p.id } })) fail(`Code ${v.code} is already used`, 409);
  const active = b.active === undefined ? p.active : !!b.active;
  if (!active && await PropAgreement.exists({ propertyId: p.id, status: 'active' })) fail('This property is let: close its agreement first', 409);
  const done = await PropProperty.findOneAndUpdate({ id: p.id }, { $set: { ...v, active } }, { new: true }).lean();
  res.locals.audit = { entityId: p.id, previous: { name: p.name, code: p.code, active: p.active }, next: { ...v, active } };
  res.json(strip(done));
};
exports.listRenters = async (req, res) => {
  const [renters, active] = await Promise.all([PropRenter.find({}).sort({ name: 1 }).lean(), PropAgreement.find({ status: 'active' }).select('renterId').lean()]);
  const count = new Map(); for (const a of active) count.set(a.renterId, (count.get(a.renterId) || 0) + 1);
  res.json({ renters: renters.map(r => ({ ...strip(r), agreements: count.get(r.id) || 0 })) });
};
const readRenter = b => {
  const name = text(b.name, 80); if (!name) fail('Give the renter\'s name');
  return { name, phone: b.phone ? phoneOf(b.phone) : '', address: text(b.address, 200), idProof: text(b.idProof, 80), note: text(b.note, 200) };
};
exports.createRenter = async (req, res) => {
  const v = readRenter(req.body || {});
  const r = (await PropRenter.create({ ...v, renterNo: await nextNo('propRenterSeq', 'RT'), createdBy: req.user.username })).toObject();
  res.locals.audit = { entityId: r.id, next: v };
  res.status(201).json(strip(r));
};
exports.updateRenter = async (req, res) => {
  const r = await renter404(req.params.id), b = req.body || {}, v = readRenter({ ...r, ...b });
  const active = b.active === undefined ? r.active !== false : !!b.active;   // inactive: no longer offered for new agreements, kept on record
  if (!active && await PropAgreement.exists({ renterId: r.id, status: 'active' })) fail('This renter has an active agreement: close it first', 409);
  const done = await PropRenter.findOneAndUpdate({ id: r.id }, { $set: { ...v, active } }, { new: true }).lean();
  res.locals.audit = { entityId: r.id, previous: { name: r.name, phone: r.phone, active: r.active }, next: { ...v, active } };
  res.json(strip(done));
};

// ---------------- Agreements
// GET /property/agreements?status=active|closed|all
exports.listAgreements = async (req, res) => {
  const st = String(req.query.status || 'active'), f = st === 'all' ? {} : { status: st === 'closed' ? 'closed' : 'active' };
  const list = await PropAgreement.find(f).sort({ status: 1, startDate: -1 }).lean(), m = await maps(list), pays = await paymentsBy(list.map(a => a.id));
  res.json({ agreements: list.map(a => agreementRow(a, m, pays.get(a.id))) });
};
// The opening balance of an agreement: rent that was pending before the system was used { opening: rupees, openingDate?: pending since, on or before the start date }.
const openingOf = (b, startDate) => {
  const openingPaise = money(b.opening, 'the opening balance', { zero: true }), openingDate = String(b.openingDate || '').trim();
  if (openingDate && (!isDate(openingDate) || openingDate > startDate)) fail('The opening balance date must be a valid date on or before the start date');
  return { openingPaise, openingDate: openingPaise ? openingDate : '' };
};
// POST /property/agreements { propertyId, renterId, cycle: daily|monthly, rent, maintenance?, startDate, deposit?, note? }
exports.createAgreement = async (req, res) => {
  const b = req.body || {}, p = await property404(b.propertyId), r = await renter404(b.renterId);
  if (!p.active) fail(`${p.name} is not in use`);
  if (!r.active) fail(`${r.name} is inactive`);
  const cycle = b.cycle === 'daily' ? 'daily' : b.cycle === 'monthly' ? 'monthly' : fail('Choose daily or monthly rent');
  const startDate = String(b.startDate || '').trim() || today();
  if (!isDate(startDate)) fail('The start date is not a valid date');
  if (startDate > addDays(today(), 366)) fail('The start date is more than a year ahead');
  const rentPaise = money(b.rent, 'the rent'), maintenancePaise = money(b.maintenance, 'the maintenance', { zero: true }), depositPaise = money(b.deposit, 'the deposit', { zero: true });
  const { openingPaise, openingDate } = openingOf(b, startDate);
  if (await PropAgreement.exists({ propertyId: p.id, status: 'active' })) fail(`${p.name} is already let: close that agreement first`, 409);
  let a;
  try { a = (await PropAgreement.create({ agreementNo: await nextNo('propAgreementSeq', 'AG'), propertyId: p.id, renterId: r.id, cycle, rentPaise, maintenancePaise, dueDay: Number(startDate.slice(8)), startDate, depositPaise, openingPaise, openingDate, note: text(b.note, 200), createdBy: req.user.username })).toObject(); }
  catch (e) { if (e.code === 11000) fail(`${p.name} is already let: close that agreement first`, 409); throw e; }
  res.locals.audit = { entityId: a.id, next: { agreementNo: a.agreementNo, property: p.name, renter: r.name, cycle, rentPaise, maintenancePaise, depositPaise, openingPaise, startDate } };
  res.status(201).json(strip(a));
};
// GET /property/agreements/:id?date: the agreement, its property and renter, each period with what is paid and pending, the payments and the deposit.
exports.getAgreement = async (req, res) => {
  const a = await agreement404(req.params.id), upTo = isDate(req.query.date) ? req.query.date : today(), m = await maps([a]), pays = (await paymentsBy([a.id])).get(a.id);
  const acc = P.accountOf(a, pays, upTo);
  res.json({ agreement: agreementRow(a, m, pays, upTo), property: strip(m.prop.get(a.propertyId) || {}), renter: strip(m.renter.get(a.renterId) || {}), date: upTo,
    periods: acc.periods.slice().reverse(), payments: pays.map(strip).reverse() });
};
// PUT /property/agreements/:id { deposit?, opening?, openingDate?, note?, rent?, maintenance?, startDate?, cycle?, reason? }: the deposit agreed, the opening balance and the
// note; and, by the Super Admin only with a reason, a correction of terms typed wrongly (rent, maintenance, start date, daily/monthly). Every due is worked out again from
// the corrected terms; receipts stay as they are. (A real change of rent from a later date is a new agreement.)
const TERMS = ['rentPaise', 'maintenancePaise', 'startDate', 'cycle'];
exports.updateAgreement = async (req, res) => {
  const a = await agreement404(req.params.id), b = req.body || {}, set = {};
  if (a.status !== 'active') fail('This agreement is closed', 409);
  if (b.rent !== undefined) set.rentPaise = money(b.rent, 'the rent');
  if (b.maintenance !== undefined) set.maintenancePaise = money(b.maintenance, 'the maintenance', { zero: true });
  if (b.cycle !== undefined) set.cycle = b.cycle === 'daily' ? 'daily' : b.cycle === 'monthly' ? 'monthly' : fail('Choose daily or monthly rent');
  if (b.startDate !== undefined) {
    set.startDate = String(b.startDate || '').trim();
    if (!isDate(set.startDate)) fail('The start date is not a valid date');
    if (set.startDate > addDays(today(), 366)) fail('The start date is more than a year ahead');
  }
  for (const k of TERMS) if (set[k] === a[k]) delete set[k];
  const terms = TERMS.filter(k => k in set);
  let reason = '';
  if (terms.length) {
    if (!req.user.isAdmin) fail('Only the Super Admin can correct the rent, maintenance, start date or daily/monthly', 403, { code: 'super_admin' });
    reason = reasonOf(b.reason);
    if (set.startDate) {
      set.dueDay = Number(set.startDate.slice(8));
      const early = await PropPayment.findOne({ agreementId: a.id, status: 'posted', date: { $lt: set.startDate } }).sort({ date: 1 }).lean();
      if (early) fail(`Receipt ${early.receiptNo || ''} is dated ${early.date.split('-').reverse().join('-')}, before this start date. Correct or reverse it first.`);
    }
  }
  const startDate = set.startDate || a.startDate;
  if (b.deposit !== undefined) set.depositPaise = money(b.deposit, 'the deposit', { zero: true });
  if (b.note !== undefined) set.note = text(b.note, 200);
  if (b.opening !== undefined || b.openingDate !== undefined || set.startDate) Object.assign(set, openingOf({ opening: b.opening === undefined ? a.openingPaise / 100 : b.opening, openingDate: b.openingDate === undefined ? a.openingDate : b.openingDate }, startDate));
  const done = await PropAgreement.findOneAndUpdate({ id: a.id, status: 'active' }, { $set: set }, { new: true }).lean();
  if (!done) fail('This agreement is closed', 409);
  const previous = {}; for (const k of Object.keys(set)) previous[k] = a[k];
  res.locals.audit = { entityId: a.id, previous, next: set, ...(reason ? { reason } : {}) };
  res.json(strip(done));
};
// POST /property/agreements/:id/payments { kind: rent|deposit, amount, date?, mode?, reference?, note?, requestId? }: money received (a receipt). Rent pays the oldest dues first.
exports.collect = async (req, res) => {
  const a = await agreement404(req.params.id), b = req.body || {}, kind = b.kind === 'deposit' ? 'deposit' : 'rent', requestId = text(b.requestId, 60);
  if (requestId) { const dup = await PropPayment.findOne({ requestId }).lean(); if (dup) return res.json({ ...strip(dup), duplicate: true }); }
  if (a.status !== 'active') fail('This agreement is closed', 409);
  const date = dateOf(b.date), amountPaise = money(b.amount, 'the amount'), mode = modeIn(b.mode);
  if (date < a.startDate) fail('The date is before the agreement starts');
  let p;
  try { p = (await PropPayment.create({ receiptNo: await nextNo('propReceiptSeq', 'PR'), agreementId: a.id, propertyId: a.propertyId, renterId: a.renterId, kind, date, amountPaise, mode, reference: text(b.reference, 80), note: text(b.note, 200), requestId, by: req.user.username })).toObject(); }
  catch (e) { if (e.code === 11000 && requestId) { const dup = await PropPayment.findOne({ requestId }).lean(); if (dup) return res.json({ ...strip(dup), duplicate: true }); } throw e; }
  res.locals.audit = { entityId: p.id, next: { receiptNo: p.receiptNo, agreementNo: a.agreementNo, kind, amountPaise, mode, date } };
  res.status(201).json(strip(p));
};
// POST /property/payments/:id/reverse { reason }: a wrong entry is kept, marked reversed.
exports.reversePayment = async (req, res) => {
  const p = await PropPayment.findOne({ id: String(req.params.id) }).lean() || fail('No such payment', 404), reason = reasonOf((req.body || {}).reason);
  if (p.status !== 'posted') fail('This payment is already reversed', 409);
  if (['adjust', 'damages', 'refund', 'rentback'].includes(p.kind)) fail('This is part of a move-out settlement: reopen the agreement instead', 409);
  const a = await agreement404(p.agreementId);
  if (a.status !== 'active') fail('This agreement is closed: reopen it first', 409);
  const done = await PropPayment.findOneAndUpdate({ id: p.id, status: 'posted' }, { $set: { status: 'reversed', reverseReason: reason, reversedBy: req.user.username, reversedAt: stamp() } }, { new: true }).lean();
  if (!done) fail('This payment is already reversed', 409);
  res.locals.audit = { entityId: p.id, previous: { status: 'posted' }, next: { status: 'reversed', receiptNo: p.receiptNo, amountPaise: p.amountPaise }, reason };
  res.json(strip(done));
};
// PUT /property/payments/:id { kind?: rent|deposit, amount?, date?, mode?, reference?, note?, reason }: corrects a receipt entered wrongly (rent saved as advance, or
// the wrong amount, date or mode). The receipt number stays; what it was before is kept on the receipt (edits) and in the audit log.
exports.editPayment = async (req, res) => {
  const p = await PropPayment.findOne({ id: String(req.params.id) }).lean() || fail('No such payment', 404), b = req.body || {}, reason = reasonOf(b.reason);
  if (p.status !== 'posted') fail('This payment is reversed', 409);
  if (!['rent', 'deposit'].includes(p.kind)) fail('This is part of a move-out settlement: reopen the agreement instead', 409);
  const a = await agreement404(p.agreementId);
  if (a.status !== 'active') fail('This agreement is closed: reopen it first', 409);
  const next = {
    kind: b.kind === undefined ? p.kind : b.kind === 'deposit' ? 'deposit' : b.kind === 'rent' ? 'rent' : fail('Choose Rent or Advance'),
    amountPaise: b.amount === undefined ? p.amountPaise : money(b.amount, 'the amount'),
    date: b.date === undefined ? p.date : dateOf(b.date),
    mode: b.mode === undefined ? p.mode : modeIn(b.mode),
    reference: b.reference === undefined ? p.reference : text(b.reference, 80),
    note: b.note === undefined ? p.note : text(b.note, 200) };
  if (next.date < a.startDate) fail('The date is before the agreement starts');
  if (next.date > today()) fail('The date cannot be after today');
  const previous = {}; for (const k of Object.keys(next)) if (next[k] !== p[k]) previous[k] = p[k];
  if (!Object.keys(previous).length) fail('Nothing to change');
  const set = {}; for (const k of Object.keys(previous)) set[k] = next[k];
  const done = await PropPayment.findOneAndUpdate({ id: p.id, status: 'posted', updatedAt: p.updatedAt }, { $set: set, $push: { edits: { at: stamp(), by: req.user.username, reason, previous } } }, { new: true }).lean();
  if (!done) fail('This receipt was changed by someone else just now. Open it again.', 409);
  res.locals.audit = { entityId: p.id, previous: { receiptNo: p.receiptNo, ...previous }, next: { receiptNo: p.receiptNo, ...set }, reason };
  res.json(strip(done));
};
// GET /property/payments/:id/receipt: one receipt to print, with the agreement's position after it.
exports.receipt = async (req, res) => {
  const p = await PropPayment.findOne({ id: String(req.params.id) }).lean() || fail('No such payment', 404), a = await agreement404(p.agreementId), m = await maps([a]);
  const pays = (await paymentsBy([a.id])).get(a.id), after = agreementRow(a, m, pays, p.date > today() ? p.date : today());
  res.json({ payment: strip(p), agreement: after, business: '' });
};

// GET /property/agreements/:id/settlement?date&damages: the move-out figures, before it is done.
exports.settlementPreview = async (req, res) => {
  const a = await agreement404(req.params.id), date = isDate(req.query.date) ? req.query.date : today(), damagesPaise = money(req.query.damages, 'the damages', { zero: true });
  const acc = P.accountOf({ ...a, endDate: date }, (await paymentsBy([a.id])).get(a.id), date);
  res.json({ date, ...P.settlementOf(acc, damagesPaise) });
};
// POST /property/agreements/:id/close { date, damages?, mode?, note? }: the renter moves out on `date` (the last day let). The deposit held pays the unpaid dues,
// then the damages; the rest (and any rent paid ahead) is refunded. What it does not cover the renter still owes (the agreement stays in the pending report).
exports.close = async (req, res) => {
  const a = await agreement404(req.params.id), b = req.body || {}, by = req.user.username;
  if (a.status !== 'active') fail('This agreement is already closed', 409);
  const date = dateOf(b.date, 'The move-out date'), damagesPaise = money(b.damages, 'the damages', { zero: true }), mode = modeIn(b.mode);
  if (date < a.startDate) fail('The move-out date is before the agreement starts');
  const acc = P.accountOf({ ...a, endDate: date }, (await paymentsBy([a.id])).get(a.id), date), s = P.settlementOf(acc, damagesPaise);
  const settlement = { date, ...s, note: text(b.note, 200), by, at: stamp() };
  const done = await PropAgreement.findOneAndUpdate({ id: a.id, status: 'active' }, { $set: { status: 'closed', endDate: date, settlement } }, { new: true }).lean();
  if (!done) fail('This agreement was closed just now', 409);
  const base = { agreementId: a.id, propertyId: a.propertyId, renterId: a.renterId, date, by, note: 'Move-out ' + date };
  const rows = [];
  if (s.adjustedPaise) rows.push({ ...base, kind: 'adjust', amountPaise: s.adjustedPaise, mode: '' });
  if (s.damagesFromDepositPaise) rows.push({ ...base, kind: 'damages', amountPaise: s.damagesFromDepositPaise, mode: '', note: 'Damages · ' + (text(b.note, 150) || date) });
  if (s.refundPaise) rows.push({ ...base, kind: 'refund', amountPaise: s.refundPaise, mode, receiptNo: await nextNo('propReceiptSeq', 'PR') });
  if (s.advancePaise) rows.push({ ...base, kind: 'rentback', amountPaise: s.advancePaise, mode, receiptNo: await nextNo('propReceiptSeq', 'PR') });
  if (rows.length) await PropPayment.insertMany(rows);
  res.locals.audit = { entityId: a.id, next: { status: 'closed', ...settlement } };
  res.json({ agreement: strip(done), settlement });
};
// POST /property/agreements/:id/reopen { reason }: a move-out entered wrongly: its settlement entries are reversed and the agreement is active again.
exports.reopen = async (req, res) => {
  const a = await agreement404(req.params.id), reason = reasonOf((req.body || {}).reason);
  if (a.status !== 'closed') fail('This agreement is active', 409);
  if (await PropAgreement.exists({ propertyId: a.propertyId, status: 'active' })) fail('The property is let again on another agreement', 409);
  const done = await PropAgreement.findOneAndUpdate({ id: a.id, status: 'closed' }, { $set: { status: 'active', endDate: '', settlement: null } }, { new: true }).lean();
  if (!done) fail('This agreement changed just now', 409);
  await PropPayment.updateMany({ agreementId: a.id, kind: { $in: ['adjust', 'damages', 'refund', 'rentback'] }, status: 'posted', date: a.endDate },
    { $set: { status: 'reversed', reverseReason: 'Move-out undone: ' + reason, reversedBy: req.user.username, reversedAt: stamp() } });
  res.locals.audit = { entityId: a.id, previous: { status: 'closed', settlement: a.settlement }, next: { status: 'active' }, reason };
  res.json(strip(done));
};

// ---------------- Repair expenses
exports.listExpenses = async (req, res) => {
  const { from, to } = rangeOf(req.query, 31), f = { date: { $gte: from, $lte: to } };
  if (req.query.propertyId) f.propertyId = String(req.query.propertyId);
  const rows = await PropExpense.find(f).sort({ date: -1, _id: -1 }).lean(), props = new Map((await PropProperty.find({ id: { $in: rows.map(r => r.propertyId) } }).lean()).map(p => [p.id, p]));
  const out = rows.map(r => ({ ...strip(r), property: nameOf(props.get(r.propertyId) || {}) }));
  res.json({ from, to, expenses: out, totals: { count: out.filter(r => r.status === 'posted').length, amountPaise: out.filter(r => r.status === 'posted').reduce((t, r) => t + r.amountPaise, 0) } });
};
exports.createExpense = async (req, res) => {
  const b = req.body || {}, p = await property404(b.propertyId), category = text(b.category, 40) || fail('Choose what it was for (repair, painting…)');
  const x = (await PropExpense.create({ no: await nextNo('propExpenseSeq', 'PE'), propertyId: p.id, date: dateOf(b.date), category, amountPaise: money(b.amount, 'the amount'), mode: modeIn(b.mode), paidTo: text(b.paidTo, 80), note: text(b.note, 200), by: req.user.username })).toObject();
  res.locals.audit = { entityId: x.id, next: { no: x.no, property: p.name, category, amountPaise: x.amountPaise, date: x.date } };
  res.status(201).json(strip(x));
};
exports.reverseExpense = async (req, res) => {
  const x = await PropExpense.findOne({ id: String(req.params.id) }).lean() || fail('No such expense', 404), reason = reasonOf((req.body || {}).reason);
  const done = await PropExpense.findOneAndUpdate({ id: x.id, status: 'posted' }, { $set: { status: 'reversed', reverseReason: reason, reversedBy: req.user.username, reversedAt: stamp() } }, { new: true }).lean();
  if (!done) fail('This expense is already reversed', 409);
  res.locals.audit = { entityId: x.id, previous: { status: 'posted' }, next: { status: 'reversed', no: x.no, amountPaise: x.amountPaise }, reason };
  res.json(strip(done));
};

// ---------------- Dashboard and reports
exports.dashboard = async (req, res) => {
  const t = today(), month = t.slice(0, 8) + '01';
  const [props, active, pays, exps] = await Promise.all([PropProperty.find({ active: true }).lean(), PropAgreement.find({ status: 'active' }).lean(), PropPayment.find({ status: 'posted', date: { $gte: month } }).lean(), PropExpense.find({ status: 'posted', date: { $gte: month } }).lean()]);
  const all = await paymentsBy(active.map(a => a.id)), rows = active.map(a => P.accountOf(a, all.get(a.id), t));
  const inn = p => p.kind === 'rent' || p.kind === 'deposit', sum = (xs, f = () => true) => xs.filter(f).reduce((s, x) => s + x.amountPaise, 0);
  res.json({ today: t, properties: props.length, let: active.length, vacant: props.filter(p => !active.some(a => a.propertyId === p.id)).length,
    pendingPaise: rows.reduce((s, r) => s + r.pendingPaise, 0), pendingAgreements: rows.filter(r => r.pendingPaise > 0).length, depositHeldPaise: rows.reduce((s, r) => s + r.deposit.heldPaise, 0),
    collectedTodayPaise: sum(pays, p => inn(p) && p.date === t), collectedMonthPaise: sum(pays, p => p.kind === 'rent'), depositMonthPaise: sum(pays, p => p.kind === 'deposit'), expensesMonthPaise: sum(exps) });
};
const KIND_TEXT = { rent: 'Rent', deposit: 'Advance received', adjust: 'Advance used for dues', damages: 'Damages from advance', refund: 'Advance refunded', rentback: 'Rent paid ahead returned' };
const C = (key, label, type = 'text') => ({ key, label, type });
const REPORTS = {
  // Pending: every agreement owing on the day (active, and closed ones still owing), most owed first.
  async pending(q) {
    const date = isDate(q.date) ? q.date : today(), list = await PropAgreement.find({}).lean(), m = await maps(list), pays = await paymentsBy(list.map(a => a.id));
    const rows = list.map(a => agreementRow(a, m, pays.get(a.id), date)).filter(r => r.pendingPaise > 0 && (!q.cycle || r.cycle === q.cycle))
      .sort((a, b) => b.pendingPaise - a.pendingPaise || a.property.localeCompare(b.property))
      .map(r => ({ agreementId: r.id, property: [r.propertyCode, r.property].filter(Boolean).join(' · '), renter: r.renter, phone: r.phone, cycle: r.cycle === 'daily' ? 'Daily' : 'Monthly', rentPaise: r.rentPaise + r.maintenancePaise,
        openingPaise: r.openingPaise || 0, pendingCount: r.pendingCount, since: r.oldestPendingDate, days: Math.max(0, Math.round((Date.parse(date) - Date.parse(r.oldestPendingDate)) / 864e5)), pendingPaise: r.pendingPaise, depositHeldPaise: r.deposit.heldPaise, status: r.status === 'active' ? 'Active' : 'Moved out' }));
    return { title: `Pending rent · as of ${date.split('-').reverse().join('-')}`, columns: [C('property', 'Property'), C('renter', 'Renter'), C('phone', 'Phone'), C('cycle', 'Daily / monthly'), { ...C('rentPaise', 'Rent + maintenance', 'money'), noTotal: true },
      { ...C('pendingCount', 'Days / months pending', 'num'), noTotal: true }, C('since', 'Pending since', 'date'), { ...C('days', 'Days', 'num'), noTotal: true }, C('openingPaise', 'Opening balance (in the pending)', 'money'), C('pendingPaise', 'Pending', 'money'), C('depositHeldPaise', 'Advance held', 'money'), C('status', 'Status')], rows };
  },
  // Payments: every receipt and advance movement in the range, with the renter's opening balance and what was pending after that receipt (as of its day).
  async payments(q, { from, to }) {
    const f = { date: { $gte: from, $lte: to }, status: 'posted' }; if (q.kind) f.kind = q.kind;
    const ps = await PropPayment.find(f).sort({ date: 1, receiptNo: 1, _id: 1 }).lean(), ags = await PropAgreement.find({ id: { $in: ps.map(p => p.agreementId) } }).lean(), m = await maps(ags), all = await paymentsBy(ags.map(a => a.id));
    const key = x => `${x.date}|${x.receiptNo || ''}|${x.id}`;
    const rows = ps.map(p => { const a = ags.find(x => x.id === p.agreementId) || {}, out = ['refund', 'rentback'].includes(p.kind), book = ['adjust', 'damages'].includes(p.kind);
      const pendingPaise = a.id ? P.accountOf(a, (all.get(a.id) || []).filter(x => key(x) <= key(p)), p.date).pendingPaise : 0;
      return { receiptNo: p.receiptNo, date: p.date, property: nameOf(m.prop.get(a.propertyId) || {}), renter: (m.renter.get(a.renterId) || {}).name || '', kind: KIND_TEXT[p.kind] || p.kind, mode: p.mode || '', by: p.by,
        openingPaise: a.openingPaise || 0, inPaise: !out && !book ? p.amountPaise : 0, outPaise: out ? p.amountPaise : 0, adjustedPaise: book ? p.amountPaise : 0, pendingPaise }; });
    return { title: 'Payment report', columns: [C('receiptNo', 'Receipt'), C('date', 'Date', 'date'), C('property', 'Property'), C('renter', 'Renter'), C('kind', 'For'), C('mode', 'Mode'), C('by', 'By'),
      { ...C('openingPaise', 'Opening balance', 'money'), noTotal: true }, C('inPaise', 'Received', 'money'), C('outPaise', 'Paid back', 'money'), C('adjustedPaise', 'From advance', 'money'), { ...C('pendingPaise', 'Pending after this', 'money'), noTotal: true }], rows };
  },
  // Advance (the deposit): agreed, received, used and refunded, and held, for every agreement.
  async deposits(q) {
    const list = await PropAgreement.find(q.status === 'closed' ? { status: 'closed' } : q.status === 'all' ? {} : { status: 'active' }).lean(), m = await maps(list), pays = await paymentsBy(list.map(a => a.id));
    const rows = list.map(a => { const d = P.depositOf(a, pays.get(a.id)); return { property: nameOf(m.prop.get(a.propertyId) || {}), renter: (m.renter.get(a.renterId) || {}).name || '', agreementNo: a.agreementNo, status: a.status === 'active' ? 'Active' : 'Moved out',
      agreedPaise: d.agreedPaise, receivedPaise: d.receivedPaise, toCollectPaise: d.toCollectPaise, usedPaise: d.adjustedPaise + d.damagesPaise, refundedPaise: d.refundedPaise, heldPaise: d.heldPaise }; });
    return { title: 'Advance (deposit) report', columns: [C('property', 'Property'), C('renter', 'Renter'), C('agreementNo', 'Agreement'), C('status', 'Status'), C('agreedPaise', 'Agreed', 'money'), C('receivedPaise', 'Received', 'money'),
      C('toCollectPaise', 'To collect', 'money'), C('usedPaise', 'Used (dues, damages)', 'money'), C('refundedPaise', 'Refunded', 'money'), C('heldPaise', 'Held now', 'money')], rows };
  },
  // Repair expenses in the range, by date.
  async expenses(q, { from, to }) {
    const f = { date: { $gte: from, $lte: to }, status: 'posted' }; if (q.propertyId) f.propertyId = q.propertyId;
    const xs = await PropExpense.find(f).sort({ date: 1, _id: 1 }).lean(), props = new Map((await PropProperty.find({ id: { $in: xs.map(x => x.propertyId) } }).lean()).map(p => [p.id, p]));
    return { title: 'Repair and maintenance expenses', columns: [C('no', 'No.'), C('date', 'Date', 'date'), C('property', 'Property'), C('category', 'For'), C('paidTo', 'Paid to'), C('mode', 'Mode'), C('note', 'Note'), C('amountPaise', 'Amount', 'money')],
      rows: xs.map(x => ({ no: x.no, date: x.date, property: nameOf(props.get(x.propertyId) || {}), category: x.category, paidTo: x.paidTo, mode: x.mode, note: x.note, amountPaise: x.amountPaise })) };
  },
  // Property summary: for each property in the range, the rent collected, the expenses and the net; and what is pending today.
  async summary(q, { from, to }) {
    const [props, ps, xs, ags] = await Promise.all([PropProperty.find({}).sort({ code: 1, name: 1 }).lean(), PropPayment.find({ date: { $gte: from, $lte: to }, status: 'posted' }).lean(), PropExpense.find({ date: { $gte: from, $lte: to }, status: 'posted' }).lean(), PropAgreement.find({}).lean()]);
    const pays = await paymentsBy(ags.map(a => a.id)), m = await maps(ags), t = today();
    const rows = props.map(p => { const rent = ps.filter(x => x.propertyId === p.id && x.kind === 'rent').reduce((s, x) => s + x.amountPaise, 0) - ps.filter(x => x.propertyId === p.id && x.kind === 'rentback').reduce((s, x) => s + x.amountPaise, 0)
      + ps.filter(x => x.propertyId === p.id && ['adjust', 'damages'].includes(x.kind)).reduce((s, x) => s + x.amountPaise, 0);
      const exp = xs.filter(x => x.propertyId === p.id).reduce((s, x) => s + x.amountPaise, 0), act = ags.find(a => a.propertyId === p.id && a.status === 'active');
      const pending = ags.filter(a => a.propertyId === p.id).reduce((s, a) => s + P.accountOf(a, pays.get(a.id), t).pendingPaise, 0);
      return { property: nameOf(p), kind: p.kind, renter: act ? (m.renter.get(act.renterId) || {}).name || '' : 'Vacant', collectedPaise: rent, expensesPaise: exp, netPaise: rent - exp, pendingPaise: pending }; });
    return { title: 'Property summary', columns: [C('property', 'Property'), C('kind', 'Type'), C('renter', 'Let to'), C('collectedPaise', 'Rent collected', 'money'), C('expensesPaise', 'Expenses', 'money'), C('netPaise', 'Net', 'money'), C('pendingPaise', 'Pending today', 'money')], rows };
  },
  // Renter statement: one agreement in the range: the opening balance, each due (debit) and each payment (credit), with the running balance (Debit: they owe).
  async statement(q, { from, to }) {
    if (!q.agreementId) return { title: 'Renter statement', columns: [], rows: [], note: 'Choose the agreement' };
    const a = await agreement404(q.agreementId), m = await maps([a]), pays = (await paymentsBy([a.id])).get(a.id).filter(p => p.status === 'posted'), periods = P.periodsOf(a, to);
    const ev = [...periods.map(p => ({ date: p.dueDate, no: '', particulars: p.opening ? p.label : `Rent for ${p.label}${p.maintenancePaise ? ' (with maintenance)' : ''}`, debitPaise: p.duePaise, creditPaise: 0 })),
      ...pays.filter(p => ['rent', 'adjust', 'rentback'].includes(p.kind)).map(p => ({ date: p.date, no: p.receiptNo, particulars: `${KIND_TEXT[p.kind]}${p.mode ? ' · ' + p.mode : ''}${p.reference ? ' · ' + p.reference : ''}`, debitPaise: p.kind === 'rentback' ? p.amountPaise : 0, creditPaise: p.kind === 'rentback' ? 0 : p.amountPaise }))]
      .sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : x.debitPaise ? -1 : 1));
    const opening = ev.filter(e => e.date < from).reduce((b, e) => b + e.debitPaise - e.creditPaise, 0), side = b => (b > 0 ? 'Debit' : b < 0 ? 'Credit' : '');
    let bal = opening;
    const rows = [{ no: '', date: from, particulars: 'OPENING BALANCE', debitPaise: opening > 0 ? opening : 0, creditPaise: opening < 0 ? -opening : 0, balancePaise: Math.abs(opening), side: side(opening) },
      ...ev.filter(e => e.date >= from && e.date <= to).map(e => { bal += e.debitPaise - e.creditPaise; return { ...e, balancePaise: Math.abs(bal), side: side(bal) }; })];
    const p = m.prop.get(a.propertyId) || {}, r = m.renter.get(a.renterId) || {};
    return { title: `Renter statement · ${r.name || ''} · ${nameOf(p)}`, columns: [C('no', 'Receipt'), C('date', 'Date', 'date'), C('particulars', 'Particulars'), C('debitPaise', 'Debit', 'money'), C('creditPaise', 'Credit', 'money'),
      { ...C('balancePaise', 'Balance', 'money'), noTotal: true }, C('side', 'Dr / Cr')], rows };
  }
};
const totalsOf = (columns, rows) => Object.fromEntries(columns.filter(c => ['money', 'num'].includes(c.type) && !c.noTotal).map(c => [c.key, rows.reduce((s, r) => s + (Number(r[c.key]) || 0), 0)]));
exports.report = async (req, res) => {
  const fn = REPORTS[req.params.key] || fail('No such report', 404);
  const q = Object.fromEntries(Object.entries(req.query).map(([k, v]) => [k, text(v, 60)])), range = rangeOf(req.query, 31);
  const r = await fn(q, range);
  res.json({ key: req.params.key, ...range, ...r, totals: totalsOf(r.columns, r.rows) });
};
