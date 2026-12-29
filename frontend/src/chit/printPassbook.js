// The printed member passbook (PrintableMemberPassbook.jsx): which groups go on paper and the figures of one sheet. Pure: every amount is the server's
// (GET /chit/members/:id/passbook), where the dividend is the auction's difference ÷ the group's months, taken off the same month's share. Here they are only added up.
import { openGroup } from './passbook.js';

export const isFinal = m => !['auction_pending', 'not_due'].includes(m.state);
const sum = (list, k) => list.reduce((t, m) => t + m[k], 0);

// Every month of the chit, the totals of the finalized ones, and the money paid for months not finalized yet. The totals and that money add up to all they have paid.
export function sheetOf(g) {
  const final = g.months.filter(isFinal), ahead = g.months.filter(m => !isFinal(m));
  return {
    rows: g.months, finalized: final.length,
    totals: { basePaise: sum(final, 'basePaise'), dividendPaise: sum(final, 'dividendPaise'), duePaise: sum(final, 'duePaise'), paidPaise: sum(final, 'paidPaise') },
    laterPaidPaise: sum(ahead, 'paidPaise')
  };
}

// One member's sheets: the group asked for; else, for a list of dues, the groups with something to pay; else every group.
export function groupsToPrint(groups, { groupId = '', onlyDues = false } = {}) {
  if (groupId) { const g = openGroup(groups, groupId); return g ? [g] : []; }
  return onlyDues && groups.some(g => g.shortPaise > 0) ? groups.filter(g => g.shortPaise > 0) : groups;
}

// A month paid in many parts (a daily plan) is given on one line: its first and last voucher, and how many. Few parts are listed one by one.
export const LISTED = 3;
export function vouchersOf(entries) {
  if (entries.length <= LISTED) return { list: entries };
  const nos = entries.map(e => e.receiptNo).filter(Boolean);
  return { list: [], count: entries.length, first: nos[0] || '', last: nos.length > 1 ? nos[nos.length - 1] : '', entries };
}

// The books of many members, a few at a time, in the order asked. load(id) answers one book. Answers { books, failed: [person…] }.
export async function loadBooks(people, load, onProgress = () => {}, atOnce = 4, live = () => true) {
  const books = new Array(people.length), failed = [];
  let next = 0, done = 0;
  const worker = async () => {
    while (next < people.length && live()) {
      const i = next++;
      try { books[i] = await load(people[i].memberId); } catch (e) { failed.push(people[i]); }
      if (live()) onProgress(++done);
    }
  };
  await Promise.all(Array.from({ length: Math.min(atOnce, people.length) }, worker));
  return { books: books.filter(Boolean), failed };
}
