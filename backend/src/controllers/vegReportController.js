// Vegetables wholesale: the dashboard and the reports. Every report is { title, columns, rows, totals } so the screen shows, prints and
// exports any of them the same way. Filters: from, to, itemId, vendorId, companyId (transport), customerId, shopNo, grade, status.
const M = require('../models');
const V = require('../services/vegBook');
const S = require('../services/vegStore');
const A = require('../services/vegAccounts');
const { followUpRows } = require('../services/vegFollowUp');
const { rangeOf, text } = require('../services/vegInput');
const { today, diffDays } = require('../utils/dates');
const { fail } = require('../utils/http');

const C = (key, label, type = 'text') => ({ key, label, type });   // type: text | money | qty | date | num | pct
const sum = (rows, k) => rows.reduce((s, r) => s + (Number(r[k]) || 0), 0);
const totalsOf = (columns, rows) => Object.fromEntries(columns.filter(c => ['money', 'qty', 'num'].includes(c.type) && !c.noTotal).map(c => [c.key, sum(rows, c.key)]));
const names = async ids => new Map((await M.VegParty.find({ id: { $in: [...new Set(ids.filter(Boolean))] } }).select('id name shopNo kind place').lean()).map(p => [p.id, p]));
const unitCosts = async ids => new Map((await M.VegBatch.find({ id: { $in: [...new Set(ids.filter(Boolean))] } }).select('id costPaise inMilli itemId itemName').lean()).map(b => [b.id, b]));

const LIST = [
  ['Arrivals (counter)', [['arrivals', 'Daily arrival report'], ['vendorarrivals', 'Vendor-wise arrival report'], ['itemarrivals', 'Vegetable-wise weight and value'], ['shoparrivals', 'Shop-wise arrival report'],
    ['arrivaltrays', 'Tray and returns report'], ['vendorbills', 'Vendor-wise bill report'], ['arrivalcheck', 'Arrival data check (faults)'], ['arrivalorder', 'Arrivals in entry order (one by one)'], ['farmeritemdaily', 'Farmer-wise vegetable arrivals (day by day)'], ['farmeritemtotals', 'Farmer-wise vegetable arrivals combined over the days'], ['loadinvoices', 'Load invoice report (day by day)'], ['loadinvoicetotals', 'Load invoices combined over the days']]],
  ['Settlement', [['pattisettlement', 'Patti settlement (advance, paid, balance)'], ['vendoroutstanding', 'Vendor outstanding balance']]],
  ['Patti', [['ratefixing', 'Patti rate fixing (day by day)'], ['ratefixingtotals', 'Patti rate fixing combined over the days'], ['farmerstatus', 'Farmer Patti status'], ['keptpaidtwice', 'Kept boxes paid twice (load leftover paid on a Patti, its later sale paid on a Patti too)'], ['ownersales', 'Owner sales report (Patti details)'], ['farmerpattis', "Farmers' Pattis and what is paid"], ['splitpattis', 'Split Patti report (day by day: from whom, to whom, kg, price, amount)'], ['allpattis', 'All Pattis'], ['farmerstatement', 'Farmer statement of accounts'], ['farmersummary', 'All farmers: opening, Pattis, paid and pending to pay'], ['vyaparistatus', 'Vyapari (trader) status'], ['vyaparidaily', 'Vyapari daily status (opening, sales, collection, less, balance)'], ['vyaparibills', "Vyaparis' bills and what is received"], ['customerstatement', 'Customer statement of accounts']]],
  ['Purchase', [['purchases', 'Daily purchase and Patti'], ['vendors', 'Vendor-wise purchase and payments'], ['transport', 'Transport and consignment summary'], ['vehiclerent', 'Vehicle rent (each load: rent, paid, due, taken in the farmers\' Pattis)'], ['vehiclerentdaily', 'Vehicle rent by date'], ['quality', 'Quality rejection and shortage']]],
  ['Stock', [['stock', 'Stock on hand by vegetable and batch'], ['valuation', 'Stock valuation'], ['carryover', 'Unsold stock and carryover'], ['wastage', 'Wastage and returns'], ['allbatches', 'All stock batches (every field)']]],
  ['Sales', [['cashsales', 'Cash sales at the counter (kg, rate, amount)'], ['distribution', 'Daily distribution'], ['sales', 'Daily billing (sales invoices)'], ['receipts', 'Collection report (receipts)'], ['collections', 'Payment collection (received and paid)'], ['outstanding', 'Customer outstanding'], ['followup', 'Payment follow-up (credit limit, no money for 3+ days)'], ['stoppedbuying', 'Credit customers stopped buying (owe, no bill for over 3 days)'], ['orderbills', 'Order bills (credit, part paid, paid, and how)'], ['orderbillsdaily', 'Order bills by date (sales, credit, part paid and pending)'], ['retailbills', 'Retail bills to customers (credit, part paid, paid, and how)'], ['retailcashbills', 'Retail bills: CASH BILL (no customer name)'], ['retailbillsdaily', 'Retail bills by date (sales, credit, part paid and pending)'], ['daycashbook', 'Day cash book (retail cash, rent from retail cash, collections, cash paid out)'], ['retailsalesmode', 'Retail sales: payment mode settled (each bill: cash, UPI, bank)'], ['retailbilllist', 'Retail bills (each bill: time, customer, bill, paid, balance)']]],
  ['Trays', [['traystatement', 'Tray statement (issued, returned, balance: customers and farmers)'], ['trays', 'Outstanding trays'], ['trayledger', 'Tray ledger (with running balance)']]],
  ['Profit', [['dailysummary', 'Daily summary: sales, Patti to pay, expenses and profit'], ['margin', 'Vegetable-wise gross margin'], ['pnl', 'Daily profit and loss summary']]]
];
// only: the report keys this user may open (the front desk: the Load invoice reports); the others and empty categories are left out.
exports.list = (req, res, only) => res.json({ categories: LIST.map(([name, rs]) => ({ name, reports: rs.filter(([key]) => (!only || only.includes(key)) && !(require('../middleware/pattiGate').noPatti(req) && require('../middleware/pattiGate').PATTI_REPORTS.includes(key))).map(([key, title]) => ({ key, title })) })).filter(c => c.reports.length) });

// Sales, returns, cost of goods sold and wastage, by vegetable and by day, for a date range: the margin and profit reports share it.
async function profitBase(from, to, itemId) {
  const [invoices, returns, wastage, expenses] = await Promise.all([
    M.VegInvoice.find({ date: { $gte: from, $lte: to }, status: 'posted' }).lean(),
    M.VegReturn.find({ date: { $gte: from, $lte: to }, status: 'posted', kind: 'customer', invoiceId: { $gt: '' } }).lean(),
    M.VegWastage.find({ date: { $gte: from, $lte: to }, status: 'posted' }).lean(),
    M.VegExpense.find({ date: { $gte: from, $lte: to }, status: 'posted' }).lean()
  ]);
  const costs = await unitCosts([...invoices.flatMap(i => i.lines.flatMap(l => l.parts.map(p => p.batchId))), ...returns.flatMap(r => r.lines.map(l => l.batchId))]);
  const items = new Map(), days = new Map();
  const it = (id, name) => { if (!items.has(id)) items.set(id, { itemId: id, itemName: name, soldMilli: 0, revenuePaise: 0, returnedMilli: 0, returnsPaise: 0, cogsPaise: 0, wastageMilli: 0, wastagePaise: 0 }); return items.get(id); };
  const dy = d => { if (!days.has(d)) days.set(d, { date: d, revenuePaise: 0, otherIncomePaise: 0, returnsPaise: 0, cogsPaise: 0, wastagePaise: 0, expensesPaise: 0, taxPaise: 0 }); return days.get(d); };
  for (const i of invoices) {
    const d = dy(i.date); d.otherIncomePaise += (i.chargesPaise || 0) + (i.roundOffPaise || 0); d.taxPaise += i.taxPaise || 0;
    for (const l of i.lines) {
      const cogs = l.parts.reduce((s, p) => s + V.valueOf(costs.get(p.batchId) || {}, p.qtyMilli), 0), x = it(l.itemId, l.itemName);
      x.soldMilli += l.qtyMilli; x.revenuePaise += l.revenuePaise; x.cogsPaise += cogs; d.revenuePaise += l.revenuePaise; d.cogsPaise += cogs;
    }
  }
  for (const r of returns) for (const l of r.lines) {
    const back = V.valueOf(costs.get(l.batchId) || {}, l.qtyMilli), x = it(l.itemId, l.itemName), d = dy(r.date);
    x.returnedMilli += l.qtyMilli; x.returnsPaise += l.amountPaise; x.cogsPaise -= back; d.returnsPaise += l.amountPaise; d.cogsPaise -= back;
  }
  for (const w of wastage) { const x = it(w.itemId, w.itemName), d = dy(w.date); x.wastageMilli += w.qtyMilli; x.wastagePaise += w.costPaise; d.wastagePaise += w.costPaise; }
  for (const e of expenses) dy(e.date).expensesPaise += e.amountPaise;
  let itemRows = [...items.values()];
  if (itemId) itemRows = itemRows.filter(x => x.itemId === itemId);
  return { items: itemRows, days: [...days.values()].sort((a, b) => (a.date < b.date ? -1 : 1)) };
}

// ---- Patti and vyapari status. What each Patti (or bill) has been paid: money paid against it goes to it; the party's other payments (and goods sent
// back, or returns credited) pay the opening balance, then the oldest first. So every Patti and bill reads Unpaid, Part paid or Paid, and their balances add
// up to what the party's statement says.
const PAY = { unpaid: 'Unpaid', part: 'Part paid', paid: 'Paid' };
const payState = (amount, paid) => (amount <= 0 || paid >= amount ? 'paid' : paid > 0 ? 'part' : 'unpaid');
function allocate(debts, direct, pool, opening) {   // debts: [{ id, amountPaise }] oldest first → Map id → paid
  const paid = new Map(); let left = pool - Math.max(0, opening);
  for (const d of debts) { const own = Math.min(d.amountPaise, direct.get(d.id) || 0); left += (direct.get(d.id) || 0) - own; paid.set(d.id, own); }
  for (const d of debts) { if (left <= 0) break; const more = Math.min(left, d.amountPaise - paid.get(d.id)); if (more > 0) { paid.set(d.id, paid.get(d.id) + more); left -= more; } }
  return paid;
}
// Every confirmed Patti of these farmers (all of them when ids is null) with what is paid on it, oldest first.
async function pattisPaid(ids) {
  const f = ids ? { $in: ids } : { $exists: true };
  const [pattis, pays, rets, farmers] = await Promise.all([M.VegPatti.find({ vendorId: f, status: 'confirmed' }).sort({ date: 1, _id: 1 }).lean(),
    M.VegPayment.find({ partyId: f, kind: 'out', status: 'posted' }).lean(), M.VegReturn.find({ partyId: f, kind: 'vendor', status: 'posted' }).lean(), M.VegParty.find({ kind: 'supplier', ...(ids ? { id: f } : {}) }).lean()]);
  const out = new Map();
  for (const v of farmers) {
    const mine = pattis.filter(p => p.vendorId === v.id), direct = new Map(); let pool = 0;
    for (const x of [...pays.filter(p => p.partyId === v.id), ...rets.filter(r => r.partyId === v.id)]) { if (x.pattiId && mine.some(p => p.id === x.pattiId)) direct.set(x.pattiId, (direct.get(x.pattiId) || 0) + x.amountPaise); else pool += x.amountPaise; }
    const paid = allocate(mine.map(p => ({ id: p.id, amountPaise: (p.figures || {}).netPayablePaise || 0 })), direct, pool, v.openingBalancePaise || 0);
    for (const p of mine) out.set(p.id, { patti: p, paidPaise: paid.get(p.id) || 0 });
  }
  return { list: pattis.map(p => ({ ...out.get(p.id) })).filter(x => x.patti), farmers };
}
// Every posted bill of these customers with what is received on it, oldest first.
async function billsPaid(ids) {
  const f = ids ? { $in: ids } : { $gt: '' };
  const [bills, pays, rets, customers] = await Promise.all([M.VegInvoice.find({ customerId: f, status: 'posted' }).sort({ date: 1, _id: 1 }).lean(),
    M.VegPayment.find({ partyId: f, kind: 'in', status: 'posted' }).lean(), M.VegReturn.find({ partyId: f, kind: 'customer', status: 'posted' }).lean(), M.VegParty.find({ kind: 'customer', ...(ids ? { id: f } : {}) }).lean()]);
  const out = [];
  for (const c of customers) {
    const mine = bills.filter(b => b.customerId === c.id), direct = new Map(); let pool = 0;
    for (const x of [...pays.filter(p => p.partyId === c.id), ...rets.filter(r => r.partyId === c.id)]) { if (x.invoiceId && mine.some(b => b.id === x.invoiceId)) direct.set(x.invoiceId, (direct.get(x.invoiceId) || 0) + x.amountPaise); else pool += x.amountPaise; }
    const paid = allocate(mine.map(b => ({ id: b.id, amountPaise: b.totalPaise })), direct, pool, c.openingBalancePaise || 0);
    for (const b of mine) out.push({ bill: b, paidPaise: paid.get(b.id) || 0 });
  }
  return { list: out.sort((a, b) => (a.bill.date < b.bill.date ? -1 : a.bill.date > b.bill.date ? 1 : 0)), customers };
}
// A Patti's deductions by kind: commission, then the vendor expenses by their label (freight, cooly, koni, postage, cotton box; anything else is the "Advance" column, which was "Others").
function deductionsOf(p) {
  const d = { commissionPaise: 0, freightPaise: 0, coolyPaise: 0, koniPaise: 0, postagePaise: 0, cottonBoxPaise: 0, otherDedPaise: 0 };
  for (const c of p.charges || []) {
    if (c.type === 'commission') d.commissionPaise += c.amountPaise;
    else if (c.type === 'vendor_expense') { const l = String(c.label || '').toLowerCase(); d[/^freight/.test(l) ? 'freightPaise' : /^coo?ly/.test(l) ? 'coolyPaise' : /^koni/.test(l) ? 'koniPaise' : /^post/.test(l) ? 'postagePaise' : /^cotton/.test(l) ? 'cottonBoxPaise' : 'otherDedPaise'] += c.amountPaise; }
  }
  return d;
}
const pattiKind = p => (p.wasteOf ? 'Unsold, written off' : p.source === 'sales' ? 'From sales' : 'Bought');
const daysSince = d => (d ? Math.max(0, diffDays(d, today())) : 0);
const pattiRow = (p, paidPaise, farmer) => { const fg = p.figures || {}, net = fg.netPayablePaise || 0;
  return { vendorId: p.vendorId, date: p.date, pattiNo: p.pattiNo, farmer: farmer ? farmer.name : '', code: farmer ? farmer.shopNo : '', kind: pattiKind(p), kgMilli: fg.receivedMilli || 0, bags: (p.lines || []).reduce((t, l) => t + (l.trays || 0), 0), boxes: (p.lines || []).reduce((t, l) => t + (l.boxes || 0), 0), goodsPaise: fg.goodsPaise || 0,
    ...deductionsOf(p), netPaise: net, paidPaise, balancePaise: net - paidPaise, status: PAY[payState(net, paidPaise)], days: net > paidPaise ? daysSince(p.date) : 0 }; };
const payFilter = q => (['unpaid', 'part', 'paid'].includes(q.status) ? PAY[q.status] : '');

// ---- Arrivals entered at the counter: one row per vegetable line, with its bill and settlement, for the arrival reports. q: vendorId, itemId, customerId,
// shopNo, status (draft | submitted | approved | billed | discarded; by default everything but drafts and discarded). Dated by the arrival's date.
const ENTRY_STATUSES = ['draft', 'submitted', 'approved', 'billed', 'discarded'];
async function arrivalRows(q, { from, to }) {
  const f = { entryStatus: { $ne: '' }, date: { $gte: from, $lte: to } };
  if (q.vendorId) f.vendorId = q.vendorId;
  const st = ENTRY_STATUSES.includes(q.status) ? q.status : '';
  if (st === 'discarded') f.status = 'cancelled'; else { f.status = { $ne: 'cancelled' }; f.entryStatus = st ? (st === 'billed' ? { $in: ['approved', 'billed'] } : st) : { $nin: ['', 'draft'] }; }
  const list = await M.VegArrival.find(f).sort({ date: 1, _id: 1 }).lean(), n = await names(list.flatMap(a => [a.vendorId, ...a.lines.map(l => l.customerId)]));
  const shop = String(q.shopNo || '').toUpperCase(), area = String(q.area || '').trim().toUpperCase();   // area: the farmer's place, as in the arrival register's By area
  return list.flatMap(a => a.lines.map((l, li) => {
    const v = n.get(a.vendorId) || {}, c = n.get(l.customerId) || {}, acc = l.qtyMilli - (l.rejectedMilli || 0);
    const billed = l.billStatus === 'billed', billedValue = billed ? V.lineAmount(l.billedMilli, l.billedRatePaise) + V.lineAmount(l.rejectedBilledMilli || 0, l.rejectedRatePaise || 0) : 0;
    return { arrivalId: a.id, date: a.date, time: a.time, no: a.no, vendorId: a.vendorId, vendor: v.name || '', code: v.shopNo || '', area: String(v.place || '').trim(), itemId: l.itemId, item: l.itemName, qtyMilli: l.qtyMilli, rejectedMilli: l.rejectedMilli || 0,
      acceptedMilli: acc, ratePaise: l.ratePaise || 0, valuePaise: V.lineAmount(l.qtyMilli, l.ratePaise || 0), customerId: l.customerId, shopNo: l.shopNo || c.shopNo || '', buyer: c.name || '', trays: l.trays || 0, bags: l.bags || 0,
      traysIssued: l.traysIssued || 0, withCustomer: (l.traysIssued || 0) - (l.returnsCount || 0), returnsCount: l.returnsCount || 0, netTrays: Math.max(0, (l.trays || 0) - (l.returnsCount || 0)), quality: l.quality ? l.quality[0].toUpperCase() + l.quality.slice(1) : '', remarks: l.remarks || '',
      status: a.status === 'cancelled' ? 'Discarded' : billed ? 'Billed' : l.billStatus === 'not_billed' ? 'Not billed (rejected)' : l.billStatus === 'in_patti' ? 'In Patti (unsold, bought as stock)' : a.entryStatus[0].toUpperCase() + a.entryStatus.slice(1),
      billed, invoiceId: l.invoiceId || '', invoiceNo: l.invoiceNo || '', billedMilli: billed ? (l.billedMilli || 0) + (l.rejectedBilledMilli || 0) : 0, billedRatePaise: billed ? l.billedRatePaise || 0 : 0, billedValuePaise: billedValue, by: a.createdBy, enteredAt: a.createdAt ? new Date(a.createdAt).toISOString() : '', lineNo: li + 1, seq: String(a._id) };
  })).filter(x => (!q.itemId || x.itemId === q.itemId) && (!q.customerId || x.customerId === q.customerId) && (!shop || x.shopNo === shop) && (st !== 'billed' || x.billed) && (!area || x.area.toUpperCase() === area));
}
// Load invoice lines in the dates (deleted ones left out), oldest first, with the farmer's code and name; filtered by farmer, vegetable and quality.
async function loadInvoiceRows(q, { from, to }) {
  const list = await M.VegLoadInvoice.find({ date: { $gte: from, $lte: to }, status: 'posted' }).sort({ date: 1, _id: 1 }).lean(), n = await names(list.flatMap(x => x.lines.map(l => l.vendorId)));
  const LI = require('./vegLoadInvoiceController'); await LI.withUnlinked(list);   // what each line has left (pending stock), as on Load stock
  return list.flatMap(x => x.lines.map((l, i) => { const v = n.get(l.vendorId) || {}, left = LI.leftOf(l); return { leftBoxes: left.boxes, leftBags: left.bags, leftKgMilli: left.kgMilli || 0, invoiceId: x.id, date: x.date, no: x.no, loadNo: x.loadNo || '', vehicle: x.vehicle || '', line: i + 1, vendorId: l.vendorId, code: v.shopNo || '', vendor: v.name || '',
    itemId: l.itemId, item: l.itemName, grade: l.grade || '', boxesText: l.boxesText, boxes: l.boxes, bagsText: l.bagsText || '', bags: l.bags || 0, kgMilli: l.kgMilli || 0, sp: (l.spPaise || 0) / 100, spPaise: l.spPaise || 0, remarks: l.remarks || '', by: x.by }; }))
    .filter(r => (!q.vendorId || r.vendorId === q.vendorId) && (!q.itemId || r.itemId === q.itemId) && (!q.grade || r.grade === q.grade));
}
// Patti rate fixing, day by day: each sale date's farmers and vegetables as on the rate fixing sheet: kg sold, sale value and average rate, and once fixed the
// Patti, its weight and rate 1 (and 2) and the Patti amount; rows not fixed yet say so. Filtered by farmer and vegetable. At most 3 months (each day is worked out).
async function rateFixingRows(q, { from, to }) {
  if (diffDays(from, to) > 92) fail('Choose at most 3 months for the Patti rate fixing report');
  const day = require('./vegDaySheetController').rateFixingDay, out = [];
  for (let d = from; d <= to; d = require('../utils/dates').addDays(d, 1)) {
    const r = await day(d);
    for (const x of [...r.rows, ...r.fixed]) {
      const fixedRow = x.source === 'fixed', pattiPaise = fixedRow ? V.lineAmount(x.qty1Milli || 0, x.rate1Paise || 0) + V.lineAmount(x.qty2Milli || 0, x.rate2Paise || 0) : 0;
      out.push({ date: d, vendorId: x.vendorId, code: x.farmerCode || '', vendor: x.farmer || '', itemId: x.itemId, item: x.itemName, qtyMilli: x.qtyMilli || 0, valuePaise: x.valuePaise || 0, avgRatePaise: x.avgRatePaise || 0, boxes: x.boxes || 0,
        status: fixedRow ? 'Fixed' : 'Waiting for Patti', pattiNo: x.pattiNo || '', qty1Milli: fixedRow ? x.qty1Milli || 0 : 0, rate1Paise: fixedRow ? x.rate1Paise || 0 : 0, qty2Milli: fixedRow ? x.qty2Milli || 0 : 0, rate2Paise: fixedRow ? x.rate2Paise || 0 : 0,
        pattiPaise, diffPaise: fixedRow ? pattiPaise - (x.valuePaise || 0) : 0 });
    }
  }
  return out.filter(x => (!q.vendorId || x.vendorId === q.vendorId) && (!q.itemId || x.itemId === q.itemId) && (!q.status || (q.status === 'fixed' ? x.status === 'Fixed' : x.status !== 'Fixed')));
}
// Groups arrival rows by a key, adding up the weights, values, trays and returns.
function groupArrivals(rows, keyOf, head) {
  const m = new Map();
  for (const x of rows) {
    const k = keyOf(x);
    if (!m.has(k)) m.set(k, { ...head(x), arrivals: new Set(), lines: 0, qtyMilli: 0, rejectedMilli: 0, acceptedMilli: 0, valuePaise: 0, billedMilli: 0, billedValuePaise: 0, trays: 0, bags: 0, traysIssued: 0, returnsCount: 0, withCustomer: 0, netTrays: 0 });
    const g = m.get(k);
    g.arrivals.add(x.arrivalId); g.lines++;
    for (const f of ['qtyMilli', 'rejectedMilli', 'acceptedMilli', 'valuePaise', 'billedMilli', 'billedValuePaise', 'trays', 'bags', 'traysIssued', 'returnsCount', 'withCustomer', 'netTrays']) g[f] += x[f] || 0;
  }
  return [...m.values()].map(g => ({ ...g, arrivals: g.arrivals.size }));
}
const avgRate = (paise, milli) => (milli > 0 ? Math.round(paise * 1000 / milli) : 0);
// Arrival lines grouped by farmer and vegetable (and by day when daily): kg, rejected, accepted, value, average price, billed and trays.
function farmerItem(rows, daily) {
  const days = new Map();
  for (const x of rows) { const k = [x.vendorId, x.itemId].join('|'); if (!days.has(k)) days.set(k, new Set()); days.get(k).add(x.date); }
  const out = groupArrivals(rows, x => [daily ? x.date : '', x.vendorId, x.itemId].join('|'), x => ({ date: daily ? x.date : '', vendorId: x.vendorId, code: x.code, vendor: x.vendor, itemId: x.itemId, item: x.item }))
    .map(g => ({ ...g, days: days.get([g.vendorId, g.itemId].join('|')).size, avgRatePaise: avgRate(g.valuePaise, g.qtyMilli) }))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0) || String(a.code || a.vendor).localeCompare(String(b.code || b.vendor), undefined, { numeric: true }) || a.item.localeCompare(b.item));
  const cols = [C('code', 'Code'), C('vendor', 'Farmer'), C('item', 'Vegetable'), C('arrivals', 'Arrivals', 'num'), C('qtyMilli', 'Kg', 'qty'), C('rejectedMilli', 'Rejected kg', 'qty'), C('acceptedMilli', 'Accepted kg', 'qty'),
    { ...C('avgRatePaise', 'Average price / kg', 'money'), noTotal: true }, C('valuePaise', 'Value', 'money'), C('billedMilli', 'Billed kg', 'qty'), C('billedValuePaise', 'Billed value', 'money'), C('trays', 'Boxes', 'num'), C('bags', 'Bags', 'num'), C('traysIssued', 'Trays issued', 'num'), C('returnsCount', 'Trays returned', 'num'), C('withCustomer', 'Trays with customer', 'num')];
  return daily ? { title: 'Farmer-wise vegetable arrivals', columns: [C('date', 'Date', 'date'), ...cols], rows: out }
    : { title: 'Farmer-wise vegetable arrivals combined', columns: [...cols.slice(0, 3), { ...C('days', 'Days', 'num'), noTotal: true }, ...cols.slice(3)], rows: out };
}

// Arrival data check: every arrival in the dates, its lines matched against their bills, stock batches and Pattis. One row per fault found.
async function arrivalFaults(q, { from, to }) {
  const f = { entryStatus: { $ne: '' }, date: { $gte: from, $lte: to } };
  if (q.vendorId) f.vendorId = q.vendorId;
  const list = await M.VegArrival.find(f).sort({ date: 1, _id: 1 }).lean();
  const ids = list.map(a => a.id), lineIds = list.flatMap(a => a.lines.map(l => l.invoiceId)).filter(x => x && !x.startsWith('claim'));
  const [invs, bts, n] = await Promise.all([
    M.VegInvoice.find({ $or: [{ 'arrivalLines.arrivalId': { $in: ids } }, { id: { $in: lineIds } }] }).select('id invoiceNo status arrivalLines').lean(),
    M.VegBatch.find({ $or: [{ arrivalId: { $in: ids } }, { id: { $in: list.flatMap(a => a.lines.flatMap(l => [l.batchId, l.rejectedBatchId])).filter(Boolean) } }] }).select('id batchNo arrivalId lineId status availableMilli inMilli source').lean(),
    names(list.map(a => a.vendorId))]);
  const inv = new Map(invs.map(i => [i.id, i])), bt = new Map(bts.map(b => [b.id, b]));
  const moved = new Map((await M.VegMove.aggregate([{ $match: { batchId: { $in: bts.map(b => b.id) } } }, { $group: { _id: '$batchId', q: { $sum: '$qtyMilli' } } }])).map(m => [m._id, m.q]));
  const kept = [...new Set(list.flatMap(a => a.lines.map(l => l.paidPattiId)).filter(Boolean))];
  const pattis = new Map((kept.length ? await M.VegPatti.find({ id: { $in: kept } }).select('id pattiNo status').lean() : []).map(p => [p.id, p]));
  const billedOn = new Map();   // arrival|line -> posted bills listing it
  for (const i of invs) if (i.status === 'posted') for (const r of i.arrivalLines || []) { const k = r.arrivalId + '|' + r.lineId; billedOn.set(k, [...(billedOn.get(k) || []), i]); }
  const rows = [];
  for (const a of list) {
    const v = n.get(a.vendorId) || {}, live = a.status !== 'cancelled', approved = ['approved', 'billed'].includes(a.entryStatus);
    const add = (l, problem, detail) => rows.push({ arrivalId: a.id, date: a.date, no: a.no, code: v.shopNo || '', vendor: v.name || '', item: l ? l.itemName : '(whole arrival)',
      arrivalState: live ? a.entryStatus[0].toUpperCase() + a.entryStatus.slice(1) : 'Deleted', problem, detail });
    for (const l of a.lines) {
      const acc = l.qtyMilli - (l.rejectedMilli || 0), on = billedOn.get(a.id + '|' + l.lineId) || [], b = l.batchId ? bt.get(l.batchId) : null;
      if (on.length > 1) add(l, 'Billed twice', 'On ' + on.map(i => i.invoiceNo).join(', '));
      if (!live) {
        if (on.length) add(l, 'Deleted arrival still billed', 'On ' + on.map(i => i.invoiceNo).join(', '));
        continue;
      }
      if (approved && acc > 0 && !l.batchId) add(l, 'No stock batch', `${V.qtyText(acc)} kg accepted, no batch made`);
      if (l.batchId && !b) add(l, 'Stock batch missing', 'Batch ' + l.batchId + ' not found');
      if (b && b.status === 'cancelled') add(l, 'Stock batch cancelled', 'Batch ' + b.batchNo + ' is cancelled while the arrival stands');
      if (!approved && l.batchId && b && b.status === 'open') add(l, 'Stock before approval', 'Batch ' + b.batchNo + ' is open but the arrival is ' + a.entryStatus);
      if (l.billStatus === 'claiming') add(l, 'Stuck in billing', 'A bill was started and not finished: the line cannot be billed');
      if (l.billStatus === 'billed') {
        const i = inv.get(l.invoiceId);
        if (!i) add(l, 'Billed, but the bill is missing', 'Bill ' + (l.invoiceNo || l.invoiceId || '?') + ' not found');
        else if (i.status !== 'posted') add(l, 'Billed, but the bill is deleted', 'Bill ' + i.invoiceNo + ' is ' + i.status + ': the line should be back in Billing');
        else if (!(i.arrivalLines || []).some(r => r.arrivalId === a.id && r.lineId === l.lineId)) add(l, 'The bill does not list this line', 'Bill ' + i.invoiceNo);
      }
      if (!l.billStatus && on.length) add(l, 'Billed, but shows not billed', 'On ' + on.map(i => i.invoiceNo).join(', ') + ': could be billed again');
      if (l.paidPattiId) { const p = pattis.get(l.paidPattiId); if (!p || p.status !== 'confirmed') add(l, 'Waits for a deleted Patti', 'Patti ' + (p ? p.pattiNo : l.paidPattiId)); }
      if ((l.retailSoldMilli || 0) > acc) add(l, 'Sold more than accepted', `Retail sold ${V.qtyText(l.retailSoldMilli)} kg of ${V.qtyText(acc)} kg`);
    }
    if (live && a.entryStatus === 'billed' && a.lines.some(l => !['billed', 'not_billed', 'in_patti'].includes(l.billStatus))) add(null, 'Marked billed, a line is not', a.lines.filter(l => !['billed', 'not_billed', 'in_patti'].includes(l.billStatus)).map(l => l.itemName).join(', '));
    // Its stock batches: what is left must add up to their movements; a deleted arrival keeps none.
    for (const b of bts.filter(x => x.arrivalId === a.id)) {
      if (b.status === 'open' && (moved.get(b.id) || 0) !== b.availableMilli) add(null, 'Stock does not add up', `Batch ${b.batchNo}: left ${V.qtyText(b.availableMilli)} kg, movements give ${V.qtyText(moved.get(b.id) || 0)} kg`);
      if (b.status === 'open' && b.availableMilli < 0) add(null, 'Stock below zero', `Batch ${b.batchNo}: ${V.qtyText(b.availableMilli)} kg`);
      if (!live && b.status === 'open' && b.availableMilli > 0 && b.source === 'arrival') add(null, 'Deleted arrival still has stock', `Batch ${b.batchNo}: ${V.qtyText(b.availableMilli)} kg`);
    }
  }
  return { rows, checked: list.length };
}

// Order bills (Sales → Order bill) and Retail bills: the bills of one kind in the dates, and the same day by day.
const KINDS = { order: { flag: 'orderBill', note: /^Order bill/, title: 'Order bills' }, retail: { flag: 'retailBill', note: /^Retail bill/, title: 'Retail bills' } };
// The shop's CASH BILL customer (a Retail bill or a cash sale with no customer name), or null while there is none.
const cashBillCustomer = () => M.VegParty.findOne({ kind: 'customer', shopNo: 'CASH' }).select('id').lean();
// opts.cash: true → only the CASH BILL bills, false → all but them, undefined → every bill.
async function kindBills(KIND, q, { from, to }, opts = {}) {
  const f = { status: 'posted', date: { $gte: from, $lte: to }, $or: [{ [KIND.flag]: true }, { note: KIND.note }] }; if (q.customerId) f.customerId = q.customerId;
  // Retail bills: every CASH BILL bill (no customer name) counts, wherever it was made (the Retail bill, or Billing of an arrival line with no buyer).
  const cash = KIND === KINDS.retail || opts.cash !== undefined ? await cashBillCustomer() : null;
  if (KIND === KINDS.retail && cash) f.$or.push({ customerId: cash.id });
  if (opts.cash !== undefined) {
    if (opts.cash) { if (!cash || (q.customerId && q.customerId !== cash.id)) return { title: KIND.title + ': CASH BILL', columns: kindColumns, rows: [] }; f.customerId = cash.id; }
    else if (cash && !q.customerId) f.customerId = { $ne: cash.id };
    else if (cash && q.customerId === cash.id) return { title: KIND.title + ' to customers', columns: kindColumns, rows: [] };
  }
  const bills = await M.VegInvoice.find(f).sort({ date: 1, _id: 1 }).lean(), ids = [...new Set(bills.map(b => b.customerId))];
  const { list, customers } = ids.length ? await billsPaid(ids) : { list: [], customers: [] }, paidOf = new Map(list.map(x => [x.bill.id, x.paidPaise])), cm = new Map(customers.map(c => [c.id, c])), want = payFilter(q);
  const pays = bills.length ? await M.VegPayment.find({ invoiceId: { $in: bills.map(b => b.id) }, kind: 'in', status: 'posted', mode: { $ne: 'deduction' } }).select('invoiceId mode amountPaise').lean() : [];
  const MODE = { cash: 'Cash', upi: 'UPI', bank: 'Bank', other: 'Other' };
  const rows = bills.map(b => { const c = cm.get(b.customerId) || {}, paid = paidOf.get(b.id) || 0, modes = [...new Set(pays.filter(p => p.invoiceId === b.id).map(p => MODE[p.mode] || p.mode))];
    return { id: b.id, date: b.date, invoiceNo: b.invoiceNo, shop: c.shopNo || '', customer: c.name || '', vegetables: b.lines.map(l => (l.byBox ? `${l.itemName} ${Math.round(l.qtyMilli / 1000)} box @ ${l.ratePaise / 100}/box` : `${l.itemName} ${V.qtyText(l.qtyMilli)} kg @ ${l.ratePaise / 100}`)).join(', '),
      kgMilli: b.lines.reduce((s, l) => s + (l.byBox ? 0 : l.qtyMilli), 0), boxes: b.lines.reduce((s, l) => s + (l.byBox ? Math.round(l.qtyMilli / 1000) : 0), 0),   // a line sold by the box adds to the boxes, not the kg
      amountPaise: b.totalPaise, paidPaise: paid, balancePaise: Math.max(0, b.totalPaise - paid), status: paid <= 0 ? 'Credit' : paid >= b.totalPaise ? 'Paid' : 'Part paid', paidBy: modes.join(' + '), days: b.totalPaise > paid ? daysSince(b.date) : 0 }; })
    .filter(r => !want || r.status === want || (want === 'Unpaid' && r.status === 'Credit'));
  return { title: KIND.title + (opts.cash === true ? ': CASH BILL' : opts.cash === false ? ' to customers' : ''), columns: kindColumns, rows };
}
const kindColumns = [C('date', 'Date', 'date'), C('invoiceNo', 'Bill'), C('shop', 'Shop'), C('customer', 'Customer'), C('vegetables', 'Order'), C('kgMilli', 'Kg', 'qty'), C('boxes', 'Boxes', 'num'), C('amountPaise', 'Amount', 'money'),
  C('paidPaise', 'Received', 'money'), C('balancePaise', 'Balance', 'money'), C('status', 'Payment'), C('paidBy', 'Paid by'), { ...C('days', 'Days unpaid', 'num'), noTotal: true }];
// Order bills day by day, to check each date: the bills, kg, sales and the average price, what was received (cash / UPI / bank), the credit bills (nothing paid: how many and how much) and the
// part paid ones (how many, how much is pending), the paid ones, and the total still pending.
async function kindDaily(KIND, q, range) {
  const rows = (await kindBills(KIND, { customerId: q.customerId }, range)).rows, ids = rows.map(r => r.id), by = new Map();
  const cash = KIND === KINDS.retail ? await cashBillCustomer() : null, cashIds = new Set(cash ? (await M.VegInvoice.find({ id: { $in: ids }, customerId: cash.id }).select('id').lean()).map(i => i.id) : []);
  const pays = ids.length ? await M.VegPayment.find({ invoiceId: { $in: ids }, kind: 'in', status: 'posted', mode: { $ne: 'deduction' } }).select('invoiceId mode amountPaise').lean() : [], dateOf = new Map(rows.map(r => [r.id, r.date]));
  const day = d => { if (!by.has(d)) by.set(d, { date: d, bills: 0, kgMilli: 0, salesPaise: 0, avgRatePaise: 0, receivedPaise: 0, cashPaise: 0, upiPaise: 0, bankPaise: 0, otherPaise: 0, creditBills: 0, creditPaise: 0, partBills: 0, partPendingPaise: 0, paidBills: 0, pendingPaise: 0, cashBills: 0, cashBillPaise: 0, cashBillPendingPaise: 0 }); return by.get(d); };
  for (const r of rows) { const d = day(r.date); d.bills++; if (cashIds.has(r.id)) { d.cashBills++; d.cashBillPaise += r.amountPaise; d.cashBillPendingPaise += r.balancePaise; } d.kgMilli += r.kgMilli; d.salesPaise += r.amountPaise; d.receivedPaise += r.paidPaise; d.pendingPaise += r.balancePaise;
    if (r.status === 'Credit') { d.creditBills++; d.creditPaise += r.amountPaise; } else if (r.status === 'Part paid') { d.partBills++; d.partPendingPaise += r.balancePaise; } else d.paidBills++; }
  for (const p of pays) { const d = day(dateOf.get(p.invoiceId)); if (p.mode === 'cash') d.cashPaise += p.amountPaise; else if (p.mode === 'upi') d.upiPaise += p.amountPaise; else if (p.mode === 'bank') d.bankPaise += p.amountPaise; else d.otherPaise += p.amountPaise; }
  const out = [...by.values()].sort((a, b) => (a.date < b.date ? -1 : 1)).map(d => ({ ...d, avgRatePaise: d.kgMilli ? Math.round(d.salesPaise * 1000 / d.kgMilli) : 0 }));
  return { title: KIND.title + ' by date', columns: [C('date', 'Date', 'date'), C('bills', 'Bills', 'num'), C('kgMilli', 'Kg', 'qty'), C('salesPaise', 'Sales', 'money'), { ...C('avgRatePaise', 'Avg price ₹/kg', 'money'), noTotal: true },
    C('receivedPaise', 'Received', 'money'), C('cashPaise', 'Cash', 'money'), C('upiPaise', 'UPI', 'money'), C('bankPaise', 'Bank', 'money'), C('otherPaise', 'Other', 'money'), C('creditBills', 'Credit bills', 'num'), C('creditPaise', 'Credit ₹ (nothing paid)', 'money'),
    C('partBills', 'Part paid bills', 'num'), C('partPendingPaise', 'Part paid: pending ₹', 'money'), C('paidBills', 'Paid bills', 'num'), C('pendingPaise', 'Total pending ₹', 'money'),
    // Retail bills: the CASH BILL ones (no customer name) counted on their own too.
    // CASH BILL unpaid: a CASH BILL is paid when made, so this is ₹0; anything here is a cash sale still to be received (Dues: CASH BILL, Receive).
    ...(KIND === KINDS.retail ? [C('cashBills', 'CASH BILL bills', 'num'), C('cashBillPaise', 'CASH BILL ₹', 'money'), C('cashBillPendingPaise', 'CASH BILL unpaid ₹', 'money')] : [])], rows: out };
}

const REPORTS = {
  // Kept boxes paid twice: a load line's leftover (still unsold) was paid to the farmer on a Patti, and a box or bag of it sold afterwards was also paid as the
  // farmer's sale on a Patti (before such sales were kept off the farmer's Pattis). One row per such sale, with the Patti that paid the leftover and the
  // Patti that paid the sale again: correct that Patti (take the sale off it) so the farmer is paid once. All dates (the dates chosen are not used).
  async keptpaidtwice() {
    const loads = await M.VegLoadInvoice.find({ status: 'posted', 'lines.leftPattiId': { $nin: ['', null] } }).lean(), rows = [];
    const pattiIds = new Set(loads.flatMap(x => x.lines.map(l => l.leftPattiId)).filter(Boolean)), pattis = new Map();
    const pattiOf = async id => { if (!id || String(id).startsWith('claim')) return null; if (!pattis.has(id)) pattis.set(id, await M.VegPatti.findOne({ id }).select('id pattiNo date status createdAt history').lean()); return pattis.get(id); };
    for (const id of pattiIds) await pattiOf(id);
    const party = await names(loads.flatMap(x => x.lines.map(l => l.vendorId)));
    for (const ld of loads) for (const l of ld.lines) {
      const kept = await pattiOf(l.leftPattiId);
      if (!kept || kept.status !== 'confirmed') continue;
      const added = (kept.history || []).filter(h => String(h.reason || '').startsWith('Added load leftover') && String(h.reason).includes(`(${ld.no})`)).map(h => h.at).filter(Boolean).sort().pop();
      const since = new Date(added || kept.createdAt);
      const base = { load: ld.no + (ld.loadNo ? ' · ' + ld.loadNo : ''), loadDate: ld.date, code: (party.get(l.vendorId) || {}).shopNo || '', vendor: (party.get(l.vendorId) || {}).name || '', item: l.itemName, keptPatti: kept.pattiNo };
      const add = async (paidId, r) => { const p2 = await pattiOf(paidId); if (p2 && p2.status === 'confirmed') rows.push({ ...base, ...r, paidPatti: p2.pattiNo, paidPattiDate: p2.date }); };
      // Retail bill lines sold from the load line after its leftover was paid, in a Patti as the farmer's sale.
      const days = await M.VegDaySale.find({ status: 'open', loadId: ld.id, loadLineId: l.lineId, pattiId: { $nin: ['', null] }, $or: [{ keptPattiId: kept.id }, { createdAt: { $gt: since } }] }).lean();
      const invNo = new Map((await M.VegInvoice.find({ id: { $in: [...new Set(days.map(d => d.invoiceId).filter(Boolean))] } }).select('id invoiceNo').lean()).map(i => [i.id, i.invoiceNo]));
      for (const d of days) await add(d.pattiId, { saleDate: d.date, sale: invNo.get(d.invoiceId) || 'Retail bill', boxes: d.boxes || 0, bags: d.bags || 0, qtyMilli: d.qtyMilli || 0, amountPaise: d.amountPaise || 0 });
      // Arrival lines from the load line entered after its leftover was paid: their sale on a bill (or the line paid whole) in a Patti.
      const arrs = await M.VegArrival.find({ status: { $ne: 'cancelled' }, lines: { $elemMatch: { loadId: ld.id, loadLineId: l.lineId } } }).lean();
      for (const a of arrs) for (const al of a.lines.filter(x => x.loadId === ld.id && x.loadLineId === l.lineId && (x.keptPattiId === kept.id || new Date(a.createdAt) > since))) {
        const what = { saleDate: a.date, sale: 'Arrival ' + a.no, boxes: al.trays || 0, bags: al.bags || 0 };
        if (al.paidPattiId) { await add(al.paidPattiId, { ...what, qtyMilli: al.qtyMilli - (al.rejectedMilli || 0), amountPaise: V.lineAmount(al.qtyMilli - (al.rejectedMilli || 0), al.ratePaise || 0) }); continue; }
        const bids = [al.batchId, al.rejectedBatchId].filter(Boolean);
        if (!bids.length) continue;
        for (const inv of await M.VegInvoice.find({ status: 'posted', 'lines.parts.batchId': { $in: bids } }).lean()) for (const il of inv.lines) {
          const by = new Map();
          for (const pt of il.parts.filter(x => bids.includes(x.batchId) && x.pattiId)) by.set(pt.pattiId, (by.get(pt.pattiId) || 0) + pt.qtyMilli);
          for (const [pid, q] of by) await add(pid, { ...what, sale: `Arrival ${a.no} · ${inv.invoiceNo}`, qtyMilli: q, amountPaise: V.lineAmount(q, il.ratePaise) });
        }
      }
    }
    rows.sort((a, b) => String(a.paidPattiDate).localeCompare(String(b.paidPattiDate)) || String(a.paidPatti).localeCompare(String(b.paidPatti)));
    return { title: `Kept boxes paid twice: ${rows.length} sale(s) in ${new Set(rows.map(r => r.paidPatti)).size} Patti(s) to correct (all dates)`,
      columns: [C('paidPatti', 'Patti that paid it again'), C('paidPattiDate', 'Its date', 'date'), C('code', 'Code'), C('vendor', 'Farmer'), C('item', 'Vegetable'), C('load', 'Load'), C('loadDate', 'Load date', 'date'),
        C('keptPatti', 'Patti that paid the leftover'), C('saleDate', 'Sale date', 'date'), C('sale', 'Sold on'), C('boxes', 'Boxes', 'num'), C('bags', 'Bags', 'num'), C('qtyMilli', 'Kg', 'qty'), C('amountPaise', 'Sale amount', 'money')], rows };
  },
  // Arrival data check: one row per fault in the arrivals of the dates (none: all of them agree with their bills, stock and Pattis).
  async arrivalcheck(q, range) {
    const { rows, checked } = await arrivalFaults(q, range);
    return { title: `Arrival data check: ${checked} arrival(s) checked, ${rows.length} fault(s)`, columns: [C('date', 'Date', 'date'), C('no', 'Arrival'), C('code', 'Code'), C('vendor', 'Vendor'), C('item', 'Vegetable'),
      C('arrivalState', 'Arrival'), C('problem', 'Fault'), C('detail', 'Detail')], rows };
  },
  // Patti rate fixing: each day's sheet (kg, value, average rate, the Patti rates and amount), and the same combined over the days by farmer and vegetable.
  async ratefixing(q, range) {
    const rows = await rateFixingRows(q, range);
    return { title: 'Patti rate fixing', columns: [C('date', 'Sale date', 'date'), C('code', 'Code'), C('vendor', 'Farmer'), C('item', 'Vegetable'), C('qtyMilli', 'Kg sold', 'qty'), C('valuePaise', 'Sales amount', 'money'),
      { ...C('avgRatePaise', 'Average rate', 'money'), noTotal: true }, C('boxes', 'Boxes', 'num'), C('qty1Milli', 'Patti kg 1', 'qty'), { ...C('rate1Paise', 'Patti rate 1', 'money'), noTotal: true }, C('qty2Milli', 'Patti kg 2', 'qty'),
      { ...C('rate2Paise', 'Patti rate 2', 'money'), noTotal: true }, C('pattiPaise', 'Patti amount', 'money'), C('diffPaise', 'Patti − sales', 'money'), C('pattiNo', 'Patti'), C('status', 'Status')], rows };
  },
  async ratefixingtotals(q, range) {
    const m = new Map();
    for (const r of await rateFixingRows(q, range)) {
      const k = r.vendorId + '|' + r.itemId;
      if (!m.has(k)) m.set(k, { vendorId: r.vendorId, code: r.code, vendor: r.vendor, itemId: r.itemId, item: r.item, days: new Set(), qtyMilli: 0, valuePaise: 0, boxes: 0, pattiQtyMilli: 0, pattiPaise: 0, waitingMilli: 0, pattis: new Set() });
      const g = m.get(k); g.days.add(r.date); g.qtyMilli += r.qtyMilli; g.valuePaise += r.valuePaise; g.boxes += r.boxes; g.pattiQtyMilli += r.qty1Milli + r.qty2Milli; g.pattiPaise += r.pattiPaise;
      if (r.status !== 'Fixed') g.waitingMilli += r.qtyMilli; if (r.pattiNo) g.pattis.add(r.pattiNo);
    }
    const rows = [...m.values()].map(g => ({ ...g, days: g.days.size, pattis: [...g.pattis].join(', '), avgRatePaise: avgRate(g.valuePaise, g.qtyMilli), pattiRatePaise: avgRate(g.pattiPaise, g.pattiQtyMilli) }))
      .sort((a, b) => String(a.code || a.vendor).localeCompare(String(b.code || b.vendor), undefined, { numeric: true }) || a.item.localeCompare(b.item));
    return { title: 'Patti rate fixing combined', columns: [C('code', 'Code'), C('vendor', 'Farmer'), C('item', 'Vegetable'), { ...C('days', 'Days', 'num'), noTotal: true }, C('qtyMilli', 'Kg sold', 'qty'), C('valuePaise', 'Sales amount', 'money'),
      { ...C('avgRatePaise', 'Average rate', 'money'), noTotal: true }, C('boxes', 'Boxes', 'num'), C('pattiQtyMilli', 'Patti kg', 'qty'), { ...C('pattiRatePaise', 'Patti average rate', 'money'), noTotal: true }, C('pattiPaise', 'Patti amount', 'money'),
      C('waitingMilli', 'Kg waiting for Patti', 'qty'), C('pattis', 'Pattis')], rows };
  },
  // Farmer-wise vegetable arrivals: for each day, one line per farmer and vegetable (its arrival lines added up); or combined over all the days.
  async farmeritemdaily(q, range) { return farmerItem(await arrivalRows(q, range), true); },
  async farmeritemtotals(q, range) { return farmerItem(await arrivalRows(q, range), false); },
  // Load invoices: every line of every load invoice in the dates, day by day, as on the paper.
  async loadinvoices(q, range) {
    const rows = await loadInvoiceRows(q, range);
    // The vehicle's rent of a load is shown once, on its first line here, so the column total is the rent of the loads (not repeated per line).
    const rent = new Map((await M.VegLoadInvoice.find({ id: { $in: [...new Set(rows.map(r => r.invoiceId))] } }).select('id rentPaise').lean()).map(x => [x.id, x.rentPaise || 0])), seen = new Set();
    for (const r of rows) { r.rentPaise = seen.has(r.invoiceId) ? 0 : rent.get(r.invoiceId) || 0; seen.add(r.invoiceId); }
    return { title: 'Load invoice report', columns: [C('date', 'Date', 'date'), C('no', 'Load invoice'), C('vehicle', 'Vehicle'), C('vendor', 'Farmer'), C('item', 'Vegetable'), C('grade', 'Quality'),
      C('boxes', 'Boxes', 'num'), C('bags', 'Bags', 'num'), C('kgMilli', 'Kg', 'qty'), C('leftBoxes', 'Pending boxes', 'num'), C('leftBags', 'Pending bags', 'num'), C('leftKgMilli', 'Pending kg', 'qty'), C('rentPaise', 'Vehicle rent', 'money'), C('remarks', 'Remarks'), C('by', 'Entered by')], rows };
  },
  // Load invoices combined: over all the days, one line per farmer, vegetable and quality with the boxes added up.
  async loadinvoicetotals(q, range) {
    const m = new Map();
    for (const r of await loadInvoiceRows(q, range)) {
      const k = [r.vendorId, r.itemId, r.grade].join('|');
      if (!m.has(k)) m.set(k, { vendorId: r.vendorId, code: r.code, vendor: r.vendor, itemId: r.itemId, item: r.item, grade: r.grade, days: new Set(), loads: new Set(), lines: 0, boxes: 0, bags: 0, kgMilli: 0, leftBoxes: 0, leftBags: 0, leftKgMilli: 0 });
      const g = m.get(k); g.days.add(r.date); g.loads.add(r.invoiceId); g.lines++; g.boxes += r.boxes; g.bags += r.bags; g.kgMilli += r.kgMilli; g.leftBoxes += r.leftBoxes; g.leftBags += r.leftBags; g.leftKgMilli += r.leftKgMilli;
    }
    const rows = [...m.values()].map(g => ({ ...g, days: g.days.size, loads: g.loads.size })).sort((a, b) => String(a.code || a.vendor).localeCompare(String(b.code || b.vendor), undefined, { numeric: true }) || a.item.localeCompare(b.item) || a.grade.localeCompare(b.grade));
    return { title: 'Load invoices combined', columns: [C('code', 'Code'), C('vendor', 'Farmer'), C('item', 'Vegetable'), C('grade', 'Quality'), { ...C('days', 'Days', 'num'), noTotal: true }, C('loads', 'Load invoices', 'num'), C('lines', 'Lines', 'num'), C('boxes', 'Boxes', 'num'), C('bags', 'Bags', 'num'), C('kgMilli', 'Kg', 'qty'), C('leftBoxes', 'Pending boxes', 'num'), C('leftBags', 'Pending bags', 'num'), C('leftKgMilli', 'Pending kg', 'qty')], rows };
  },
  // 1. Every arrival line in the dates, as entered at the counter, with its status and bill.
  async arrivals(q, range) {
    const rows = await arrivalRows(q, range);
    return { title: 'Daily arrival report', columns: [C('date', 'Date', 'date'), C('time', 'Time'), C('no', 'Arrival'), C('code', 'Code'), C('vendor', 'Vendor'), C('item', 'Vegetable'), C('qtyMilli', 'Kg', 'qty'),
      { ...C('ratePaise', 'Price / kg', 'money'), noTotal: true }, C('valuePaise', 'Value', 'money'), C('shopNo', 'Shop'), C('buyer', 'Buyer'), C('trays', 'Boxes', 'num'), C('bags', 'Bags', 'num'), C('traysIssued', 'Trays issued', 'num'), C('returnsCount', 'Trays returned', 'num'), C('withCustomer', 'Trays with customer', 'num'),
      C('quality', 'Quality'), C('rejectedMilli', 'Rejected kg', 'qty'), C('status', 'Status'), C('invoiceNo', 'Bill'), C('by', 'Entered by')], rows };
  },
  // Every arrival line one by one, in the order it was entered (the arrival saved first comes first; its lines in their order), numbered, with the time it was entered.
  async arrivalorder(q, range) {
    const fmt = new Intl.DateTimeFormat('en-GB', { timeZone: require('../config/env').TZ_NAME, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
    const rows = (await arrivalRows(q, range)).sort((a, b) => (a.seq < b.seq ? -1 : a.seq > b.seq ? 1 : a.lineNo - b.lineNo))
      .map((r, i) => ({ ...r, sl: i + 1, entered: r.enteredAt ? fmt.format(new Date(r.enteredAt)).replace(',', '') : r.time || '', arrival: r.lineNo > 1 ? `${r.no} · ${r.lineNo}` : r.no }));
    return { title: 'Arrivals in entry order', columns: [{ ...C('sl', 'Sl.', 'num'), noTotal: true }, C('entered', 'Entered at'), C('date', 'Arrival date', 'date'), C('arrival', 'Arrival · line'), C('code', 'Code'), C('vendor', 'Farmer'), C('item', 'Vegetable'),
      C('quality', 'Quality'), C('qtyMilli', 'Kg', 'qty'), C('trays', 'Boxes', 'num'), C('bags', 'Bags', 'num'), { ...C('ratePaise', 'Price / kg', 'money'), noTotal: true }, C('valuePaise', 'Value', 'money'), C('shopNo', 'Shop'), C('buyer', 'Buyer'),
      C('status', 'Status'), C('invoiceNo', 'Bill'), C('by', 'Entered by')], rows };
  },
  // 2. One line per vendor: arrivals, kg, rejected, value, what is billed, trays and returns.
  async vendorarrivals(q, range) {
    const rows = groupArrivals(await arrivalRows(q, range), x => x.vendorId, x => ({ vendorId: x.vendorId, code: x.code, vendor: x.vendor })).sort((a, b) => a.vendor.localeCompare(b.vendor));
    return { title: 'Vendor-wise arrival report', columns: [C('code', 'Code'), C('vendor', 'Vendor'), C('arrivals', 'Arrivals', 'num'), C('lines', 'Lines', 'num'), C('qtyMilli', 'Kg', 'qty'), C('rejectedMilli', 'Rejected kg', 'qty'),
      C('acceptedMilli', 'Accepted kg', 'qty'), C('valuePaise', 'Value', 'money'), C('billedMilli', 'Billed kg', 'qty'), C('billedValuePaise', 'Billed value', 'money'), C('trays', 'Boxes', 'num'), C('bags', 'Bags', 'num'), C('traysIssued', 'Trays issued', 'num'), C('returnsCount', 'Trays returned', 'num'), C('withCustomer', 'Trays with customer', 'num')], rows };
  },
  // 3. One line per vegetable: weight, rejected, value and the average price.
  async itemarrivals(q, range) {
    const rows = groupArrivals(await arrivalRows(q, range), x => x.itemId, x => ({ itemId: x.itemId, item: x.item })).map(g => ({ ...g, avgRatePaise: avgRate(g.valuePaise, g.qtyMilli), avgBilledPaise: avgRate(g.billedValuePaise, g.billedMilli) }))
      .sort((a, b) => b.valuePaise - a.valuePaise);
    return { title: 'Vegetable-wise weight and value', columns: [C('item', 'Vegetable'), C('arrivals', 'Arrivals', 'num'), C('qtyMilli', 'Kg', 'qty'), C('rejectedMilli', 'Rejected kg', 'qty'), C('acceptedMilli', 'Accepted kg', 'qty'),
      C('valuePaise', 'Value', 'money'), { ...C('avgRatePaise', 'Average price / kg', 'money'), noTotal: true }, C('billedMilli', 'Billed kg', 'qty'), C('billedValuePaise', 'Billed value', 'money'), { ...C('avgBilledPaise', 'Average billed / kg', 'money'), noTotal: true }], rows };
  },
  // 4. One line per buyer's shop: what came for them, its value, trays and returns.
  async shoparrivals(q, range) {
    const rows = groupArrivals(await arrivalRows(q, range), x => x.customerId || x.shopNo, x => ({ customerId: x.customerId, shopNo: x.shopNo, buyer: x.buyer })).sort((a, b) => String(a.shopNo).localeCompare(String(b.shopNo)) || a.buyer.localeCompare(b.buyer));
    return { title: 'Shop-wise arrival report', columns: [C('shopNo', 'Shop'), C('buyer', 'Buyer'), C('arrivals', 'Arrivals', 'num'), C('lines', 'Lines', 'num'), C('qtyMilli', 'Kg', 'qty'), C('rejectedMilli', 'Rejected kg', 'qty'),
      C('valuePaise', 'Value', 'money'), C('billedValuePaise', 'Billed value', 'money'), C('trays', 'Boxes', 'num'), C('bags', 'Bags', 'num'), C('traysIssued', 'Trays issued', 'num'), C('returnsCount', 'Trays returned', 'num'), C('withCustomer', 'Trays with customer', 'num')], rows };
  },
  // 5. Trays and returns counts, and returned or rejected vegetable kg (kept apart), line by line.
  async arrivaltrays(q, range) {
    const rows = (await arrivalRows(q, range)).filter(x => x.trays || x.bags || x.traysIssued || x.returnsCount || x.rejectedMilli);
    return { title: 'Tray and returns report', columns: [C('date', 'Date', 'date'), C('no', 'Arrival'), C('vendor', 'Vendor'), C('item', 'Vegetable'), C('shopNo', 'Shop'), C('buyer', 'Buyer'), C('trays', 'Boxes', 'num'), C('bags', 'Bags', 'num'),
      C('traysIssued', 'Trays issued', 'num'), C('returnsCount', 'Trays returned', 'num'), C('withCustomer', 'Trays with customer', 'num'), C('quality', 'Quality'), C('rejectedMilli', 'Rejected / returned veg. kg', 'qty'), C('remarks', 'Remarks')], rows };
  },
  // 7. Each vendor's billed arrival lines: the bill, the buyer, the kg and price billed.
  async vendorbills(q, range) {
    const rows = (await arrivalRows({ ...q, status: 'billed' }, range)).sort((a, b) => a.vendor.localeCompare(b.vendor) || (a.date < b.date ? -1 : 1));
    return { title: 'Vendor-wise bill report', columns: [C('code', 'Code'), C('vendor', 'Vendor'), C('date', 'Arrival date', 'date'), C('no', 'Arrival'), C('invoiceNo', 'Bill'), C('shopNo', 'Shop'), C('buyer', 'Buyer'),
      C('item', 'Vegetable'), C('billedMilli', 'Billed kg', 'qty'), { ...C('billedRatePaise', 'Price / kg', 'money'), noTotal: true }, C('billedValuePaise', 'Billed value', 'money')], rows };
  },
  // 8. Every confirmed Patti in the dates: goods, each deduction, net, advance collected, paid against it, balance payable and its status.
  async pattisettlement(q, { from, to }) {
    const f = { status: 'confirmed', date: { $gte: from, $lte: to } }; if (q.vendorId) f.vendorId = q.vendorId;
    const ps = await M.VegPatti.find(f).sort({ date: 1, _id: 1 }).lean(), n = await names(ps.map(p => p.vendorId));
    const pays = await M.VegPayment.find({ pattiId: { $in: ps.map(p => p.id) } }).select('pattiId amountPaise status').lean();
    const WORD = { pending: 'Pending', partial: 'Part paid', paid: 'Paid' };
    const rows = ps.map(p => { const st = A.pattiSettlement(p, pays), v = n.get(p.vendorId) || {}, fg = p.figures || {};
      return { vendorId: p.vendorId, date: p.date, pattiNo: p.pattiNo, code: v.shopNo || '', farmer: v.name || '', kind: pattiKind(p), goodsPaise: fg.goodsPaise || 0, ...deductionsOf(p), netPaise: fg.netPayablePaise || 0,
        advancePaise: st.advancePaise, paidPaise: st.paidPaise, balancePaise: st.balancePaise, status: WORD[st.payStatus], payStatus: st.payStatus }; })
      .filter(x => !['pending', 'partial', 'paid'].includes(q.status) || x.payStatus === q.status);
    return { title: 'Patti settlement', columns: [C('date', 'Date', 'date'), C('pattiNo', 'Patti'), C('code', 'Code'), C('farmer', 'Farmer'), C('kind', 'Made from'), C('goodsPaise', 'Goods', 'money'), C('commissionPaise', 'Commission', 'money'),
      C('freightPaise', 'Freight', 'money'), C('coolyPaise', 'Cooly', 'money'), C('koniPaise', 'Koni', 'money'), C('postagePaise', 'Postage', 'money'), C('otherDedPaise', 'Advance', 'money'), C('cottonBoxPaise', 'Cotton box', 'money'), C('netPaise', 'Patti amount', 'money'),
      C('advancePaise', 'Advance collected', 'money'), C('paidPaise', 'Paid', 'money'), C('balancePaise', 'Balance payable', 'money'), C('status', 'Status')], rows };
  },
  // The owner's sales report (the printed "Patti details during the period"): every confirmed Patti in the dates, in the order they were made, with the vegetable value, the
  // deductions, the Patti amount, the advance collected and what is paid against it.
  async ownersales(q, { from, to }) {
    const f = { status: 'confirmed', date: { $gte: from, $lte: to } }; if (q.vendorId) f.vendorId = q.vendorId;
    const ps = await M.VegPatti.find(f).sort({ date: 1, _id: 1 }).lean(), n = await names(ps.map(p => p.vendorId));
    const pays = await M.VegPayment.find({ pattiId: { $in: ps.map(p => p.id) } }).select('pattiId amountPaise status').lean();
    const rows = ps.map(p => { const st = A.pattiSettlement(p, pays), fg = p.figures || {}, d = deductionsOf(p);
      return { vendorId: p.vendorId, pattiNo: p.pattiNo, date: p.date, farmer: (n.get(p.vendorId) || {}).name || '', goodsPaise: fg.goodsPaise || 0, commissionPaise: d.commissionPaise, freightPaise: d.freightPaise,
        coolyPaise: d.coolyPaise, koniPaise: d.koniPaise, postagePaise: d.postagePaise, netPaise: fg.netPayablePaise || 0, advancePaise: st.advancePaise, paidPaise: st.paidPaise }; });
    return { title: 'Owner sales report (Patti details)', columns: [C('pattiNo', 'Patti No.'), C('date', 'Date', 'date'), C('farmer', 'Supplier name'), C('goodsPaise', 'Veg. value', 'money'), C('commissionPaise', 'Commission', 'money'),
      C('freightPaise', 'Freight', 'money'), C('coolyPaise', 'Cooly', 'money'), C('koniPaise', 'Koni', 'money'), C('postagePaise', 'Postage', 'money'), C('netPaise', 'Patti amt', 'money'),
      C('advancePaise', 'Advance collected', 'money'), C('paidPaise', 'Paid Patti amt', 'money')], rows };
  },
  // 9. Every vendor we owe (or who owes us an advance): opening, Pattis, paid, goods sent back, the advance still to collect, and the balance.
  async vendoroutstanding(q) {
    const list = await A.partiesWithBalances({ kind: 'supplier', ...(q.vendorId ? { id: q.vendorId } : {}) }), rows = [];
    for (const p of list) {
      const adv = await A.advanceOutstanding(p.id);
      if (!q.vendorId && !p.duePaise && !adv) continue;
      rows.push({ vendorId: p.id, code: p.shopNo || '', vendor: p.name, place: p.place || '', phone: p.phone || '', openingPaise: p.openingPaise, purchasedPaise: p.purchasedPaise, paidPaise: p.paidPaise, returnsPaise: p.returnsPaise,
        advancePaise: adv, duePaise: p.duePaise });
    }
    rows.sort((a, b) => b.duePaise - a.duePaise);
    return { title: 'Vendor outstanding balance', columns: [C('code', 'Code'), C('vendor', 'Vendor'), C('place', 'Area'), C('phone', 'Phone'), C('openingPaise', 'Opening', 'money'), C('purchasedPaise', 'Pattis (net)', 'money'),
      C('paidPaise', 'Paid (incl. advances)', 'money'), C('returnsPaise', 'Goods sent back', 'money'), C('advancePaise', 'Advance to collect', 'money'), C('duePaise', 'Balance (we owe)', 'money')], rows };
  },
  // One line per farmer: loads received in the dates and what became of them, the Pattis made, what is paid, what still waits for a Patti, and the balance.
  async farmerstatus(q, { from, to }) {
    const farmers = await M.VegParty.find({ kind: 'supplier', ...(q.vendorId ? { id: q.vendorId } : {}) }).lean();
    const ids = farmers.map(v => v.id), bal = new Map((await A.partiesWithBalances({ kind: 'supplier', ...(q.vendorId ? { id: q.vendorId } : {}) })).map(p => [p.id, p.duePaise]));
    const [arrivals, { list }] = await Promise.all([M.VegArrival.find({ vendorId: { $in: ids }, status: { $nin: ['cancelled', 'pending'] }, date: { $gte: from, $lte: to } }).lean(), pattisPaid(ids)]);
    const batchIds = arrivals.flatMap(a => a.lines.map(l => l.batchId)).filter(Boolean);
    const [batches, wasted] = await Promise.all([M.VegBatch.find({ id: { $in: batchIds } }).select('id inMilli availableMilli').lean(), M.VegWastage.find({ batchId: { $in: batchIds }, status: 'posted' }).select('batchId qtyMilli').lean()]);
    const bm = new Map(batches.map(b => [b.id, b])), wm = new Map(); for (const w of wasted) wm.set(w.batchId, (wm.get(w.batchId) || 0) + w.qtyMilli);
    const waiting = require('./vegFarmerPattiController').waiting;
    const rows = [];
    for (const v of farmers) {
      const loads = arrivals.filter(a => a.vendorId === v.id), lines = loads.flatMap(a => a.lines);
      const recv = lines.reduce((s, l) => s + l.qtyMilli, 0), stock = lines.reduce((s, l) => s + Math.max(0, (bm.get(l.batchId) || {}).availableMilli || 0), 0), off = lines.reduce((s, l) => s + (wm.get(l.batchId) || 0), 0);
      const ps = list.filter(x => x.patti.vendorId === v.id && x.patti.date >= from && x.patti.date <= to), net = ps.reduce((s, x) => s + ((x.patti.figures || {}).netPayablePaise || 0), 0), paid = ps.reduce((s, x) => s + x.paidPaise, 0);
      const wait = await waiting(v.id, today()), wq = wait.reduce((s, r) => s + r.saleQtyMilli, 0), wv = wait.reduce((s, r) => s + r.saleValuePaise, 0);
      const due = bal.get(v.id) || 0;
      if (!loads.length && !ps.length && !wq && !due && !q.vendorId) continue;
      rows.push({ vendorId: v.id, farmer: v.name, code: v.shopNo, area: v.place, loads: loads.length, receivedMilli: recv, soldMilli: Math.max(0, recv - stock - off), unsoldMilli: stock, writtenOffMilli: off,
        pattis: ps.length, pattiNetPaise: net, paidPaise: paid, pattiBalancePaise: net - paid, waitingMilli: wq, waitingPaise: wv, balancePaise: due,
        lastLoad: loads.reduce((d, a) => (a.date > d ? a.date : d), ''), status: wq ? 'Waiting for Patti' : net > paid ? 'To pay' : 'Settled' });
    }
    rows.sort((a, b) => b.balancePaise - a.balancePaise || a.farmer.localeCompare(b.farmer));
    return { title: 'Farmer Patti status', columns: [C('code', 'Code'), C('farmer', 'Farmer'), C('area', 'Area'), C('loads', 'Loads', 'num'), C('receivedMilli', 'Received kg', 'qty'), C('soldMilli', 'Sold kg', 'qty'),
      C('unsoldMilli', 'Unsold kg', 'qty'), C('writtenOffMilli', 'Written off kg', 'qty'), C('pattis', 'Pattis', 'num'), C('pattiNetPaise', 'Patti amount', 'money'), C('paidPaise', 'Paid', 'money'),
      C('pattiBalancePaise', 'Patti balance', 'money'), C('waitingMilli', 'Sold, no Patti yet kg', 'qty'), C('waitingPaise', 'Sold, no Patti yet ₹', 'money'), C('balancePaise', 'Total to pay (all time)', 'money'),
      C('lastLoad', 'Last load', 'date'), C('status', 'Status')], rows };
  },
  // Each Patti in the dates (one farmer, or all) with its deductions, what is paid and its status.
  async farmerpattis(q, { from, to }) {
    const { list, farmers } = await pattisPaid(q.vendorId ? [q.vendorId] : null), fm = new Map(farmers.map(v => [v.id, v])), want = payFilter(q);
    const rows = list.filter(x => x.patti.date >= from && x.patti.date <= to).map(x => pattiRow(x.patti, x.paidPaise, fm.get(x.patti.vendorId))).filter(r => !want || r.status === want);
    return { title: q.vendorId && fm.get(q.vendorId) ? `Pattis of ${fm.get(q.vendorId).name}` : "Farmers' Pattis and what is paid", columns: [C('date', 'Date', 'date'), C('pattiNo', 'Patti'), C('code', 'Code'), C('farmer', 'Farmer'),
      C('kind', 'Made from'), C('kgMilli', 'Kg', 'qty'), C('bags', 'Bags', 'num'), C('boxes', 'Boxes', 'num'), C('goodsPaise', 'Goods', 'money'), C('commissionPaise', 'Commission', 'money'), C('netPaise', 'Net payable', 'money'), C('paidPaise', 'Paid', 'money'),
      C('balancePaise', 'Balance', 'money'), C('status', 'Status'), { ...C('days', 'Days unpaid', 'num'), noTotal: true }], rows };
  },
  // Every Patti in the dates with all its figures and deductions.
  // Split Patti, day by day: every Patti split off another farmer's Patti (one load under one name, other farmers' goods in it) in the dates: the Patti and farmer it was
  // split from, the farmer it went to, each vegetable with its kg, boxes, bags, price and amount, and the split Patti's net payable (on its first line). Cancelled ones are
  // left out. vendorId: a farmer on either side.
  async splitpattis(q, { from, to }) {
    const splits = await M.VegPatti.find({ splitOf: { $gt: '' }, status: { $ne: 'cancelled' }, date: { $gte: from, $lte: to } }).sort({ date: 1, pattiNo: 1 }).lean();
    const sources = new Map((await M.VegPatti.find({ id: { $in: [...new Set(splits.map(x => x.splitOf))] } }).select('id pattiNo vendorId date').lean()).map(x => [x.id, x]));
    const ppl = await names([...splits.map(x => x.vendorId), ...[...sources.values()].map(x => x.vendorId)]), nm = id => { const v = ppl.get(id); return v ? v.name + (v.shopNo ? ` (${v.shopNo})` : '') : ''; };
    const rows = [];
    for (const sp of splits) {
      const src = sources.get(sp.splitOf) || {};
      if (q.vendorId && sp.vendorId !== q.vendorId && src.vendorId !== q.vendorId) continue;
      const fig = sp.figures || {}, amt = new Map((fig.lines || []).map(l => [l.lineId, l.amountPaise]));
      sp.lines.forEach((l, k) => {
        const kg = Math.max(0, (l.receivedMilli || 0) - (l.rejectedMilli || 0)), amountPaise = amt.has(l.lineId) ? amt.get(l.lineId) : V.lineAmount(kg, l.ratePaise || 0);
        rows.push({ date: sp.date, fromPatti: src.pattiNo || '', fromFarmer: nm(src.vendorId), toPatti: sp.pattiNo, toFarmer: nm(sp.vendorId), vegetable: l.itemName + (l.variety ? ' · ' + l.variety : ''),
          kgMilli: kg, boxes: l.boxes || 0, bags: l.trays || 0, ratePaise: l.ratePaise || 0, amountPaise, netPaise: k === 0 ? (fig.netPayablePaise || 0) : null, status: sp.status === 'confirmed' ? 'Confirmed' : 'Draft' });
      });
    }
    return { title: 'Split Patti report', columns: [C('date', 'Date', 'date'), C('fromPatti', 'Split from Patti'), C('fromFarmer', 'From farmer'), C('toPatti', 'Split Patti'), C('toFarmer', 'To farmer'),
      C('vegetable', 'Vegetable'), C('kgMilli', 'Kg', 'qty'), C('boxes', 'Boxes', 'num'), C('bags', 'Bags', 'num'), { ...C('ratePaise', 'Price ₹/kg', 'money'), noTotal: true }, C('amountPaise', 'Amount', 'money'),
      C('netPaise', 'Split Patti net payable', 'money'), C('status', 'Status')], rows };
  },
  async allpattis(q, { from, to }) {
    const { list, farmers } = await pattisPaid(q.vendorId ? [q.vendorId] : null), fm = new Map(farmers.map(v => [v.id, v])), want = payFilter(q);
    const rows = list.filter(x => x.patti.date >= from && x.patti.date <= to).map(x => pattiRow(x.patti, x.paidPaise, fm.get(x.patti.vendorId))).filter(r => !want || r.status === want);
    return { title: 'All Pattis', columns: [C('date', 'Date', 'date'), C('pattiNo', 'Patti'), C('code', 'Code'), C('farmer', 'Farmer'), C('kind', 'Made from'), C('kgMilli', 'Kg', 'qty'), C('bags', 'Bags', 'num'), C('boxes', 'Boxes', 'num'), C('goodsPaise', 'Goods', 'money'),
      C('commissionPaise', 'Commission', 'money'), C('freightPaise', 'Freight', 'money'), C('coolyPaise', 'Cooly', 'money'), C('koniPaise', 'Koni', 'money'), C('postagePaise', 'Postage', 'money'),
      C('otherDedPaise', 'Advance', 'money'), C('cottonBoxPaise', 'Cotton box', 'money'), C('netPaise', 'Net payable', 'money'), C('paidPaise', 'Paid', 'money'), C('balancePaise', 'Balance', 'money'), C('status', 'Status')], rows };
  },
  // One line per vyapari (customer): bills in the dates, what was received, and the outstanding with its oldest unpaid bill.
  async vyaparistatus(q, { from, to }) {
    const ids = q.customerId ? [q.customerId] : null, { list, customers } = await billsPaid(ids);
    const bal = new Map((await A.partiesWithBalances({ kind: 'customer', ...(ids ? { id: q.customerId } : {}) })).map(p => [p.id, p.duePaise])), trays = await S.trayTotals({ partyId: { $in: customers.map(c => c.id) } });
    const pays = await M.VegPayment.find({ kind: 'in', status: 'posted', mode: { $ne: 'deduction' }, date: { $gte: from, $lte: to }, partyId: { $in: customers.map(c => c.id) } }).select('partyId amountPaise').lean();
    const rows = [];
    for (const c of customers) {
      const all = list.filter(x => x.bill.customerId === c.id), bills = all.filter(x => x.bill.date >= from && x.bill.date <= to), unpaid = all.filter(x => x.paidPaise < x.bill.totalPaise);
      const due = bal.get(c.id) || 0, oldest = unpaid.length ? unpaid[0].bill.date : '';
      if (!bills.length && !due && !q.customerId) continue;
      rows.push({ customerId: c.id, vyapari: c.name, phone: c.phone, bills: bills.length, kgMilli: bills.reduce((s, x) => s + x.bill.lines.reduce((u, l) => u + l.qtyMilli, 0), 0),
        billedPaise: bills.reduce((s, x) => s + x.bill.totalPaise, 0), receivedPaise: pays.filter(p => p.partyId === c.id).reduce((s, p) => s + p.amountPaise, 0), outstandingPaise: due,
        unpaidBills: unpaid.length, days: oldest ? daysSince(oldest) : 0, trays: trays.byParty[c.id] || 0 });   // days: since the oldest unpaid bill
    }
    rows.sort((a, b) => String(a.vyapari || '').localeCompare(String(b.vyapari || ''), 'en', { sensitivity: 'base', numeric: true }));   // A to Z by the vyapari's name
    return { title: 'Vyapari (trader) status', columns: [C('vyapari', 'Vyapari'), C('phone', 'Phone'), C('bills', 'Bills', 'num'), C('kgMilli', 'Kg bought', 'qty'),
      C('billedPaise', 'Billed', 'money'), C('receivedPaise', 'Received', 'money'), C('outstandingPaise', 'Outstanding (all time)', 'money'), C('unpaidBills', 'Unpaid bills', 'num'),
      { ...C('days', 'Days unpaid', 'num'), noTotal: true }, C('trays', 'Trays with them', 'num')], rows };
  },
  // Vyapari daily status, as the market's day sheet: each vyapari A to Z with the balance before the day (opening), the day's bills (sales), the money received (collection),
  // the deductions and goods returned (less) and the balance after: opening + sales − collection − less. Over several days the same, from the first day to the last.
  // A vyapari with nothing at all (no balance, no sale, no money) is left out.
  async vyaparidaily(q, { from, to }) {
    const letter = v => (/^[A-Za-z]$/.test(String(v || '')) ? String(v).toUpperCase() : ''), lo = letter(q.nameFrom), hi = letter(q.nameTo);   // the first letter of the name: from–to
    const parties = await M.VegParty.find({ kind: 'customer', ...(q.customerId ? { id: q.customerId } : {}) }).lean(), ids = parties.map(p => p.id), upto = { $lte: to };
    const [bills, pays, rets] = await Promise.all([
      M.VegInvoice.find({ customerId: { $in: ids }, status: 'posted', date: upto }).select('customerId date totalPaise').lean(),
      M.VegPayment.find({ partyId: { $in: ids }, kind: 'in', status: 'posted', date: upto }).select('partyId date mode amountPaise').lean(),
      M.VegReturn.find({ partyId: { $in: ids }, kind: 'customer', status: 'posted', date: upto }).select('partyId date amountPaise').lean()]);
    const z = () => ({ before: 0, sales: 0, coll: 0, less: 0 }), m = new Map(ids.map(id => [id, z()]));
    for (const b of bills) { const x = m.get(b.customerId); if (b.date < from) x.before += b.totalPaise; else x.sales += b.totalPaise; }
    for (const p of pays) { const x = m.get(p.partyId); if (p.date < from) x.before -= p.amountPaise; else if (p.mode === 'deduction') x.less += p.amountPaise; else x.coll += p.amountPaise; }
    for (const r of rets) { const x = m.get(r.partyId); if (r.date < from) x.before -= r.amountPaise; else x.less += r.amountPaise; }
    const rows = parties.map(c => { const x = m.get(c.id), opening = (c.openingBalancePaise || 0) + x.before;
      return { customerId: c.id, vyapari: c.name, phone: c.phone || '', openingPaise: opening, salesPaise: x.sales, collectionPaise: x.coll, lessPaise: x.less, balancePaise: opening + x.sales - x.coll - x.less }; })
      .filter(r => q.customerId || r.openingPaise || r.salesPaise || r.collectionPaise || r.lessPaise)
      .filter(r => { if (!lo && !hi) return true; const c = String(r.vyapari || '').trim().charAt(0).toUpperCase(); return /[A-Z]/.test(c) && (!lo || c >= lo) && (!hi || c <= hi); })   // names from A to H, say
      .sort((a, b) => String(a.vyapari || '').localeCompare(String(b.vyapari || ''), 'en', { sensitivity: 'base', numeric: true }))
      .map((r, k) => ({ sl: k + 1, ...r }));
    return { title: 'Vyapari daily status', columns: [{ ...C('sl', 'Sl.No', 'num'), noTotal: true }, C('vyapari', 'Name'), C('phone', 'Cell'), C('openingPaise', 'Opening Bal', 'money'), C('salesPaise', 'Sales Amt', 'money'),
      C('collectionPaise', 'Collection', 'money'), C('lessPaise', 'Less', 'money'), C('balancePaise', 'Balance', 'money')], rows };
  },
  // Each bill in the dates (one vyapari, or all) with what is received and its status.
  // Order bills and Retail bills in the dates (each bill, and day by day): see kindBills / kindDaily.
  orderbills: (q, r) => kindBills(KINDS.order, q, r),
  orderbillsdaily: (q, r) => kindDaily(KINDS.order, q, r),
  retailbills: (q, r) => kindBills(KINDS.retail, q, r, { cash: false }),   // to customers: the CASH BILL bills are in retailcashbills
  retailcashbills: (q, r) => kindBills(KINDS.retail, q, r, { cash: true }),
  retailbillsdaily: (q, r) => kindDaily(KINDS.retail, q, r),
  // Every Retail bill in the dates, as the Retail bill screen lists the day's bills: customers and CASH BILL together, in bill order, with the time,
  // the bill, what is paid and the balance, and how it was paid.
  async retailbilllist(q, range) {
    const rows = (await kindBills(KINDS.retail, q, range)).rows, time = new Map(rows.length ? (await M.VegInvoice.find({ id: { $in: rows.map(r => r.id) } }).select('id time').lean()).map(i => [i.id, i.time || '']) : []);
    const out = rows.map(r => ({ ...r, time: time.get(r.id) || '' })).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : String(a.invoiceNo).localeCompare(String(b.invoiceNo), 'en', { numeric: true })));
    return { title: 'Retail bills (each bill)', columns: [C('date', 'Date', 'date'), C('time', 'Time'), C('invoiceNo', 'Bill No.'), C('shop', 'Shop'), C('customer', 'Customer'), C('vegetables', 'Items'), C('amountPaise', 'Bill', 'money'),
      C('paidPaise', 'Paid', 'money'), C('balancePaise', 'Balance', 'money'), C('status', 'Payment'), C('paidBy', 'Paid by')], rows: out };
  },
  // Retail sales (customers and walk-ins with no name), each bill with how much was settled by Cash / UPI / Bank / Other, and what is still unpaid.
  async retailsalesmode(q, range) {
    const rows = (await kindBills(KINDS.retail, q, range)).rows, ids = rows.map(r => r.id);
    const [pays, invs] = ids.length ? await Promise.all([M.VegPayment.find({ invoiceId: { $in: ids }, kind: 'in', status: 'posted', mode: { $ne: 'deduction' } }).select('invoiceId mode amountPaise').lean(), M.VegInvoice.find({ id: { $in: ids } }).select('id time customerId').lean()]) : [[], []];
    const cash = await cashBillCustomer(), time = new Map(invs.map(i => [i.id, i])), by = (id, m) => pays.filter(p => p.invoiceId === id && (m === 'other' ? !['cash', 'upi', 'bank'].includes(p.mode) : p.mode === m)).reduce((t, p) => t + p.amountPaise, 0);
    const out = rows.map(r => ({ ...r, time: (time.get(r.id) || {}).time || '', customer: cash && (time.get(r.id) || {}).customerId === cash.id ? 'Retail sale (no name)' : r.customer, cashPaise: by(r.id, 'cash'), upiPaise: by(r.id, 'upi'), bankPaise: by(r.id, 'bank'), otherPaise: by(r.id, 'other') }))
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : String(a.invoiceNo).localeCompare(String(b.invoiceNo), 'en', { numeric: true })));
    return { title: 'Retail sales: payment mode settled', columns: [C('date', 'Date', 'date'), C('time', 'Time'), C('invoiceNo', 'Bill No.'), C('customer', 'Customer'), C('kgMilli', 'Kg', 'qty'), C('amountPaise', 'Sales', 'money'),
      C('cashPaise', 'Cash', 'money'), C('upiPaise', 'UPI / GPay', 'money'), C('bankPaise', 'Bank', 'money'), C('otherPaise', 'Other', 'money'), C('paidPaise', 'Settled', 'money'), C('balancePaise', 'Unpaid', 'money')], rows: out };
  },
  // Vehicle rent: every load of the dates with its rent, what is paid (Money → Expenses → Pay vehicle rent), what is due, and what the farmers' Pattis have taken of it in their freight.
  async vehiclerent(q, { from, to }) {
    const loads = await M.VegLoadInvoice.find({ date: { $gte: from, $lte: to }, status: 'posted' }).sort({ date: 1, _id: 1 }).lean();
    const paid = await require('./vegLoadInvoiceController').paidByLoad(loads.map(l => l.id)), n = await names(loads.flatMap(l => (l.lines || []).map(x => x.vendorId)));
    const rows = loads.filter(l => !q.vehicle || String(l.vehicle || '').toUpperCase().includes(String(q.vehicle).toUpperCase())).map(l => { const taken = (l.rentTaken || []).reduce((s, t) => s + t.amountPaise, 0), pd = paid.get(l.id) || 0;
      return { date: l.date, no: l.no, loadNo: l.loadNo || '', vehicle: l.vehicle || '', farmers: [...new Set((l.lines || []).map(x => (n.get(x.vendorId) || {}).name || ''))].filter(Boolean).join(', '), boxes: l.totalBoxes || 0,
        rentPaise: l.rentPaise || 0, paidPaise: pd, duePaise: Math.max(0, (l.rentPaise || 0) - pd), pattiPaise: taken, note: l.rentOwn ? 'Own rent' : (l.rentPaise ? '' : 'Rent with the trip or not set') }; });
    return { title: 'Vehicle rent', columns: [C('date', 'Date', 'date'), C('no', 'Load invoice'), C('loadNo', 'Load'), C('vehicle', 'Vehicle'), C('farmers', 'Farmers'), C('boxes', 'Boxes', 'num'), C('rentPaise', 'Rent', 'money'), C('paidPaise', 'Paid', 'money'),
      C('duePaise', 'Due', 'money'), C('pattiPaise', 'In farmers\' Pattis (freight)', 'money'), C('note', 'Note')], rows };
  },
  // Vehicle rent by date: per day, the loads, the rent, what is paid, due, and taken in the Pattis.
  async vehiclerentdaily(q, range) {
    const rows = (await REPORTS.vehiclerent(q, range)).rows, by = new Map();
    for (const r of rows) { const d = by.get(r.date) || { date: r.date, loads: 0, rentPaise: 0, paidPaise: 0, duePaise: 0, pattiPaise: 0 }; d.loads++; d.rentPaise += r.rentPaise; d.paidPaise += r.paidPaise; d.duePaise += r.duePaise; d.pattiPaise += r.pattiPaise; by.set(r.date, d); }
    return { title: 'Vehicle rent by date', columns: [C('date', 'Date', 'date'), C('loads', 'Loads', 'num'), C('rentPaise', 'Rent', 'money'), C('paidPaise', 'Paid', 'money'), C('duePaise', 'Due', 'money'), C('pattiPaise', 'In farmers\' Pattis (freight)', 'money')], rows: [...by.values()].sort((a, b) => (a.date < b.date ? -1 : 1)) };
  },
  // Day cash book: for each day, the cash of the retail sales (Retail bills and CASH BILLs) less the vehicle rent paid out of it, the cash collected from customers,
  // the cash paid to vendors and transport and the other cash expenses, and the cash left (the day, and running over the days shown). Cash only: UPI and bank are left out.
  async daycashbook(q, { from, to }) {
    const range = { $gte: from, $lte: to }, cashParty = await cashBillCustomer();
    const [pays, exps] = await Promise.all([M.VegPayment.find({ date: range, status: 'posted', mode: 'cash' }).select('date kind invoiceId amountPaise').lean(),
      M.VegExpense.find({ date: range, status: 'posted', mode: 'cash' }).select('date amountPaise fromRetailCash').lean()]);
    const invIds = [...new Set(pays.filter(p => p.kind === 'in' && p.invoiceId).map(p => p.invoiceId))];
    const retail = new Set((invIds.length ? await M.VegInvoice.find({ id: { $in: invIds }, $or: [{ retailBill: true }, { note: /^Retail bill/ }, ...(cashParty ? [{ customerId: cashParty.id }] : [])] }).select('id').lean() : []).map(i => i.id));
    const by = new Map(), day = d => { if (!by.has(d)) by.set(d, { date: d, retailPaise: 0, rentPaise: 0, collectionPaise: 0, vendorPaise: 0, expensePaise: 0 }); return by.get(d); };
    for (const p of pays) { const d = day(p.date); if (p.kind === 'out') d.vendorPaise += p.amountPaise; else if (retail.has(p.invoiceId)) d.retailPaise += p.amountPaise; else d.collectionPaise += p.amountPaise; }
    for (const e of exps) { const d = day(e.date); if (e.fromRetailCash) d.rentPaise += e.amountPaise; else d.expensePaise += e.amountPaise; }
    let run = 0;
    const rows = [...by.values()].sort((a, b) => (a.date < b.date ? -1 : 1)).map(d => { const retailLeft = d.retailPaise - d.rentPaise, net = retailLeft + d.collectionPaise - d.vendorPaise - d.expensePaise; run += net;
      return { ...d, retailLeftPaise: retailLeft, netPaise: net, runningPaise: run }; });
    return { title: 'Day cash book (cash only)', columns: [C('date', 'Date', 'date'), C('retailPaise', 'Retail cash sales', 'money'), C('rentPaise', 'Less: vehicle rent from retail cash', 'money'), { ...C('retailLeftPaise', 'Retail cash left', 'money') },
      C('collectionPaise', 'Cash collected from customers', 'money'), C('vendorPaise', 'Cash paid to vendors / transport', 'money'), C('expensePaise', 'Other cash expenses', 'money'), C('netPaise', 'Cash for the day', 'money'), { ...C('runningPaise', 'Running cash (days shown)', 'money'), noTotal: true }], rows };
  },
  async vyaparibills(q, { from, to }) {
    const { list, customers } = await billsPaid(q.customerId ? [q.customerId] : null), cm = new Map(customers.map(c => [c.id, c])), want = payFilter(q);
    const rows = list.filter(x => x.bill.date >= from && x.bill.date <= to).map(({ bill: b, paidPaise }) => { const c = cm.get(b.customerId) || {};
      return { customerId: b.customerId, date: b.date, invoiceNo: b.invoiceNo, shop: c.shopNo || '', vyapari: c.name || '', kgMilli: b.lines.reduce((s, l) => s + l.qtyMilli, 0), amountPaise: b.totalPaise,
        receivedPaise: paidPaise, balancePaise: b.totalPaise - paidPaise, status: PAY[payState(b.totalPaise, paidPaise)], days: b.totalPaise > paidPaise ? daysSince(b.date) : 0 }; }).filter(r => !want || r.status === want);
    return { title: q.customerId && cm.get(q.customerId) ? `Bills of ${cm.get(q.customerId).name}` : "Vyaparis' bills and what is received", columns: [C('date', 'Date', 'date'), C('invoiceNo', 'Bill'), C('shop', 'Shop'),
      C('vyapari', 'Vyapari'), C('kgMilli', 'Kg', 'qty'), C('amountPaise', 'Amount', 'money'), C('receivedPaise', 'Received', 'money'), C('balancePaise', 'Balance', 'money'), C('status', 'Status'), { ...C('days', 'Days unpaid', 'num'), noTotal: true }], rows };
  },

  async purchases(q, { from, to }) {
    const f = { date: { $gte: from, $lte: to }, status: q.status || 'confirmed' };
    if (q.vendorId) f.vendorId = q.vendorId;
    const pattis = await M.VegPatti.find(f).sort({ date: 1, pattiNo: 1 }).lean(), n = await names(pattis.map(p => p.vendorId)), settings = await S.vegSettings();
    const rows = pattis.flatMap(p => { const fg = p.figures || V.pattiFigures(p, { amountOn: settings.pattiAmountOn });
      return fg.lines.filter(l => (!q.itemId || l.itemId === q.itemId) && (!q.grade || l.grade === q.grade)).map(l => ({ date: p.date, pattiNo: p.pattiNo, vendor: (n.get(p.vendorId) || {}).name || '', item: l.itemName, grade: l.grade,
        billedMilli: l.billedMilli, receivedMilli: l.receivedMilli, shortageMilli: l.shortageMilli, rejectedMilli: l.rejectedMilli || 0, acceptedMilli: l.acceptedMilli, ratePaise: l.ratePaise, amountPaise: l.amountPaise, costPaise: l.costPaise, status: p.status })); });
    const columns = [C('date', 'Date', 'date'), C('pattiNo', 'Patti'), C('vendor', 'Vendor'), C('item', 'Vegetable'), C('grade', 'Grade'), C('billedMilli', 'Vendor kg', 'qty'), C('receivedMilli', 'Received kg', 'qty'), C('shortageMilli', 'Short kg', 'qty'),
      C('rejectedMilli', 'Rejected kg', 'qty'), C('acceptedMilli', 'Accepted kg', 'qty'), { ...C('ratePaise', 'Rate / kg', 'money'), noTotal: true }, C('amountPaise', 'Amount', 'money'), C('costPaise', 'Landed cost', 'money'), C('status', 'Status')];
    return { title: 'Daily purchase and Patti', columns, rows };
  },
  async vendors(q, { from, to }) {
    const f = { kind: 'supplier' }; if (q.vendorId) f.id = q.vendorId;
    const vendors = await A.partiesWithBalances(f);
    const [pattis, pays, rets] = await Promise.all([M.VegPatti.find({ date: { $gte: from, $lte: to }, status: 'confirmed' }).lean(), M.VegPayment.find({ date: { $gte: from, $lte: to }, status: 'posted', kind: 'out' }).lean(), M.VegReturn.find({ date: { $gte: from, $lte: to }, status: 'posted', kind: 'vendor' }).lean()]);
    const rows = vendors.map(v => { const ps = pattis.filter(p => p.vendorId === v.id);
      return { vendor: v.name, place: v.place, pattis: ps.length, acceptedMilli: ps.reduce((s, p) => s + p.figures.acceptedMilli, 0), goodsPaise: ps.reduce((s, p) => s + p.figures.goodsPaise, 0),
        deductedPaise: ps.reduce((s, p) => s + p.figures.commissionPaise + p.figures.vendorExpensePaise, 0), netPaise: ps.reduce((s, p) => s + p.figures.netPayablePaise, 0),
        returnsPaise: rets.filter(r => r.partyId === v.id).reduce((s, r) => s + r.amountPaise, 0), paidPaise: pays.filter(p => p.partyId === v.id).reduce((s, p) => s + p.amountPaise, 0), balancePaise: v.duePaise }; })
      .filter(r => r.pattis || r.paidPaise || r.balancePaise);
    return { title: 'Vendor-wise purchase and payments', columns: [C('vendor', 'Vendor'), C('place', 'Place'), C('pattis', 'Pattis', 'num'), C('acceptedMilli', 'Accepted kg', 'qty'), C('goodsPaise', 'Goods', 'money'), C('deductedPaise', 'Commission & charges', 'money'),
      C('netPaise', 'Net payable', 'money'), C('returnsPaise', 'Returned', 'money'), C('paidPaise', 'Paid', 'money'), C('balancePaise', 'Balance now', 'money')], rows };
  },
  async transport(q, { from, to }) {
    const f = { $or: [{ arrivalDate: { $gte: from, $lte: to } }, { dispatchDate: { $gte: from, $lte: to } }] };
    if (q.companyId) f.companyId = q.companyId; if (q.vendorId) f.vendorId = q.vendorId; if (q.status) f.status = q.status;
    const ts = await M.VegTransport.find(f).sort({ _id: 1 }).lean(), n = await names(ts.flatMap(t => [t.companyId, t.vendorId]));
    const pattis = new Map((await M.VegPatti.find({ id: { $in: ts.map(t => t.pattiId).filter(Boolean) } }).select('id pattiNo figures').lean()).map(p => [p.id, p]));
    const rows = ts.map(t => { const p = pattis.get(t.pattiId);
      return { no: t.no, company: (n.get(t.companyId) || {}).name || '', lrNo: t.lrNo, vehicleNo: t.vehicleNo, vendor: (n.get(t.vendorId) || {}).name || '', dispatchDate: t.dispatchDate, arrivalDate: t.arrivalDate,
        chargesPaise: t.status === 'cancelled' ? 0 : t.freightPaise + t.otherPaise + (t.coolyPaise || 0) + (t.postagePaise || 0) + (t.cottonBoxPaise || 0), pattiNo: p ? p.pattiNo : '', shortageMilli: p && p.figures ? p.figures.shortageMilli : 0, trays: t.trays, status: t.status, notes: [t.shortageNote, t.damageNote].filter(Boolean).join(' · ') }; });
    return { title: 'Transport and consignment summary', columns: [C('no', 'No.'), C('company', 'Transport'), C('lrNo', 'LR no.'), C('vehicleNo', 'Vehicle'), C('vendor', 'Vendor'), C('dispatchDate', 'Dispatched', 'date'), C('arrivalDate', 'Arrived', 'date'),
      C('chargesPaise', 'Charges', 'money'), C('pattiNo', 'Patti'), C('shortageMilli', 'Short kg', 'qty'), C('trays', 'Trays', 'num'), C('status', 'Status'), C('notes', 'Shortage / damage')], rows };
  },
  async quality(q, { from, to }) {
    const f = { date: { $gte: from, $lte: to }, status: 'confirmed' }; if (q.vendorId) f.vendorId = q.vendorId;
    const ps = await M.VegPatti.find(f).sort({ date: 1 }).lean(), n = await names(ps.map(p => p.vendorId));
    const rows = ps.flatMap(p => p.lines.filter(l => (!q.itemId || l.itemId === q.itemId) && (!q.grade || l.grade === q.grade)).map(l => { const short = Math.max(0, (l.billedMilli || l.receivedMilli) - l.receivedMilli);
      return { date: p.date, pattiNo: p.pattiNo, vendor: (n.get(p.vendorId) || {}).name || '', item: l.itemName, grade: l.grade, receivedMilli: l.receivedMilli, shortageMilli: short, rejectedMilli: l.rejectedMilli,
        rejectedPct: l.receivedMilli ? Math.round(l.rejectedMilli * 1000 / l.receivedMilli) / 10 : 0, letInMilli: l.rejectApprovedMilli || 0, status: l.inspection.status, reason: l.inspection.reason, condition: l.inspection.condition }; }))
      .filter(r => r.rejectedMilli || r.shortageMilli || q.all);
    return { title: 'Quality rejection and shortage', columns: [C('date', 'Date', 'date'), C('pattiNo', 'Patti'), C('vendor', 'Vendor'), C('item', 'Vegetable'), C('grade', 'Grade'), C('receivedMilli', 'Received kg', 'qty'), C('shortageMilli', 'Short kg', 'qty'),
      C('rejectedMilli', 'Rejected kg', 'qty'), { ...C('rejectedPct', 'Rejected %', 'pct'), noTotal: true }, C('letInMilli', 'Let in kg', 'qty'), C('status', 'Inspection'), C('condition', 'Condition'), C('reason', 'Reason')], rows };
  },
  async stock(q) {
    const f = { status: 'open', availableMilli: { $ne: 0 } }; if (q.itemId) f.itemId = q.itemId; if (q.grade) f.grade = q.grade; if (q.vendorId) f.vendorId = q.vendorId;
    const bs = await M.VegBatch.find(f).sort({ itemName: 1, date: 1, seq: 1 }).lean(), n = await names(bs.map(b => b.vendorId)), t = today();
    const rows = bs.map(b => ({ item: b.itemName, batchNo: b.batchNo, grade: b.grade, date: b.date, ageDays: diffDays(b.date, t), location: b.location, vendor: (n.get(b.vendorId) || {}).name || '', availableMilli: b.availableMilli, unitCostPaise: V.unitCost(b), valuePaise: V.valueOf(b, Math.max(0, b.availableMilli)) }));
    return { title: 'Stock on hand by vegetable and batch', columns: [C('item', 'Vegetable'), C('batchNo', 'Batch'), C('grade', 'Grade'), C('date', 'Bought', 'date'), { ...C('ageDays', 'Days old', 'num'), noTotal: true }, C('location', 'Location'), C('vendor', 'Vendor'),
      C('availableMilli', 'In stock kg', 'qty'), { ...C('unitCostPaise', 'Cost / kg', 'money'), noTotal: true }, C('valuePaise', 'Value at cost', 'money')], rows };
  },
  // Every stock batch that came in between the dates (open or cancelled, in stock or used up), with every field the batch keeps, the arrival's price, and the kg
  // in stock at the end of the To date (the sum of the batch's stock movements up to that day): to check a day's closing stock.
  async allbatches(q, { from, to }) {
    const f = { date: { $gte: from, $lte: to } }; if (q.itemId) f.itemId = q.itemId; if (q.grade) f.grade = q.grade; if (q.vendorId) f.vendorId = q.vendorId; if (['open', 'cancelled'].includes(q.status)) f.status = q.status;
    const bs = await M.VegBatch.find(f).sort({ date: 1, seq: 1, _id: 1 }).lean(), n = await names(bs.map(b => b.vendorId));
    const ids = k => [...new Set(bs.map(b => b[k]).filter(Boolean))];
    const [arr, pat, par] = await Promise.all([M.VegArrival.find({ id: { $in: ids('arrivalId') } }).select('id no').lean(), M.VegPatti.find({ id: { $in: ids('pattiId') } }).select('id pattiNo').lean(),
      M.VegBatch.find({ id: { $in: ids('parentBatchId') } }).select('id batchNo').lean()]);
    const onDate = new Map((await M.VegMove.aggregate([{ $match: { batchId: { $in: bs.map(b => b.id) }, date: { $lte: to } } }, { $group: { _id: '$batchId', q: { $sum: '$qtyMilli' } } }])).map(x => [x._id, x.q]));
    // The arrival behind each batch: its price, its buyer (shop), how it was entered (Arrival entry at the counter, or Receive load) and its state; and the shops billed from the batch.
    const arrFull = await M.VegArrival.find({ id: { $in: ids('arrivalId') } }).select('id no entryStatus status lines.lineId lines.ratePaise lines.customerId lines.shopNo').lean();
    const priceOf = new Map(), buyerOf = new Map(), arrOf = new Map(arrFull.map(a => [a.id, a]));
    for (const a of arrFull) for (const l of a.lines) { priceOf.set(a.id + '|' + l.lineId, l.ratePaise || 0); buyerOf.set(a.id + '|' + l.lineId, { customerId: l.customerId || '', shopNo: l.shopNo || '' }); }
    const soldTo = new Map();
    for (const inv of await M.VegInvoice.find({ status: 'posted', 'lines.parts.batchId': { $in: bs.map(b => b.id) } }).select('customerId lines.parts.batchId').lean())
      for (const l of inv.lines) for (const pt of l.parts) { if (!soldTo.has(pt.batchId)) soldTo.set(pt.batchId, new Set()); soldTo.get(pt.batchId).add(inv.customerId); }
    const cn = await names([...new Set([...[...buyerOf.values()].map(x => x.customerId), ...[...soldTo.values()].flatMap(x => [...x])])]);
    const nm = id => { const c = cn.get(id) || {}; return [c.shopNo, c.name].filter(Boolean).join(' · '); };
    const ENTRY = { draft: 'Draft', submitted: 'Submitted', approved: 'Approved', billed: 'Billed' };
    const arrState = a => (!a ? '' : a.status === 'cancelled' ? 'Deleted' : a.entryStatus ? ENTRY[a.entryStatus] || a.entryStatus : a.status === 'closed' ? 'Closed' : 'Open');
    const am = new Map(arr.map(a => [a.id, a.no])), pm = new Map(pat.map(p => [p.id, p.pattiNo])), bm = new Map([...par, ...bs].map(b => [b.id, b.batchNo]));
    const SRC = { purchase: 'Purchase', arrival: 'Arrival', opening: 'Opening stock', transfer: 'Transfer', rejected_approved: 'Rejected, let in' }, iso = d => (d ? new Date(d).toISOString().slice(0, 19).replace('T', ' ') : '');
    const rows = bs.map(b => ({ id: b.id, batchNo: b.batchNo, seq: b.seq || 0, date: b.date, itemId: b.itemId, item: b.itemName || '', variety: b.variety || '', grade: b.grade, source: SRC[b.source] || b.source,
      arrival: b.arrivalId ? am.get(b.arrivalId) || b.arrivalId : '', arrivalId: b.arrivalId || '',
      enteredThrough: b.arrivalId ? (arrOf.get(b.arrivalId) || {}).entryStatus ? 'Arrival entry' : 'Receive load' : '', arrivalState: arrState(arrOf.get(b.arrivalId)),
      buyer: b.arrivalId ? (x => (x ? nm(x.customerId) || x.shopNo : ''))(buyerOf.get(b.arrivalId + '|' + b.lineId)) : '', soldTo: [...(soldTo.get(b.id) || [])].map(nm).filter(Boolean).join(', '), patti: b.pattiId ? pm.get(b.pattiId) || b.pattiId : '', pattiId: b.pattiId || '', lineId: b.lineId || '',
      vendorId: b.vendorId || '', vendor: (n.get(b.vendorId) || {}).name || '', parentBatch: b.parentBatchId ? bm.get(b.parentBatchId) || b.parentBatchId : '', parentBatchId: b.parentBatchId || '', location: b.location || '',
      inMilli: b.inMilli, costPaise: b.costPaise, unitCostPaise: V.unitCost(b), arrivalPricePaise: b.arrivalId ? priceOf.get(b.arrivalId + '|' + b.lineId) || 0 : 0, stockOnDateMilli: onDate.get(b.id) || 0,
      stockOnDateValuePaise: V.valueOf(b, Math.max(0, onDate.get(b.id) || 0)), availableMilli: b.availableMilli,
      stockOnDatePricePaise: b.arrivalId ? V.lineAmount(Math.max(0, onDate.get(b.id) || 0), priceOf.get(b.arrivalId + '|' + b.lineId) || 0) : 0, usedMilli: b.status === 'cancelled' ? 0 : b.inMilli - b.availableMilli, valuePaise: V.valueOf(b, Math.max(0, b.availableMilli)),
      status: b.status === 'cancelled' ? (b.arrivalId ? 'Cancelled: its arrival was deleted' : b.pattiId ? 'Cancelled: its Patti was cancelled' : 'Cancelled') : 'Open', entryHeld: b.entryHeld ? 'Yes' : 'No', createdBy: b.createdBy || '', createdAt: iso(b.createdAt), updatedAt: iso(b.updatedAt) }));
    const dmy = d => d.split('-').reverse().join('-');
    return { title: `All stock batches · came in ${dmy(from)}${from !== to ? ' to ' + dmy(to) : ''}`, columns: [C('batchNo', 'Batch'), C('date', 'Came in', 'date'), C('item', 'Vegetable'), C('status', 'Status'), C('source', 'Source'), C('arrival', 'Arrival'), C('enteredThrough', 'Entered through'), C('arrivalState', 'Arrival status'), C('vendor', 'Vendor'), C('buyer', 'Buyer (shop) on arrival'),
      C('soldTo', 'Sold to (bills)'), C('grade', 'Grade'),
      C('inMilli', 'In kg', 'qty'), { ...C('arrivalPricePaise', 'Arrival price / kg', 'money'), noTotal: true }, { ...C('unitCostPaise', 'Cost / kg', 'money'), noTotal: true }, C('costPaise', 'Cost', 'money'),
      C('usedMilli', 'Used kg (now)', 'qty'), C('stockOnDateMilli', `In stock kg at end of ${dmy(to)}`, 'qty'), C('stockOnDateValuePaise', `Stock value at cost, end of ${dmy(to)}`, 'money'), C('stockOnDatePricePaise', `Stock at arrival price, end of ${dmy(to)}`, 'money'),
      C('availableMilli', 'In stock kg now', 'qty'), C('valuePaise', 'Stock value now', 'money'), C('patti', 'Patti'),
      { ...C('seq', 'Seq', 'num'), noTotal: true }, C('variety', 'Variety'), C('lineId', 'Line'), C('parentBatch', 'From batch'), C('location', 'Location'),
      C('entryHeld', 'Held for arrival entry'), C('createdBy', 'Created by'), C('createdAt', 'Created at (UTC)'), C('updatedAt', 'Updated at (UTC)'), C('id', 'Batch ID'), C('itemId', 'Vegetable ID'), C('vendorId', 'Vendor ID'),
      C('arrivalId', 'Arrival ID'), C('pattiId', 'Patti ID'), C('parentBatchId', 'From batch ID')], rows };
  },
  async valuation(q) {
    const f = { status: 'open', availableMilli: { $gt: 0 } }; if (q.itemId) f.itemId = q.itemId;
    const by = new Map();
    for (const b of await M.VegBatch.find(f).lean()) { const x = by.get(b.itemId) || { item: b.itemName, batches: 0, availableMilli: 0, valuePaise: 0 }; x.batches++; x.availableMilli += b.availableMilli; x.valuePaise += V.valueOf(b, b.availableMilli); by.set(b.itemId, x); }
    const rows = [...by.values()].map(x => ({ ...x, avgCostPaise: V.share(x.valuePaise, 1000, x.availableMilli) })).sort((a, b) => b.valuePaise - a.valuePaise);
    return { title: 'Stock valuation (at cost)', columns: [C('item', 'Vegetable'), C('batches', 'Batches', 'num'), C('availableMilli', 'In stock kg', 'qty'), { ...C('avgCostPaise', 'Average cost / kg', 'money'), noTotal: true }, C('valuePaise', 'Value', 'money')], rows };
  },
  async carryover(q, { to }) {
    const f = { status: 'open', availableMilli: { $gt: 0 }, date: { $lt: to } }; if (q.itemId) f.itemId = q.itemId;
    const rows = (await M.VegBatch.find(f).sort({ date: 1, seq: 1 }).lean()).map(b => ({ item: b.itemName, batchNo: b.batchNo, grade: b.grade, date: b.date, ageDays: diffDays(b.date, to), location: b.location, availableMilli: b.availableMilli, unitCostPaise: V.unitCost(b), valuePaise: V.valueOf(b, b.availableMilli) }));
    return { title: `Unsold stock carried into ${to}`, columns: [C('item', 'Vegetable'), C('batchNo', 'Batch'), C('grade', 'Grade'), C('date', 'Bought', 'date'), { ...C('ageDays', 'Days carried', 'num'), noTotal: true }, C('location', 'Location'),
      C('availableMilli', 'Carried kg', 'qty'), { ...C('unitCostPaise', 'Cost / kg (original)', 'money'), noTotal: true }, C('valuePaise', 'Value', 'money')], rows };
  },
  async wastage(q, { from, to }) {
    const [ws, rs] = await Promise.all([M.VegWastage.find({ date: { $gte: from, $lte: to }, status: 'posted', ...(q.itemId ? { itemId: q.itemId } : {}) }).lean(), M.VegReturn.find({ date: { $gte: from, $lte: to }, status: 'posted' }).lean()]);
    const n = await names(rs.map(r => r.partyId));
    const rows = [...ws.map(w => ({ date: w.date, kind: 'Wastage · ' + w.reason.replace('_', ' '), no: w.no, party: '', item: w.itemName, batchNo: w.batchNo, qtyMilli: w.qtyMilli, costPaise: w.costPaise, amountPaise: 0, note: w.note })),
      ...rs.flatMap(r => r.lines.filter(l => !q.itemId || l.itemId === q.itemId).map(l => ({ date: r.date, kind: r.kind === 'customer' ? 'Customer return' : 'Vendor return', no: r.no, party: (n.get(r.partyId) || {}).name || '', item: l.itemName, batchNo: l.batchNo,
        qtyMilli: l.qtyMilli, costPaise: 0, amountPaise: l.amountPaise, note: r.kind === 'customer' ? (l.inspected ? `saleable ${V.qtyText(l.saleableMilli)} · damaged ${V.qtyText(l.damagedMilli)}` : 'awaiting inspection') : r.reason })))]
      .sort((a, b) => (a.date < b.date ? -1 : 1));
    return { title: 'Wastage and returns', columns: [C('date', 'Date', 'date'), C('kind', 'What'), C('no', 'No.'), C('party', 'Customer / vendor'), C('item', 'Vegetable'), C('batchNo', 'Batch'), C('qtyMilli', 'kg', 'qty'), C('costPaise', 'Wastage cost', 'money'), C('amountPaise', 'Credit / debit', 'money'), C('note', 'Note')], rows };
  },
  async distribution(q, { from, to }) {
    const f = { date: { $gte: from, $lte: to } }; if (q.customerId) f.customerId = q.customerId; if (q.status) f.status = q.status;
    const ds = await M.VegDistribution.find(f).sort({ date: 1, no: 1 }).lean(), n = await names(ds.map(d => d.customerId));
    const inv = new Map((await M.VegInvoice.find({ id: { $in: ds.map(d => d.invoiceId).filter(Boolean) } }).select('id invoiceNo').lean()).map(i => [i.id, i.invoiceNo]));
    const rows = ds.flatMap(d => d.lines.filter(l => !q.itemId || l.itemId === q.itemId).map(l => ({ date: d.date, no: d.no, shopNo: (n.get(d.customerId) || {}).shopNo || '', customer: (n.get(d.customerId) || {}).name || '', item: l.itemName, grade: l.grade,
      qtyMilli: d.status === 'cancelled' ? 0 : l.qtyMilli, receivedMilli: l.receivedMilli, returnedMilli: l.returnedMilli, shortMilli: l.shortMilli, trays: l.trays, status: d.status, invoiceNo: inv.get(d.invoiceId) || '' })))
      .filter(r => !q.shopNo || r.shopNo === String(q.shopNo).toUpperCase());
    return { title: 'Daily distribution', columns: [C('date', 'Date', 'date'), C('no', 'Delivery'), C('shopNo', 'Shop'), C('customer', 'Customer'), C('item', 'Vegetable'), C('grade', 'Grade'), C('qtyMilli', 'Dispatched kg', 'qty'), C('receivedMilli', 'Delivered kg', 'qty'),
      C('returnedMilli', 'Returned kg', 'qty'), C('shortMilli', 'Short kg', 'qty'), C('trays', 'Trays', 'num'), C('status', 'Status'), C('invoiceNo', 'Invoice')], rows };
  },
  async sales(q, { from, to }) {
    const f = { date: { $gte: from, $lte: to } }; if (q.customerId) f.customerId = q.customerId; if (q.status) f.status = q.status;
    const is = await M.VegInvoice.find(f).sort({ date: 1, invoiceNo: 1 }).lean(), n = await names(is.map(i => i.customerId));
    // Money paid on each invoice, and its deductions apart: the vegetable-wise less (₹ per kg off its vegetables, Receive invoice-wise) and any other deduction on it.
    const pays = await M.VegPayment.find({ invoiceId: { $in: is.map(i => i.id) }, status: 'posted' }).lean(), paid = new Map(), less = new Map(), lessText = new Map();
    for (const p of pays) {
      if (p.mode !== 'deduction') { paid.set(p.invoiceId, (paid.get(p.invoiceId) || 0) + p.amountPaise); continue; }
      less.set(p.invoiceId, (less.get(p.invoiceId) || 0) + p.amountPaise);
      const t = (p.lessLines || []).length ? p.lessLines.map(z => `${z.itemName} ${(z.qtyMilli / 1000).toLocaleString('en-IN')} kg × ₹${(z.perKgPaise / 100).toFixed(2)} = ₹${(z.amountPaise / 100).toFixed(2)}`).join('; ') : `Deduction ₹${(p.amountPaise / 100).toFixed(2)}`;
      lessText.set(p.invoiceId, [lessText.get(p.invoiceId), t].filter(Boolean).join('; '));
    }
    const rows = is.filter(i => !q.itemId || i.lines.some(l => l.itemId === q.itemId)).map(i => { const live = i.status === 'posted', c = n.get(i.customerId) || {};
      return { date: i.date, invoiceNo: i.invoiceNo, shopNo: c.shopNo || '', customer: c.name || '', qtyMilli: i.lines.reduce((s, l) => s + l.qtyMilli, 0), subtotalPaise: live ? i.subtotalPaise : 0, discountPaise: live ? i.discountPaise : 0,
        taxPaise: live ? i.taxPaise : 0, chargesPaise: live ? i.chargesPaise + i.roundOffPaise : 0, totalPaise: live ? i.totalPaise : 0, paidPaise: live ? paid.get(i.id) || 0 : 0, lessPaise: live ? less.get(i.id) || 0 : 0, lessDetail: live ? lessText.get(i.id) || '' : '', balancePaise: live ? i.totalPaise - (paid.get(i.id) || 0) - (less.get(i.id) || 0) : 0, status: i.status }; })
      .filter(r => !q.shopNo || r.shopNo === String(q.shopNo).toUpperCase());
    return { title: 'Sales invoices', columns: [C('date', 'Date', 'date'), C('invoiceNo', 'Invoice'), C('shopNo', 'Shop'), C('customer', 'Customer'), C('qtyMilli', 'kg', 'qty'), C('subtotalPaise', 'Subtotal', 'money'), C('discountPaise', 'Discount', 'money'),
      C('taxPaise', 'Tax', 'money'), C('chargesPaise', 'Charges & round-off', 'money'), C('totalPaise', 'Total', 'money'), C('paidPaise', 'Paid on it', 'money'), C('lessPaise', 'Vegetable less / deduction', 'money'), C('lessDetail', 'Less detail'), C('balancePaise', 'Balance', 'money'), C('status', 'Status')], rows };
  },
  async collections(q, { from, to }) {
    const f = { date: { $gte: from, $lte: to } }; if (q.customerId) f.partyId = q.customerId; if (q.vendorId) f.partyId = q.vendorId; if (q.status) f.status = q.status;
    const ps = await M.VegPayment.find(f).sort({ date: 1, _id: 1 }).lean(), n = await names(ps.map(p => p.partyId));
    const inv = new Map((await M.VegInvoice.find({ id: { $in: ps.map(p => p.invoiceId).filter(Boolean) } }).select('id invoiceNo').lean()).map(i => [i.id, i.invoiceNo]));
    const rows = ps.map(p => ({ date: p.date, no: p.no, party: (n.get(p.partyId) || {}).name || 'Walk-in', against: inv.get(p.invoiceId) || '', mode: p.mode, reference: p.reference,
      inPaise: p.kind === 'in' && p.status === 'posted' && p.mode !== 'deduction' ? p.amountPaise : 0, outPaise: p.kind === 'out' && p.status === 'posted' ? p.amountPaise : 0,
      deductionPaise: p.kind === 'in' && p.status === 'posted' && p.mode === 'deduction' ? p.amountPaise : 0, note: p.mode === 'deduction' ? p.note || '' : '', status: p.status }));   // a deduction (no money): its own column
    return { title: 'Collections and payments', columns: [C('date', 'Date', 'date'), C('no', 'No.'), C('party', 'From / to'), C('against', 'Invoice'), C('mode', 'Mode'), C('reference', 'Reference'), C('inPaise', 'Received', 'money'), C('outPaise', 'Paid', 'money'), C('deductionPaise', 'Deduction (no money)', 'money'), C('note', 'Deduction detail'), C('status', 'Status')], rows };
  },
  // Collection report, like the paper one: every receipt from a customer in the range, in voucher order, with who entered it, the customer, cash or
  // bank (UPI, bank transfer, cheque…), and the less amount (the discount given on the bill the money was taken with, from a Retail bill). Reversed receipts are left out.
  async receipts(q, { from, to }) {
    const f = { kind: 'in', status: 'posted', date: { $gte: from, $lte: to } }; if (q.customerId) f.partyId = q.customerId;   // a deduction (no money) is listed too, in its own column
    if (q.mode === 'cash') f.mode = 'cash'; else if (q.mode === 'bank') f.mode = { $nin: ['cash', 'deduction'] }; else if (q.mode === 'deduction') f.mode = 'deduction';
    const ps = await M.VegPayment.find(f).sort({ date: 1, no: 1, _id: 1 }).lean(), n = await names(ps.map(p => p.partyId));
    const inv = new Map((await M.VegInvoice.find({ id: { $in: ps.map(p => p.invoiceId).filter(Boolean) } }).select('id invoiceNo discountPaise saleLineIds').lean()).map(i => [i.id, i]));
    const lessTaken = new Set();   // a bill's less amount once, on its first receipt
    const rows = ps.map(p => {
      const c = n.get(p.partyId) || {}, i = inv.get(p.invoiceId), cash = p.mode === 'cash';
      if (p.mode === 'deduction') return { no: p.no, date: p.date, by: p.by || '', particulars: `Deduction · ${[c.shopNo, c.name].filter(Boolean).join(' ') || 'Walk-in'}${i ? ' · bill ' + i.invoiceNo : ''}${(p.lessLines || []).length ? ' · ' + p.lessLines.map(z => `${z.itemName} ${(z.qtyMilli / 1000).toLocaleString('en-IN')} kg × ₹${(z.perKgPaise / 100).toFixed(2)}`).join(', ') : ''}`,
        cashPaise: 0, bankPaise: 0, lessPaise: 0, deductionPaise: p.amountPaise, totalPaise: 0 };
      const less = i && !(i.saleLineIds || []).length && i.discountPaise && !lessTaken.has(i.id) ? (lessTaken.add(i.id), i.discountPaise) : 0;
      return { no: p.no, date: p.date, by: p.by || '', particulars: `Collection through ${cash ? 'cash' : (p.mode || 'bank').toUpperCase()} · ${[c.shopNo, c.name].filter(Boolean).join(' ') || 'Walk-in'}${i ? ' · bill ' + i.invoiceNo : ''}${p.reference ? ' · ' + p.reference : ''}`,
        cashPaise: cash ? p.amountPaise : 0, bankPaise: cash ? 0 : p.amountPaise, lessPaise: less, deductionPaise: 0, totalPaise: p.amountPaise };
    });
    return { title: 'Collection report', columns: [C('no', 'Voucher'), C('date', 'Date', 'date'), C('by', 'By'), C('particulars', 'Particulars'), C('cashPaise', 'Cash', 'money'), C('bankPaise', 'Bank / UPI / cheque', 'money'),
      C('lessPaise', 'Less amt.', 'money'), C('deductionPaise', 'Deduction (no money)', 'money'), C('totalPaise', 'Total received', 'money')], rows };
  },
  // Farmer statement of accounts, like the paper one: the opening balance on the From date, then each Patti in the range split into its Patti amount
  // (credit: we owe the farmer), the commission, the freight and the koni + cooly + postage + others (debits), the payments to the farmer and goods sent
  // back (debits), with the running closing balance (Credit: we owe the farmer; Debit: the farmer owes us). Cancelled Pattis and reversed payments left out.
  // Every farmer in one list: what was owed on the From date, the Pattis made in the dates, goods sent back, what was paid, and what is still to pay at the end of the To date
  // (their account as in the Farmer statement, so the closing figure agrees with it), the advance still to collect, and the Pattis still unpaid.
  async farmersummary(q, { from, to }) {
    const columns = [C('code', 'Code'), C('farmer', 'Farmer'), C('place', 'Place'), { ...C('openingPaise', 'Opening (owed on From)', 'money') }, C('pattiPaise', 'Pattis in the dates', 'money'), C('returnsPaise', 'Goods sent back', 'money'),
      C('paidPaise', 'Paid in the dates', 'money'), C('pendingPaise', 'Pending to pay', 'money'), C('advancePaise', 'Advance to collect', 'money'), { ...C('unpaidPattis', 'Pattis unpaid', 'num'), noTotal: true }];
    const farmers = await M.VegParty.find({ kind: 'supplier', ...(q.vendorId ? { id: q.vendorId } : {}) }).sort({ shopNo: 1, name: 1 }).lean(), rows = [];
    const unpaid = await require('./vegMoneyController').unpaidPattisMap();
    for (const p of farmers) {
      const ledger = (await A.ledgerOf(p)).filter(r => r.live);
      const net = rs => rs.reduce((t, r) => t + r.debitPaise - r.creditPaise, 0);
      const before = ledger.filter(r => r.type === 'opening' || r.date < from), within = ledger.filter(r => r.type !== 'opening' && r.date >= from && r.date <= to);
      const opening = net(before), pattis = within.filter(r => r.type === 'patti').reduce((t, r) => t + r.debitPaise, 0), returns = within.filter(r => r.type === 'return').reduce((t, r) => t + r.creditPaise, 0);
      const paid = within.filter(r => r.type === 'payment').reduce((t, r) => t + r.creditPaise, 0), pending = opening + net(within), adv = await A.advanceOutstanding(p.id);
      if (!q.vendorId && !opening && !pattis && !returns && !paid && !pending && !adv) continue;
      rows.push({ vendorId: p.id, code: p.shopNo || '', farmer: p.name, place: p.place || '', openingPaise: opening, pattiPaise: pattis, returnsPaise: returns, paidPaise: paid, pendingPaise: pending, advancePaise: adv, unpaidPattis: (unpaid.get(p.id) || []).length });
    }
    rows.sort((a, b) => b.pendingPaise - a.pendingPaise);
    return { title: 'All farmers: opening, Pattis, paid and pending to pay', columns, rows };
  },
  async farmerstatement(q, { from, to }) {
    const columns = [C('no', 'Voucher'), C('date', 'Date', 'date'), C('type', 'Type'), C('particulars', 'Particulars'), C('debitPaise', 'Debit', 'money'), C('creditPaise', 'Credit', 'money'),
      { ...C('closingPaise', 'Closing balance', 'money'), noTotal: true }, C('side', 'Cr / Dr')];
    if (!q.vendorId) return { title: 'Farmer statement of accounts', columns, rows: [], note: 'Choose the farmer' };
    const p = await M.VegParty.findOne({ id: q.vendorId }).lean() || fail('No such farmer', 404);
    const ledger = await A.ledgerOf(p), side = b => (b > 0 ? 'Credit' : b < 0 ? 'Debit' : '');
    // The ledger counts what we owe the farmer as debit; on this statement it is credit (as the farmer's account in our books).
    const opening = ledger.filter(r => r.live && (r.type === 'opening' || r.date < from)).reduce((b, r) => b + r.debitPaise - r.creditPaise, 0);
    const inRange = ledger.filter(r => r.live && r.type !== 'opening' && r.date >= from && r.date <= to);
    const pattis = new Map((await M.VegPatti.find({ id: { $in: inRange.filter(r => r.type === 'patti').map(r => r.id) } }).lean()).map(t => [t.id, t]));
    // Money paid as an advance (ahead of a Patti) is named so on the statement.
    const advIds = new Set((await M.VegPayment.find({ id: { $in: inRange.filter(r => r.type === 'payment').map(r => r.id) } }).select('id advance note pattiId transportId').lean())
      .filter(x => x.advance || (x.note === 'Advance' && !x.pattiId && !x.transportId)).map(x => x.id));
    const rows = [{ no: '', date: from, type: '', particulars: 'OPENING BALANCE', debitPaise: opening < 0 ? -opening : 0, creditPaise: opening > 0 ? opening : 0, closingPaise: Math.abs(opening), side: side(opening) }];
    let bal = opening;
    const push = (r, credit, debit, particulars, type) => { bal += credit - debit; rows.push({ no: r.ref, date: r.date, type, particulars, debitPaise: debit, creditPaise: credit, closingPaise: Math.abs(bal), side: side(bal) }); };
    for (const r of inRange) {
      if (r.type === 'patti') {
        const t = pattis.get(r.id) || {}, f = t.figures || {}, ch = t.charges || [], no = r.ref;
        const sum = list => list.reduce((x, c) => x + (c.amountPaise || 0), 0), comm = ch.filter(c => c.type === 'commission'), exp = ch.filter(c => c.type === 'vendor_expense');
        const freight = exp.filter(c => /freight/i.test(c.label || '')), rest = exp.filter(c => !/freight/i.test(c.label || ''));
        const goods = f.goodsPaise || 0;
        push(r, goods, 0, `Patti amount for Patti ${no}`, 'Patti');
        if (sum(comm)) push(r, 0, sum(comm), `Patti commission amount for Patti ${no}`, 'Patti');
        if (sum(freight)) push(r, 0, sum(freight), `Freight amount for Patti ${no}`, 'Patti');
        if (sum(rest)) push(r, 0, sum(rest), `${rest.map(c => c.label).filter((v, i, a) => a.indexOf(v) === i).join('+') || 'Koni+Cooly+Postage+Others'} for Patti ${no}`, 'Patti');
        const diff = r.debitPaise - (goods - sum(comm) - sum(exp));   // anything else in the Patti's net payable, so the balance always agrees with the account
        if (diff) push(r, diff > 0 ? diff : 0, diff < 0 ? -diff : 0, `Other adjustment for Patti ${no}`, 'Patti');
        // The advance the farmer was given earlier, taken off this Patti: shown for every Patti that collected one. The advance paid is already a payment line on this statement
        // (it lowered the balance when it was paid), so this line only says how much of it this Patti took back and does not change the balance.
        if (t.advancePaise > 0) rows.push({ no: r.ref, date: r.date, type: 'Advance', particulars: `Advance collected ₹${(t.advancePaise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} for Patti ${no} (taken off the advance given earlier; the balance is unchanged)`, debitPaise: 0, creditPaise: 0, closingPaise: Math.abs(bal), side: side(bal) });
      } else if (r.type === 'payment' && advIds.has(r.id)) push(r, r.debitPaise, r.creditPaise, `Advance given${r.note ? ' · ' + r.note : ''}`, 'Advance');
      else push(r, r.debitPaise, r.creditPaise, `${r.type === 'payment' ? 'Payment' : r.type === 'return' ? 'Goods sent back' : r.type}${r.note ? ' · ' + r.note : ''}`, r.type === 'payment' ? 'Payment' : 'Return');
    }
    return { title: `Farmer statement of accounts · ${[p.shopNo, p.name].filter(Boolean).join(' ')}`, columns, rows,
      closing: { paise: Math.abs(bal), side: side(bal) } };
  },
  // Customer statement of accounts, like the paper one: the opening balance on the From date, then each bill (debit: the customer owes us), money
  // received and goods returned (credits), with the running closing balance (Debit: the customer owes us; Credit: we owe them). Cancelled bills and
  // reversed receipts left out.
  async customerstatement(q, { from, to }) {
    const columns = [C('no', 'Voucher'), C('date', 'Date', 'date'), C('type', 'Type'), C('particulars', 'Particulars'), C('debitPaise', 'Debit', 'money'), C('creditPaise', 'Credit', 'money'),
      { ...C('closingPaise', 'Closing balance', 'money'), noTotal: true }, C('side', 'Dr / Cr')];
    if (!q.customerId) return { title: 'Customer statement of accounts', columns, rows: [], note: 'Choose the customer' };
    const c = await M.VegParty.findOne({ id: q.customerId, kind: 'customer' }).lean() || fail('No such customer', 404);
    const ledger = await A.ledgerOf(c), side = b => (b > 0 ? 'Debit' : b < 0 ? 'Credit' : '');
    const opening = ledger.filter(r => r.live && (r.type === 'opening' || r.date < from)).reduce((b, r) => b + r.debitPaise - r.creditPaise, 0);
    const inRange = ledger.filter(r => r.live && r.type !== 'opening' && r.date >= from && r.date <= to);
    const bills = new Map((await M.VegInvoice.find({ id: { $in: inRange.filter(r => r.type === 'invoice').map(r => r.id) } }).select('id saleLineIds note').lean()).map(i => [i.id, i]));
    const name = [c.shopNo, c.name].filter(Boolean).join(' ');
    const rows = [{ no: '', date: from, type: '', particulars: 'OPENING BALANCE', debitPaise: opening > 0 ? opening : 0, creditPaise: opening < 0 ? -opening : 0, closingPaise: Math.abs(opening), side: side(opening) }];
    let bal = opening;
    for (const r of inRange) {
      bal += r.debitPaise - r.creditPaise;
      const credit = r.type === 'invoice' && ((bills.get(r.id) || {}).saleLineIds || []).length > 0 && (bills.get(r.id) || {}).note !== 'Retail bill';
      const particulars = r.type === 'invoice' ? `As per ${credit ? 'Credit bill' : 'Retail sales'} : ${r.ref} · ${name}` : r.type === 'receipt' ? `Received${r.note ? ' · ' + r.note : ''}` : `Goods returned${r.note ? ' · ' + r.note.replace(/^Returned: /, '') : ''}`;
      rows.push({ no: r.ref, date: r.date, type: r.type === 'invoice' ? (credit ? 'Credit bill' : 'Retail') : r.type === 'receipt' ? 'Receipt' : 'Return', particulars,
        debitPaise: r.debitPaise, creditPaise: r.creditPaise, closingPaise: Math.abs(bal), side: side(bal) });
    }
    return { title: `Customer statement of accounts · ${name}`, columns, rows, closing: { paise: Math.abs(bal), side: side(bal) } };
  },
  // Customers who owe, worst first: HIGH when no money has come for more than 3 days or the credit limit is passed; follow them up.
  async followup(q) {
    const rows = await followUpRows({ customerId: q.customerId, shopNo: q.shopNo }), high = rows.filter(r => r.alert === 'HIGH').length;
    return { title: `Payment follow-up: ${high} high alert${high === 1 ? '' : 's'}, ${rows.length} customer${rows.length === 1 ? '' : 's'} owing`, columns: [C('alert', 'Alert'), C('shopNo', 'Shop'), C('customer', 'Customer'), C('phone', 'Phone'), C('duePaise', 'Owes', 'money'),
      { ...C('creditLimitPaise', 'Credit limit', 'money'), noTotal: true }, { ...C('usedPct', 'Limit used %', 'num'), noTotal: true }, C('lastPaid', 'Last paid', 'date'), { ...C('days', 'Days without money', 'num'), noTotal: true }, C('why', 'Why')], rows };
  },
  // Customers who bought on credit and then stopped buying: they owe, and their last bill is more than `days` (3) days old. Those who paid nothing since that bill
  // are HIGH (highlighted): they took goods on credit and have not come back to buy or to settle. The CASH BILL customer is left out.
  async stoppedbuying(q) {
    const days = /^\d{1,3}$/.test(q.days || '') ? Number(q.days) : Number((await S.vegSettings()).stopStoppedDays) || 3, t = today();
    const f = { kind: 'customer' }; if (q.customerId) f.id = q.customerId; if (q.shopNo) f.shopNo = String(q.shopNo).toUpperCase();
    const owing = (await A.partiesWithBalances(f)).filter(c => c.duePaise > 0 && c.shopNo !== 'CASH'), ids = owing.map(c => c.id);
    const lastBill = new Map(), lastPaid = new Map();
    for (const i of await M.VegInvoice.find({ customerId: { $in: ids }, status: 'posted' }).select('customerId date totalPaise invoiceNo lines.itemName lines.qtyMilli lines.byBox lines.unit').lean()) {
      const x = lastBill.get(i.customerId); if (!x || x.date < i.date || (x.date === i.date && String(x.no) < String(i.invoiceNo))) lastBill.set(i.customerId, { date: i.date, no: i.invoiceNo, totalPaise: i.totalPaise, lines: i.lines || [] });
    }
    for (const p of await M.VegPayment.find({ kind: 'in', status: 'posted', mode: { $ne: 'deduction' }, partyId: { $in: ids } }).select('partyId date amountPaise').lean()) {
      const x = lastPaid.get(p.partyId); if (!x || x.date < p.date) lastPaid.set(p.partyId, { date: p.date, amountPaise: p.amountPaise });
    }
    // The vegetables on a bill, one per vegetable: "VENDAIKAI 18 kg, BEANS 2 boxes".
    const vegOf = b => { const by = new Map(); for (const l of b.lines) { const u = l.byBox ? (l.unit === 'bag' ? 'bag' : 'box') : 'kg', k = l.itemName + '|' + u; by.set(k, (by.get(k) || 0) + (l.qtyMilli || 0)); }
      return [...by].map(([k, q]) => { const [n, u] = k.split('|'); return u === 'kg' ? `${n} ${V.qtyText(q)} kg` : `${n} ${Math.round(q / 1000)} ${u}${Math.round(q / 1000) === 1 ? '' : u === 'box' ? 'es' : 's'}`; }).join(', '); };
    const rows = owing.map(c => {
      const b = lastBill.get(c.id), p = lastPaid.get(c.id), since = b ? diffDays(b.date, t) : null, paidAfter = !!(p && b && p.date >= b.date);
      if (since === null || since <= days) return null;
      const alert = paidAfter ? 'WATCH' : 'HIGH';
      return { alert, customerId: c.id, shopNo: c.shopNo, customer: c.name, phone: c.phone || '', place: c.place || '', duePaise: c.duePaise, lastBill: b.date, lastBillNo: b.no, lastBillPaise: b.totalPaise, vegetables: vegOf(b),
        daysSinceBill: since, lastPaid: p ? p.date : '', daysSincePaid: p ? diffDays(p.date, t) : null, why: paidAfter ? `No bill for ${since} days; paid on ${p.date}` : `No bill for ${since} days and nothing paid since that bill`,
        ...(alert === 'HIGH' ? { _className: 'vrow-high' } : {}) };
    }).filter(Boolean).sort((a, b) => (a.alert === b.alert ? 0 : a.alert === 'HIGH' ? -1 : 1) || b.daysSinceBill - a.daysSinceBill || b.duePaise - a.duePaise);
    const high = rows.filter(r => r.alert === 'HIGH').length;
    return { title: `Credit customers stopped buying (no bill for over ${days} days): ${high} high alert${high === 1 ? '' : 's'}, ${rows.length} customer${rows.length === 1 ? '' : 's'}`,
      columns: [C('alert', 'Alert'), C('shopNo', 'Shop'), C('customer', 'Customer'), C('phone', 'Phone'), C('place', 'Place'), C('duePaise', 'Owes', 'money'), C('lastBill', 'Last bill', 'date'), C('lastBillNo', 'Bill no.'),
        { ...C('lastBillPaise', 'Last bill amount', 'money'), noTotal: true }, C('vegetables', 'Vegetables (last bill)'), { ...C('daysSinceBill', 'Days without buying', 'num'), noTotal: true }, C('lastPaid', 'Last paid', 'date'), { ...C('daysSincePaid', 'Days without money', 'num'), noTotal: true }, C('why', 'Why')], rows };
  },
  async outstanding(q) {
    const f = { kind: 'customer' }; if (q.customerId) f.id = q.customerId; if (q.shopNo) f.shopNo = String(q.shopNo).toUpperCase();
    const cs = await A.partiesWithBalances(f), trays = await S.trayTotals({ partyId: { $in: cs.map(c => c.id) } });
    const last = new Map(); for (const i of await M.VegInvoice.find({ customerId: { $in: cs.map(c => c.id) }, status: 'posted' }).select('customerId date').lean()) if (!last.has(i.customerId) || last.get(i.customerId) < i.date) last.set(i.customerId, i.date);
    const rows = cs.map(c => ({ shopNo: c.shopNo, customer: c.name, phone: c.phone, openingPaise: c.openingPaise, billedPaise: c.billedPaise, receivedPaise: c.receivedPaise, returnsPaise: c.returnsPaise, balancePaise: c.duePaise, trays: trays.byParty[c.id] || 0, lastInvoice: last.get(c.id) || '' }))
      .filter(r => r.balancePaise || r.trays).sort((a, b) => b.balancePaise - a.balancePaise);
    return { title: 'Customer outstanding', columns: [C('shopNo', 'Shop'), C('customer', 'Customer'), C('phone', 'Phone'), C('openingPaise', 'Opening', 'money'), C('billedPaise', 'Billed', 'money'), C('receivedPaise', 'Received', 'money'),
      C('returnsPaise', 'Returns', 'money'), C('balancePaise', 'Outstanding', 'money'), C('trays', 'Trays held', 'num'), C('lastInvoice', 'Last invoice', 'date')], rows };
  },
  async trays(q) {
    const all = await M.VegTrayMove.find(q.customerId ? { partyId: q.customerId } : {}).lean(), t = V.trayTotals(all), n = await names(Object.keys(t.byParty));
    const rows = Object.entries(t.byParty).filter(([, x]) => x).map(([id, x]) => ({ party: (n.get(id) || {}).name || '', kind: ({ customer: 'Customer', supplier: 'Vendor', transport: 'Transport' })[(n.get(id) || {}).kind] || '', shopNo: (n.get(id) || {}).shopNo || '', trays: x }))
      .sort((a, b) => b.trays - a.trays);
    rows.push({ party: 'Physical stock with us', kind: '', shopNo: '', trays: t.physical });
    return { title: 'Outstanding trays', columns: [C('party', 'With'), C('kind', 'Who'), C('shopNo', 'Shop'), { ...C('trays', 'Trays', 'num'), noTotal: true }], rows };
  },
  // Each customer's and farmer's trays in the period: what we issued to them, what came back, and where it stands. A customer's balance is the trays they hold of
  // ours; a farmer's is his trays we hold. Opening + issued/returned + other (opening balances, transfers, write-offs) = closing; reversed entries do not count.
  async traystatement(q, { from, to }) {
    const OUT = ['to_customer', 'to_vendor'], IN = ['from_customer', 'from_vendor'];
    const f = { partyId: { $ne: '' }, status: 'posted', date: { $lte: to } }; if (q.customerId) f.partyId = q.customerId; if (q.vendorId) f.partyId = q.vendorId;
    const es = await M.VegTrayMove.find(f).lean(), by = new Map();
    for (const e of es) {
      const r = by.get(e.partyId) || { opening: 0, out: 0, in: 0, other: 0, closing: 0 };
      r.closing += e.partyDelta;
      if (e.date < from) r.opening += e.partyDelta;
      else if (OUT.includes(e.type)) r.out += e.qty;
      else if (IN.includes(e.type)) r.in += e.qty;
      else r.other += e.partyDelta;
      by.set(e.partyId, r);
    }
    const n = await names([...by.keys()]), KIND = { customer: 'Customer', supplier: 'Farmer', transport: 'Transport' };
    const rows = [...by.entries()].filter(([, r]) => r.opening || r.out || r.in || r.other || r.closing).map(([id, r]) => { const p = n.get(id) || {};
      return { party: p.name || '', kind: KIND[p.kind] || '', shopNo: p.shopNo || '', meaning: p.kind === 'customer' ? 'Trays with them' : p.kind === 'supplier' ? "His trays with us" : '', opening: r.opening, out: r.out, in: r.in, other: r.other, closing: r.closing }; })
      .sort((a, b) => a.kind.localeCompare(b.kind) || a.party.localeCompare(b.party));
    return { title: 'Tray statement', columns: [C('party', 'Party'), C('kind', 'Who'), C('shopNo', 'Shop'), { ...C('opening', 'Opening', 'num'), noTotal: true }, C('out', 'Issued by us', 'num'), C('in', 'Returned to us', 'num'),
      { ...C('other', 'Other ±', 'num'), noTotal: true }, { ...C('closing', 'Balance', 'num'), noTotal: true }, C('meaning', 'Balance means')], rows };
  },
  async trayledger(q, { from, to }) {
    const f = { date: { $gte: from, $lte: to } }; if (q.customerId) f.partyId = q.customerId; if (q.vendorId) f.partyId = q.vendorId;
    const es = await M.VegTrayMove.find(f).sort({ date: 1, _id: 1 }).lean(), n = await names(es.map(e => e.partyId)), one = q.customerId || q.vendorId;
    let run = 0;
    if (one) run = (await M.VegTrayMove.find({ partyId: one, status: 'posted', date: { $lt: from } }).select('partyDelta').lean()).reduce((t, e) => t + e.partyDelta, 0);   // one party: a running balance from what they held before
    const rows = es.map(e => { if (e.status === 'posted') run += e.partyDelta; return ({ date: e.date, type: (V.TRAY_TYPES[e.type] || {}).label || e.type, party: (n.get(e.partyId) || {}).name || '', ref: e.ref.no, qty: e.qty, physical: e.status === 'posted' ? e.physicalDelta : 0, party_: e.status === 'posted' ? e.partyDelta : 0, status: e.status, note: e.note, balance: one ? run : '' }); });
    return { title: 'Tray ledger', columns: [C('date', 'Date', 'date'), C('type', 'What'), C('party', 'Party'), C('ref', 'Ref'), { ...C('qty', 'Trays', 'num'), noTotal: true }, C('physical', 'Our stock ±', 'num'), C('party_', 'Party balance ±', 'num'), ...(one ? [{ ...C('balance', 'Balance', 'num'), noTotal: true }] : []), C('status', 'Status'), C('note', 'Note')], rows };
  },
  async margin(q, { from, to }) {
    const { items } = await profitBase(from, to, q.itemId);
    const rows = items.map(x => { const net = x.revenuePaise - x.returnsPaise, gm = net - x.cogsPaise - x.wastagePaise;
      return { item: x.itemName, soldMilli: x.soldMilli - x.returnedMilli, revenuePaise: net, cogsPaise: x.cogsPaise, wastageMilli: x.wastageMilli, wastagePaise: x.wastagePaise, marginPaise: gm, marginPct: net ? Math.round(gm * 1000 / net) / 10 : 0 }; })
      .sort((a, b) => b.marginPaise - a.marginPaise);
    return { title: 'Vegetable-wise gross margin', columns: [C('item', 'Vegetable'), C('soldMilli', 'Sold kg (net of returns)', 'qty'), C('revenuePaise', 'Sales (net)', 'money'), C('cogsPaise', 'Cost of goods sold', 'money'),
      C('wastageMilli', 'Wastage kg', 'qty'), C('wastagePaise', 'Wastage cost', 'money'), C('marginPaise', 'Gross margin', 'money'), { ...C('marginPct', 'Margin %', 'pct'), noTotal: true }], rows };
  },
  // The cash sales at the counter: every cash line of the day sheet (Sales entry, Retail bill, a cash sale typed on the Patti page), with kg, rate, amount and the totals.
  async cashsales(q, { from, to }) {
    const lines = await M.VegDaySale.find({ date: { $gte: from, $lte: to }, status: 'open', mode: 'cash', ...(q.itemId ? { itemId: q.itemId } : {}), ...(q.vendorId ? { vendorId: q.vendorId } : {}) }).sort({ date: 1, lineNo: 1 }).lean();
    const n = await names(lines.flatMap(l => [l.customerId, l.vendorId])), pts = new Map((await M.VegPatti.find({ id: { $in: lines.map(l => l.pattiId).filter(Boolean) } }).select('id pattiNo').lean()).map(p => [p.id, p.pattiNo]));
    const rows = lines.map(l => ({ date: l.date, lineNo: l.lineNo, customer: (n.get(l.customerId) || {}).name || '', farmer: (n.get(l.vendorId) || {}).name || '', item: l.itemName, qtyMilli: l.qtyMilli, ratePaise: l.ratePaise, amountPaise: l.amountPaise, boxes: l.boxes || 0, patti: pts.get(l.pattiId) || '' }));
    const columns = [C('date', 'Date', 'date'), C('lineNo', 'Line', 'num'), C('customer', 'Customer'), C('farmer', 'Farmer'), C('item', 'Vegetable'), C('qtyMilli', 'Kg sold', 'qty'), { ...C('ratePaise', 'Rate', 'money'), noTotal: true },
      C('amountPaise', 'Amount', 'money'), C('boxes', 'Boxes', 'num'), C('patti', 'Farmer Patti')];
    return { title: 'Cash sales at the counter', columns: columns.map(c => (c.key === 'lineNo' ? { ...c, noTotal: true } : c)), rows };
  },
  // Daily summary: each day's sales (bills, less returns), what the farmers' Pattis of that sale day pay (their goods, less commission and charges: the net to pay),
  // the day's expenses and the profit (sales less the Patti to pay less expenses). A day with sales still waiting for a Patti shows them: its profit is not final.
  async dailysummary(q, { from, to }) {
    if (diffDays(from, to) > 92) fail('Choose at most 3 months for the daily summary');
    const [{ days }, pattis, waiting] = await Promise.all([profitBase(from, to),
      M.VegPatti.find({ status: 'confirmed', $or: [{ saleDate: { $gte: from, $lte: to } }, { saleDate: { $in: ['', null] }, date: { $gte: from, $lte: to } }] }).select('date saleDate figures').lean(),
      rateFixingRows({}, { from, to })]);
    const by = new Map(), dy = d => { if (!by.has(d)) by.set(d, { date: d, salesPaise: 0, returnsPaise: 0, pattis: 0, goodsPaise: 0, commissionPaise: 0, chargesPaise: 0, pattiPaise: 0, expensesPaise: 0, waitingPaise: 0 }); return by.get(d); };
    for (const d of days) { const r = dy(d.date); r.salesPaise += d.revenuePaise + d.otherIncomePaise; r.returnsPaise += d.returnsPaise; r.expensesPaise += d.expensesPaise; }
    for (const p of pattis) { const f = p.figures || {}, r = dy(p.saleDate || p.date); r.pattis++; r.goodsPaise += f.goodsPaise || 0; r.commissionPaise += f.commissionPaise || 0; r.chargesPaise += f.vendorExpensePaise || 0; r.pattiPaise += f.netPayablePaise || 0; }
    for (const w of waiting.filter(x => x.status !== 'Fixed')) dy(w.date).waitingPaise += w.valuePaise || 0;
    const rows = [...by.values()].sort((a, b) => a.date.localeCompare(b.date)).map(r => {
      const net = r.salesPaise - r.returnsPaise;
      return { ...r, netSalesPaise: net, profitPaise: net - r.pattiPaise - r.expensesPaise, state: r.waitingPaise > 0 ? 'Pattis pending' : r.pattis ? 'Final' : '' };
    });
    return { title: 'Daily summary: sales, Patti to pay, expenses and profit', columns: [C('date', 'Date', 'date'), C('salesPaise', 'Sales (bills)', 'money'), C('returnsPaise', 'Returns', 'money'), C('netSalesPaise', 'Net sales', 'money'),
      C('pattis', 'Pattis', 'num'), C('goodsPaise', "Farmers' goods (Patti)", 'money'), C('commissionPaise', 'Commission', 'money'), C('chargesPaise', 'Patti deductions', 'money'), C('pattiPaise', 'Patti to pay', 'money'),
      C('expensesPaise', 'Expenses', 'money'), C('profitPaise', 'Profit', 'money'), C('waitingPaise', 'Sales waiting for a Patti', 'money'), C('state', 'Status')], rows };
  },
  async pnl(q, { from, to }) {
    const { days } = await profitBase(from, to);
    const rows = days.map(d => { const gross = d.revenuePaise + d.otherIncomePaise - d.returnsPaise - d.cogsPaise - d.wastagePaise;
      return { date: d.date, revenuePaise: d.revenuePaise, otherIncomePaise: d.otherIncomePaise, returnsPaise: d.returnsPaise, cogsPaise: d.cogsPaise, wastagePaise: d.wastagePaise, grossPaise: gross, expensesPaise: d.expensesPaise, netPaise: gross - d.expensesPaise, taxPaise: d.taxPaise }; });
    return { title: 'Daily profit and loss summary', columns: [C('date', 'Date', 'date'), C('revenuePaise', 'Sales', 'money'), C('otherIncomePaise', 'Charges billed & round-off', 'money'), C('returnsPaise', 'Returns credited', 'money'), C('cogsPaise', 'Cost of goods sold', 'money'),
      C('wastagePaise', 'Wastage', 'money'), C('grossPaise', 'Gross profit', 'money'), C('expensesPaise', 'Expenses', 'money'), C('netPaise', 'Net profit', 'money'), C('taxPaise', 'Tax collected (not income)', 'money')], rows };
  }
};

// GET /veg/stopped-customers: the customers who stopped buying (HIGH: owe, no bill for over the setting's days, nothing paid since), for the entry screens to warn
// when one is chosen as the buyer; stopOn: the Super Admin's stop-billing switch is on (their credit bills are refused).
exports.stoppedCustomers = async (req, res) => {
  const s = await S.vegSettings(), days = Number(s.stopStoppedDays) || 3, rows = (await REPORTS.stoppedbuying({ days: String(days) })).rows.filter(r => r.alert === 'HIGH');
  res.json({ days, stopOn: !!s.stopStoppedBuyers, customers: rows.map(r => ({ customerId: r.customerId, customer: r.customer, shopNo: r.shopNo, duePaise: r.duePaise, lastBill: r.lastBill, lastBillNo: r.lastBillNo, daysSinceBill: r.daysSinceBill })) });
};
// GET /veg/daily-statement?from&to: the owner's profit and loss of the dates, as a statement (not a table). Sales on the bills (by kind); what the farmers' Pattis
// of those days pay (their goods, commission and charges kept, the net to pay, paid and still due); the shop's margin on the sales in Pattis (sales less the
// Patti to pay: the rate difference, the commission and the charges recovered); expenses by head; the profit; the sales of those days still waiting for a Patti
// (the profit is not final while any wait); and the money that came in and went out.
exports.dailyStatement = async (req, res) => {
  if (require('../middleware/pattiGate').noPatti(req)) fail('Pattis are not open to this login', 403);
  const { from, to } = rangeOf(req.query, 1);
  if (diffDays(from, to) > 92) fail('Choose at most 3 months');
  const inRange = { $gte: from, $lte: to };
  const [invs, retAll, pattis, exps, pays, fix] = await Promise.all([
    M.VegInvoice.find({ status: 'posted', date: inRange }).select('id note totalPaise taxPaise').lean(),
    M.VegReturn.find({ date: inRange, status: 'posted', kind: 'customer', invoiceId: { $gt: '' } }).select('amountPaise').lean(),
    M.VegPatti.find({ status: 'confirmed', $or: [{ saleDate: inRange }, { saleDate: { $in: ['', null] }, date: inRange }] }).select('id pattiNo vendorId figures advancePaise phase').lean(),
    M.VegExpense.find({ status: 'posted', date: inRange }).select('category amountPaise mode').lean(),
    M.VegPayment.find({ status: 'posted', date: inRange }).select('kind mode amountPaise pattiId partyId').lean(),
    rateFixingRows({}, { from, to })]);
  const sum = (a, f) => a.reduce((t, x) => t + (f(x) || 0), 0), net = i => (i.totalPaise || 0) - (i.taxPaise || 0);
  const kindOf = i => (i.note === 'Retail bill' ? 'retail' : i.note === 'Order bill' ? 'order' : 'billing');
  const sales = { billingPaise: sum(invs.filter(i => kindOf(i) === 'billing'), net), retailPaise: sum(invs.filter(i => kindOf(i) === 'retail'), net), orderPaise: sum(invs.filter(i => kindOf(i) === 'order'), net),
    bills: invs.length, returnsPaise: sum(retAll, r => r.amountPaise) };
  // The less given on these days' bills (vegetable-wise less / a deduction on the invoice, Receive invoice-wise), by the bill's date: the shop gets that much less for
  // them, so it comes off the net sales and the margin (whenever it was entered).
  sales.lessPaise = invs.length ? sum(await M.VegPayment.find({ status: 'posted', mode: 'deduction', invoiceId: { $in: invs.map(i => i.id) } }).select('amountPaise').lean(), x => x.amountPaise) : 0;
  sales.totalPaise = sales.billingPaise + sales.retailPaise + sales.orderPaise; sales.netPaise = sales.totalPaise - sales.returnsPaise - sales.lessPaise;
  // The Pattis: paid on each (any date) and still due.
  const paidOn = new Map();
  for (const x of pattis.length ? await M.VegPayment.find({ status: 'posted', pattiId: { $in: pattis.map(p => p.id) } }).select('pattiId amountPaise').lean() : []) paidOn.set(x.pattiId, (paidOn.get(x.pattiId) || 0) + x.amountPaise);
  const F = p => p.figures || {};
  const patti = { count: pattis.length, farmers: new Set(pattis.map(p => p.vendorId)).size, goodsPaise: sum(pattis, p => F(p).goodsPaise), commissionPaise: sum(pattis, p => F(p).commissionPaise),
    chargesPaise: sum(pattis, p => F(p).vendorExpensePaise), payablePaise: sum(pattis, p => F(p).netPayablePaise), advancePaise: sum(pattis, p => p.advancePaise),   // charges taken off the farmer (freight, cooly…)
    paidPaise: sum(pattis, p => paidOn.get(p.id)), closed: pattis.filter(p => p.phase === 'closed').length };
  patti.duePaise = Math.max(0, patti.payablePaise - patti.advancePaise - patti.paidPaise);
  // The day's sales of the farmers' goods: in a Patti, or still waiting for one.
  const fixedRows = fix.filter(x => x.status === 'Fixed'), waitRows = fix.filter(x => x.status !== 'Fixed');
  const inPattiPaise = sum(fixedRows, x => x.valuePaise), waitingPaise = sum(waitRows, x => x.valuePaise);
  patti.roundOffPaise = patti.goodsPaise - patti.commissionPaise - patti.chargesPaise - patti.payablePaise;   // the Pattis' net rounded to the rupee
  const margin = { inPattiPaise, lessPaise: sales.lessPaise, rateDiffPaise: inPattiPaise - patti.goodsPaise, commissionPaise: patti.commissionPaise, chargesPaise: patti.chargesPaise, roundOffPaise: patti.roundOffPaise };
  margin.totalPaise = margin.rateDiffPaise + margin.commissionPaise + margin.chargesPaise + margin.roundOffPaise - margin.lessPaise;   // = sales in Pattis − less given on the bills − Patti to pay
  const byHead = new Map(); for (const e of exps) byHead.set(e.category, (byHead.get(e.category) || 0) + e.amountPaise);
  const expenses = { totalPaise: sum(exps, e => e.amountPaise), heads: [...byHead.entries()].map(([head, amountPaise]) => ({ head, amountPaise })).sort((a, b) => b.amountPaise - a.amountPaise) };
  const waiting = { salesPaise: waitingPaise, farmers: new Set(waitRows.map(x => x.vendorId)).size, rows: waitRows.length };
  const profit = { netPaise: margin.totalPaise - expenses.totalPaise, final: waitRows.length === 0, marginPct: inPattiPaise ? Math.round(margin.totalPaise * 10000 / inPattiPaise) / 100 : 0 };
  const ins = pays.filter(x => x.kind === 'in'), outs = pays.filter(x => x.kind === 'out'), byMode = list => ['cash', 'upi', 'bank', 'other'].map(m => ({ mode: m, amountPaise: sum(list.filter(x => x.mode === m), x => x.amountPaise) })).filter(x => x.amountPaise);
  const money = { receivedPaise: sum(ins.filter(x => x.mode !== 'deduction'), x => x.amountPaise), receivedByMode: byMode(ins.filter(x => x.mode !== 'deduction')), deductionsPaise: sum(ins.filter(x => x.mode === 'deduction'), x => x.amountPaise),
    paidFarmersPaise: sum(outs.filter(x => x.pattiId), x => x.amountPaise), paidOtherPaise: sum(outs.filter(x => !x.pattiId), x => x.amountPaise), expensesPaise: expenses.totalPaise };
  money.netPaise = money.receivedPaise - money.paidFarmersPaise - money.paidOtherPaise - money.expensesPaise;
  res.json({ from, to, sales, patti, margin, expenses, profit, waiting, money, shop: await S.shopHeading() });
};

// GET /veg/reports/:key?from&to&…filters
exports.report = async (req, res) => {
  const fn = REPORTS[req.params.key] || fail('No such report', 404);
  const q = Object.fromEntries(Object.entries(req.query).map(([k, v]) => [k, text(v, 60)])), range = rangeOf(req.query, 1);
  const r = await fn(q, range);
  res.json({ key: req.params.key, ...range, ...r, totals: totalsOf(r.columns, r.rows), shop: await S.shopHeading() });   // shop: the printed report's heading, as on the bill
};

// GET /veg/dashboard: today at a glance, what is waiting for someone, stock, dues and trays.
// The customers to chase for money, for the dashboard: how many are high alerts and the worst few.
// Credit customers who stopped buying (no bill for over 3 days), for the dashboard: how many are HIGH (nothing paid since their last bill) and the worst few.
async function stoppedSummary() {
  const s = await S.vegSettings(), days = Number(s.stopStoppedDays) || 3, rows = (await REPORTS.stoppedbuying({ days: String(days) })).rows, high = rows.filter(r => r.alert === 'HIGH');
  return { days, stopOn: !!s.stopStoppedBuyers, high: high.length, watch: rows.length - high.length, highDuePaise: high.reduce((s, r) => s + r.duePaise, 0),
    top: high.slice(0, 8).map(r => ({ customerId: r.customerId, shopNo: r.shopNo, customer: r.customer, phone: r.phone, duePaise: r.duePaise, lastBill: r.lastBill, daysSinceBill: r.daysSinceBill })) };
}
async function followUpSummary() {
  const rows = await followUpRows(), high = rows.filter(r => r.alert === 'HIGH');
  return { high: high.length, watch: rows.filter(r => r.alert === 'WATCH').length, highDuePaise: high.reduce((s, r) => s + r.duePaise, 0), top: high.slice(0, 8).map(r => ({ customerId: r.customerId, shopNo: r.shopNo, customer: r.customer, phone: r.phone, duePaise: r.duePaise, days: r.days, why: r.why })) };
}
exports.dashboard = async (req, res) => {
  const t = today();
  const [pattis, invoices, pays, expenses, wastage, batches, drafts, dispatched, delivered, returns, parties, trays] = await Promise.all([
    M.VegPatti.find({ date: t, status: 'confirmed' }).lean(), M.VegInvoice.find({ date: t, status: 'posted' }).lean(), M.VegPayment.find({ date: t, status: 'posted' }).lean(),
    M.VegExpense.find({ date: t, status: 'posted' }).lean(), M.VegWastage.find({ date: t, status: 'posted' }).lean(), M.VegBatch.find({ status: 'open', availableMilli: { $ne: 0 } }).lean(),
    M.VegPatti.find({ status: 'draft' }).select('id pattiNo lines').lean(), M.VegDistribution.countDocuments({ status: 'dispatched' }), M.VegDistribution.countDocuments({ status: 'delivered' }),
    M.VegReturn.find({ kind: 'customer', status: 'posted', 'lines.inspected': false }).select('id').lean(), A.partiesWithBalances({}), S.trayTotals({})
  ]);
  const owed = k => parties.filter(p => p.kind === k && p.duePaise > 0).reduce((s, p) => s + p.duePaise, 0);
  const stock = new Map();
  for (const b of batches) { const x = stock.get(b.itemId) || { itemId: b.itemId, itemName: b.itemName, availableMilli: 0, valuePaise: 0, oldest: b.date }; x.availableMilli += b.availableMilli; x.valuePaise += V.valueOf(b, Math.max(0, b.availableMilli)); if (b.date < x.oldest) x.oldest = b.date; stock.set(b.itemId, x); }
  // Load stock (selling from load stock): per vegetable (Mudakku apart, from the load line's grade), the boxes, bags and kg left on the load invoices, the oldest load
  // still holding some, and their worth at the vegetable's basic prices. What is sold through an arrival with no load line counts as sold, as on Load stock.
  const LI = require('./vegLoadInvoiceController'), loads = await LI.withUnlinked(await M.VegLoadInvoice.find({ status: 'posted' }).sort({ date: 1, _id: 1 }).limit(1000).lean());
  const ls = new Map();
  for (const ld of loads) for (const l of ld.lines) {
    const left = LI.leftOf(l); if (!(left.boxes || left.bags || left.looseMilli || (left.kgMilli || 0) > 0)) continue;
    const mud = require('../services/vegLoadStock').gradeQuality(l.grade) === 'poor', k = l.itemId + (mud ? '|mud' : '');
    const x = ls.get(k) || { key: k, itemId: l.itemId, itemName: l.itemName, ...(mud ? { mudakku: true } : {}), boxes: 0, bags: 0, kgMilli: 0, looseMilli: 0, oldest: ld.date, lines: 0 };
    x.boxes += left.boxes; x.bags += left.bags; x.kgMilli += (l.boxes || l.bags) ? 0 : left.kgMilli || 0; x.looseMilli += left.looseMilli; x.lines++; if (ld.date < x.oldest) x.oldest = ld.date; ls.set(k, x);
  }
  const basic = new Map((await M.VegItem.find({ id: { $in: [...new Set([...ls.values()].map(x => x.itemId))] } }).select('id basicBoxPaise basicBagPaise basicKgPaise').lean()).map(i => [i.id, i]));
  const loadItems = [...ls.values()].map(x => { const b = basic.get(x.itemId) || {}; return { ...x, valuePaise: x.boxes * (b.basicBoxPaise || 0) + x.bags * (b.basicBagPaise || 0) + V.lineAmount(x.kgMilli + x.looseMilli, b.basicKgPaise || 0), ageDays: diffDays(x.oldest, t) }; })
    .sort((a, b) => a.oldest.localeCompare(b.oldest) || a.itemName.localeCompare(b.itemName));
  const lows = await M.VegItem.find({ lowStockMilli: { $gt: 0 }, active: true }).lean();
  const sumF = (ps, k) => ps.reduce((s, p) => s + (p.figures ? p.figures[k] : 0), 0);
  const customers = new Set(parties.filter(p => p.kind === 'customer').map(p => p.id));
  res.json({ date: t,
    today: { pattis: pattis.length, acceptedMilli: sumF(pattis, 'acceptedMilli'), purchasePaise: sumF(pattis, 'landedCostPaise'), payablePaise: sumF(pattis, 'netPayablePaise'),
      invoices: invoices.length, soldMilli: invoices.reduce((s, i) => s + i.lines.reduce((a, l) => a + l.qtyMilli, 0), 0), salesPaise: invoices.reduce((s, i) => s + i.totalPaise, 0),
      collected: V.byMode(pays.filter(p => p.kind === 'in')), paidOutPaise: pays.filter(p => p.kind === 'out').reduce((s, p) => s + p.amountPaise, 0),
      expensesPaise: expenses.reduce((s, x) => s + x.amountPaise, 0), wastageMilli: wastage.reduce((s, w) => s + w.qtyMilli, 0), wastagePaise: wastage.reduce((s, w) => s + w.costPaise, 0) },
    stock: { availableMilli: batches.reduce((s, b) => s + b.availableMilli, 0), valuePaise: batches.reduce((s, b) => s + V.valueOf(b, Math.max(0, b.availableMilli)), 0), batches: batches.length,
      carriedMilli: batches.filter(b => b.date < t).reduce((s, b) => s + b.availableMilli, 0), items: [...stock.values()].sort((a, b) => b.valuePaise - a.valuePaise),
      low: lows.filter(i => ((stock.get(i.id) || {}).availableMilli || 0) < i.lowStockMilli).map(i => ({ itemId: i.id, itemName: i.name + (i.variety ? ' · ' + i.variety : ''), availableMilli: (stock.get(i.id) || {}).availableMilli || 0, lowStockMilli: i.lowStockMilli })),
      old: batches.filter(b => b.availableMilli > 0 && diffDays(b.date, t) >= 2).map(b => ({ id: b.id, batchNo: b.batchNo, itemName: b.itemName, availableMilli: b.availableMilli, ageDays: diffDays(b.date, t) })).sort((a, b) => b.ageDays - a.ageDays).slice(0, 10) },
    loadStock: { items: loadItems, boxes: loadItems.reduce((t2, x) => t2 + x.boxes, 0), bags: loadItems.reduce((t2, x) => t2 + x.bags, 0), kgMilli: loadItems.reduce((t2, x) => t2 + x.kgMilli + x.looseMilli, 0), valuePaise: loadItems.reduce((t2, x) => t2 + x.valuePaise, 0), oldLines: loadItems.filter(x => x.ageDays > 0).reduce((t2, x) => t2 + x.lines, 0) },
    dues: { receivablePaise: owed('customer'), vendorsPaise: owed('supplier'), transportPaise: owed('transport') },
    trays: { physical: trays.physical, withCustomers: Object.entries(trays.byParty).filter(([id]) => customers.has(id)).reduce((s, [, n]) => s + Math.max(0, n), 0) },
    followUp: await followUpSummary(), stopped: await stoppedSummary(),
    waiting: { draftPattis: drafts.length, pendingInspection: drafts.reduce((s, p) => s + p.lines.filter(l => l.inspection.status === 'pending').length, 0), dispatched, toInvoice: delivered, returnsToInspect: returns.length } });
};

// GET /veg/arrival-dashboard?from&to&vendorId&itemId&shopNo&status: the admin's figures for the counter's arrivals, from the records. Today's arrivals and
// what waits (approval, bill, Patti) are counted whatever the dates; the value, payments and vendors' balances follow the filters.
exports.arrivalDashboard = async (req, res) => {
  const q = Object.fromEntries(Object.entries(req.query).map(([k, v]) => [k, text(v, 60)])), range = rangeOf(req.query, 1), t = today(), shop = String(q.shopNo || '').toUpperCase();
  const keep = (a, l) => (!q.vendorId || a.vendorId === q.vendorId) && (!q.itemId || l.itemId === q.itemId) && (!shop || l.shopNo === shop);
  const [todays, open] = await Promise.all([M.VegArrival.find({ entryStatus: { $nin: ['', 'draft'] }, status: { $ne: 'cancelled' }, date: t }).lean(),
    M.VegArrival.find({ entryStatus: { $in: ['submitted', 'approved', 'billed'] }, status: { $in: ['pending', 'open'] } })   // a closed load is sold and settled
     .select('id vendorId entryStatus lines date').lean()]);
  const tl = todays.flatMap(a => a.lines.filter(l => keep(a, l)).map(l => ({ a, l })));
  const sub = open.filter(a => a.entryStatus === 'submitted' && a.lines.some(l => keep(a, l)));
  const toBill = open.filter(a => a.entryStatus === 'approved').flatMap(a => a.lines.filter(l => !l.billStatus && keep(a, l)).map(l => ({ a, l })));
  // Billed lines whose sold kg no Patti has paid yet.
  const billedLines = open.flatMap(a => a.lines.filter(l => l.billStatus === 'billed' && keep(a, l)).map(l => ({ a, l })));
  const invs = await M.VegInvoice.find({ id: { $in: [...new Set(billedLines.map(x => x.l.invoiceId))] }, status: 'posted' }).select('id lines.parts').lean(), im = new Map(invs.map(i => [i.id, i]));
  const noPatti = billedLines.filter(({ l }) => { const inv = im.get(l.invoiceId), mine = new Set([l.batchId, l.rejectedBatchId].filter(Boolean)); return inv && inv.lines.some(x => x.parts.some(p => mine.has(p.batchId) && !p.pattiId)); });
  const rows = await arrivalRows({ ...q, status: ENTRY_STATUSES.includes(q.status) ? q.status : '' }, range);
  const pays = await M.VegPayment.find({ date: { $gte: range.from, $lte: range.to }, status: 'posted', ...(q.vendorId ? { partyId: q.vendorId } : {}) }).select('kind amountPaise').lean();
  const vendors = (await A.partiesWithBalances({ kind: 'supplier', ...(q.vendorId ? { id: q.vendorId } : {}) })).filter(p => p.duePaise > 0);
  const val = xs => xs.reduce((s, { l }) => s + V.lineAmount(l.qtyMilli - (l.rejectedMilli || 0), l.ratePaise || 0), 0);
  res.json({ ...range, today: t,
    todayArrivals: { arrivals: new Set(tl.map(x => x.a.id)).size, lines: tl.length, qtyMilli: tl.reduce((s, { l }) => s + l.qtyMilli, 0), valuePaise: tl.reduce((s, { l }) => s + V.lineAmount(l.qtyMilli, l.ratePaise || 0), 0) },
    pendingApprovals: { arrivals: sub.length, oldest: sub.reduce((d, a) => (!d || a.date < d ? a.date : d), '') },
    pendingBills: { lines: toBill.length, arrivals: new Set(toBill.map(x => x.a.id)).size, valuePaise: val(toBill) },
    pendingPatti: { lines: noPatti.length, vendors: new Set(noPatti.map(x => x.a.vendorId)).size, billedPaise: noPatti.reduce((s, { l }) => s + V.lineAmount(l.billedMilli, l.billedRatePaise) + V.lineAmount(l.rejectedBilledMilli || 0, l.rejectedRatePaise || 0), 0) },
    value: { arrivals: new Set(rows.map(x => x.arrivalId)).size, qtyMilli: rows.reduce((s, x) => s + x.qtyMilli, 0), valuePaise: rows.reduce((s, x) => s + x.valuePaise, 0), billedValuePaise: rows.reduce((s, x) => s + x.billedValuePaise, 0) },
    payments: { receivedPaise: pays.filter(p => p.kind === 'in' && p.mode !== 'deduction').reduce((s, p) => s + p.amountPaise, 0), paidPaise: pays.filter(p => p.kind === 'out').reduce((s, p) => s + p.amountPaise, 0), count: pays.length },
    vendorsOutstanding: { vendors: vendors.length, duePaise: vendors.reduce((s, p) => s + p.duePaise, 0) } });
};
