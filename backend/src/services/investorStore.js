// Investor Borrowings: the interest payments as the TDS suggestions read them (services/tdsSuggest.js), and the TDS to deduct on the next one.
'use strict';
const { InvestorBorrowing, InvestorPayment, Expense, FinExpense, TdsEntry, TdsDismissal } = require('../models');
const V = require('./investorBook');
const G = require('./tdsSuggest');
const T = require('./tds');
const { nameKey } = require('./clientLedger');

const SOURCE = 'invpayment:';
// The interest paid to investors on the dates (a query on `date`), one line a payment. It belongs to the whole company, so the business is 'common'.
async function investorTxns(date) {
  const [pays, all] = await Promise.all([InvestorPayment.find({ status: 'posted', date, interestPaise: { $gt: 0 } }).lean(), InvestorBorrowing.find().sort({ _id: 1 }).lean()]);
  const byId = new Map(all.map(b => [b.id, b])), keys = V.investorKeys(all);
  return pays.map(p => { const b = byId.get(p.borrowingId); return { key: SOURCE + p.id, side: 'payable', kind: 'interest', business: 'common', date: p.date, party: b ? b.name : p.name, who: b ? keys.get(b.id) : nameKey(p.name), amountPaise: p.interestPaise, ref: `Interest to investor · ${p.voucherNo}`, pan: b ? b.pan : '' }; });
}

// The TDS on `interestPaise` paid to the investor of borrowing b on `date`: the register's own rule (tdsSuggest), over all the interest paid to them in the tax year, from here and from
// the Expenses menu. The payment that crosses the limit also carries the tax on what was paid before it. key: the payment's own.
// entryId: the payment's own entry when it is being corrected; the payment and that entry are left out of what was there before.
async function tdsFor({ b, date, interestPaise, key, entryId = '' }) {
  const inYear = { $gte: G.yearStart(date), $lte: G.yearEnd(date) }, all = await InvestorBorrowing.find().sort({ _id: 1 }).lean(), who = V.investorKeys(all).get(b.id);
  const [paid, own, fin, standing, off] = await Promise.all([investorTxns(inYear), Expense.find({ date: inYear }).lean(), FinExpense.find({ date: inYear, status: 'posted' }).lean(), TdsEntry.find({ status: 'posted', date: inYear, side: 'payable', kind: 'interest' }).lean(), TdsDismissal.find({ year: T.yearOf(date) }).lean()]);
  const spent = (k, x, business, amountPaise) => ({ key: k, side: 'payable', kind: 'interest', business, date: x.date, party: x.payee, who, amountPaise, ref: x.category, pan: b.pan }), same = x => G.kindOf(x.category, x.payee, x.note) === 'interest' && nameKey(x.payee) === who;
  const mine = paid.filter(x => x.key !== key), entries = standing.filter(x => !entryId || x.id !== entryId);
  const before = [...mine.filter(x => x.who === who), ...own.filter(same).map(x => spent('expense:' + x.id, x, x.module || 'common', Math.round(x.amount * 100))), ...fin.filter(same).map(x => spent('finexpense:' + x.id, x, 'finance', x.amountPaise))];
  const paidPaise = before.reduce((t, x) => t + x.amountPaise, 0), limitPaise = G.limitOf('interest', T.yearOf(date)), usual = T.usual('interest', date, b.pan);
  const none = { year: T.yearOf(date), paidPaise, limitPaise, crossed: paidPaise + interestPaise > limitPaise, rateBp: usual.rateBp, section: usual.section, tdsPaise: 0, grossPaise: 0, sources: [], earlierPaise: 0 };
  if (!(interestPaise > 0)) return none;
  const now = { key, side: 'payable', kind: 'interest', business: 'common', date, party: b.name, who, amountPaise: interestPaise, ref: '', pan: b.pan };
  const s = date < G.FIRST_DATE ? null : G.suggest({ txns: [...before, now], entries, dismissed: new Set(off.flatMap(d => d.sources)) }).find(x => x.sources.includes(key));
  if (!s) return none;
  // The tax on earlier payments can be more than this interest: then only this payment's own is deducted, and the TDS register goes on suggesting the rest.
  if (s.tdsPaise > interestPaise) return { ...none, tdsPaise: T.taxOn(interestPaise, usual.rateBp), grossPaise: interestPaise, sources: [key] };
  return { ...none, tdsPaise: s.tdsPaise, grossPaise: s.grossPaise, sources: s.sources, earlierPaise: Math.max(0, s.grossPaise - interestPaise) };
}

module.exports = { SOURCE, investorTxns, tdsFor };
