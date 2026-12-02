const inr = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const TYPES = { gold: "Gold chit", auction: "Auction chit", other: "Other chit" };
// The built-in types as the type list the backend sends; types the owner adds come after them.
export const BUILT_IN_TYPES = Object.entries(TYPES).map(([key, name]) => ({ key, name }));
// A chit's type name: the backend sends typeName (it knows added types); the built-in name otherwise.
export const typeName = (chit) => chit.typeName || TYPES[chit.type] || "Other";

export function rupees(n) {
  n = Math.round(Number(n) || 0);
  return (n < 0 ? "−" : "") + "₹" + inr.format(Math.abs(n));
}

// Months are compared as a single number: year * 12 + month index.
export function monthIndexNow() {
  const d = new Date();
  return d.getFullYear() * 12 + d.getMonth();
}
export function monthIndexOf(yyyyMm) {
  const [y, m] = String(yyyyMm || "").split("-");
  return Number(y) * 12 + (Number(m) - 1);
}
export function monthLabel(index) {
  return MONTHS[((index % 12) + 12) % 12] + " " + Math.floor(index / 12);
}
export function dateLabel(yyyyMmDd) {
  const p = String(yyyyMmDd || "").split("-");
  if (p.length < 3) return yyyyMmDd || "";
  return `${Number(p[2])} ${MONTHS[Number(p[1]) - 1]} ${p[0]}`;
}
export function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// An auction chit's dividend is what was taken off the installment: paid less than the monthly amount means
// the difference is that month's dividend. A dividend stored with the payment (older entries) is kept as entered.
export function dividendOf(chit, entry) {
  if (Number(entry.dividend) > 0) return Number(entry.dividend);
  if (chit.type !== "auction" || entry.paid === "" || entry.paid == null) return 0;
  return Math.max(0, Number(chit.installment || 0) - Number(entry.paid || 0));
}

// Every figure shown for one chit is worked out here.
export function summarise(chit) {
  const entries = chit.entries || [];
  // A loan-bought investment's down payment is money paid in too, before the EMIs.
  const down = chit.loan && chit.downPayment ? Number(chit.downPayment.amount) || 0 : 0;
  const paid = down + entries.reduce((s, e) => s + Number(e.paid || 0), 0);
  const dividend = entries.reduce((s, e) => s + dividendOf(chit, e), 0);
  const received = chit.received ? Number(chit.received.amount) : 0;
  const count = entries.length;
  const done = count >= chit.months;
  const nextMonth = monthIndexOf(chit.startMonth) + count;
  const now = monthIndexNow();
  // An installment paid this month means nothing is asked for again this month, whichever installment it was recorded against.
  const status = done ? "done" : paidInMonth(chit, now) ? "ok" : nextMonth < now ? "overdue" : nextMonth === now ? "due" : "ok";
  const left = Math.max(0, chit.months - count);
  // lump: a one-time investment (land, a building): fully paid from the day it is added.
  // loan: bought with a down payment and loan EMIs; its installments are the EMIs.
  return { paid, dividend, received, count, done, nextMonth, status, left, lump: !!chit.lumpSum, loan: !!chit.loan, down,
           pending: left * chit.installment, net: received - paid };
}

// True when an installment was already paid in the given month (default: this one), whichever installment it was
// recorded against: such a chit is not asked for again that month.
export function paidInMonth(chit, now = monthIndexNow()) {
  return (chit.entries || []).some((e) => Number(e.paid) > 0 && monthIndexOf(String(e.date || "").slice(0, 7)) === now);
}

// A chit stores its first month and a due day; this is the first installment as one date.
// A due day past the month's end (31 in a 30-day month) falls on the month's last day.
export function startDateOf(startMonth, dueDay) {
  const [y, m] = String(startMonth).split("-").map(Number);
  const day = Math.min(Number(dueDay) || 1, new Date(y, m, 0).getDate());
  return `${startMonth}-${String(day).padStart(2, "0")}`;
}

// The date the last installment falls due: the first installment's day, `months - 1` months later.
export function endDateOf(chit) {
  const idx = monthIndexOf(chit.startMonth) + Number(chit.months) - 1;
  return startDateOf(`${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, "0")}`, chit.dueDay);
}

// Every payment made towards an investment: the recorded installments (or EMIs), plus a loan's down payment.
export function paymentsOf(chit) {
  const down = chit.loan && chit.downPayment && chit.downPayment.amount > 0
    ? [{ id: "down", date: chit.downPayment.date, paid: chit.downPayment.amount, dividend: 0, note: chit.downPayment.note ? `Down payment · ${chit.downPayment.note}` : "Down payment", down: true }]
    : [];
  return [...down, ...(chit.entries || [])];
}

// The Outside investment dashboard, from every chit (archived ones included in the totals).
// byType: one row per type that has an investment, in the types' list order.
// ahead: the installments still to pay in each of the next `months` months, this month first;
// overdue: installments from months already past that are not recorded yet.
export function dashboard(chits, types, now = monthIndexNow(), months = 12) {
  const rows = chits.map((chit) => ({ chit, s: summarise(chit) }));
  const add = (t, { s }) => ({ paid: t.paid + s.paid, received: t.received + s.received, dividend: t.dividend + s.dividend, pending: t.pending + s.pending });
  const zero = { paid: 0, received: 0, dividend: 0, pending: 0 };
  const total = rows.reduce(add, zero);
  const running = rows.filter((r) => !r.s.done && !r.chit.archived);

  const order = [...new Set([...types.map((t) => t.key), ...rows.map((r) => r.chit.type)])];
  const byType = order.map((key) => {
    const mine = rows.filter((r) => r.chit.type === key);
    const name = types.find((t) => t.key === key)?.name || (mine[0] ? typeName(mine[0].chit) : key);
    return { key, name, count: mine.length, running: mine.filter((r) => !r.s.done && !r.chit.archived).length, ...mine.reduce(add, zero) };
  }).filter((t) => t.count);

  const ahead = Array.from({ length: months }, (_, i) => ({ month: now + i, amount: 0, count: 0 }));
  let overdue = 0, overdueCount = 0;
  for (const { chit, s } of running) {
    const last = monthIndexOf(chit.startMonth) + Number(chit.months) - 1;
    for (let m = s.nextMonth; m <= last; m++) {
      if (m < now) { overdue += chit.installment; overdueCount++; continue; }
      const slot = ahead[m - now];
      if (!slot) break;
      slot.amount += chit.installment; slot.count++;
    }
  }

  // Running investments by the date they complete, soonest first.
  const completing = running.map((r) => ({ ...r, end: endDateOf(r.chit) })).sort((a, b) => a.end.localeCompare(b.end));
  return { total: { ...total, net: total.received - total.paid }, count: rows.length, running: running.length, byType, ahead, overdue, overdueCount, completing };
}
