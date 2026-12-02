// Thandal dashboard: whole figures across every loan the user can see (closed ones included), by block,
// and the money given out month by month. chits come from /api/state with their day counts already worked out.
const r2 = n => Math.round(n * 100) / 100;
const monthOf = d => d.slice(0, 7);
const addMonths = (ym, n) => { const [y, m] = ym.split('-').map(Number), d = new Date(y, m - 1 + n, 1); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };

// What a loan's receipts came to: the days paid at the daily amount, plus any shortage (−) or excess (+) on them.
export const collectedOf = c => r2(c.paidDays * c.daily + (c.variance || 0));

function totals(list) {
  const given = list.filter(c => c.handoverDate), live = given.filter(c => !c.closed);
  const t = { loans: given.length, running: live.filter(c => c.balance > 0).length, closed: given.length - live.length,
    lent: 0, given: 0, deduction: 0, collected: 0, toCollect: 0, arrears: 0, behind: 0 };
  for (const c of given) { t.lent += c.amount; t.given += c.handover; t.deduction += c.deduction; t.collected += collectedOf(c); }
  for (const c of live) { t.toCollect += c.balance; t.arrears += c.arrearDays * c.daily; if (c.arrearDays > 0) t.behind++; }
  for (const k of ['lent', 'given', 'deduction', 'collected', 'toCollect', 'arrears']) t[k] = r2(t[k]);
  return t;
}

// blockOf(chit) → its block; months: how many months of handovers to show, this month last.
export function thandalDashboard(chits, blocks, blockOf, today, months = 6) {
  const total = totals(chits);
  const awaiting = chits.filter(c => !c.handoverDate && !c.closed);
  const overdue = chits.filter(c => c.status === 'overdue' && c.balance > 0).sort((a, b) => b.balance - a.balance);
  const byBlock = blocks.map(b => ({ id: b.id, name: b.name, ...totals(chits.filter(c => blockOf(c)?.id === b.id)) })).filter(b => b.loans > 0);
  const last = monthOf(today), first = addMonths(last, 1 - months);
  const handed = Array.from({ length: months }, (_, i) => ({ month: addMonths(first, i), amount: 0, count: 0 }));
  for (const c of chits) {
    if (!c.handoverDate) continue;
    const h = handed.find(x => x.month === monthOf(c.handoverDate));
    if (h) { h.amount = r2(h.amount + c.handover); h.count++; }
  }
  return { total, awaiting: { count: awaiting.length, amount: r2(awaiting.reduce((s, c) => s + c.handover, 0)) },
    overdue: { list: overdue, amount: r2(overdue.reduce((s, c) => s + c.balance, 0)) }, byBlock, handed };
}
