// Words shared by the Investor Borrowings screens.
import { dateText, inr, pct } from '../finance/fin.js';
export const MODES = L => [['cash', L('Cash', 'ரொக்கம்')], ['bank', L('Bank / UPI', 'வங்கி / UPI')]];
export const modeText = (L, m) => (MODES(L).find(x => x[0] === m) || ['', m])[1];
export const SECURITY = L => [['none', L('None', 'இல்லை')], ['note', L('Promissory note', 'கடன் பத்திரம்')], ['cheque', L('Cheque', 'காசோலை')], ['both', L('Note and cheque', 'பத்திரமும் காசோலையும்')]];
export const securityText = (L, s) => (!s || s.kind === 'none' ? L('None', 'இல்லை') : SECURITY(L).find(x => x[0] === s.kind)[1] + (s.details ? ` · ${s.details}` : ''));
// [tone, words] of where a borrowing stands.
export const stateOf = (L, b) => ({ late: ['bad', L(`${b.daysLate} day${b.daysLate === 1 ? '' : 's'} late`, `${b.daysLate} நாள் தாமதம்`)], due: ['gold', L('Due today', 'இன்று தர வேண்டும்')], settle: ['gold', L('Interest to settle', 'வட்டி பாக்கி')], ok: ['good', L('Up to date', 'நிலுவை இல்லை')], closed: ['mute', L('Closed', 'முடிந்தது')] }[b.state]);
// The four kinds of entry on the Transactions tab.
export const TYPES = L => [['borrowed', L('Borrowing received (Money In)', 'பெற்ற கடன் (வரவு)')], ['interest', L('Interest paid (Money Out)', 'செலுத்திய வட்டி (செலவு)')], ['principal', L('Principal returned (Money Out)', 'திருப்பிய அசல் (செலவு)')], ['tds', L('TDS deducted', 'பிடித்த TDS')]];
export const typeText = (L, t) => TYPES(L).find(x => x[0] === t)[1];
export const cycleText = r => (!r.from ? '' : r.from === r.to ? dateText(r.to) : `${dateText(r.from)} – ${dateText(r.to)}`);
// How often the investor is paid. b: a borrowing, or the form's choices.
export const isDaily = b => b.payoutFrequency === 'DAILY';
export const SCHEDULE = L => [['MONTHLY_30D', L('Monthly (Every 30 Days)', 'மாதம் (30 நாளுக்கு ஒருமுறை)')], ['DAILY', L('Daily', 'தினசரி')]];
export const scheduleText = (L, b) => SCHEDULE(L)[isDaily(b) ? 1 : 0][1];
// The rate as it was typed: for 30 days, or for a day (rateBp is always the 30-day rate).
export const rateText = (L, b) => { if (b.rateUnit !== 'day') return L(`${pct(b.rateBp)} for 30 days`, `30 நாளுக்கு ${pct(b.rateBp)}`); const d = `${Number((b.rateBp / 3000).toFixed(3))}%`; return L(`${d} a day`, `நாளுக்கு ${d}`); };
// The heading of the dates a line covers.
export const periodHead = (L, d) => (d.borrowings.some(isDaily) ? L('Days covered', 'எந்த நாட்களுக்கு') : L('30-day cycle', '30 நாள் சுழற்சி'));
// A line of the investor's ledger in words.
export const ledgerText = (L, r) => ({ open: L('Balance brought forward', 'முந்தைய இருப்பு'), borrowed: L('Borrowed from the investor', 'முதலீட்டாளர் தந்த கடன்'), due: r.days > 1 ? L(`Interest due, ${r.days} days`, `தர வேண்டிய வட்டி, ${r.days} நாள்`) : L('Interest due', 'தர வேண்டிய வட்டி'),
  interest: r.tdsPaise > 0 ? L(`Interest ${inr(r.interestPaise)}, less TDS`, `வட்டி ${inr(r.interestPaise)}, TDS கழித்து`) : L('Interest paid', 'செலுத்திய வட்டி'), principal: L('Principal returned', 'திருப்பிய அசல்') }[r.kind]);
export const maskPan = p => (p ? 'XXXXXX' + p.slice(-4) : '');
// The ledger's rows as shown and printed: the balance brought forward first, when the dates start after the first day.
export const ledgerRows = d => [...(d.open.principalPaise || d.open.interestPaise ? [{ id: 'open', kind: 'open', date: d.from, ref: '', borrowingNo: '', inPaise: 0, duePaise: 0, paidPaise: 0, tdsPaise: 0, balancePaise: d.open.principalPaise }] : []), ...d.rows.map((r, i) => ({ ...r, id: i }))];

// A change asked for in Approvals, in words: [what, before, after] for every figure or detail that differs.
const ENTRY = L => ({ status: L('Entry', 'பதிவு'), name: L('Name', 'பெயர்'), phone: L('Phone', 'தொலைபேசி'), pan: 'PAN', senior: L('Senior citizen', 'மூத்த குடிமகன்'), principalPaise: L('Principal', 'அசல்'), startDate: L('Start date', 'தொடக்க தேதி'), date: L('Date', 'தேதி'), interestPaise: L('Gross interest', 'மொத்த வட்டி'), tdsPaise: 'TDS', mode: L('Cash / bank', 'ரொக்கம் / வங்கி'), reference: L('Reference', 'குறிப்பு எண்'),
  rateBp: L('Interest rate', 'வட்டி விகிதம்'), payoutFrequency: L('Payout schedule', 'வட்டி தரும் முறை'), termsFrom: L('Rate counts from', 'வட்டி எந்த நாளிலிருந்து'), security: L('Security', 'பிணை'), note: L('Remarks', 'குறிப்பு') });
export function changeLines(L, c) {
  const show = (k, x) => { const v = x[k]; return k === 'rateBp' ? rateText(L, x) : v === undefined || v === '' ? '–' : k.endsWith('Paise') ? inr(v) : /date$/i.test(k) || k === 'termsFrom' ? dateText(v) : k === 'mode' ? modeText(L, v) : k === 'security' ? securityText(L, v) : k === 'payoutFrequency' ? scheduleText(L, x) : k === 'senior' ? (v ? L('Yes', 'ஆம்') : L('No', 'இல்லை')) : k === 'status' ? (v === 'reversed' ? L('Deleted', 'நீக்கம்') : L('Recorded', 'பதிவு')) : String(v); };
  if (c.action.endsWith('_delete')) return Object.keys(ENTRY(L)).filter(k => c.previous[k] !== undefined && c.previous[k] !== '' && c.previous[k] !== 0 && !['name', 'status'].includes(k)).map(k => [ENTRY(L)[k], show(k, c.previous), L('Deleted', 'நீக்கம்')]);
  return Object.entries(ENTRY(L)).map(([k, t]) => [t, show(k, c.previous), show(k, c.next)]).filter(x => x[1] !== x[2] || (x[0] === 'PAN' && c.panChanged));
}
export const changeTitle = (L, c) => `${c.name} · ${c.ref} · ${c.action.endsWith('_delete') ? L('Delete', 'நீக்கம்') : L('Edit', 'திருத்தம்')}`;
