// Chit home: the figures the first screen needs from the groups already loaded (the scheduled auctions of the next few days), and the links between reports. Pure.
import { datesOf } from './tasks.js';

const addDays = (d, n) => { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const daysBetween = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);

// Every auction not held yet, scheduled from today to `days` days ahead (both days included) in the groups that have not finished, soonest first. { groupId, name, number, month, date, inDays }.
export function upcomingAuctions(groups, today, days = 7) {
  const to = addDays(today, days);
  return groups.filter(g => g.status !== 'completed')
    .flatMap(g => datesOf(g).map((date, i) => ({ groupId: g.id, name: g.name, number: g.number, month: i + 1, date })).filter(a => !(g.heldMonths || []).includes(a.month) && a.date >= today && a.date <= to))
    .map(a => ({ ...a, inDays: daysBetween(today, a.date) }))
    .sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name, undefined, { numeric: true }));
}
// "Today", "Tomorrow" or "in 5 days".
export const inDaysText = n => (n <= 0 ? 'Today' : n === 1 ? 'Tomorrow' : `in ${n} days`);

// A group's id from its name, only when no other group has the same name (the Day report lists group names).
export function groupIdByName(groups) {
  const seen = new Map();
  for (const g of groups || []) seen.set(g.name, seen.has(g.name) ? null : g.id);
  return new Map([...seen].filter(([, id]) => id));
}
// The members money can be collected from (a company seat is not one).
export const collectable = members => (members || []).filter(m => m.kind !== 'seat');
