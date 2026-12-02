// The days a shop still owes, for the Collect sheet: one row per missed day plus today (if not yet paid), oldest first, each with
// the day's amount. A missed day is collected on its own (forDate) and may be dated on any day from it up to today; today's own
// day is collected on today.
export function dueRows(days, today, daily) {
  return (days || [])
    .filter(d => d.date <= today && (d.status === 'missed' || d.status === 'due'))
    .sort((a, b) => a.date.localeCompare(b.date))
    .map(d => ({ date: d.date, kind: d.status === 'due' ? 'today' : 'missed', amount: daily }));
}

// The requests to save for the rows chosen, oldest first: { days: 1, forDate?, date? } (mode and time are added by the caller).
// collectedOn: { 'YYYY-MM-DD': received date } per missed day; a day with no entry, or dated today, is collected on today.
export function requestsFor(rows, chosen, collectedOn, today) {
  return rows.filter(r => chosen.has(r.date)).map(r => {
    if (r.kind === 'today') return { days: 1 };
    const on = collectedOn[r.date] || today;
    return { days: 1, forDate: r.date, ...(on !== today ? { date: on } : {}) };
  });
}
