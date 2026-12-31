// The words of the Chit + Finance Ledger in English and Tamil, on the screen and on paper.
import { paiseINR } from '../chit/shared.js';
import { modeText } from '../chit/passbookText.js';

export const dateText = d => (/^\d{4}-\d{2}-\d{2}$/.test(d || '') ? `${d.slice(8)}-${d.slice(5, 7)}-${d.slice(0, 4)}` : '');
// Whole rupees drop the paise, as on the Finance screens.
export const inr = p => { const s = paiseINR(p || 0); return s.endsWith('.00') ? s.slice(0, -3) : s; };
export const pct = bp => `${Number((bp / 100).toFixed(2))}%`;
export const moduleText = (L, m) => ({ chit: L('Chit', 'சீட்டு'), finance: L('Finance', 'நிதி'), common: L('Common', 'பொது') }[m]);
export const filterText = (L, f) => ({ all: L('All (Chit + Finance)', 'அனைத்தும் (சீட்டு + நிதி)'), chit: L('Chit only', 'சீட்டு மட்டும்'), finance: L('Finance only', 'நிதி மட்டும்') })[f];
export const mode = (L, m) => (m === 'other' ? L('Other', 'மற்றவை') : m ? modeText(L, m) : '');
export const rateText = (L, r) => (!r ? '' : r.ratePeriod === 'month' ? L(`${pct(r.rateBp)} a month`, `மாதம் ${pct(r.rateBp)}`) : r.ratePeriod === 'year' ? L(`${pct(r.rateBp)} a year`, `ஆண்டுக்கு ${pct(r.rateBp)}`) : L(`${pct(r.rateBp)} a day`, `நாளுக்கு ${pct(r.rateBp)}`));
export const loanStatus = L => ({ active: ['good', L('Active', 'நடப்பில்')], overdue: ['bad', L('Overdue', 'தாமதம்')], closed: ['', L('Closed', 'முடிந்தது')] });

// One line of the combined ledger in words.
export function particulars(L, r) {
  const m = L(`Month ${r.month}`, `மாதம் ${r.month}`);
  switch (r.kind) {
    case 'share': return r.dividendPaise > 0 ? L(`${m} instalment: ${inr(r.basePaise)} − dividend ${inr(r.dividendPaise)}`, `${m} தவணை: ${inr(r.basePaise)} − ஈவு ${inr(r.dividendPaise)}`) : L(`${m} instalment, no dividend`, `${m} தவணை, ஈவு இல்லை`);
    case 'payment': case 'advance': return L(`Received for ${m.toLowerCase()}`, `${m} வசூல்`);
    case 'late_fee': return L(`Late fee, ${m.toLowerCase()} (charged and paid)`, `தாமதக் கட்டணம், ${m} (விதித்து செலுத்தியது)`);
    case 'deduction': return L(`${m}: taken off the auction payout`, `${m}: ஏல வழங்கலில் கழித்தது`);
    case 'move_in': case 'move_out': return L(`${m}: moved from or to another member`, `${m}: வேறு உறுப்பினருடன் மாற்றம்`);
    case 'credit_in': case 'credit_out': return L(`${m}: from the amount held`, `${m}: வைத்திருந்த தொகையிலிருந்து`);
    case 'takeover_in': case 'takeover_out': return L(`${m}: place taken over`, `${m}: இடம் மாற்றம்`);
    case 'given': return L('Loan amount given', 'கடன் தொகை வழங்கியது');
    case 'interest': return L(`Interest ${dateText(r.from)} to ${dateText(r.to)}`, `வட்டி ${dateText(r.from)} முதல் ${dateText(r.to)} வரை`);
    case 'interest_recalc': return L('Interest worked out again', 'வட்டி மறுகணக்கீடு');
    case 'interest_correction': return L(`Interest corrected: ${r.note}`, `வட்டி திருத்தம்: ${r.note}`);
    case 'waiver_interest': return L(`Interest discount: ${r.note}`, `வட்டி தள்ளுபடி: ${r.note}`);
    case 'waiver_charge': return L(`Charge discount: ${r.note}`, `கட்டணத் தள்ளுபடி: ${r.note}`);
    case 'charge': return L(`Charge: ${r.note}`, `கட்டணம்: ${r.note}`);
    case 'receipt': { const parts = [[r.interestPaise, L('interest', 'வட்டி')], [r.principalPaise, L('principal', 'அசல்')], [r.chargesPaise, L('charges', 'கட்டணம்')]].filter(x => x[0]); return L('Loan payment', 'கடன் வசூல்') + (parts.length ? ': ' + parts.map(([p, w]) => `${w} ${inr(p)}`).join(', ') : ''); }
    case 'tds': return L('TDS cut by the client', 'வாடிக்கையாளர் பிடித்த TDS');
    case 'refund': return L('Advance refunded', 'முன்பணம் திருப்பித் தந்தது');
    default: return r.kind;
  }
}
// What a line of Dues & Shortages is short of.
export const dueWhat = (L, x) => (x.module === 'chit' ? L(`Month${x.pending.length > 1 ? 's' : ''} ${x.pending.map(p => p.month).join(', ')}`, `மாதம் ${x.pending.map(p => p.month).join(', ')}`) : L(`Since ${dateText(x.since)}, ${x.days} days`, `${dateText(x.since)} முதல், ${x.days} நாட்கள்`));

export const PL_TEXT = L => ({
  commission: L('Chit foreman commission', 'சீட்டு நடத்துநர் கமிஷன்'), interest: L('Finance loan interest', 'நிதிக் கடன் வட்டி'), charges: L('Finance fees and charges', 'நிதி கட்டணங்கள்'), late: L('Late fees collected', 'வசூலித்த தாமதக் கட்டணம்'), company: L('Company auctions: interest', 'நிறுவன ஏலங்கள்: வட்டி'),
  excess: L('Excess members\' money', 'கூடுதல் உறுப்பினர்கள் பணம்'), other: L('Other chit income', 'மற்ற சீட்டு வருமானம்'), agent: L('Agent commissions', 'முகவர் கமிஷன்'), salary: L('Staff salaries', 'பணியாளர் சம்பளம்'), operating: L('Office and other expenses', 'அலுவலக மற்றும் பிற செலவுகள்'), bank: L('Bank charges', 'வங்கிக் கட்டணம்'),
  investor: L('Interest paid to investors', 'முதலீட்டாளர்களுக்குச் செலுத்திய வட்டி'), badDebt: L('Bad debt written off', 'வராக்கடன் தள்ளுபடி') });
export const TDS_KIND = L => ({ commission: L('Agent commission', 'முகவர் கமிஷன்'), interest: L('Interest', 'வட்டி'), contractor: L('Contractor', 'ஒப்பந்ததாரர்'), professional: L('Professional fee', 'தொழில்முறைக் கட்டணம்'), technical: L('Technical service', 'தொழில்நுட்பச் சேவை'), bank_interest: L('Bank interest', 'வங்கி வட்டி'), other: L('Other', 'மற்றவை') });
export const TDS_STATE = L => ({ paid: ['good', L('Paid', 'செலுத்தியது')], due: ['gold', L('To deposit', 'செலுத்த வேண்டும்')], late: ['bad', L('Late', 'தாமதம்')], matched: ['good', L('Matched', 'பொருந்தியது')], differs: ['bad', L('Mismatch', 'பொருந்தவில்லை')], pending: ['gold', L('Pending filing', 'தாக்கல் நிலுவை')], unseen: ['gold', L('Not checked yet', 'இன்னும் சரிபார்க்கவில்லை')], reversed: ['', L('Reversed', 'ரத்து')] });
// '2 tickets · 1 loan', without the kind there is none of.
export const countText = (L, t, l) => [t > 0 && L(`${t} ticket${t === 1 ? '' : 's'}`, `${t} சீட்டு`), l > 0 && L(`${l} loan${l === 1 ? '' : 's'}`, `${l} கடன்`)].filter(Boolean).join(' · ');
// The years and forms of TDS: from 1 April 2026 the law says 'tax year' and the challan is ITNS 281N; before that it is the assessment year (one later) and ITNS 281.
const oldAct = year => year < '2026-27';
export const yearText = (L, year) => { if (!oldAct(year)) return L(`tax year ${year}`, `வரி ஆண்டு ${year}`); const y = Number(year.slice(0, 4)) + 1, ay = `${y}-${String((y + 1) % 100).padStart(2, '0')}`; return L(`FY ${year}, AY ${ay}`, `நிதியாண்டு ${year}, AY ${ay}`); };
export const challanName = (L, year) => `${L('challan', 'சலான்')} ITNS ${oldAct(year) ? '281' : '281N'}`;
export const quarterText = (L, q, year) => { const y = Number(year.slice(0, 4)); return { Q1: L(`Q1, Apr to Jun ${y}`, `Q1, ஏப்ரல்-ஜூன் ${y}`), Q2: L(`Q2, Jul to Sep ${y}`, `Q2, ஜூலை-செப் ${y}`), Q3: L(`Q3, Oct to Dec ${y}`, `Q3, அக்-டிச ${y}`), Q4: L(`Q4, Jan to Mar ${y + 1}`, `Q4, ஜன-மார்ச் ${y + 1}`) }[q]; };
