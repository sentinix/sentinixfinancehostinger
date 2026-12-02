// Group dues: every group with the money received, what is pending and which members owe it. Pure: the server works out the figures (GET /chit/groups-dues).
import { dateText } from './chitBook.js';

export const groupDuesPath = '/chit/group-dues';
// Group dues showing only one group's card.
export const groupDuesLink = id => (id ? `${groupDuesPath}?g=${encodeURIComponent(id)}` : groupDuesPath);
// Share of what has fallen due that has been collected, 0-100: (due - pending) / due. Money paid ahead by one member never hides what another still owes. A group with
// nothing due yet counts as complete.
export const collectionRate = ({ dueSoFarPaise: due, shortPaise: short }) => (due > 0 ? Math.max(0, Math.min(100, Math.round(((due - (short || 0)) / due) * 100))) : 100);
// How far behind a member is: 1, 2 or 3 (3 or more) months due and unpaid; 0 when not behind.
export const ageOf = months => (months >= 3 ? 3 : months > 0 ? months : 0);
// The members of a group to show: the ones who owe, or everyone; when an age (1, 2, 3) is chosen, only the members that far behind.
export const membersShown = (g, all, age = 0) => (age ? g.members.filter(m => m.shortPaise > 0 && ageOf(m.overdueMonths) === age) : all ? g.members : g.members.filter(m => m.shortPaise > 0));
// The groups to show: those with something pending, or all; matching a search on the group's name or number (a search finds a group whether or not it has anything pending, such as one that starts later); with an age, only groups that have members that far behind.
export const groupsShown = (r, q, onlyPending, age = 0) => {
  const s = String(q || '').trim().toLowerCase();
  return r.groups.filter(g => (!onlyPending || s || g.shortPaise > 0) && (!age || membersShown(g, false, age).length > 0) && (!s || g.name.toLowerCase().includes(s) || String(g.number).toLowerCase().includes(s)));
};
// Days from a date to today ('YYYY-MM-DD' both), 0 when there is no date.
export const daysSince = (today, date) => (date ? Math.max(0, Math.round((Date.parse(today + 'T00:00:00Z') - Date.parse(date + 'T00:00:00Z')) / 864e5)) : 0);
// The months of a group that are lagging: due, and not fully collected. Each { month, date, owedPaise, paidPaise, shortPaise, unpaidMembers, rate (0-100) }.
export const laggingMonths = g => (g.monthRows || []).filter(m => m.isDue && m.shortPaise > 0).map(m => ({ ...m, rate: collectionRate({ dueSoFarPaise: m.owedPaise, shortPaise: m.shortPaise }) }));
// Print / PDF / Excel: one line per member who owes (or every member), under their group.
// One group's months for Print / PDF / Excel: due (or the estimated share while a month is not final), received, pending, and how many members have not paid.
export function groupMonthsTable(r, g) {
  const rows = (g.monthRows || []).map(m => { const final = m.status ? m.status === 'finalized' : m.isDue;
    return [`Month ${m.month}`, dateText(m.date), final ? 'Final' : m.status === 'auction_pending' ? 'Auction Pending' : 'Not Due Yet', final ? m.owedPaise : m.estimatedSharePaise, m.paidPaise, final ? m.shortPaise : 0, final ? m.unpaidMembers || 0 : 0]; });
  const sum = i => rows.reduce((t, x) => t + (x[2] === 'Final' || i === 4 ? x[i] : 0), 0);
  return {
    title: `${g.name} · month by month`, subtitle: `${g.number} · as of ${dateText(r.today)} · a month that is not final shows its estimated share and is not counted as due`,
    columns: [{ label: 'Month' }, { label: 'Auction date' }, { label: 'Status' }, { label: 'Due / estimated share', money: true }, { label: 'Received', money: true }, { label: 'Pending', money: true }, { label: 'Members not paid', num: true }],
    rows, foot: ['Total', '', '', sum(3), sum(4), sum(5), '']
  };
}
export function groupDuesTable(r, groups, all = false, age = 0) {
  const rows = groups.flatMap(g => membersShown(g, all, age).map(m => [g.name, g.number, m.name, m.phone, m.overdueMonths, m.grossDuePaise, m.allocatedPaise, m.grossOverduePaise, m.advanceBalancePaise, m.netOutstandingPaise]));
  const sum = i => rows.reduce((t, x) => t + x[i], 0);
  return {
    title: groups.length === 1 ? `${groups[0].name} · group dues` : 'Group dues · gross overdue, advances and net outstanding', subtitle: `As of ${dateText(r.today)} · finalized months only; Auction Pending and Not Due Yet months are not counted`,
    columns: [{ label: 'Group' }, { label: 'No.' }, { label: 'Member' }, { label: 'Phone' }, { label: 'Months short', num: true }, { label: 'Gross due', money: true }, { label: 'Allocated', money: true }, { label: 'Gross overdue', money: true }, { label: 'Advance balance', money: true }, { label: 'Net outstanding', money: true }],
    rows, foot: ['Total', '', '', '', sum(4), sum(5), sum(6), sum(7), sum(8), sum(9)]
  };
}
