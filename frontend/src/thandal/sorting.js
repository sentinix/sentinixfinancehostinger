// How the Thandal lists are ordered: by how many days are unpaid (most first), by the amount given (highest first) or by shop number.
const round2 = n => Math.round((Number(n) || 0) * 100) / 100;

// Days the shop has not paid: the days due so far, today included.
export const daysUnpaidOf = c => c.dueDays || 0;

// Money due from the shop right now: the days owed (today included) at the daily amount, plus any shortage from earlier receipts.
export const pendingOf = c => round2((c.dueDays || 0) * (c.daily || 0) + Math.max(0, -(c.variance || 0)));

export const SORTS = [['pending', 'Most days unpaid'], ['given', 'Highest amount given'], ['shop', 'Shop number']];

// A new array of chits in the order asked. shopOf(chit) gives the shop number, the last tie-break.
export function sortChits(chits, how, shopOf) {
  const shop = (a, b) => String(shopOf(a)).localeCompare(String(shopOf(b)), 'en', { numeric: true });
  const by = {
    pending: (a, b) => daysUnpaidOf(b) - daysUnpaidOf(a) || pendingOf(b) - pendingOf(a) || b.amount - a.amount || shop(a, b),
    given: (a, b) => b.amount - a.amount || daysUnpaidOf(b) - daysUnpaidOf(a) || pendingOf(b) - pendingOf(a) || shop(a, b),
    shop
  };
  return [...chits].sort(by[how] || by.pending);
}

// Shops whose every day is paid go to the end of the list; the order inside each group is kept.
export const allDaysPaid = c => (c.days || 0) > 0 && (c.paidDays || 0) >= c.days;
export const paidLast = chits => [...chits.filter(c => !allDaysPaid(c)), ...chits.filter(allDaysPaid)];
