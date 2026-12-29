// Member passbook (staff lookup): the group to open, the months to list, the statement sent to the member and the payout reference. Pure: the figures come from the server
// (GET /chit/members/:id/passbook).
import { paiseINR, parsePaise } from './shared.js';
import { dateText } from './chitBook.js';

export const passbookPath = (id, groupId) => (id ? `/chit/passbook?m=${encodeURIComponent(id)}${groupId ? `&g=${encodeURIComponent(groupId)}` : ''}` : '/chit/passbook');
export const rupees = p => paiseINR(p).replace(/\.00$/, '');
// The group asked for, else the one with the most to pay, else a running one, else the first.
export function openGroup(groups, id) {
  return groups.find(g => g.group.id === id) || [...groups].sort((a, b) => b.shortPaise - a.shortPaise || (b.group.status === 'running') - (a.group.status === 'running'))[0] || null;
}
// Newest first: every month whose auction is recorded or late, months with money in them, and the next month to come.
export function shownMonths(g) {
  const next = g.months.find(m => m.state === 'not_due');
  return g.months.filter(m => m.state !== 'not_due' || m.entries.length > 0 || m === next).reverse();
}
export const dividendMonths = g => g.months.filter(m => m.dividendPaise > 0);
export const unpaidMonths = g => g.months.filter(m => m.shortPaise > 0);

// What the member would receive if they won at this bid: the chit value less the bid, less what they owe in this group (as the bidding room takes it off).
export function payoutAt(g, text) {
  const bid = parsePaise(text), value = g.group.valuePaise;
  if (!bid) return { problem: 'empty' };
  if (bid > value) return { problem: 'high' };
  if (bid < g.auction.floorPaise) return { problem: 'low' };
  const prize = value - bid, off = Math.min(g.shortPaise, prize);
  return { bidPaise: bid, prizePaise: prize, offPaise: off, netPaise: prize - off };
}

// The statement sent by SMS (WhatsApp has its own window, WhatsAppStatement.jsx): this group's figures as of today and the months still to pay.
export function statementText({ business, member, g, today }, L = en => en) {
  const due = unpaidMonths(g);
  return [
    `*${business}*`,
    L(`Chit statement for ${member.name}`, `${member.name} அவர்களின் சீட்டு கணக்கு`),
    `${g.group.name} (${g.group.number}) · ${L(`chit value ${rupees(g.group.valuePaise)}`, `சீட்டு மதிப்பு ${rupees(g.group.valuePaise)}`)}`,
    L(`As of ${dateText(today)}`, `${dateText(today)} நிலவரப்படி`), '',
    `${L('Paid so far', 'இதுவரை செலுத்தியது')}: ${rupees(g.paidPaise)}`,
    `${L('Dividend received', 'பெற்ற ஈவு')}: ${rupees(g.dividendPaise)}`,
    ...(g.advancePaise > 0 ? [`${L('Of it, paid in advance', 'இதில் முன்பணம்')}: ${rupees(g.advancePaise)}`] : []),
    `*${L('Balance due', 'செலுத்த வேண்டியது')}: ${rupees(g.shortPaise)}*`,
    ...due.map(m => `• ${L(`Month ${m.month}`, `மாதம் ${m.month}`)} (${dateText(m.date)}): ${rupees(m.shortPaise)}`),
    ...(g.lateFeePaise > 0 ? [`${L('Late fee if paid today', 'இன்று செலுத்தினால் தாமதக் கட்டணம்')}: ${rupees(g.lateFeePaise)}`] : []),
    '', L('Thank you.', 'நன்றி.')
  ].join('\n');
}
