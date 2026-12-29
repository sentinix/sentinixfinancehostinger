// The Individual Group Report (Chit → Reports): one line for each member's place in a group, with what they are short or ahead as of any auction cycle. The month's auction figures come from
// GET /chit/groups/:id/auctions and the dues from groupLedger (./chitDues), so the sheet agrees with the Auction report, Dues & shortage and the passbook. Pure (no database), integer paise.
//
//   balance of cycle N = everything the member had paid − their dues of months 1…N whose auction is recorded: below zero is a shortage, above zero an excess (paid ahead).
// The latest recorded cycle, and any later one, is as of today. An earlier cycle is as it stood at its close: payments dated before the next month's auction date.
'use strict';
const { groupLedger, isSpare } = require('./chitDues');

const TAKEOVER = ['takeover_in', 'takeover_out'];

// Who held a place before the member who has it now, from the discontinuations: { memberId: { from, date } }. What they paid was moved over on the day the place changed hands, so an earlier cycle
// has to look at their own payments. Someone who was already a member when they were given a place keeps their own line and joining date.
function takenFrom(exits) {
  const out = {};
  for (const x of exits.filter(e => e.status === 'held')) {
    if (x.seatId) out[x.seatId] = { from: x.memberId, date: x.date };
    const g = x.givenTo;
    if (g && g.memberId && !g.wasInGroup) out[g.memberId] = { from: x.seatId || x.memberId, date: g.date };
  }
  return out;
}

// group: shaped (valuePaise, months, startDate, spares, auctions: [date…]); memberIds: the group's members in the order they joined; people: { id: { name } };
// auctions, payments, exits: all of the group; today: 'YYYY-MM-DD'.
function memberSheet({ group, memberIds, people, auctions, payments, exits, today }) {
  const ledger = groupLedger({ group, members: memberIds.map(id => ({ id, name: (people[id] || {}).name || '', phone: '', inGroup: true })), auctions, payments, today });
  const latest = ledger.months.reduce((n, m) => (m.isDue ? m.month : n), 0), before = takenFrom(exits), live = payments.filter(p => p.status === 'held');
  const members = ledger.members.map((r, i) => {
    const place = [r.memberId];
    for (let b = before[r.memberId]; b && !place.includes(b.from); b = before[b.from]) place.push(b.from);
    const own = live.filter(p => place.includes(p.memberId) && !(place.length > 1 && TAKEOVER.includes(p.kind)));
    const spare = (group.spares || []).find(s => s.memberId === r.memberId), joined = (before[r.memberId] || {}).date || (spare && spare.fromMonth ? group.auctions[spare.fromMonth - 1] : '') || group.startDate;
    let duePaise = 0;
    return { no: i + 1, memberId: r.memberId, name: r.name, joined,
      months: r.months.map(c => {
        if (c.isDue) duePaise += c.duePaise;
        const close = group.auctions[c.month] || '';   // the next month's auction date
        const balancePaise = c.month >= latest || !close ? r.balancePaise : own.reduce((t, p) => t + (p.date < close ? p.amountPaise : 0), 0) - duePaise;
        return { owes: !isSpare(group, r.memberId, c.month), balancePaise };
      }) };
  });
  return { group: { id: group.id, name: group.name, number: group.number }, latest, today, members };
}

module.exports = { memberSheet };
