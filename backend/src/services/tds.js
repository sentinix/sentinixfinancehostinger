// The TDS register's rules: what an entry must hold, the usual section and rate, and by when the tax is to be deposited. Pure (no database).
// The Income-tax Act, 2025 applies from 1 April 2026: section 393 took the place of 194H (commission) and 194A (interest), Form 168 of Form 26AS. The rate is only filled in as a
// start; it can be typed over, because it depends on who pays, how much in the year, and on the PAN. Deposit: rule 218, by the 7th of the next month, and 30 April for March.
'use strict';
const { toPaise } = require('./money');
const { isDate } = require('../utils/dates');

const NEW_ACT = '2026-04-01';
const KINDS = { payable: ['commission', 'interest', 'contractor', 'professional', 'technical', 'other'], receivable: ['interest', 'bank_interest', 'other'] };
const PAN = /^[A-Z]{5}\d{4}[A-Z]$/, TAN = /^[A-Z]{4}\d{5}[A-Z]$/;
const code = v => String(v == null ? '' : v).toUpperCase().replace(/\s/g, '');
const text = (v, max) => String(v == null ? '' : v).replace(/[<>]/g, '').trim().slice(0, max);
const maskPan = p => (p ? '••••••' + p.slice(-4) : '');

// The usual section and rate (basis points) for a kind of payment on a date. A contractor who is a person or a Hindu undivided family (4th letter of the PAN P or H) is 1%, any other 2%. Commission fell from 5% to 2% on 1 October 2024,
// technical services from 10% to 2% on 1 April 2020. From 14 May 2020 to 31 March 2021 every one of these rates was a quarter lower.
function usual(kind, date, pan = '') {
  const u = usualFull(kind, date, pan);
  return date >= '2020-05-14' && date <= '2021-03-31' ? { ...u, rateBp: u.rateBp * 3 / 4 } : u;
}
function usualFull(kind, date, pan) {
  const now = date >= NEW_ACT;
  if (kind === 'contractor') return { section: now ? '393(1) Sl. 6(i)' : '194C', rateBp: 'PH'.includes(pan[3] || '-') ? 100 : 200 };
  if (kind === 'professional' || kind === 'technical') return { section: now ? '393(1) Sl. 6(iii)' : '194J', rateBp: kind === 'professional' || date < '2020-04-01' ? 1000 : 200 };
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

// The tax year of a date ('2026-27', April to March) and its quarter ('Q3').
const yearOf = date => { const y = Number(date.slice(0, 4)) - (date.slice(5, 7) < '04' ? 1 : 0); return `${y}-${String((y + 1) % 100).padStart(2, '0')}`; };
const quarterOf = date => 'Q' + (Math.floor(((Number(date.slice(5, 7)) + 8) % 12) / 3) + 1);

// A challan for some payable entries: { date, bsr, serial, bank?, interest? (₹), fee? (₹) } -> { value, errors }. One challan is for one year; from tax year 2026-27 (ITNS 281N) it can
// hold several sections, before that (ITNS 281) one section only.
function readChallan(b = {}, entries, today) {
  const errors = [], v = { date: text(b.date, 10), bsr: text(b.bsr, 20), serial: text(b.serial, 20), bank: text(b.bank, 60), year: entries.length ? yearOf(entries[0].date) : '' };
  if (!entries.length) errors.push('Tick at least one TDS entry');
  if (!/^\d{7}$/.test(v.bsr)) errors.push('The BSR code is 7 digits');
  if (!/^\d{5}$/.test(v.serial)) errors.push('The challan serial number is 5 digits');
  if (!isDate(v.date) || v.date > today) errors.push('Choose the date it was deposited (not in the future)');
  else if (entries.some(e => v.date < e.date)) errors.push('It cannot be deposited before the TDS was deducted');
  if (entries.some(e => yearOf(e.date) !== v.year)) errors.push('One challan is for one tax year. Record the other year separately');
  else if (entries.length && entries[0].date < NEW_ACT && new Set(entries.map(e => e.section)).size > 1) errors.push('Before 1 April 2026 a challan is for one section only');
  const money = (x, what) => { if (!String(x == null ? '' : x).trim()) return 0; try { const p = toPaise(x); if (p < 0) throw new Error(); return p; } catch (e) { errors.push(`Enter the ${what} as an amount`); return 0; } };
  v.interestPaise = money(b.interest, 'late interest'); v.feePaise = money(b.fee, 'late filing fee');
  v.taxPaise = entries.reduce((t, e) => t + e.tdsPaise, 0); v.totalPaise = v.taxPaise + v.interestPaise + v.feePaise;
  return { value: v, errors };
}

// { side, business, kind, date, party, pan?, tan?, section?, gross (₹), rate (%), tds? (₹, else worked out), note? } -> { value, errors }.
function readEntry(b = {}, today) {
  const errors = [], v = { side: b.side, business: b.business, kind: b.kind, date: text(b.date, 10), party: text(b.party, 80), pan: code(b.pan), tan: code(b.tan), section: text(b.section, 60), note: text(b.note, 200) };
  if (!KINDS[v.side]) errors.push('Choose whether the TDS is payable or receivable');
  else if (!KINDS[v.side].includes(v.kind)) errors.push('Choose what the payment was for');
  if (!['chit', 'finance', 'common'].includes(v.business)) errors.push('Choose Chit, Finance or Common');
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

// An entry with where it stands. payable: paid | due | late. receivable: unseen (not checked) | matched | differs | pending (checked, not in the form yet).
function shapeEntry(e, today) {
  const dueDate = e.side === 'payable' ? dueDateOf(e.date) : '', off = e.status === 'reversed';
  const paid = !!(e.challan && e.challan.date), seen = !!(e.credit && e.credit.date);
  const state = off ? 'reversed' : e.side === 'payable' ? (paid ? 'paid' : dueDate < today ? 'late' : 'due') : !seen ? 'unseen' : e.credit.amountPaise === e.tdsPaise ? 'matched' : e.credit.amountPaise === 0 ? 'pending' : 'differs';
  return { id: e.id, side: e.side, business: e.business, kind: e.kind, date: e.date, party: e.party, memberId: e.memberId, clientId: e.clientId, pan: e.pan, tan: e.tan, section: e.section, grossPaise: e.grossPaise, rateBp: e.rateBp,
    tdsPaise: e.tdsPaise, note: e.note, dueDate, state, balancePaise: off ? 0 : e.side === 'payable' ? (paid ? 0 : e.tdsPaise) : Math.max(0, e.tdsPaise - (seen ? e.credit.amountPaise : 0)),
    challanDate: (e.challan || {}).date || '', challanNo: (e.challan || {}).no || '', challanId: (e.challan || {}).id || '', year: yearOf(e.date), quarter: (e.credit || {}).quarter || quarterOf(e.date), creditNote: (e.credit || {}).note || '', creditDate: (e.credit || {}).date || '', creditPaise: seen ? e.credit.amountPaise : 0, reverseReason: e.reverseReason || '', suggested: !!e.sourced, by: e.by };
}

module.exports = { KINDS, PAN, TAN, code, maskPan, usual, dueDateOf, taxOn, yearOf, quarterOf, readChallan, readEntry, shapeEntry };
