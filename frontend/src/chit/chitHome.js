// Chit home: what the first screen shows, worked out from the groups already loaded and the group dues (GET /chit/groups-dues). Pure.
import { auctionsToRecord } from './tasks.js';

// The groups that still have work: not settled, and not past their last month with every auction recorded.
export const activeGroups = groups => (groups || []).filter(g => !g.settledAt && g.memberCount > 0 && !(g.status === 'completed' && (g.heldMonths || []).length >= g.months));

// The active groups with their next auction, in the order the auctions need attention (today, late, then the soonest); those with every auction done come last.
// { group, next } where next is an entry of auctionsToRecord or null.
export function homeGroups(groups, today) {
  const active = activeGroups(groups), next = auctionsToRecord(active, today, Infinity), has = new Set(next.map(x => x.group.id));
  return [...next.map(x => ({ group: x.group, next: x })), ...active.filter(g => !has.has(g.id)).map(group => ({ group, next: null }))];
}

// A member's state in their group: overdue (a month before the latest one is unpaid, or the next month has begun), pending (only the latest month is unpaid),
// not_due (no auction recorded yet, so the share is an estimate) or paid.
export function memberState(cycle, m) {
  if (m.shortPaise > m.cycle.shortPaise || (m.cycle.shortPaise > 0 && cycle.over)) return 'overdue';
  if (m.cycle.shortPaise > 0) return 'pending';
  return cycle.isDue ? 'paid' : 'not_due';
}
const ORDER = { overdue: 0, pending: 1, not_due: 2, paid: 3 };

// Every member of the active groups with the group's latest auctioned month, those who owe first (the most first). From a finished group only those who still owe.
export function ledgerRows(duesGroups, activeIds) {
  return (duesGroups || []).flatMap(g => g.members.filter(m => (activeIds.has(g.id) && !m.cycle.spare) || m.shortPaise > 0)
    .map(m => ({ key: g.id + '|' + m.memberId, groupId: g.id, groupName: g.name, month: g.cycle.month, isDue: g.cycle.isDue, memberId: m.memberId, name: m.name, phone: m.phone || '', won: m.cycle.won, receipt: m.cycle.receipt,
      basePaise: m.cycle.spare ? 0 : g.cycle.basePaise, dividendPaise: m.cycle.spare ? 0 : g.cycle.dividendPaise, netPaise: m.cycle.duePaise, toPayPaise: m.shortPaise, state: memberState(g.cycle, m) })))
    .sort((a, b) => ORDER[a.state] - ORDER[b.state] || b.toPayPaise - a.toPayPaise || a.name.localeCompare(b.name));
}

// The members who owe something, over every group they are in, the most first: { memberId, name, phone, groups, months, shortPaise, late }. late: in one of the groups a month
// before the latest one is unpaid, or the next month has begun (memberState). duesGroups: GET /chit/groups-dues.
export function membersBehind(duesGroups) {
  const by = new Map();
  for (const g of duesGroups || []) for (const m of g.members) if (m.shortPaise > 0) {
    const x = by.get(m.memberId) || { memberId: m.memberId, name: m.name, phone: m.phone || '', groups: [], months: 0, shortPaise: 0, late: false };
    x.groups.push(g.name); x.months += m.overdueMonths; x.shortPaise += m.shortPaise; x.late = x.late || memberState(g.cycle, m) === 'overdue';
    by.set(m.memberId, x);
  }
  return [...by.values()].sort((a, b) => b.shortPaise - a.shortPaise || a.name.localeCompare(b.name));
}

// The rows for a chosen group ('' = all), a state ('' = all, 'owing' = still to pay) and what is typed: a part of the name, or digits of the phone.
export function filterLedger(rows, { groupId = '', state = '', q = '' } = {}) {
  const text = q.trim().toLowerCase(), digits = text.replace(/\D/g, '');
  return rows.filter(r => (!groupId || r.groupId === groupId) && (!state || (state === 'owing' ? r.toPayPaise > 0 : r.state === state))
    && (!text || r.name.toLowerCase().includes(text) || (digits && !/[a-z\u0b80-\u0bff]/.test(text) && r.phone.includes(digits))));
}

// The members money can be collected from (a company seat is not one).
export const collectable = members => (members || []).filter(m => m.kind !== 'seat');
// A group's id from its name, only when no other group has the same name (the Day report lists group names).
export function groupIdByName(groups) {
  const seen = new Map();
  for (const g of groups || []) seen.set(g.name, seen.has(g.name) ? null : g.id);
  return new Map([...seen].filter(([, id]) => id));
}
