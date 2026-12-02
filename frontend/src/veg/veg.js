// Vegetables wholesale screens: small pure helpers (no React), tested in test/veg.test.js. The server works out every figure that is saved;
// the forms preview the same figures, with the same rounding (each qty × rate rounded half up to the paise), so the counter sees the total
// before saving. Quantities are thousandths of a kg; money is paise.

// Who may open the Vegetables menu (any of these); the server checks every request again.
export const VEG_VIEW = ['veg', 'vegview', 'vegapprove', 'vegreports', 'vegcollect', 'vegpurchase', 'vegsell'];
// Who sees the reports (every date): the reports permission, and the Vegetable Admin (approve) and the Vegetables manager (full Vegetables) too.
export const VEG_REPORTS = ['vegreports', 'veg', 'vegapprove'];
export const BUY = ['veg', 'vegpurchase'];
export const SELL = ['veg', 'vegsell'];
// The counter (arrival entry) with no other vegetables permission: no balances, opening figures or other screens.
export const counterOnly = perms => (perms.includes('vegcounter') || perms.includes('vegcounterparty') || perms.includes('vegdesk')) && !VEG_VIEW.some(k => perms.includes(k));

export const MODES = [['cash', 'Cash', 'ரொக்கம்'], ['upi', 'UPI / GPay', 'UPI / GPay'], ['bank', 'Bank transfer', 'வங்கி'], ['other', 'Other', 'மற்றவை']];
export const CHARGE_TYPES = [['our_expense', 'Our expense (adds to cost)'], ['vendor_expense', "Vendor's expense (taken off vendor)"], ['commission', 'Commission (taken off vendor)']];
export const WASTE_REASONS = [['spoilage', 'Spoilage'], ['damage', 'Damage'], ['transit', 'Lost in transit'], ['other', 'Other']];
export const INSPECTION = [['pending', 'Not inspected'], ['passed', 'Passed'], ['partial', 'Partly rejected'], ['rejected', 'Rejected']];

// A quantity typed in a box ("1,200", "12.5") → thousandths, or null when it is not a quantity (at most 3 decimals).
export function toMilli(v) {
  const m = /^(\d+)(?:\.(\d{1,3}))?$/.exec(String(v ?? '').trim().replace(/[,\s]/g, ''));
  return m ? Number(m[1]) * 1000 + Number((m[2] || '').padEnd(3, '0')) : null;
}
// Rupees typed in a box → paise, or null.
export function toPaise(v) {
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(v ?? '').trim().replace(/[,₹\s]/g, ''));
  return m ? Number(m[1]) * 100 + Number((m[2] || '').padEnd(2, '0')) : null;
}
const blank = v => String(v ?? '').trim() === '';
// qty × rate to the paise, half up (the same rule as the server).
export const lineAmount = (qtyMilli, ratePaise) => Math.floor((qtyMilli * ratePaise + 500) / 1000);

// 1500 → "1.5"; with grouping for the screen: 1200500 → "1,200.5".
export const qtyText = milli => { const neg = milli < 0, a = Math.abs(milli), w = Math.floor(a / 1000), f = a % 1000; return (neg ? '-' : '') + (f ? `${w}.${String(f).padStart(3, '0').replace(/0+$/, '')}` : String(w)); };
export const kg = milli => { const [w, f] = qtyText(Math.abs(milli)).split('.'); return (milli < 0 ? '-' : '') + Number(w).toLocaleString('en-IN') + (f ? '.' + f : '') + ' kg'; };
// For a form field: thousandths back to what a person types.
export const qtyField = milli => (milli ? qtyText(milli) : '');
// Kg per box × boxes → the total kg as typed in the Kg box ("20" × "5" → "100"), or null when either is not given.
export const boxKg = (perBox, boxes) => { const p = toMilli(perBox), b = parseInt(String(boxes ?? '').trim(), 10); return p > 0 && b > 0 && /^\d+$/.test(String(boxes).trim()) ? qtyText(p * b) : null; };
export const rupeeField = paise => (paise ? String(paise / 100) : '');

// Share a total over weights so the parts add up exactly (largest remainder), as the server does for the landed cost.
export function allocate(total, weights) {
  const sum = weights.reduce((s, w) => s + w, 0);
  if (!sum || total <= 0) return weights.map(() => 0);
  const parts = weights.map((w, i) => ({ i, floor: Math.floor(total * w / sum), rem: (total * w) % sum }));
  let left = total - parts.reduce((s, p) => s + p.floor, 0);
  const out = parts.map(p => p.floor);
  for (const p of [...parts].sort((a, b) => b.rem - a.rem || a.i - b.i)) { if (left <= 0) break; out[p.i]++; left--; }
  return out;
}

// The Patti form as typed → its figures and what is wrong. rows: [{ itemId, billed, received, rejected, rate }], charges: [{ type, amount }].
export function pattiPreview(rows, charges = [], amountOn = 'accepted') {
  const errors = [];
  const lines = rows.filter(r => r.itemId || !blank(r.received) || !blank(r.rate)).map((r, i) => {
    // Received kg left blank = what the vendor billed (the usual case); vendor's kg left blank = what was received.
    const received = toMilli(r.received) || toMilli(r.billed) || 0, rejected = toMilli(r.rejected) || 0, billed = toMilli(r.billed) || received, rate = toPaise(r.rate);
    if (!r.itemId) errors.push(`Row ${i + 1}: choose the vegetable`);
    if (!(received > 0)) errors.push(`Row ${i + 1}: enter the weight received`);
    if (rejected > received) errors.push(`Row ${i + 1}: rejected is more than received`);
    if (!blank(r.billed) && billed < received) errors.push(`Row ${i + 1}: received is more than the vendor's weight`);
    if (rate == null && !blank(r.rate)) errors.push(`Row ${i + 1}: the rate is not an amount`);
    const accepted = received - rejected, payable = amountOn === 'received' ? received : accepted;
    return { ...r, billedMilli: billed, receivedMilli: received, rejectedMilli: rejected, shortageMilli: Math.max(0, billed - received), acceptedMilli: accepted, ratePaise: rate || 0, amountPaise: lineAmount(Math.max(0, payable), rate || 0) };
  });
  const of = t => charges.filter(c => c.type === t).reduce((s, c) => s + (toPaise(c.amount) || 0), 0);
  const goods = lines.reduce((s, l) => s + l.amountPaise, 0), commission = of('commission'), vendorExp = of('vendor_expense'), ourExp = of('our_expense');
  const landed = goods - commission + ourExp, costs = allocate(landed, lines.map(l => l.amountPaise).some(w => w > 0) ? lines.map(l => l.amountPaise) : lines.map(l => Math.max(0, l.acceptedMilli)));
  lines.forEach((l, i) => { l.costPaise = costs[i]; l.unitCostPaise = l.acceptedMilli > 0 ? Math.floor((costs[i] * 1000 + l.acceptedMilli / 2) / l.acceptedMilli) : 0; });
  if (!lines.length) errors.push('Add at least one vegetable');
  if (goods - commission - vendorExp < 0) errors.push('The charges taken off are more than the goods are worth');
  const t = k => lines.reduce((s, l) => s + l[k], 0);
  return { lines, errors, goodsPaise: goods, commissionPaise: commission, vendorExpensePaise: vendorExp, ourExpensePaise: ourExp, netPayablePaise: roundRupee(goods - commission - vendorExp), roundOffPaise: roundRupee(goods - commission - vendorExp) - (goods - commission - vendorExp), landedCostPaise: landed,
    receivedMilli: t('receivedMilli'), acceptedMilli: t('acceptedMilli'), rejectedMilli: t('rejectedMilli'), shortageMilli: t('shortageMilli') };
}

// Buy & deliver: each row's deliveries against what was received. rows: [{ itemId, billed, received, deliveries: [{ customerId, qty }] }] →
// per row { receivedMilli, deliveredMilli, leftMilli } (left stays in stock), and what is wrong.
export function deliveryCheck(rows) {
  const errors = [];
  const lines = rows.map((r, i) => {
    const received = toMilli(r.received) || toMilli(r.billed) || 0;
    const drops = (r.deliveries || []).filter(d => d.customerId || !blank(d.qty));
    let delivered = 0;
    drops.forEach((d, j) => {
      const q = toMilli(d.qty);
      if (!d.customerId) errors.push(`Row ${i + 1}, delivery ${j + 1}: choose the customer`);
      if (!(q > 0)) errors.push(`Row ${i + 1}, delivery ${j + 1}: enter the kg delivered`);
      delivered += q || 0;
    });
    if (delivered > received) errors.push(`Row ${i + 1}: ${qtyText(delivered)} kg delivered is more than the ${qtyText(received)} kg received`);
    return { receivedMilli: received, deliveredMilli: delivered, leftMilli: received - delivered, drops: drops.length };
  });
  if (rows.some(r => r.itemId) && !lines.some(l => l.drops)) errors.push('Enter at least one delivery: the customer and the kg');
  return { lines, errors, deliveredMilli: lines.reduce((s, l) => s + l.deliveredMilli, 0), leftMilli: lines.reduce((s, l) => s + Math.max(0, l.leftMilli), 0) };
}

// The invoice form as typed → its figures and what is wrong (the server's invoiceFigures, same rounding).
// rows: [{ itemId, qty, rate, discount }]; left: itemId → kg in stock (thousandths), to warn before saving.
export function invoicePreview(rows, { discount = '', charges = [], taxPct = 0, roundOff = false, left = null } = {}) {
  const errors = [], want = {};
  const lines = rows.filter(r => r.itemId || !blank(r.qty) || !blank(r.rate)).map((r, i) => {
    const q = toMilli(r.qty), rate = toPaise(r.rate), disc = toPaise(r.discount) || 0;
    if (!r.itemId) errors.push(`Row ${i + 1}: choose the vegetable`);
    else if (!q) errors.push(`Row ${i + 1}: enter the quantity`);
    else if (rate == null) errors.push(`Row ${i + 1}: enter the rate`);
    const gross = q && rate != null ? lineAmount(q, rate) : 0;
    if (disc > gross) errors.push(`Row ${i + 1}: the discount is more than the line`);
    if (r.itemId && q) {
      want[r.itemId] = (want[r.itemId] || 0) + q;
      if (left && left[r.itemId] != null && want[r.itemId] > left[r.itemId]) errors.push(`Row ${i + 1}: only ${kg(Math.max(0, left[r.itemId]))} in stock`);
    }
    return { ...r, qtyMilli: q || 0, ratePaise: rate || 0, discountPaise: disc, grossPaise: gross, netPaise: gross - disc };
  });
  if (!lines.length) errors.push('Add at least one vegetable');
  const subtotal = lines.reduce((s, l) => s + l.netPaise, 0), disc = toPaise(discount) || 0;
  if (disc > subtotal) errors.push('The discount is more than the invoice');
  const taxable = subtotal - disc, taxBp = Math.round(Number(taxPct || 0) * 100), tax = taxBp > 0 && taxable > 0 ? Math.floor((taxable * taxBp + 5000) / 10000) : 0;
  const ch = charges.reduce((s, c) => s + (toPaise(c.amount) || 0), 0), before = taxable + tax + ch, total = roundOff ? Math.floor((before + 50) / 100) * 100 : before;
  return { lines, errors, subtotalPaise: subtotal, discountPaise: disc, taxablePaise: taxable, taxPaise: tax, chargesPaise: ch, roundOffPaise: total - before, totalPaise: total };
}

// A party's balance in words.
export function dueText(p, rupee) {
  if (!p.duePaise) return 'Settled';
  if (p.kind === 'customer') return p.duePaise > 0 ? `Owes ${rupee(p.duePaise)}` : `Advance ${rupee(-p.duePaise)}`;
  return p.duePaise > 0 ? `We owe ${rupee(p.duePaise)}` : `Paid ahead ${rupee(-p.duePaise)}`;
}
// A farmer is known by his code, so the label starts with it; a customer's shop number is not part of the name and is left out.
export const partyLabel = p => [p.kind === 'customer' ? '' : p.shopNo, p.name, p.place].filter(Boolean).join(' · ');
export const KIND = { customer: 'Customer', supplier: 'Vendor', transport: 'Transport' };

// Each line repeated by the server ("Tomato · Hybrid 12.5") is for a person; the batch label for a picker.
export const batchLabel = (b, rupee) => `${b.batchNo} · ${b.itemName}${b.grade ? ' · ' + b.grade : ''} · ${kg(b.availableMilli)} · bought ${b.date}${rupee ? ' · ' + rupee(b.unitCostPaise) + '/kg' : ''}`;

export const vegPath = { patti: id => `/veg/pattis/${id}`, invoice: id => `/veg/invoices/${id}`, party: id => `/veg/parties/${id}`, batch: id => `/veg/stock/${id}`,
  distribution: id => `/veg/distribution/${id}`, ret: id => `/veg/returns/${id}`, transport: id => `/veg/transport/${id}` };
// Double bills: more than one live bill of one customer on one date (to be merged into one bill). CASH BILL (counter sales to unknown buyers) is left out.
// rows: invoices as listed ({ id, invoiceNo, date, status, customerId, customer?, shopNo? }). → [{ key, customerId, customer, date, ids, nos }], oldest date first.
export function doubleBillGroups(rows) {
  const by = new Map();
  for (const i of rows || []) {
    if (i.status !== 'posted' || !i.customerId || i.shopNo === 'CASH') continue;
    const k = i.customerId + '|' + i.date;
    if (!by.has(k)) by.set(k, { key: k, customerId: i.customerId, customer: i.customer || '', date: i.date, ids: [], nos: [] });
    const g = by.get(k); g.ids.push(i.id); g.nos.push(i.invoiceNo);
  }
  return [...by.values()].filter(g => g.ids.length > 1).sort((a, b) => String(a.date).localeCompare(String(b.date)) || a.customer.localeCompare(b.customer));
}
export const requestId = () => 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);

// ---- Vegetables from an Excel sheet. The first row is headings: Code, Name, Variety, Local name (in English or Tamil; Name is needed). A sheet with
// no headings is read as code, name, variety, local name. Empty rows are left out. → { rows: [{ code, name, variety, localName }] } or { error }.
const ITEM_HEADS = { code: /code|குறியீடு/i, name: /^(name|vegetable|item|product|பெயர்|காய்கறி)/i, variety: /variety|வகை/i, localName: /local|tamil|உள்ளூர்|தமிழ்/i };
const cell = v => (v == null ? '' : typeof v === 'number' ? String(v) : String(v).trim());
export function itemRowsFromTable(table) {
  const t = (table || []).map(r => (r || []).map(cell));
  if (!t.length) return { error: 'The sheet is empty' };
  const at = {};
  for (const [k, re] of Object.entries(ITEM_HEADS)) at[k] = t[0].findIndex((h, i) => re.test(h) && !Object.values(at).includes(i));
  let body = t.slice(1);
  if (Object.values(at).every(i => i < 0)) { Object.assign(at, { code: 0, name: 1, variety: 2, localName: 3 }); body = t; }
  else if (at.name < 0) return { error: 'No Name column: the first row needs a heading called Name' };
  const rows = body.filter(r => r.some(c => c)).map(r => Object.fromEntries(Object.entries(at).map(([k, i]) => [k, i < 0 ? '' : r[i] || ''])));
  return rows.length ? { rows } : { error: 'There are no vegetables in the sheet' };
}
export const itemTemplate = () => [['Code', 'Name', 'Variety', 'Local name'].map(value => ({ value, fontWeight: 'bold' })),
  [{ value: 'VEG-101' }, { value: 'Tomato' }, { value: 'Hybrid' }, { value: 'தக்காளி' }]];

// ---- Customers, farmers or transport companies from an Excel sheet. Headings: Code (a customer's Shop no., a farmer's code, a Transport no.), Name, Phone,
// Place / Area, Address / Details (English or
// Tamil; Name is needed). A sheet with no headings is read as code, name, phone, place. → { rows: [{ code, name, phone, place, address }] } or { error }.
const PARTY_HEADS = { balance: /opening|balance|old bal|பாக்கி|நிலுவை/i, code: /code|shop|transport|குறியீடு|கடை/i, vehicles: /vehicle|lorry|வண்டி/i, name: /name|பெயர்/i, phone: /phone|mobile|cell|whats|தொலைபேசி|கைபேசி|அலைபேசி/i, place: /place|area|village|town|ஊர்|பகுதி|கிராமம்/i, address: /address|detail|note|முகவரி|விவரம்/i };
export function partyRowsFromTable(table) {
  // Numbers as typed (an opening balance keeps its paise; a phone or code has none).
  const t = (table || []).map(r => (r || []).map(v => (v == null ? '' : typeof v === 'number' ? String(Math.round(v * 100) / 100) : String(v).trim())));
  if (!t.length) return { error: 'The sheet is empty' };
  const at = {};
  for (const [k, re] of Object.entries(PARTY_HEADS)) at[k] = t[0].findIndex((h, i) => re.test(h) && !Object.values(at).includes(i));
  let body = t.slice(1);
  if (Object.values(at).every(i => i < 0)) { Object.assign(at, { balance: -1, code: 0, vehicles: -1, name: 1, phone: 2, place: 3, address: -1 }); body = t; }
  else if (at.name < 0) return { error: 'No Name column: the first row needs a heading called Name' };
  // balance only when the sheet has an Opening balance column (older sheets read exactly as before).
  const rows = body.filter(r => r.some(c => c)).map(r => Object.fromEntries(Object.entries(at).filter(([k, i]) => k !== 'balance' || i >= 0).map(([k, i]) => [k, i < 0 ? '' : r[i] || ''])));
  return rows.length ? { rows } : { error: 'There is nobody in the sheet' };
}
export const partyTemplate = kind => (kind === 'supplier'
  ? [['Code', 'Name', 'Area', 'Phone', 'Opening balance'], ['F-01', 'Murugesan', 'Melur', '9876543210', 0]]
  : kind === 'transport' ? [['Transport no', 'Name', 'Phone', 'Place', 'Vehicles', 'Details'], ['T-01', 'KPN Transport', '9876543210', 'Madurai', 'TN 58 AB 1234 (Tata), TN 59 CD 5678 (Eicher)', 'Night service']]
  : [['Shop no', 'Name', 'Place', 'Phone', 'Address', 'Opening balance'], ['A-12', 'Murugan Stores', 'Madurai', '9876543210', '12 Market Road', 15910]]).map((r, i) => r.map(value => ({ value, ...(i ? {} : { fontWeight: 'bold' }) })));

// ---- Opening trays from an Excel sheet: Code (or Shop no), Name, Trays. A row is found by its code, or by its name when there is no code.
// No headings: code, name, trays. → { rows: [{ code, name, trays }] } or { error }.
const TRAY_HEADS = { code: /code|shop|குறியீடு|கடை/i, name: /name|பெயர்/i, trays: /tray|தட்டு/i };
export function openingTraysFromTable(table) {
  const t = (table || []).map(r => (r || []).map(v => (v == null ? '' : String(v).trim())));
  if (!t.length) return { error: 'The sheet is empty' };
  const at = {};
  for (const [k, re] of Object.entries(TRAY_HEADS)) at[k] = t[0].findIndex((h, i) => re.test(h) && !Object.values(at).includes(i));
  let body = t.slice(1);
  if (Object.values(at).every(i => i < 0)) { Object.assign(at, { code: 0, name: 1, trays: 2 }); body = t; }
  else if (at.trays < 0) return { error: 'No Trays column: the first row needs a heading called Trays' };
  else if (at.code < 0 && at.name < 0) return { error: 'No Code or Name column: the first row needs a heading called Code (or Name)' };
  const rows = body.filter(r => r.some(c => c)).map(r => Object.fromEntries(Object.entries(at).map(([k, i]) => [k, i < 0 ? '' : r[i] || ''])));
  return rows.length ? { rows } : { error: 'There is nobody in the sheet' };
}
export const openingTraysTemplate = kind => [[kind === 'supplier' ? 'Code' : 'Shop no', 'Name', 'Trays'], [kind === 'supplier' ? 'F-01' : 'A-12', kind === 'supplier' ? 'Murugesan' : 'Murugan Stores', '10']]
  .map((r, i) => r.map(value => ({ value, ...(i ? {} : { fontWeight: 'bold' }) })));

// ---- Buy & deliver loads from an Excel sheet, one row per delivery: Date, Farmer, Vegetable, Farmer kg, Received kg, Rate, Customer, Kg, Trays, Transport,
// Vehicle, Freight (English or Tamil headings; Farmer, Vegetable, Rate, Customer and Kg are needed). A date cell is read as YYYY-MM-DD.
// → { rows: [{ date, farmer, vegetable, farmerKg, receivedKg, rate, customer, kg, trays, transport, vehicle, freight }] } or { error }.
const BD_HEADS = { date: /date|தேதி/i, farmerKg: /farmer.*kg|vendor.*kg|விவசாயி.*கிலோ/i, receivedKg: /receiv|பெற்ற/i, farmer: /farmer|vendor|விவசாயி/i, vegetable: /vegetable|item|product|காய்/i,
  rate: /rate|விலை/i, customer: /customer|shop|வாடிக்கையாளர்|கடை/i, trays: /tray|தட்டு/i, transport: /transport|போக்குவரத்து/i, vehicle: /vehicle|lorry|வண்டி/i, freight: /freight|வாடகை/i, kg: /kg|qty|quantity|கிலோ/i };
const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export function buyDeliverRowsFromTable(table) {
  const t = (table || []).map(r => (r || []).map(v => (v instanceof Date ? ymd(v) : v == null ? '' : String(v).trim())));
  if (!t.length) return { error: 'The sheet is empty' };
  const at = {};
  for (const [k, re] of Object.entries(BD_HEADS)) at[k] = t[0].findIndex((h, i) => re.test(h) && !Object.values(at).includes(i));
  const need = { farmer: 'Farmer', vegetable: 'Vegetable', rate: 'Rate', customer: 'Customer', kg: 'Kg' };
  const missing = Object.keys(need).filter(k => at[k] < 0);
  if (missing.length) return { error: `The first row needs the headings ${missing.map(k => need[k]).join(', ')}` };
  const rows = t.slice(1).filter(r => r.some(c => c)).map(r => Object.fromEntries(Object.entries(at).map(([k, i]) => [k, i < 0 ? '' : r[i] || ''])));
  return rows.length ? { rows } : { error: 'There are no deliveries in the sheet' };
}
export const buyDeliverTemplate = () => [['Date', 'Farmer', 'Vegetable', 'Farmer kg', 'Received kg', 'Rate', 'Customer', 'Kg', 'Trays', 'Transport', 'Vehicle', 'Freight'],
  ['', 'F-01', 'VEG-101', '300', '', '20', 'A-12', '100', '5', 'T-01', 'TN 58 AB 1234', '500'], ['', 'F-01', 'VEG-101', '', '', '20', 'B-2', '150', '', '', '', '']]
  .map((r, i) => r.map(value => ({ value, ...(i ? {} : { fontWeight: 'bold' }) })));

// ---- Arrival entry at the counter. QUALITY: the choices; arrivalCheck(lines, submit) → each line's value (kg × price) and what is wrong:
// a draft needs only the vegetable and kg on each line it keeps; Submit needs the price, the buyer and the quality too. Lines with nothing in them are left out.
// A load invoice line's grade → the arrival quality it means (the server does the same): Poor or Average is Mudakku ('poor'), Good 'good', any other ''.
export const gradeQuality = g => { const t = String(g || '').trim().toLowerCase(); return t === 'poor' || t === 'average' ? 'poor' : t === 'good' ? 'good' : ''; };
export const QUALITY = [['good', 'Good', 'நல்லது'], ['average', 'Average', 'சுமார்'], ['poor', 'Poor', 'மோசம்'], ['rejected', 'Rejected', 'நிராகரிப்பு']];
export function arrivalCheck(lines, submit, needPrice = true) {   // needPrice false: the counter gives no price, the admin enters it before approving
  // A row with only the buyer carried over from the row above (nothing entered yet) is the empty row at the end: it is not a line.
  const errors = [], used = lines.filter(l => l.itemId || !blank(l.qty) || !blank(l.rate));
  const out = used.map((l, i) => {
    const n = `Line ${i + 1}`, q = toMilli(l.qty), r = toPaise(l.rate), rej = blank(l.rejected) ? (l.quality === 'rejected' ? q || 0 : 0) : toMilli(l.rejected);
    if (!l.itemId) errors.push(`${n}: choose the vegetable`);
    if (!(q > 0)) errors.push(`${n}: enter the kg`);
    if (!blank(l.rate) && r == null) errors.push(`${n}: the price is not an amount`);
    if (rej == null) errors.push(`${n}: the rejected kg is not a weight`); else if (q > 0 && rej > q) errors.push(`${n}: the rejected kg is more than the kg`);
    if (submit) { if (needPrice && !(r > 0)) errors.push(`${n}: enter the price per kg`); if (!l.quality) errors.push(`${n}: choose the quality`); }
    return { ...l, qtyMilli: q || 0, ratePaise: r || 0, rejectedMilli: rej || 0, valuePaise: lineAmount(q || 0, r || 0) };
  });
  if (!out.length) errors.push('Add at least one vegetable');
  return { lines: out, errors, qtyMilli: out.reduce((s, l) => s + l.qtyMilli, 0), valuePaise: out.reduce((s, l) => s + l.valuePaise, 0) };
}

// The arrival entry with a farmer on each row: the rows in use, grouped by farmer in the order each farmer first appears (one arrival is made per farmer).
export function splitByFarmer(rows) {
  const groups = new Map();
  for (const r of rows) {
    if (!(r.itemId || !blank(r.qty) || !blank(r.rate))) continue;
    if (!groups.has(r.vendorId || '')) groups.set(r.vendorId || '', []);
    groups.get(r.vendorId || '').push(r);
  }
  return [...groups.entries()].map(([vendorId, list]) => ({ vendorId, rows: list }));
}

// Billing approved arrivals: what the chosen lines will bill, one invoice per buyer (and cash / credit), as the server will make it.
// rows: from /veg/arrival-entries/to-bill; pick: { [id|lineId]: { on, rate, rejectedRate, noBill } }; modes: { [customerId]: 'credit' | 'cash' }.
// A different price, billing rejected kg and "not billed" are decisions (an approver's, with a reason); a line all rejected needs one of them.
export const billKey = r => r.id + '|' + r.lineId;
export function billPlan(rows, pick, modes = {}) {
  const lines = [], groups = new Map(), errors = [];
  let decided = false;
  for (const r of rows) {
    const p = pick[billKey(r)] || {};
    if (!p.on) continue;
    const name = `${r.itemName.split(' · ')[0]} (${r.no})`;
    if (p.noBill) {
      if (r.acceptedMilli > 0) { errors.push(`${name}: only a line all rejected can be marked not billed`); continue; }
      decided = true; lines.push({ id: r.id, lineId: r.lineId, noBill: true }); continue;
    }
    const rateText = p.rate === undefined || p.rate === '' ? '' : String(p.rate), ratePaise = rateText ? toPaise(rateText) : r.ratePaise;
    if (rateText && !(ratePaise > 0)) { errors.push(`${name}: enter the price`); continue; }
    const rejText = p.rejectedRate === undefined || p.rejectedRate === '' ? '' : String(p.rejectedRate), rejPaise = rejText ? toPaise(rejText) : 0;
    if (rejText && !(rejPaise > 0)) { errors.push(`${name}: enter the price of the rejected kg`); continue; }
    if (r.acceptedMilli <= 0 && !rejPaise) { errors.push(`${name}: all rejected: bill the rejected kg or mark it not billed`); continue; }
    // A line entered without a buyer: the shop chosen at Billing, or a CASH BILL (no customer name, paid in full now, by cash, UPI or bank).
    // A CASH BILL chosen at the counter (cashPayMode) starts ticked here, with its payment mode.
    const cashBill = !r.customerId && (p.cashBill === undefined ? !!r.cashPayMode && !p.customerId : !!p.cashBill), payMode = ['cash', 'upi', 'bank', 'other'].includes(p.payMode) ? p.payMode : ['cash', 'upi', 'bank', 'other'].includes(r.cashPayMode) ? r.cashPayMode : 'cash';
    const cid = r.customerId || (cashBill ? 'CASH' : p.customerId || '');
    if (!cid) { errors.push(`${name}: choose the shop to bill, or tick CASH BILL`); continue; }
    if (ratePaise !== r.ratePaise || rejPaise) decided = true;
    const mode = cashBill || modes[r.customerId ? r.customerId : '-'] === 'cash' ? 'cash' : 'credit', valuePaise = lineAmount(r.acceptedMilli, ratePaise) + (rejPaise ? lineAmount(r.rejectedMilli, rejPaise) : 0);
    const k = cid + '|' + mode + (cashBill ? '|' + payMode : ''), g = groups.get(k) || { customerId: cid, buyer: cashBill ? 'CASH BILL' : r.buyer || p.buyer || '', shopNo: cashBill ? '' : r.shopNo || p.shopNo || '', mode, ...(cashBill ? { cashBill: true, payMode } : {}), lines: 0, qtyMilli: 0, valuePaise: 0 };
    g.lines++; g.qtyMilli += r.acceptedMilli + (rejPaise ? r.rejectedMilli : 0); g.valuePaise += valuePaise; groups.set(k, g);
    lines.push({ id: r.id, lineId: r.lineId, ...(rateText && ratePaise !== r.ratePaise ? { rate: rateText } : {}), ...(rejPaise ? { rejectedRate: rejText } : {}), ...(r.customerId ? {} : cashBill ? { cashBill: true, payMode } : { customerId: cid }), mode });
  }
  const gs = [...groups.values()];
  return { lines, groups: gs, decided, errors, valuePaise: gs.reduce((s, g) => s + g.valuePaise, 0) };
}

// The sales ticked in "Add more sales": how many, their kg and their amount (whole paise and milli-kg), each counted once.
export function pickedSales(sales, pick) {
  const chosen = (sales || []).filter(s => pick && pick[s.key]);
  return { chosen, count: chosen.length, qtyMilli: chosen.reduce((t, s) => t + s.qtyMilli, 0), valuePaise: chosen.reduce((t, s) => t + s.valuePaise, 0) };
}

// Patti rate fixing: what each farmer's Patti will come to, as the server makes it. rows: from /veg/rate-fixing; ed: { [key]: { qty1, rate1, qty2, rate2 } }
// (blank weight / rate 1: the kg sold at the average rate; a second pair only when entered); pct: the commission %. The commission is worked out per farmer.
// Vegetables for a picker: by code, smallest first (915 before 919; numbers by value, so 9 comes before 10); those with no code after them, by name. An entry with no id ("All vegetables") stays first.
export const sortItemsByCode = items => [...items].sort((a, b) => (a.id === '' ? 0 : 1) - (b.id === '' ? 0 : 1) || (!a.code - !b.code)
  || String(a.code || '').localeCompare(String(b.code || ''), 'en', { numeric: true }) || String(a.name || '').localeCompare(String(b.name || ''), 'en', { numeric: true }));
// How small the printed Patti's letters go so a long vegetable list still fits its page: 0 (normal) to 3 (smallest). A row with a Tamil name under it counts as one and a half rows. The landscape sheet has a fixed height, so it shrinks sooner.
export const pattiDensity = (rows, orient) => { const n = Number(rows) || 0, at = orient === 'port' ? [6, 10, 14] : [5, 8, 12]; return n <= at[0] ? 0 : n <= at[1] ? 1 : n <= at[2] ? 2 : 3; };
// The Patti amount is a whole number of rupees (paise rounded off, half up), as the server saves it.
export const roundRupee = paise => (paise > 0 ? Math.floor((paise + 50) / 100) * 100 : paise);
export function fixPreview(rows, ed, pct, deductions = {}) {   // deductions: { [farmerId]: paise }, the load charges taken off the Patti of a farmer with arrival sales
  const errors = [], byKey = {}, farmers = new Map(), bp = /^\d+(\.\d{1,2})?$/.test(String(pct)) && Number(pct) <= 100 ? Math.round(Number(pct) * 100) : null;
  if (bp === null) errors.push('The commission is a percentage from 0 to 100');
  for (const r of rows) {
    const e = ed[r.key] || {}, has = v => v !== undefined && String(v).trim() !== '', name = `${r.farmer} · ${r.itemName.split(' · ')[0]}`;
    const q1 = has(e.qty1) ? toMilli(e.qty1) : r.qtyMilli, p1 = has(e.rate1) ? toPaise(e.rate1) : r.avgRatePaise;
    if (!(q1 > 0)) errors.push(`${name}: enter the Patti weight 1`);
    if (has(e.rate1) && p1 == null) errors.push(`${name}: the Patti rate 1 is not a number`);
    let v = q1 > 0 && p1 >= 0 ? lineAmount(q1, p1) : 0;
    if (has(e.qty2) || has(e.rate2)) {
      const q2 = toMilli(e.qty2), p2 = toPaise(e.rate2);
      if (!(q2 > 0)) errors.push(`${name}: enter the Patti weight 2`); else if (p2 == null) errors.push(`${name}: enter the Patti rate 2`); else v += lineAmount(q2, p2);
    }
    byKey[r.key] = { valuePaise: v };
    farmers.set(r.vendorId, (farmers.get(r.vendorId) || 0) + v);
  }
  const goods = [...farmers.values()].reduce((s, x) => s + x, 0), commission = bp === null ? 0 : [...farmers.values()].reduce((s, x) => s + Math.floor((x * bp + 5000) / 10000), 0);
  const ded = [...farmers.keys()].reduce((s, id) => s + ((deductions || {})[id] || 0), 0);
  return { byKey, goodsPaise: goods, commissionPaise: commission, deductionsPaise: ded, netPaise: roundRupee(goods - commission - ded), farmers: [...farmers.keys()], errors };
}

// Retail bill (the old FrmRetail screen): the vegetables' value, less amount, the customer's old balance, the bill amount (old balance + this bill) and what is
// left after the collection taken now. Built on invoicePreview, so the server works it out the same way (less amount = the invoice discount).
export function retailFigures(rows, { oldBalancePaise = 0, collection = '', less = '', taxPct = 0, roundOff = false, left = null } = {}) {
  const f = invoicePreview(rows, { discount: less, taxPct, roundOff, left }), collected = toPaise(collection) || 0;
  const errors = [...f.errors];
  if (collection !== '' && toPaise(collection) == null) errors.push('Collection: enter an amount');
  const billPaise = oldBalancePaise + f.totalPaise;
  return { ...f, errors, vegValuePaise: f.subtotalPaise, lessPaise: f.discountPaise, oldBalancePaise, collectionPaise: collected, billPaise, balanceAfterPaise: billPaise - collected };
}
// The vegetable for a code typed in the Code box (not case-sensitive), or none.
export const itemByCode = (items, code) => { const c = String(code || '').trim().toLowerCase(); return c ? items.find(i => (i.code || '').toLowerCase() === c) || null : null; };

// Rough work: one line of a sum, worked out.
export const roughValue = line => {
  const t = String(line || '').replace(/[×xX]/g, '*').replace(/÷/g, '/').replace(/,/g, '').replace(/₹/g, '').trim();
  if (!t || !/^[\d\s.+\-*/()%]+$/.test(t) || !/\d/.test(t)) return null;
  // A small calculator: numbers, + − × ÷, brackets and % (of 100); anything else is not a sum.
  const toks = t.match(/\d*\.?\d+|[+\-*/()%]/g) || [];
  if (toks.join('') !== t.replace(/\s+/g, '')) return null;
  let i = 0;
  const peek = () => toks[i], take = () => toks[i++];
  const factor = () => {
    const k = take();
    if (k === '-') return -factor();
    if (k === '+') return factor();
    if (k === '(') { const v = expr(); if (take() !== ')') throw new Error('bracket'); return post(v); }
    const n = Number(k); if (!Number.isFinite(n)) throw new Error('number'); return post(n);
  };
  const post = v => { while (peek() === '%') { take(); v /= 100; } return v; };
  const term = () => { let v = factor(); while (peek() === '*' || peek() === '/') { const o = take(), r = factor(); v = o === '*' ? v * r : v / r; } return v; };
  function expr() { let v = term(); while (peek() === '+' || peek() === '-') { const o = take(), r = term(); v = o === '+' ? v + r : v - r; } return v; }
  try { const v = expr(); return i === toks.length && Number.isFinite(v) ? Math.round(v * 100) / 100 : null; } catch (e) { return null; }
};

// A whole date typed into a date box (year 2000 or later, within min/max): half-typed dates are not passed on.
export const wholeDate = (x, min, max) => /^\d{4}-\d{2}-\d{2}$/.test(x || '') && x >= '2000-01-01' && (!min || x >= min) && (!max || x <= max);
// From or To changed on its own: the other date stays. The list follows only while From is on or before To.
export const moveRange = (value, k, x) => ({ ...value, [k]: x });

// What a customer may owe at most: the credit limit plus a premium customer's allowance; Infinity when there is no limit (as the server works it out).
export const creditAllowed = p => { const lim = (p && p.creditLimitPaise) || 0; return lim > 0 ? lim + (p.premium ? Math.round(lim * (Number(p.premiumGracePct) || 0) / 100) : 0) : Infinity; };

// The usual vegetables first: the ones with a score (how often they came in and were sold lately), most first, up to `top`, each marked ★; then the rest as usual.
// An "All" choice (id '') stays first.
export const withUsualFirst = (sorted, score = {}, top = 12) => {
  const all = sorted.filter(i => i.id === ''), rest = sorted.filter(i => i.id !== '');
  const usual = rest.filter(i => (score[i.id] || 0) > 0).sort((a, b) => score[b.id] - score[a.id]).slice(0, top), ids = new Set(usual.map(i => i.id));
  return [...all, ...usual.map(i => ({ ...i, usual: true })), ...rest.filter(i => !ids.has(i.id))];
};

// On the bill (screen and print) a vegetable at one rate is one line: its lines (one per arrival or sale) are added up (kg or boxes, amount); another rate,
// or the same vegetable sold by the box, is its own line. The bill's own lines stay as they are (edit, returns, Pattis): only what is shown is combined.
export function billPrintLines(lines) {
  const out = [], at = new Map();
  for (const l of lines) {
    const k = (l.itemId || l.itemName) + '|' + (l.ratePaise || 0) + '|' + (l.byBox ? (l.unit === 'bag' ? 'bag' : 'box') : 'kg');
    if (!at.has(k)) { at.set(k, out.length); out.push({ ...l, qtyMilli: l.qtyMilli || 0, netPaise: l.netPaise || 0 }); continue; }
    const g = out[at.get(k)]; g.qtyMilli += l.qtyMilli || 0; g.netPaise += l.netPaise || 0; if (l.lessPaise) { g.lessPaise = (g.lessPaise || 0) + l.lessPaise; g.lessPerKgPaise = g.lessPerKgPaise || l.lessPerKgPaise; }
  }
  return out;
}
// On the printed Patti a vegetable sold at one rate is one line: its lines (one per sale or arrival) are added up (bags, boxes, kg, amount); another rate is
// its own line.
export function pattiPrintLines(lines) {
  const out = [], at = new Map();
  for (const l of lines) {
    if (l.splitMilli > 0 && !(l.receivedMilli > 0)) continue;   // a row all given to split Pattis is not printed
    const kgOf = x => (x.payableMilli != null ? x.payableMilli : x.acceptedMilli) || 0, k = (l.itemId || l.itemName) + '|' + (l.ratePaise || 0) + (l.mudakku ? '|mud' : '');
    if (!at.has(k)) { at.set(k, out.length); out.push({ ...l, itemName: String(l.itemName || '').replace(/ · leftover \([^)]*\)$/, ''), payableMilli: kgOf(l), trays: l.trays || 0, boxes: l.boxes || 0, amountPaise: l.amountPaise || 0 }); continue; }
    const g = out[at.get(k)]; g.payableMilli += kgOf(l); g.trays += l.trays || 0; g.boxes += l.boxes || 0; g.amountPaise += l.amountPaise || 0;
  }
  return out;
}

// Split Patti preview (the server decides): what each farmer split to gets and what the Patti keeps, with the same commission and rounding as the server.
// p: the Patti (lines, charges, commissionPct); parts: [{ pct, rows: { [lineId]: { qty, rate } }, ded: { [charge label]: rupees } }].
// A farmer's deduction is taken off the Patti's same deduction as far as it has it (the rest is their own), as the server does.
// Returns { parts: [{ goodsPaise, commissionPaise, deductionsPaise, netPaise }], left: { milli: { [lineId]: kg left }, goodsPaise, commissionPaise, netPaise }, over: [lineId] }.
export function splitPreview(p, parts) {
  const comm = (goods, pct) => { const t = blank(pct) ? String(p.commissionPct || '10') : String(pct), bp = /^\d+(\.\d{1,2})?$/.test(t) && Number(t) <= 100 ? Math.round(Number(t) * 100) : 0; return Math.floor((goods * bp + 5000) / 10000); };
  const left = new Map(p.lines.map(l => [l.lineId, l.receivedMilli || 0])), dedLeft = new Map((p.charges || []).filter(c => c.type === 'vendor_expense').map(c => [c.label, c.amountPaise]));
  const out = parts.map(x => {
    let goods = 0, ded = 0;
    for (const l of p.lines) {
      const r = (x.rows || {})[l.lineId], q = r ? toMilli(r.qty) || 0 : 0;
      if (!q) continue;
      left.set(l.lineId, left.get(l.lineId) - q);
      goods += lineAmount(q, blank(r.rate) ? l.ratePaise : toPaise(r.rate) || 0);
    }
    for (const [label, v] of Object.entries(x.ded || {})) { const a = toPaise(v) || 0; if (!a) continue; dedLeft.set(label, Math.max(0, (dedLeft.get(label) || 0) - a)); ded += a; }
    const commission = comm(goods, x.pct);
    return { goodsPaise: goods, commissionPaise: commission, deductionsPaise: ded, netPaise: roundRupee(goods - commission - ded) };
  });
  const goods = p.lines.reduce((t, l) => t + lineAmount(Math.max(0, left.get(l.lineId)), l.ratePaise), 0), commission = comm(goods, '');
  const others = (p.charges || []).filter(c => c.type !== 'commission').reduce((t, c) => t + (c.type === 'vendor_expense' && dedLeft.has(c.label) ? Math.max(0, dedLeft.get(c.label)) : c.amountPaise), 0);
  return { parts: out, left: { milli: Object.fromEntries(left), goodsPaise: goods, commissionPaise: commission, netPaise: roundRupee(goods - commission - others) },
    over: [...left].filter(([, v]) => v < 0).map(([k]) => k) };
}

// Split Patti, one row per vegetable: the Patti's rows of a vegetable (one per day, Mudakku apart) grouped, with their total kg, boxes and bags and the rate when they share one.
export function splitGroups(lines) {
  // splitMilli / splitBoxes / splitBags: given to split Pattis already; total = on the Patti now + split already. A row all split away counts in the totals only.
  const by = new Map();
  for (const l of lines) {
    if (l.fromStock || !(l.receivedMilli > 0 || l.splitMilli > 0)) continue;
    const k = String(l.itemId) + (l.mudakku ? '|mud' : ''), g = by.get(k) || { key: k, itemId: l.itemId, itemName: l.itemName, mudakku: !!l.mudakku, lines: [], milli: 0, boxes: 0, bags: 0, splitMilli: 0, splitBoxes: 0, splitBags: 0, rates: new Set() };
    if (l.receivedMilli > 0) { g.lines.push(l); g.rates.add(l.ratePaise); }
    g.milli += l.receivedMilli || 0; g.boxes += l.boxes || 0; g.bags += l.trays || 0; g.splitMilli += l.splitMilli || 0; g.splitBoxes += l.splitBoxes || 0; g.splitBags += l.splitBags || 0;
    by.set(k, g);
  }
  return [...by.values()].map(({ rates, ...g }) => ({ ...g, totalMilli: g.milli + g.splitMilli, totalBoxes: g.boxes + g.splitBoxes, totalBags: g.bags + g.splitBags, ratePaise: rates.size === 1 ? [...rates][0] : null }));
}
// Each farmer's kg, boxes and bags of a vegetable spread over its rows, first rows first (what earlier farmers took is gone): kg up to what each row has, the boxes and bags
// over the rows that got kg. More than the rows have stays on the last row, so the preview (and the server) say it is over.
// parts: [{ groups: { [group key]: { qty, rate, boxes, bags } } }] → [{ [lineId]: { qty, rate, boxes, bags } }], as typed text.
export function spreadSplit(groups, parts) {
  const left = new Map();
  for (const g of groups) for (const l of g.lines) left.set(l.lineId, { milli: l.receivedMilli, boxes: l.boxes || 0, bags: l.trays || 0 });
  const whole = v => { const n = Number(String(v ?? '').trim()); return Number.isInteger(n) && n > 0 ? n : 0; };
  return parts.map(x => {
    const rows = {};
    for (const g of groups) {
      const e = (x.groups || {})[g.key]; if (!e) continue;
      let q = toMilli(e.qty) || 0;
      if (!q) continue;
      const got = [];
      g.lines.forEach((l, i) => { const lf = left.get(l.lineId), t = i === g.lines.length - 1 ? q : Math.min(q, Math.max(0, lf.milli)); if (t > 0) { got.push(l); rows[l.lineId] = { qty: qtyText(t), rate: blank(e.rate) ? '' : String(e.rate).trim(), boxes: '', bags: '' }; lf.milli -= t; q -= t; } });
      for (const [k, own] of [['boxes', 'boxes'], ['bags', 'bags']]) {
        let n = whole(e[k]);
        got.forEach((l, i) => { const lf = left.get(l.lineId), t = i === got.length - 1 ? n : Math.min(n, Math.max(0, lf[own])); if (t > 0) { rows[l.lineId][k] = String(t); lf[own] -= t; n -= t; } });
      }
    }
    return rows;
  });
}
