// The terms of a new Thandal loan, worked out before it is saved. The server checks the same rules.
// The member receives amount less the deduction and repays `amount` in equal daily instalments for `days` days.
const addDays = (d, n) => { const [y, m, day] = d.split('-').map(Number); return new Date(Date.UTC(y, m - 1, day + n)).toISOString().slice(0, 10); };

export function loanPreview({ amount, days, deductionPct, startDate }) {
  const a = Number(amount), n = Math.round(Number(days)), pct = Number(deductionPct);
  if (!(a > 0)) return { ok: false, error: 'Enter the amount to give' };
  if (!(n >= 1 && n <= 730)) return { ok: false, error: 'Days must be between 1 and 730' };
  if (!(pct >= 0 && pct <= 50)) return { ok: false, error: 'Deduction must be between 0 and 50%' };
  if (a % n !== 0) return { ok: false, error: `The amount must divide evenly by ${n} days. Try ₹${Math.max(n, Math.round(a / n) * n).toLocaleString('en-IN')}.` };
  const deduction = a * pct / 100;
  return { ok: true, amount: a, days: n, daily: a / n, deduction, handover: a - deduction, startDate: startDate || '', endDate: startDate ? addDays(startDate, n - 1) : '' };
}

export const tomorrow = today => addDays(today, 1);
