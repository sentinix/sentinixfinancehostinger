// The TDS register's rules: what an entry must hold, the usual section and rate, and by when the tax is to be deposited. Pure (no database).
// The Income-tax Act, 2025 applies from 1 April 2026: section 393 took the place of 194H (commission) and 194A (interest), Form 168 of Form 26AS. The rate is only filled in as a
// start; it can be typed over, because it depends on who pays, how much in the year, and on the PAN. Deposit: rule 218, by the 7th of the next month, and 30 April for March.
'use strict';
const { toPaise } = require('./money');
const { isDate } = require('../utils/dates');

const NEW_ACT = '2026-04-01';
const KINDS = { payable: ['commission', 'interest', 'other'], receivable: ['interest', 'bank_interest', 'other'] };
const PAN = /^[A-Z]{5}\d{4}[A-Z]$/, TAN = /^[A-Z]{4}\d{5}[A-Z]$/;
const code = v => String(v == null ? '' : v).toUpperCase().replace(/\s/g, '');
const text = (v, max) => String(v == null ? '' : v).replace(/[<>]/g, '').trim().slice(0, max);
const maskPan = p => (p ? '••••••' + p.slice(-4) : '');

// The usual section and rate (basis points) for a kind of payment on a date. Commission fell from 5% to 2% on 1 October 2024.
function usual(kind, date) {
  const now = date >= NEW_ACT;
  if (kind === 'commission') return { section: now ? '393(1) Sl. 1(ii)' : '194H', rateBp: date >= '2024-10-01' ? 200 : 500 };
  if (kind === 'interest') return { section: now ? '393(1) Sl. 5(iii)' : '194A', rateBp: 1000 };
  if (kind === 'bank_interest') return { section: now ? '393(1) Sl. 5(ii)' : '194A', rateBp: 1000 };
  return { section: '', rateBp: 0 };
}
// The last day to deposit tax deducted on `date`.
function dueDateOf(date) {
  const y = Number(date.slice(0, 4)), m = Number(date.slice(5, 7));
  if (m === 3) return `${y}-04-30`;
  return m === 12 ? `${y + 1}-01-07` : `${y}-${String(m + 1).padStart(2, '0')}-07`;
}
// The tax on an amount at a rate, to the nearest rupee.
const taxOn = (grossPaise, rateBp) => Number((BigInt(grossPaise) * BigInt(rateBp) + 500000n) / 1000000n) * 100;

// { side, business, kind, date, party, pan?, tan?, section?, gross (₹), rate (%), tds? (₹, else worked out), note? } -> { value, errors }.
function readEntry(b = {}, today) {
  const errors = [], v = { side: b.side, business: b.business, kind: b.kind, date: text(b.date, 10), party: text(b.party, 80), pan: code(b.pan), tan: code(b.tan), section: text(b.section, 60), note: text(b.note, 200) };
  if (!KINDS[v.side]) errors.push('Choose whether the TDS is payable or receivable');
  else if (!KINDS[v.side].includes(v.kind)) errors.push('Choose what the payment was for');
  if (!['chit', 'finance'].includes(v.business)) errors.push('Choose Chit or Finance');
  if (!isDate(v.date)) errors.push('Choose the date'); else if (v.date > today) errors.push('The date cannot be in the future');
  if (v.party.length < 2) errors.push('Enter the name');
  if (v.pan && !PAN.test(v.pan)) errors.push('A PAN is 5 letters, 4 digits and 1 letter');
  if (v.tan && !TAN.test(v.tan)) errors.push('A TAN is 4 letters, 5 digits and 1 letter');
  if (v.side === 'payable') v.tan = '';
  const amount = (x, what) => { try { const p = toPaise(x); if (p <= 0) throw new Error(); return p; } catch (e) { errors.push(`Enter ${what}`); return 0; } };
  v.grossPaise = amount(b.gross, 'the gross amount');
  v.rateBp = amount(b.rate, 'the rate as a percentage');
  if (v.rateBp > 10000) errors.push('The rate cannot be more than 100%');
  v.tdsPaise = String(b.tds == null ? '' : b.tds).trim() ? amount(b.tds, 'the TDS') : v.grossPaise && v.rateBp <= 10000 ? taxOn(v.grossPaise, v.rateBp) : 0;
  if (v.grossPaise && v.tdsPaise > v.grossPaise) errors.push('The TDS cannot be more than the gross amount');
  if (!errors.length && !v.tdsPaise) errors.push('The TDS comes to nothing');
  return { value: v, errors };
}

// An entry with where it stands. payable: paid | due | late. receivable: matched | differs | unseen.
function shapeEntry(e, today) {
  const dueDate = e.side === 'payable' ? dueDateOf(e.date) : '', off = e.status === 'reversed';
  const paid = !!(e.challan && e.challan.date), seen = !!(e.credit && e.credit.date);
  const state = off ? 'reversed' : e.side === 'payable' ? (paid ? 'paid' : dueDate < today ? 'late' : 'due') : !seen ? 'unseen' : e.credit.amountPaise === e.tdsPaise ? 'matched' : 'differs';
  return { id: e.id, side: e.side, business: e.business, kind: e.kind, date: e.date, party: e.party, memberId: e.memberId, clientId: e.clientId, pan: e.pan, tan: e.tan, section: e.section, grossPaise: e.grossPaise, rateBp: e.rateBp,
    tdsPaise: e.tdsPaise, note: e.note, dueDate, state, balancePaise: off ? 0 : e.side === 'payable' ? (paid ? 0 : e.tdsPaise) : Math.max(0, e.tdsPaise - (seen ? e.credit.amountPaise : 0)),
    challanDate: (e.challan || {}).date || '', challanNo: (e.challan || {}).no || '', creditDate: (e.credit || {}).date || '', creditPaise: seen ? e.credit.amountPaise : 0, reverseReason: e.reverseReason || '', by: e.by };
}

module.exports = { KINDS, PAN, TAN, code, maskPan, usual, dueDateOf, taxOn, readEntry, shapeEntry };
