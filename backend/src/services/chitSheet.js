// The month sheet of a simple Chit group, as it is kept on paper: one row for every day from this month's auction date (when its collection starts) to the day
// before the next auction (the last month: to the day before the same date a month later), one column for every member (in the order they joined the group, numbered 1, 2, 3…), what each member paid for this month on each day, the day's total,
// and at the foot each member's total paid, the amount due for the month and the balance (paid − due: below zero is short, above zero is excess).
// Pure (no database). The due comes from groupLedger (services/chitDues.js), so the sheet agrees with Dues & shortage, Group dues and the Payments report.
'use strict';
const { groupLedger } = require('./chitDues');

const pad = n => String(n).padStart(2, '0');
const toUTC = s => Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)));
const addDays = (s, n) => { const d = new Date(toUTC(s) + n * 864e5); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; };
// The same day a month later (the 31st becomes the month's last day).
const nextMonthDay = s => { const y = Number(s.slice(0, 4)), m = Number(s.slice(5, 7)), last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); return `${m === 12 ? y + 1 : y}-${pad(m === 12 ? 1 : m + 1)}-${pad(Math.min(Number(s.slice(8, 10)), last))}`; };

// group: shaped (valuePaise, months, startDate, auctions: [date…]); memberIds: the group's members in order; people: { id: { name, phone } };
// auctions: every ChitAuction of the group; payments: every ChitPayment of the group; month: 1…months; today: 'YYYY-MM-DD'.
function monthSheet({ group, memberIds, people, auctions, payments, month, today }) {
  if (!(month >= 1 && month <= group.months)) throw new Error('No such month in this group');
  const auctionDate = group.auctions[month - 1];
  // A month is collected from its own auction date (its share is known then) to the day before the next auction.
  const from = auctionDate, to = addDays(group.auctions[month] || nextMonthDay(auctionDate), -1);
  const dates = [];
  for (let d = from; d <= to; d = addDays(d, 1)) dates.push(d);
  // Everyone on the group, in their order; then anyone no longer in the group who still has entries for this month.
  const held = payments.filter(p => p.status === 'held' && p.month === month);
  const extra = [...new Set(held.map(p => p.memberId))].filter(id => !memberIds.includes(id));
  const ids = [...memberIds, ...extra];
  const ledger = groupLedger({ group, members: ids.map(id => ({ id, name: (people[id] || {}).name || '', phone: (people[id] || {}).phone || '', inGroup: memberIds.includes(id) })), auctions, payments, today });
  const lm = ledger.months[month - 1];
  const won = new Map();
  for (const a of auctions) if (a.status === 'held' && a.month <= month && !won.has(a.winnerId)) won.set(a.winnerId, a.month);
  const dayTotals = Object.fromEntries(dates.map(d => [d, 0]));
  let beforeTotal = 0, afterTotal = 0;
  const members = ids.map((id, i) => {
    const row = ledger.members.find(r => r.memberId === id), cell = row.months[month - 1], byDate = {};
    let before = 0, after = 0;
    for (const p of held.filter(x => x.memberId === id)) {
      if (p.date < from) before += p.amountPaise;
      else if (p.date > to) after += p.amountPaise;
      else { byDate[p.date] = (byDate[p.date] || 0) + p.amountPaise; dayTotals[p.date] += p.amountPaise; }
    }
    beforeTotal += before; afterTotal += after;
    return { no: i + 1, memberId: id, name: row.name, phone: row.phone, inGroup: row.inGroup, wonMonth: won.get(id) || 0,
      beforePaise: before, afterPaise: after, byDate, paidPaise: cell.paidPaise, duePaise: cell.duePaise, balancePaise: cell.paidPaise - cell.duePaise };
  });
  const s = k => members.reduce((t, m) => t + m[k], 0);
  return {
    group: { id: group.id, name: group.name, number: group.number, valuePaise: group.valuePaise, months: group.months, auctionDay: group.auctionDay, ownDates: (group.auctionDateList || []).length > 0 },
    month, from, to, auctionDate, status: lm.status, dueIsEstimate: !lm.isDue, today,
    dates, members, dayTotals,
    totals: { beforePaise: beforeTotal, afterPaise: afterTotal, paidPaise: s('paidPaise'), duePaise: s('duePaise'), balancePaise: s('paidPaise') - s('duePaise'),
      shortPaise: members.reduce((t, m) => t + Math.max(0, -m.balancePaise), 0), excessPaise: members.reduce((t, m) => t + Math.max(0, m.balancePaise), 0) }
  };
}

module.exports = { monthSheet };
