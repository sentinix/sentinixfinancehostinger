// Suggested TDS entries: worked out from what was paid and received between two dates, one financial year (April to March) at a time, and is not in the TDS register yet. Pure (no database); nothing is saved until a person approves.
// Payable: commission and interest paid to one person, over Chit, Finance and Common together (one company, one TAN). Once their total for the year is over the limit, tax is due on
// all of it: what was paid before the limit was crossed counts on the day it was crossed. One suggestion for each month, because each month has its own last date to deposit
// (two, when the rate changed inside the month).
// Receivable: interest from a borrower who is a company or firm, or is marked with a TAN, over the limit for the year: one for each quarter, as the borrower files. TDS typed in when a
// payment was collected is suggested as it was typed, whatever the total.
'use strict';
const { createHash } = require('node:crypto');
const T = require('./tds');
const { nameKey } = require('./clientLedger');

// The limit for the year, by the law of that year: ₹20,000 and ₹10,000 from 1 April 2025 (194H and 194A, then section 393(1) Table Sl. 1(ii) and Sl. 5(iii)); ₹15,000 and ₹5,000 before.
const limitOf = (kind, year) => (kind === 'commission' ? (year >= '2025-26' ? 2000000 : 1500000) : year >= '2025-26' ? 1000000 : 500000);
const FIRST_YEAR = '2017-18', FIRST_DATE = '2017-04-01';          // earlier years had other limits and are not scanned
const isBank = s => /\bbank\b/i.test(s || '');
// What kind of payment an expense is, by the words of its category or, when that says nothing, of its note; '' : no TDS is suggested on it. Interest paid to a bank is exempt, and a
// salary is not commission whatever its note says.
const wordsOf = s => (/commission|brokerage|incentive|கமிஷன்|தரகு/i.test(s) ? 'commission' : /\binterest\b|வட்டி/i.test(s) ? 'interest' : /\bagents?\b|முகவர்/i.test(s) ? 'commission' : '');
function kindOf(category, payee, note = '') {
  const c = String(category || '');
  if (/\btds\b|bank|cheque|received|salar|wage|payroll|சம்பள/i.test(c)) return '';
  const kind = wordsOf(c) || wordsOf(String(note || ''));
  return kind === 'interest' && isBank(payee) ? '' : kind;
}
// A company, a firm or another body that must cut tax: by the 4th letter of the PAN, else by the words of the name.
const isBody = (name, pan) => (pan ? !'PH'.includes(pan[3]) : /\b(pvt|private|ltd|limited|llp|co-?operative|society)\b|&\s*co\b/i.test(name || ''));

const sum = (l, f) => l.reduce((t, x) => t + f(x), 0);
const yearStart = date => `${T.yearOf(date).slice(0, 4)}-04-01`, yearEnd = date => `${Number(T.yearOf(date).slice(0, 4)) + 1}-03-31`;

// txns: { key, side, kind, business, date, party, who, amountPaise, ref, tdsPaise? (typed at collection), body?, clientId?, pan?, tan? }. who: the same person has the same `who`.
// Every payment since 1 April of the first year is needed, because the limit is for the year.
// entries: the register's posted entries of the same years, { date, side, kind, party, clientId, grossPaise, sources }. dismissed: Set of txn keys.
function suggest({ txns, entries, dismissed = new Set() }) {
  const used = new Set(entries.flatMap(e => e.sources || [])), groups = new Map(), out = [];
  for (const t of txns) { const k = [T.yearOf(t.date), t.side, t.kind, t.who].join('|'); groups.set(k, [...(groups.get(k) || []), t]); }
  for (const [gk, all] of groups) {
    all.sort((a, b) => a.date.localeCompare(b.date) || a.key.localeCompare(b.key));
    const g = all[0], year = T.yearOf(g.date), limitPaise = limitOf(g.kind, year), totalPaise = sum(all, x => x.amountPaise), latest = k => [...all].reverse().map(x => x[k]).find(Boolean) || '', pan = latest('pan'), tan = latest('tan');
    // What was typed into the register by hand, with no link to a payment, is taken off the oldest payments first.
    let byHand = sum(entries.filter(e => !(e.sources || []).length && T.yearOf(e.date) === year && e.side === g.side && e.kind === g.kind && ((g.clientId && e.clientId === g.clientId) || nameKey(e.party) === nameKey(g.party))), e => e.grossPaise);
    let run = 0, crossed = '';
    const left = [];
    for (const x of all) {
      run += x.amountPaise;
      if (!crossed && run > limitPaise) crossed = x.date;
      if (used.has(x.key) || dismissed.has(x.key)) continue;
      if (x.tdsPaise) { if (byHand >= x.amountPaise) byHand -= x.amountPaise; else left.push({ ...x, restPaise: x.amountPaise }); continue; }
      const take = Math.min(byHand, x.amountPaise);
      byHand -= take;
      if (x.amountPaise > take) left.push({ ...x, restPaise: x.amountPaise - take });
    }
    const add = (list, o) => {
      const grossPaise = sum(list, x => x.restPaise), date = o.date, u = T.usual(g.kind, date, pan), rateBp = o.tdsPaise ? Math.max(1, Math.round(o.tdsPaise * 10000 / grossPaise)) : u.rateBp, tdsPaise = o.tdsPaise || T.taxOn(grossPaise, rateBp), sides = [...new Set(list.map(x => x.business))];
      if (!tdsPaise) return;
      const sources = list.map(x => x.key).sort();
      out.push({ key: createHash('sha1').update([gk, grossPaise, tdsPaise, ...sources].join('|')).digest('hex').slice(0, 20), year, side: g.side, kind: g.kind, business: sides.length === 1 ? sides[0] : 'common', party: list[list.length - 1].party, clientId: g.clientId || '', pan, tan,
        date, section: u.section, grossPaise, rateBp, tdsPaise, dueDate: g.side === 'payable' ? T.dueDateOf(date) : '', quarter: T.quarterOf(date), why: o.why, limitPaise, totalPaise, crossed, sources, from: list.map(x => ({ date: x.date, amountPaise: x.restPaise, business: x.business, ref: x.ref })) });
    };
    for (const x of left.filter(y => y.tdsPaise)) add([x], { date: x.date, tdsPaise: x.tdsPaise, why: 'typed' });
    if (!crossed || (g.side === 'receivable' && !tan && !isBody(g.party, pan))) continue;
    const buckets = new Map();
    for (const x of left.filter(y => !y.tdsPaise)) { const on = x.date < crossed ? crossed : x.date, b = (g.side === 'payable' ? on.slice(0, 7) : T.quarterOf(on)) + T.usual(g.kind, on, pan).rateBp; buckets.set(b, [...(buckets.get(b) || []), { ...x, on }]); }
    for (const list of buckets.values()) add(list, { date: list.reduce((m, x) => (x.on > m ? x.on : m), ''), why: g.side === 'payable' ? 'limit' : tan ? 'tan' : 'body' });
  }
  return out.sort((a, b) => a.side.localeCompare(b.side) || a.date.localeCompare(b.date) || a.party.localeCompare(b.party));
}

module.exports = { suggest, kindOf, isBody, limitOf, yearStart, yearEnd, FIRST_YEAR, FIRST_DATE };
