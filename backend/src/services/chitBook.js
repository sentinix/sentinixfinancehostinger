// The simple "Chit" menu: checking what the browser sends for a group and a member. Pure (no database).
'use strict';
const { normalizePhone } = require('./phone');
const { toPaise } = require('./money');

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

// body: { name, number, value (₹), startDate, months, auctionDay }. Answers { value, errors } where value has valuePaise and the worked-out endDate (the last auction) and auctionDate (the first).
function readGroup(body = {}) {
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
  const dates = errors.length ? [] : auctionDates(startDate, months, auctionDay);
  const countFrom = b.countFrom === 'same' ? 'same' : b.countFrom === 'next' ? 'next' : '';   // left out when not sent: a group keeps what it has
  return { value: { name, number, valuePaise, startDate, months, auctionDay, ...(countFrom ? { countFrom } : {}), endDate: dates.length ? dates[dates.length - 1] : '', auctionDate: dates.length ? dates[0] : '' }, errors };
}

// body: { name, phone }. The phone must be a 10-digit number once spaces, signs, +91 and a leading 0 are removed.
function readMember(body = {}) {
  const errors = [], b = body || {};
  const name = text(b.name), phone = text(b.phone), phoneKey = normalizePhone(phone);
  if (name.length < 2 || name.length > 80) errors.push('Enter the member\'s name (2 to 80 letters)');
  if (!/^\d{10}$/.test(phoneKey)) errors.push('Enter a 10-digit phone number');
  return { value: { name, phone: phoneKey, phoneKey }, errors };
}

module.exports = { readGroup, readMember, isDate, auctionDates };
