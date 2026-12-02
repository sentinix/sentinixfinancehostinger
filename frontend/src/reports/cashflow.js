// Cash in and cash out for a date range, one line per menu (Chit, Expenses).
// Pure functions over the same data the other report tabs load; a menu whose data is not given (no permission, not loaded) is left out.
export const SOURCES = [
  { key: 'chit', label: 'Chit' }, { key: 'expenses', label: 'Expenses' }
];

const money2 = n => Math.round(n * 100) / 100;
const within = (d, r) => !!d && d >= r.from && d <= r.to;

// Every movement of money in the range: { date, source, dir: 'in' | 'out', kind, amount } (amount in rupees).
// data: { chit (GET /chit/flow: events in paise), expenses (the list) } — the responses the report tabs already use.
export function cashEvents(data, range) {
  const ev = [], add = (source, dir, kind, date, amount) => { if (within(date, range) && Number(amount) > 0) ev.push({ date, source, dir, kind, amount: Number(amount) }); };
  const { chit, expenses } = data;
  if (expenses) for (const x of expenses) add('expenses', 'out', x.category || 'Expenses', x.date, x.amount);
  if (chit) for (const e of chit.events || []) add('chit', e.dir, e.kind, e.date, e.amountPaise / 100);
  return ev;
}

const total = (list, dir) => money2(list.filter(e => e.dir === dir).reduce((t, e) => t + e.amount, 0));

// Totals, one row per source and kind (for each direction), and one row per day with every source's cash in.
export function cashSummary(ev) {
  const lines = dir => SOURCES.flatMap(s => {
    const kinds = new Map();
    for (const e of ev) if (e.source === s.key && e.dir === dir) kinds.set(e.kind, money2((kinds.get(e.kind) || 0) + e.amount));
    return [...kinds].map(([kind, amount]) => ({ source: s.label, kind, amount }));
  });
  const days = [...new Set(ev.map(e => e.date))].sort().map(date => {
    const day = ev.filter(e => e.date === date), row = { date, in: total(day, 'in'), out: total(day, 'out') };
    row.net = money2(row.in - row.out);
    for (const s of SOURCES) { row['in_' + s.key] = total(day.filter(e => e.source === s.key), 'in'); row['out_' + s.key] = total(day.filter(e => e.source === s.key), 'out'); }
    return row;
  });
  const bySource = SOURCES.map(s => ({ ...s, in: total(ev.filter(e => e.source === s.key), 'in'), out: total(ev.filter(e => e.source === s.key), 'out') }));
  return { in: total(ev, 'in'), out: total(ev, 'out'), net: money2(total(ev, 'in') - total(ev, 'out')), inLines: lines('in'), outLines: lines('out'), days, bySource };
}
