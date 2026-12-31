// Words shared by the Investor Borrowings screens.
import { dateText, inr } from '../finance/fin.js';
export const MODES = L => [['cash', L('Cash', 'ரொக்கம்')], ['bank', L('Bank / UPI', 'வங்கி / UPI')]];
export const modeText = (L, m) => (MODES(L).find(x => x[0] === m) || ['', m])[1];
export const SECURITY = L => [['none', L('None', 'இல்லை')], ['note', L('Promissory note', 'கடன் பத்திரம்')], ['cheque', L('Cheque', 'காசோலை')], ['both', L('Note and cheque', 'பத்திரமும் காசோலையும்')]];
export const securityText = (L, s) => (!s || s.kind === 'none' ? L('None', 'இல்லை') : SECURITY(L).find(x => x[0] === s.kind)[1] + (s.details ? ` · ${s.details}` : ''));
// [tone, words] of where a borrowing stands.
export const stateOf = (L, b) => ({ late: ['bad', L(`${b.daysLate} day${b.daysLate === 1 ? '' : 's'} late`, `${b.daysLate} நாள் தாமதம்`)], due: ['gold', L('Due today', 'இன்று தர வேண்டும்')], settle: ['gold', L('Interest to settle', 'வட்டி பாக்கி')], ok: ['good', L('Up to date', 'நிலுவை இல்லை')], closed: ['mute', L('Closed', 'முடிந்தது')] }[b.state]);
// The four kinds of entry on the Transactions tab.
export const TYPES = L => [['borrowed', L('Borrowing received (Money In)', 'பெற்ற கடன் (வரவு)')], ['interest', L('Interest paid (Money Out)', 'செலுத்திய வட்டி (செலவு)')], ['principal', L('Principal returned (Money Out)', 'திருப்பிய அசல் (செலவு)')], ['tds', L('TDS deducted', 'பிடித்த TDS')]];
export const typeText = (L, t) => TYPES(L).find(x => x[0] === t)[1];
export const cycleText = r => (r.from ? `${dateText(r.from)} – ${dateText(r.to)}` : '');
// A line of the investor's ledger in words.
export const ledgerText = (L, r) => ({ open: L('Balance brought forward', 'முந்தைய இருப்பு'), borrowed: L('Borrowed from the investor', 'முதலீட்டாளர் தந்த கடன்'), due: L('Interest due', 'தர வேண்டிய வட்டி'),
  interest: r.tdsPaise > 0 ? L(`Interest ${inr(r.interestPaise)}, less TDS`, `வட்டி ${inr(r.interestPaise)}, TDS கழித்து`) : L('Interest paid', 'செலுத்திய வட்டி'), principal: L('Principal returned', 'திருப்பிய அசல்') }[r.kind]);
export const maskPan = p => (p ? 'XXXXXX' + p.slice(-4) : '');
// The ledger's rows as shown and printed: the balance brought forward first, when the dates start after the first day.
export const ledgerRows = d => [...(d.open.principalPaise || d.open.interestPaise ? [{ id: 'open', kind: 'open', date: d.from, ref: '', borrowingNo: '', inPaise: 0, duePaise: 0, paidPaise: 0, tdsPaise: 0, balancePaise: d.open.principalPaise }] : []), ...d.rows.map((r, i) => ({ ...r, id: i }))];
