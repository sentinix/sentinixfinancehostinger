// Bad debt (money owed from completed chits): the balance of each, as of a day, and what a member owes in all.
const held = (d, date) => (d.entries || []).filter(e => e.status === 'held' && (!date || e.date <= date));
const collected = (d, date) => held(d, date).reduce((t, e) => t + e.amountPaise, 0);
const balance = (d, date) => (d.status === 'cancelled' || (date && d.date > date)) ? 0 : Math.max(0, d.amountPaise - collected(d, date));
// Open balance a member owes (by member id), over every open bad debt.
const owedBy = (list, memberId) => list.filter(d => d.memberId && d.memberId === memberId).reduce((t, d) => t + balance(d), 0);
// Every collection (a held entry) on or before `date`, on debts that are not cancelled and were recorded by then: one line each, oldest first, with the debt it was for.
function collectedLines(list, date) {
  const rows = [];
  for (const d of list) {
    if (d.status === 'cancelled' || (date && d.date > date)) continue;
    for (const e of held(d, date)) rows.push({ date: e.date, debtId: d.id, name: d.name, shopNo: d.shopNo || '', previousChit: d.previousChit || '', amountPaise: e.amountPaise, mode: e.mode || 'cash', receiptNo: e.receiptNo || '', note: e.note || '' });
  }
  return rows.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
}
// What was collected on one exact day, a line per debt (cash and account apart, with the receipts): the Day report's bad debt block.
function collectedOn(list, date) {
  const rows = [];
  for (const d of list) {
    if (d.status === 'cancelled') continue;
    const es = (d.entries || []).filter(e => e.status === 'held' && e.date === date);
    if (!es.length) continue;
    const cashPaise = es.filter(e => (e.mode || 'cash') === 'cash').reduce((t, e) => t + e.amountPaise, 0), totalPaise = es.reduce((t, e) => t + e.amountPaise, 0);
    rows.push({ debtId: d.id, name: d.name, shopNo: d.shopNo || '', previousChit: d.previousChit || '', cashPaise, accountPaise: totalPaise - cashPaise, totalPaise, receipts: es.map(e => e.receiptNo).filter(Boolean) });
  }
  return rows.sort((a, b) => a.name.localeCompare(b.name));
}
module.exports = { collected, balance, owedBy, collectedLines, collectedOn };
