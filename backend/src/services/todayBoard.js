// The owner's Today page: the day's money in and out of four businesses, and who needs attention now. Pure functions, no database. Nothing is worked out a second way: the money lines
// are the Varavu & Outward report's (./daybook), and the dues, payouts and interest are each business's own (controllers/todayController.js reads them).
'use strict';
const T = require('./tds');
const { diffDays, addDays } = require('../utils/dates');

const SOON_DAYS = 3;   // a deadline is shown from this many days before it, and until it is done

// The four boxes, and the parts of each side by ledger head. A head in none of them goes to `other` of its box, so a box always adds up to its parts and the four to the whole day.
const BOX_OF = { chit: 'chit', finance: 'finance', investor: 'investor' };   // every other module (property, expense, partner, office, none): 'office'
const PARTS = {
  chit: { in: { 'V-CHIT': 'collections', '02ND Chit': 'collections' }, out: { 'CHIT-SET': 'payouts', 'CHIT-EXCE RTN': 'refunds' } },
  finance: { in: { 'V-INT': 'interest', 'FINANCE-RE': 'principal' }, out: { FINANCE: 'loans' } },
  investor: { in: { 'OTHER-FINANCE': 'borrowed' }, out: { 'EX-OTHER-INT': 'interest', 'OTHER-FINANCE-RTN': 'principal' } },
  office: { in: { 'V-RENT': 'rent', 'V-SHARE': 'share' }, out: { 'EX-EMI': 'expenses', 'EX-OFFICE': 'expenses', 'EX-SALARY': 'expenses', 'EX-GIFT': 'expenses', 'EX-ANNA': 'anna', 'EX-ANNA HOUSE': 'anna', 'EX-ANNI': 'anni', 'COM- VEG CASH': 'veg' } }
};

// lines: daybook.lines() of the day. Answers [{ key, inPaise, outPaise, netPaise, in: [{ key, amountPaise }], out }]: the named parts always, `other` only when there is some.
function boxes(lines) {
  const list = lines.filter(l => l.counts), sum = l => l.reduce((t, x) => t + x.amountPaise, 0);
  return Object.entries(PARTS).map(([key, sides]) => {
    const mine = list.filter(l => (BOX_OF[l.module] || 'office') === key), side = dir => {
      const l = mine.filter(x => x.dir === dir), of = x => sides[dir][x.code] || 'other', names = [...new Set(Object.values(sides[dir]))], rest = sum(l.filter(x => of(x) === 'other'));
      return [...names.map(k => ({ key: k, amountPaise: sum(l.filter(x => of(x) === k)) })), ...(rest ? [{ key: 'other', amountPaise: rest }] : [])];
    }, inPaise = sum(mine.filter(l => l.dir === 'in')), outPaise = sum(mine.filter(l => l.dir === 'out'));
    return { key, inPaise, outPaise, netPaise: inPaise - outPaise, in: side('in'), out: side('out') };
  });
}

// The promises that were not kept: a "not paid" remark (or a follow-up) with a day to pay that has come, and no receipt entered since. remarks: { ref, remindOn, createdAt, done? }, where ref
// names who promised and for what. answered(remark): whether that person has paid for it since. Only their latest dated promise counts: a new date takes the place of the old one;
// a later remark with no date does not. Answers the remarks, the longest overdue first.
function brokenPromises(remarks, answered, today) {
  const latest = new Map(), at = r => +new Date(r.createdAt || 0);
  for (const r of remarks) if (r.remindOn) { const o = latest.get(r.ref); if (!o || at(r) >= at(o)) latest.set(r.ref, r); }
  return [...latest.values()].filter(r => !r.done && r.remindOn <= today && !answered(r)).sort((a, b) => a.remindOn.localeCompare(b.remindOn));
}

// TDS deducted and not deposited, by its last day (the 7th of the next month; 30 April for March), one line for each month of deduction whose last day is near or past.
function tdsToDeposit(entries, today) {
  const by = new Map(), until = addDays(today, SOON_DAYS);
  for (const e of entries) {
    const dueDate = T.dueDateOf(e.date), month = e.date.slice(0, 7);
    if (dueDate > until) continue;
    const x = by.get(month) || { kind: 'tds', month, year: T.yearOf(e.date), dueDate, entries: 0, amountPaise: 0, businesses: [] };
    x.entries++; x.amountPaise += e.tdsPaise; if (!x.businesses.includes(e.business)) x.businesses.push(e.business);
    by.set(month, x);
  }
  return [...by.values()];
}

// The interest an investor is to get now or within the next days. s: investorBook.standing() today. null: nothing yet.
// Paid every day, tomorrow's is always near, so only what is due by today is told: paying it clears the line until the next day.
function investorDue(s, today, daily = false) {
  if (s.duePaise > 0) return { dueDate: s.dueSince, amountPaise: s.duePaise };
  if (daily) return null;
  return s.next && s.next.amountPaise > 0 && s.next.to <= addDays(today, SOON_DAYS) ? { dueDate: s.next.to, amountPaise: s.next.amountPaise } : null;
}

// Deadlines in the order to deal with them: the one longest past first. daysLeft below 0: past.
const inOrder = (list, today) => list.map(x => ({ ...x, daysLeft: diffDays(today, x.dueDate) })).sort((a, b) => a.daysLeft - b.daysLeft || b.amountPaise - a.amountPaise);

module.exports = { SOON_DAYS, boxes, brokenPromises, tdsToDeposit, investorDue, inOrder };
