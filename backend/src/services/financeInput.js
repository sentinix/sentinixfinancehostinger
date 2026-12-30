// Finance: checking what the browser sends, and the settings defaults. Pure (no database). Every message is written for the person at the
// counter, not for a programmer.
'use strict';
const { normalizePhone } = require('./phone');
const { toPaise } = require('./money');
const I = require('./financeInterest');

const text = (v, max = 80) => String(v == null ? '' : v).replace(/[<>]/g, '').trim().slice(0, max);
const MODES = ['cash', 'upi', 'bank', 'other'];

// What a new organization's Finance settings start as. Defaults only fill a new loan's form; a loan keeps the terms it was made with.
const DEFAULTS = Object.freeze({
  ratePct: '2', ratePeriod: 'month', method: 'cycle30', dayCount: 'act_365', partialMonth: 'prorate', rounding: 'half_up', precision: 'paise',
  dueDay: 0, graceDays: 0, minInterestDays: 0, accrueAfterMaturity: true, requireApproval: true,
  allocationOrder: 'charges_interest_principal', advanceTreatment: 'hold', chargesEnabled: false,
  upcomingDays: 7, maturingDays: 30,
  clientPrefix: 'CL', loanPrefix: 'FN', receiptPrefix: 'FR',
  openingDate: '', openingCashPaise: 0, openingBankPaise: 0
});
const ALLOCATION_ORDERS = ['charges_interest_principal', 'interest_charges_principal', 'interest_principal_charges'];

// The method a new loan starts with. `methodPick` is what someone chose in Settings since the 30-day cycle exists. Settings saved before that hold
// flat or reducing only because the 30-day cycle was not there to choose, so a monthly rate starts with it (nothing is rewritten in the database);
// a daily method or a yearly rate keeps what it had.
function defaultMethod(s, stored) {
  if (s.methodPick) return s.methodPick;
  if (s.ratePeriod === 'month') return stored.method === 'daily' ? 'daily' : 'cycle30';
  return stored.method && stored.method !== 'cycle30' ? stored.method : 'flat';
}
function settingsOf(stored) { const s = { ...DEFAULTS, ...(stored || {}) }; return { ...s, method: defaultMethod(s, stored || {}) }; }

// PUT /finance/settings body → { value, errors }: only the keys sent are checked and changed.
function readSettings(b = {}, current = DEFAULTS) {
  const errors = [], v = {};
  const has = k => b[k] !== undefined;
  if (has('ratePct')) { try { const bp = toPaise(b.ratePct); if (bp < 0 || bp > 10000) throw new Error(); v.ratePct = String(b.ratePct).trim(); } catch (e) { errors.push('The default rate must be a percentage between 0 and 100 (at most 2 decimals)'); } }
  const pick = (k, list, msg) => { if (has(k)) { if (list.includes(b[k])) v[k] = b[k]; else errors.push(msg); } };
  pick('ratePeriod', I.RATE_PERIODS, 'Choose a rate per month, year or day');
  pick('method', I.METHODS, 'Choose an interest method');
  if (v.method) v.methodPick = v.method;
  pick('dayCount', I.DAY_COUNTS, 'Choose a day count');
  pick('partialMonth', I.PARTIAL, 'Choose how a part month is charged');
  pick('rounding', I.ROUNDINGS, 'Choose a rounding');
  pick('precision', I.PRECISIONS, 'Choose rounding to paise or rupees');
  pick('allocationOrder', ALLOCATION_ORDERS, 'Choose the payment allocation order');
  pick('advanceTreatment', ['hold', 'principal'], 'Choose how an advance is treated');
  const int = (k, lo, hi, msg) => { if (has(k)) { const n = Number(b[k]); if (Number.isInteger(n) && n >= lo && n <= hi) v[k] = n; else errors.push(msg); } };
  int('dueDay', 0, 31, 'The due day is 1 to 31 (or 0 for the day the interest starts)');
  int('graceDays', 0, 365, 'Grace days are 0 to 365');
  int('minInterestDays', 0, I.CYCLE_DAYS, 'Minimum interest days are 0 to 30');
  int('upcomingDays', 1, 90, '“Upcoming” is 1 to 90 days');
  int('maturingDays', 1, 365, '“Nearing maturity” is 1 to 365 days');
  for (const k of ['accrueAfterMaturity', 'requireApproval', 'chargesEnabled']) if (has(k)) v[k] = !!b[k];
  for (const k of ['clientPrefix', 'loanPrefix', 'receiptPrefix']) if (has(k)) { const p = text(b[k], 6).toUpperCase(); if (/^[A-Z0-9]{1,6}$/.test(p)) v[k] = p; else errors.push('A number prefix is 1 to 6 letters or digits'); }
  if (has('openingDate')) { const d = text(b.openingDate, 10); if (!d || I.isDate(d)) v.openingDate = d; else errors.push('Choose the opening balance date'); }
  for (const k of ['openingCash', 'openingBank']) if (has(k)) { try { const p = toPaise(b[k] === '' ? 0 : b[k]); if (p < 0) throw new Error(); v[k + 'Paise'] = p; } catch (e) { errors.push('An opening balance must be an amount of money, not below zero'); } }
  if (v.ratePeriod === 'day' && (v.method || current.method) !== 'daily') errors.push('A daily rate works only with the daily interest method');
  return { value: v, errors };
}

// body: { name, shopNo, phone } → { value, errors }.
function readClient(b = {}) {
  const errors = [], name = text(b.name), shopNo = text(b.shopNo, 30).toUpperCase(), phone = text(b.phone, 20), phoneKey = normalizePhone(phone);
  if (name.length < 2) errors.push('Enter the borrower’s name (at least 2 letters)');
  if (!shopNo) errors.push('Enter the shop number');
  if (!/^\d{10}$/.test(phoneKey)) errors.push('Enter a 10-digit phone number');
  return { value: { name, shopNo, phone: phoneKey, phoneKey }, errors };
}

// A new loan's form: { clientId, amount (₹), dateGiven, ratePct, ratePeriod, method, interestStartDate?, dueDay?, tenureMonths?, maturityDate?,
// accrueAfterMaturity?, dayCount?, partialMonth?, rounding?, precision?, graceDays?, remarks?, security? }. Anything not sent comes from the settings.
function readLoan(b = {}, settings = DEFAULTS) {
  const s = settingsOf(settings), errors = [], v = { clientId: text(b.clientId, 40) };
  if (!v.clientId) errors.push('Choose the borrower');
  try { v.principalPaise = toPaise(b.amount); if (!(v.principalPaise > 0)) errors.push('The amount given must be more than zero'); } catch (e) { errors.push('Enter the amount given as an amount of money'); }
  v.dateGiven = text(b.dateGiven, 10);
  if (!I.isDate(v.dateGiven)) errors.push('Choose the date the amount is given');
  v.interestStartDate = text(b.interestStartDate, 10) || v.dateGiven;
  if (!I.isDate(v.interestStartDate)) errors.push('Choose the interest start date');
  else if (I.isDate(v.dateGiven) && v.interestStartDate < v.dateGiven) errors.push('Interest cannot start before the amount is given');
  const pick = (k, list, msg) => { const x = b[k] == null || b[k] === '' ? s[k] : b[k]; if (list.includes(x)) v[k] = x; else errors.push(msg); };
  pick('method', I.METHODS, 'Choose the interest calculation method');
  pick('dayCount', I.DAY_COUNTS, 'Choose a day count');
  pick('partialMonth', I.PARTIAL, 'Choose how a part month is charged');
  pick('rounding', I.ROUNDINGS, 'Choose a rounding');
  pick('precision', I.PRECISIONS, 'Choose rounding to paise or rupees');
  const period = b.ratePeriod == null || b.ratePeriod === '' ? s.ratePeriod : b.ratePeriod;
  let rateBp = null;
  try { rateBp = toPaise(b.ratePct == null || b.ratePct === '' ? s.ratePct : b.ratePct); } catch (e) { errors.push('Enter the interest rate as a percentage (at most 2 decimals, for example 2 or 1.5)'); }
  if (rateBp != null && (rateBp < 0 || rateBp > 10000)) errors.push('The interest rate must be between 0% and 100%');
  if (!I.RATE_PERIODS.includes(period)) errors.push('Choose a rate per month, per year or per day');
  else if (period === 'day' && v.method !== 'daily') errors.push('A daily rate works only with the daily interest method');
  v.rates = [{ fromPeriod: 1, rateBp: rateBp || 0, ratePeriod: period }];
  const dueDay = b.dueDay == null || b.dueDay === '' ? s.dueDay : Number(b.dueDay);
  if (!Number.isInteger(dueDay) || dueDay < 0 || dueDay > 31) errors.push('The monthly due day is 1 to 31');
  v.dueDay = dueDay || 0;
  if (v.method === 'cycle30') { v.dueDay = 0; v.partialMonth = 'prorate'; }   // due every 30 days; a part cycle is always by the day
  const grace = b.graceDays == null || b.graceDays === '' ? s.graceDays : Number(b.graceDays);
  if (!Number.isInteger(grace) || grace < 0 || grace > 365) errors.push('Grace days are 0 to 365');
  v.graceDays = grace;
  const tenure = b.tenureMonths == null || b.tenureMonths === '' ? 0 : Number(b.tenureMonths);
  if (!Number.isInteger(tenure) || tenure < 0 || tenure > 600) errors.push('The duration is 0 to 600 months');
  v.tenureMonths = tenure;
  v.maturityDate = text(b.maturityDate, 10);
  if (v.maturityDate && !I.isDate(v.maturityDate)) errors.push('Choose a valid maturity date');
  if (!v.maturityDate && tenure && I.isDate(v.interestStartDate)) v.maturityDate = v.method === 'cycle30' ? I.addDays(v.interestStartDate, I.CYCLE_DAYS * tenure) : I.addMonths(v.interestStartDate, tenure);   // each cycle of the 30-day method is its month
  if (v.maturityDate && I.isDate(v.interestStartDate) && v.maturityDate <= v.interestStartDate) errors.push('The maturity date must be after the interest start date');
  v.accrueAfterMaturity = b.accrueAfterMaturity == null ? s.accrueAfterMaturity : !!b.accrueAfterMaturity;
  v.remarks = text(b.remarks, 300);
  v.security = text(b.security, 200);
  return { value: v, errors };
}

// A payment's how and when: { date, mode, reference, remarks }.
function readPaymentMeta(b = {}, today) {
  const errors = [], date = text(b.date, 10) || today, mode = MODES.includes(b.mode) ? b.mode : '';
  if (!I.isDate(date)) errors.push('Choose the payment date');
  else if (date > today) errors.push('A payment cannot be dated in the future');
  if (!mode) errors.push('Choose how it was paid: Cash, UPI, Bank transfer or Other');
  return { value: { date, mode, reference: text(b.reference, 80), remarks: text(b.remarks, 200) }, errors };
}

const reasonOf = (b, min = 5) => { const r = text(b && b.reason, 300); return r.length >= min ? r : null; };

module.exports = { DEFAULTS, ALLOCATION_ORDERS, MODES, settingsOf, readSettings, readClient, readLoan, readPaymentMeta, reasonOf, text };
