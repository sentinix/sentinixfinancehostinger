// Finance screens in the language chosen under My account (English or Tamil). Finance.jsx sets the language on every render, so every
// Finance component (and the pure helpers in fin.js) can call T() without passing the language around. T(text, [a, b]) gives the
// Tamil from ta.js when Tamil is chosen and a translation exists, otherwise the English; {0}, {1}… are filled in from the values given.
import TA from './ta.js';

let lang = 'en';
export const setFinLang = l => { lang = l === 'ta' ? 'ta' : 'en'; };
export const finLang = () => lang;

export function T(en, vals) {
  const text = lang === 'ta' && TA[en] ? TA[en] : en;
  return vals ? text.replace(/\{(\d+)\}/g, (m, i) => (vals[i] == null ? '' : String(vals[i]))) : text;
}

// The ledger's descriptions are written by the server in English with the record's own details in them; each form is matched here so it
// can be shown in Tamil too. Anything not matched is shown as it came.
const MODE = { cash: 'Cash', upi: 'UPI', bank: 'Bank Transfer', other: 'Other' };
const mode = x => x.replace(/^(cash|upi|bank|other)/i, w => T(MODE[w.toLowerCase()]));
const LEDGER = [
  [/^Reversed: (.+)$/s, m => T('Reversed: {0}', [ledgerText(m[1])])],
  [/^Amount given \(([^)]+)\)(.*)$/s, m => T('Amount given ({0})', [m[1]]) + m[2]],
  [/^Interest, period (\d+) \((\S+) to (\S+)\)(, to settlement)?$/, m => T('Interest, period {0} ({1} to {2})', [m[1], m[2], m[3]]) + (m[4] ? T(', to settlement') : '')],
  [/^interest, period (\d+)(.*)$/is, m => T('Interest, period {0}', [m[1]]) + m[2]],
  [/^Payment received \(([^)]*)\)(, full settlement)?(.*)$/s, m => T('Payment received ({0})', [mode(m[1])]) + (m[2] ? T(', full settlement') : '') + m[3]],
  [/^(Advance used for interest|Advance refunded)(.*)$/s, m => T(m[1]) + m[2]],
  [/^(Charge|Interest waived|Charge waived|Interest recalculated|Interest corrected)(, period (\d+))?(.*)$/s, m => T(m[1]) + (m[2] ? T(', period {0}', [m[3]]) : '') + m[4]]
];
export function ledgerText(d) {
  if (lang !== 'ta' || !d) return d;
  for (const [rx, fn] of LEDGER) { const m = rx.exec(d); if (m) return fn(m); }
  return T(d);
}

// Notes and short texts the server writes in English with a date or a name inside: the fixed part is translated, the rest kept.
const NOTES = [
  [/^As of (\d{4}-\d{2}-\d{2})\.$/, m => T('As of {0}.', [m[1]])],
  [/^As of (\d{4}-\d{2}-\d{2}), after each finance transaction’s grace days\.$/, m => T('As of {0}, after each finance transaction’s grace days.', [m[1]])],
  [/^(Opening balance \+ money in − money out = closing balance\. Cash is cash only; UPI, bank transfer and other go to the bank\.) (?:Opening balances are as of (\S+) \(Finance settings\)\.|(No opening balances are set in Finance settings\.))$/,
    m => T(m[1]) + ' ' + (m[2] ? T('Opening balances are as of {0} (Finance settings).', [m[2]]) : T(m[3]))],
  [/^(Expense|Expense reversed): (.+)$/, m => T(m[1] + ': {0}', [m[2]])],
  [/^Full settlement, receipt (\S+)$/, m => T('Full settlement, receipt {0}', [m[1]])],
  [/^Reopened: receipt (\S+) reversed$/, m => T('Reopened: receipt {0} reversed', [m[1]])]
];
export function noteText(s) {
  if (lang !== 'ta' || s == null || s === '') return s;
  const v = String(s);
  for (const [rx, fn] of NOTES) { const m = rx.exec(v); if (m) return fn(m); }
  return T(v);
}
