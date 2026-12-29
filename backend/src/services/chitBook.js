// The simple "Chit" menu: checking what the browser sends for a group and a member. Pure (no database).
'use strict';
const { normalizePhone } = require('./phone');
const { toPaise, toBasisPoints } = require('./money');
const { readLateFee } = require('./chitLateFee');
const { COLLECTION_DAYS } = require('./chitPlan');

const isDate = s => { if (!/^\d{4}-\d{2}-\d{2}$/.test(s || '')) return false; const d = new Date(s + 'T00:00:00Z'); return !isNaN(d) && d.toISOString().slice(0, 10) === s; };
const text = v => String(v == null ? '' : v).trim();

const lastDayOf = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();   // m is 1 to 12
const pad = n => String(n).padStart(2, '0');

// The auction dates of a group: one in each of `months` months, on `auctionDay` of the month (the month's last day when it is shorter), the first one on or after the starting
// date. So a group starting 1 Oct 2026 for 10 months with auctions on the 10th has its auctions on 10 Oct 2026, 10 Nov 2026 … 10 Jul 2027, and ends on the last of them.
function auctionDates(startDate, months, auctionDay) {
  if (!isDate(startDate) || !(months >= 1) || !(auctionDay >= 1 && auctionDay <= 31)) return [];
  let y = Number(startDate.slice(0, 4)), m = Number(startDate.slice(5, 7));
  const at = (yy, mm) => `${yy}-${pad(mm)}-${pad(Math.min(auctionDay, lastDayOf(yy, mm)))}`;
  if (at(y, m) < startDate) { m += 1; if (m > 12) { m = 1; y += 1; } }
  const out = [];
  for (let i = 0; i < months; i++) { out.push(at(y, m)); m += 1; if (m > 12) { m = 1; y += 1; } }
  return out;
}

// The optional rules of a group: { auctionTime ('HH:MM'), commissionPct, minBid (₹, blank: the commission), bidStep (₹), requireGuarantorBeforePayout, collectionDaysInMonth (30 or 26) }, and the late fee (./chitLateFee). One left out is not in the answer (a group keeps what it has); an empty one clears it.
function readRules(b, errors) {
  const out = {}, sent = k => b[k] !== undefined && b[k] !== null, t = text(b.auctionTime);
  if (sent('requireGuarantorBeforePayout')) out.requireGuarantorBeforePayout = b.requireGuarantorBeforePayout === true;
  if (sent('auctionTime')) { if (t && !/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) errors.push('Enter the auction time as hours and minutes'); else out.auctionTime = t; }
  if (sent('commissionPct')) {
    let bp = null;
    try { if (text(b.commissionPct)) bp = toBasisPoints(b.commissionPct); } catch (e) { bp = -1; }
    if (bp !== null && (bp < 0 || bp > 10000)) errors.push('The commission must be between 0 and 100 %, with up to two decimals'); else out.commissionBp = bp;
  }
  if (sent('collectionDaysInMonth')) { const n = Number(b.collectionDaysInMonth); if (!COLLECTION_DAYS.includes(n)) errors.push('Choose 30 or 26 collection days in a month'); else out.collectionDaysInMonth = n; }
  if (sent('minBid')) {
    let p = null;
    try { if (text(b.minBid)) p = toPaise(b.minBid); } catch (e) { p = -1; }
    if (p !== null && p <= 0) errors.push('Enter the minimum bid as an amount of money'); else out.minBidPaise = p;
  }
  if (sent('bidStep')) {
    let p = null;
    try { if (text(b.bidStep)) p = toPaise(b.bidStep); } catch (e) { p = -1; }
    if (p !== null && p < 0) errors.push('Enter the minimum bid raise as an amount of money'); else out.bidStepPaise = p || null;
  }
  return { ...out, ...readLateFee(b, errors, toPaise) };   // two decimals either way: 100 paise to the rupee, 100 basis points to the percent
}

// The dates sent from the screen for a group whose auctions do not all follow the auction day (a pause, one held on another day): one for each month, in order, the first not
// before the starting date. Empty, or the same as the usual ones: none are kept.
const dmy = d => d.split('-').reverse().join('-');
function readDates(list, usual, startDate, errors) {
  const out = list.map(text);
  if (!out.length || out.join() === usual.join()) return [];
  if (out.length !== usual.length) { errors.push(`Enter one auction date for each of the ${usual.length} months`); return []; }
  for (let i = 0; i < out.length; i++) {
    if (!isDate(out[i])) { errors.push(`Choose the auction date of month ${i + 1}`); return []; }
    if (i && out[i] <= out[i - 1]) { errors.push(`The auction date of month ${i + 1} (${dmy(out[i])}) must be after month ${i} (${dmy(out[i - 1])})`); return []; }
  }
  if (out[0] < startDate) errors.push(`The first auction (${dmy(out[0])}) cannot be before the starting date (${dmy(startDate)})`);
  return out;
}
// The auction dates of a group as kept: its own list, else worked out from the auction day.
const datesOf = g => ((g.auctionDateList || []).length === g.months ? g.auctionDateList : auctionDates(g.startDate, g.months, g.auctionDay));

// was: the group as it is now, when it is being changed (dates not sent stay as they are while the starting date, the months and the auction day do).
// body: { name, number, value (₹), startDate, months, auctionDay, auctionDates? (one for each month), and the rules above }. Answers { value, errors } where value has valuePaise and the worked-out endDate (the last auction) and auctionDate (the first).
function readGroup(body = {}, was = null) {
  const errors = [], b = body || {};
  const name = text(b.name), number = text(b.number);
  if (name.length < 2 || name.length > 80) errors.push('Enter the group name (2 to 80 letters)');
  if (!number) errors.push('Enter the group number');
  else if (number.length > 20) errors.push('The group number can have at most 20 characters');
  let valuePaise = 0, valueOk = true;
  try { valuePaise = toPaise(b.value); } catch (e) { valueOk = false; errors.push('Enter the chit value as an amount of money'); }
  if (valueOk && !(valuePaise > 0)) errors.push('The chit value must be more than zero');
  const startDate = text(b.startDate), months = Number(b.months), auctionDay = Number(b.auctionDay);
  if (!isDate(startDate)) errors.push('Choose the starting date');
  if (!Number.isInteger(months) || months < 1 || months > 240) errors.push('Enter the number of months (1 to 240)');
  if (!Number.isInteger(auctionDay) || auctionDay < 1 || auctionDay > 31) errors.push('Enter the auction day of the month (1 to 31)');
  const rules = readRules(b, errors);
  if (valueOk && rules.minBidPaise) {
    const commissionPaise = Math.round(valuePaise * (rules.commissionBp || 0) / 10000);
    if (rules.minBidPaise > valuePaise) errors.push('The minimum bid cannot be more than the chit value');
    else if (rules.minBidPaise < commissionPaise) errors.push(`The minimum bid cannot be less than the commission, ₹${commissionPaise / 100}`);
    else if (rules.minBidPaise === commissionPaise) rules.minBidPaise = null;   // the same as the commission: it follows it
  }
  if (valueOk && rules.bidStepPaise > valuePaise) errors.push('The minimum bid raise cannot be more than the chit value');
  if (valueOk && rules.lateFeeType === 'flat' && rules.lateFeeValue > valuePaise) errors.push('The late fee cannot be more than the chit value');
  const usual = errors.length ? [] : auctionDates(startDate, months, auctionDay);
  const kept = was && was.startDate === startDate && was.months === months && was.auctionDay === auctionDay ? was.auctionDateList || [] : [];
  const auctionDateList = errors.length ? [] : readDates(Array.isArray(b.auctionDates) ? b.auctionDates : kept, usual, startDate, errors);
  const dates = auctionDateList.length ? auctionDateList : usual;
  const countFrom = b.countFrom === 'same' ? 'same' : b.countFrom === 'next' ? 'next' : '';   // left out when not sent: a group keeps what it has
  return { value: { name, number, valuePaise, startDate, months, auctionDay, auctionDateList, ...rules, ...(countFrom ? { countFrom } : {}), endDate: dates.length ? dates[dates.length - 1] : '', auctionDate: dates.length ? dates[0] : '' }, errors };
}

// body: { name, phone }. The phone must be a 10-digit number once spaces, signs, +91 and a leading 0 are removed.
function readMember(body = {}) {
  const errors = [], b = body || {};
  const name = text(b.name), phone = text(b.phone), phoneKey = normalizePhone(phone);
  if (name.length < 2 || name.length > 80) errors.push('Enter the member\'s name (2 to 80 letters)');
  if (!/^\d{10}$/.test(phoneKey)) errors.push('Enter a 10-digit phone number');
  return { value: { name, phone: phoneKey, phoneKey }, errors };
}

module.exports = { readGroup, readMember, isDate, auctionDates, datesOf };
