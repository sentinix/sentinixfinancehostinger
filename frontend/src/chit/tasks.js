// The work waiting in the Chit menu, worked out from the groups already loaded, so each job opens straight from a list and no group has to be opened first. Pure.
import { auctionDates } from './chitBook.js';
const daysBetween = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);
export const datesOf = g => g.auctionDates || auctionDates(g.startDate, g.months, g.auctionDay);

// The next auction to record in each group: its first month with none, when that month's date has passed or comes within `days` days. Today's first, then the
// late ones (the latest first), then the coming ones (the soonest first). { group, month, date, inDays, behind } where behind counts the months already late.
// A settled group and a group with nobody in it are left out.
export function auctionsToRecord(groups, today, days = 7) {
  const out = [];
  for (const g of groups || []) {
    if (g.settledAt || !g.memberCount) continue;
    const held = new Set(g.heldMonths || []), open = datesOf(g).map((date, i) => ({ month: i + 1, date })).filter(x => !held.has(x.month));
    if (!open.length) continue;
    const inDays = daysBetween(today, open[0].date);
    if (inDays <= days) out.push({ group: g, ...open[0], inDays, behind: open.filter(x => x.date < today).length });
  }
  const rank = x => (x.inDays === 0 ? 0 : x.inDays < 0 ? 1 : 2);
  return out.sort((a, b) => rank(a) - rank(b) || Math.abs(a.inDays) - Math.abs(b.inDays) || a.group.name.localeCompare(b.group.name, undefined, { numeric: true }));
}

// The Pay winners screen, with one payout open when an auction is given.
export const payoutsPath = auctionId => '/chit/payouts' + (auctionId ? `?a=${encodeURIComponent(auctionId)}` : '');
