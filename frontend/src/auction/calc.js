// Chit calculation, shared by the auction sheet and the ROI report.
export const inr = n =>
  (n < 0 ? '-' : '') + '₹' + Math.abs(Math.round(n)).toLocaleString('en-IN');

const blank = v => v === undefined || v === null || v === '';

// Month n of a group as a calendar month, YYYY-MM ('' while the group has no start month). Same as the server's.
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function calendarMonth(g, m) {
  if (!g.startMonth) return '';
  const [y, mo] = g.startMonth.split('-').map(Number), i = y * 12 + (mo - 1) + (m - 1);
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
}
// "Month 3 · Mar 2026", or "Month 3" without a start month.
export const monthName = (g, m) => { const c = calendarMonth(g, m); return c ? `Month ${m} · ${MON[+c.slice(5) - 1]} ${c.slice(0, 4)}` : `Month ${m}`; };
// The month's installment due date (YYYY-MM-DD), a due day past the month's end falling on its last day; '' if not set.
export function dueDate(g, m) {
  const c = calendarMonth(g, m);
  if (!c || !g.dueDay) return '';
  const [y, mo] = c.split('-').map(Number), last = new Date(y, mo, 0).getDate();
  return `${c}-${String(Math.min(g.dueDay, last)).padStart(2, '0')}`;
}

// Group runs for as many months as it has members (or the last paying month, if later).
export const monthCount = g =>
  Math.max(1, g.members.length, ...g.members.map(m => m.to));

export function calcMonth(g, m) {
  const e = g.months[m] || {};
  const entered = !blank(e.bid);
  const comm = blank(e.comm) ? g.defComm : +e.comm;
  const bid = +e.bid || 0;
  const receives = g.value - bid;            // winner gets
  const commAmt = (g.value * comm) / 100;     // commission for this month
  const collect = receives + commAmt;         // total to collect
  const per = collect / g.divisor;            // per member, always divided by the divisor
  const payers = g.members.filter(x => x.from <= m && m <= x.to).length;
  const collected = per * payers;
  return { entered, winner: e.winner || '', bid, comm, receives, commAmt, collect, per, payers, collected, diff: collected - collect };
}

export function roiRows(g) {
  const n = monthCount(g);
  return g.members.map(mb => {
    let paid = 0, months = 0, wonMonth = 0, received = 0;
    for (let m = 1; m <= n; m++) {
      const c = calcMonth(g, m);
      if (!c.entered) continue;
      if (mb.from <= m && m <= mb.to) { paid += c.per; months++; }
      if (c.winner === mb.cid) { wonMonth = m; received = c.receives; }
    }
    const gain = received - paid;
    return { cid: mb.cid, paid, months, wonMonth, received, gain, roi: paid ? (gain / paid) * 100 : 0 };
  });
}
