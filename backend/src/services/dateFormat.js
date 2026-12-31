// Dates are stored as 'YYYY-MM-DD' (models/options.js), and the app cannot save them any other way. Records put straight into the database can have them as 'DD-MM-YYYY', as '05/06/2021' or as a
// database date; no report would find those. At every start they are rewritten as 'YYYY-MM-DD', day first as written in India. What was there before is kept in the collection 'date_fixes'.
// A date that cannot be read for certain is left as it is, and counted on the Profit & Loss and TDS tabs (clientLedgerController.records).
'use strict';
const M = require('../models');
const { DATE } = require('../models/options');
const { dayOf, isDate } = require('../utils/dates');

const MODELS = ['ChitGroup', 'ChitAuction', 'ChitPayment', 'ChitPayout', 'ChitCompanyEntry', 'ChitExit', 'ChitBadDebt', 'ChitWallet', 'FinLoan', 'FinAccrual', 'FinPayment', 'FinAdjustment', 'FinExpense', 'Expense', 'CashTxn', 'TdsEntry', 'InvestorPayment'];
const MORE = { FinLoan: ['maturityDate', 'closedDate', 'disbursement.date'] };   // dates that may be blank, so the schema does not check them
const pathsOf = name => { const paths = [...(MORE[name] || [])]; M[name].schema.eachPath((p, t) => { if (String(t.options.match) === String(DATE)) paths.push(p); }); return paths; };

// Any way a date may be written, as 'YYYY-MM-DD'; '' when it is not a date for certain.
function toISO(v) {
  if (v instanceof Date) return isNaN(v) ? '' : dayOf(v);
  const s = String(v == null ? '' : v).trim(), p = n => n.padStart(2, '0');
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) return toISO(new Date(s));
  const a = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(s), b = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s), iso = a ? `${a[3]}-${p(a[2])}-${p(a[1])}` : b ? `${b[1]}-${p(b[2])}-${p(b[3])}` : '';
  return isDate(iso) ? iso : '';
}

const notISO = path => ({ $and: [{ [path]: { $nin: [null, ''] } }, { [path]: { $not: DATE } }] });

async function fixDates() {
  let fixed = 0, left = 0;
  for (const name of MODELS) for (const path of pathsOf(name)) {
    const c = M[name].collection, kept = c.conn.db.collection('date_fixes');
    for (const d of await c.find(notISO(path), { projection: { [path]: 1 } }).toArray()) {
      const was = path.split('.').reduce((o, k) => (o ? o[k] : o), d), now = toISO(was);
      if (!now) { left++; continue; }
      try { await kept.insertOne({ collection: c.collectionName, record: d._id, field: path, was, now, at: new Date() }); await c.updateOne({ _id: d._id, [path]: was }, { $set: { [path]: now } }); fixed++; } catch (e) { left++; console.error(`Date of ${name} ${d._id} not changed: ${e.message}`); }
    }
  }
  if (fixed || left) console.log(`Dates rewritten as YYYY-MM-DD: ${fixed}; not readable: ${left}`);
  return { fixed, left };
}

module.exports = { fixDates, toISO };
