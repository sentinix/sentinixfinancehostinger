import { inr } from '../finance/fin.js';

// The ledger heads of the Varavu & Outward report in words, from the office's own two sheets, in their order. How the server uses them: backend/src/services/daybook.js.
// [code, English, Tamil, where it comes from by itself (English, Tamil)]: a head with a place is never typed in by hand.
export const VARAVU = [
  ['V-CHIT', 'Chit collection', 'சீட்டு வசூல்', 'Chit Collections', 'சீட்டு வசூல்'], ['02ND Chit', '2nd chit collection', '2வது சீட்டு வசூல்', 'Chit Collections', 'சீட்டு வசூல்'], ['OTHER-CHIT', 'Other chit receipt', 'பிற சீட்டு வரவு'],
  ['V-INT', 'Finance interest received', 'நிதி வட்டி வரவு', 'Finance Collections', 'நிதி வசூல்'], ['FINANCE-RE', 'Borrower principal returned', 'கடன் அசல் திரும்பியது', 'Finance Collections', 'நிதி வசூல்'],
  ['OTHER-FINANCE', 'Investor borrowing received', 'முதலீட்டாளர் பணம் வரவு', 'Investor Borrowings', 'முதலீட்டாளர் கடன்கள்'], ['EX-OTHER-INT-E', 'Other interest / rebate received', 'பிற வட்டி / தள்ளுபடி வரவு'], ['INV-RETURN', 'Investment returned', 'முதலீடு திரும்பியது'],
  ['V-RENT', 'Property rent received', 'சொத்து வாடகை வரவு', 'Property', 'சொத்து'], ['V-SHARE', 'Partner share capital received', 'பங்குதாரர் மூலதனம்'], ['TRANSFER-A', 'Cash ↔ bank transfer', 'ரொக்கம் ↔ வங்கி மாற்றம்', 'Cash ↔ Bank Transfer', 'ரொக்கம் ↔ வங்கி மாற்றம்'], ['ADVANCE', 'Advance received', 'முன்பணம் வரவு']];
export const OUTWARD = [
  ['CHIT-SET', 'Chit winner prize paid', 'சீட்டு எடுத்தவருக்குக் கொடுத்தது', 'Chit Pay Winners', 'சீட்டுத் தொகை வழங்கல்'], ['CHIT-EXCE RTN', 'Chit excess (pulls) refunded', 'சீட்டு அதிகத் தொகை திருப்பியது'], ['EX-COMPANY-CHIT', 'Company chit outward', 'கம்பெனி சீட்டு செலவு'], ['EX-OTHER-CHIT', 'Other chit outward', 'பிற சீட்டு செலவு'],
  ['FINANCE', 'New loan given', 'புதிய கடன் கொடுத்தது', 'Finance, Give New Loan', 'நிதி, புதிய கடன்'], ['EX-OTHER-INT', 'Interest paid to investor', 'முதலீட்டாளருக்கு வட்டி', 'Investor Borrowings', 'முதலீட்டாளர் கடன்கள்'], ['OTHER-FINANCE-RTN', 'Principal returned to investor', 'முதலீட்டாளருக்கு அசல்', 'Investor Borrowings', 'முதலீட்டாளர் கடன்கள்'], ['INV', 'Investment made', 'முதலீடு செய்தது'],
  ['EX-EMI', 'EMI paid', 'EMI கட்டியது'], ['EX-OFFICE', 'Office expense', 'அலுவலகச் செலவு'], ['EX-SALARY', 'Staff salary / agent incentive', 'சம்பளம் / முகவர் ஊக்கத்தொகை'], ['EX-GIFT', 'Gift expense', 'பரிசுச் செலவு'],
  ['EX-ANNI', 'Anni account', 'அண்ணி கணக்கு'], ['EX-ANNA', 'Anna account', 'அண்ணா கணக்கு'], ['EX-ANNA HOUSE', 'Anna house', 'அண்ணா வீடு'], ['COM- VEG CASH', 'Commercial vegetable cash', 'காய்கறி ரொக்கம்']];
// Heads a login may not open: the partner accounts without that permission, and for a Cashier the investors' and the share capital too (the server refuses them as well). may: GET /expenses/daybook.
const PARTNERS = ['EX-ANNI', 'EX-ANNA', 'EX-ANNA HOUSE', 'COM- VEG CASH'], NOT_COUNTER = ['OTHER-FINANCE', 'EX-OTHER-INT-E', 'INV-RETURN', 'EX-OTHER-INT', 'OTHER-FINANCE-RTN', 'INV', 'V-SHARE'];
export const headsFor = (may, list) => list.filter(([c]) => (may.partners || !PARTNERS.includes(c)) && !(may.counter && NOT_COUNTER.includes(c)));
// The four heads kept as Expenses (they count in Profit & Loss), with the category written first in the form.
export const EXPENSE_HEADS = { 'EX-EMI': 'EMI', 'EX-OFFICE': 'Office expense', 'EX-SALARY': 'Salary', 'EX-GIFT': 'Gift' };

export const MODULES = [['chit', 'Chit', 'சீட்டு'], ['finance', 'Finance', 'நிதி'], ['investor', 'Investor Borrowings', 'முதலீட்டாளர் கடன்கள்'], ['property', 'Property', 'சொத்து'], ['expense', 'Office & EMI Expenses', 'அலுவலகம் & EMI செலவுகள்'],
  ['partner', 'Partner Accounts', 'பங்குதாரர் கணக்குகள்'], ['office', 'Share Capital & Advances', 'மூலதனம் & முன்பணம்'], ['', 'No ledger head', 'கணக்குத் தலைப்பு இல்லை']];
export const moduleText = (L, k) => { const m = MODULES.find(x => x[0] === k) || MODULES[MODULES.length - 1]; return L(m[1], m[2]); };

// The heads in the order of the ledger-head table, under the module each belongs to.
const TABLE = [['chit', ['V-CHIT', '02ND Chit', 'OTHER-CHIT', 'CHIT-SET', 'CHIT-EXCE RTN', 'EX-COMPANY-CHIT', 'EX-OTHER-CHIT']], ['finance', ['V-INT', 'FINANCE-RE', 'FINANCE']], ['investor', ['OTHER-FINANCE', 'EX-OTHER-INT-E', 'INV-RETURN', 'EX-OTHER-INT', 'OTHER-FINANCE-RTN', 'INV']],
  ['property', ['V-RENT']], ['expense', ['EX-EMI', 'EX-OFFICE', 'EX-SALARY', 'EX-GIFT']], ['office', ['V-SHARE', 'TRANSFER-A', 'ADVANCE']], ['partner', ['EX-ANNI', 'EX-ANNA', 'EX-ANNA HOUSE', 'COM- VEG CASH', 'PARTNER']], ['', ['']]];
const WORDS = Object.fromEntries([...VARAVU, ...OUTWARD].map(([c, en, ta]) => [c, [en, ta]]));
export const headText = (L, c) => (WORDS[c] ? L(...WORDS[c]) : c ? L('Partner accounts', 'பங்குதாரர் கணக்குகள்') : L('Money no ledger head fits', 'தலைப்பு பொருந்தாத பணம்'));
// rows: the heads with money (GET /expenses/daybook). Answers [[module, rows]], modules with none left out. all: every head this login may see, those without money too.
export function headRows(rows, all, may) {
  const by = new Map(rows.map(r => [r.code, r])), seen = new Set([...headsFor(may, VARAVU), ...headsFor(may, OUTWARD)].map(h => h[0])), zero = code => ({ code, inPaise: 0, outPaise: 0, netPaise: 0, adjustedPaise: 0, off: code === 'TRANSFER-A' });
  return TABLE.map(([m, codes]) => [m, codes.filter(c => by.has(c) || (all && seen.has(c))).map(c => by.get(c) || zero(c))]).filter(x => x[1].length);
}

// The profit and loss by business: its name, and what its income and expenses are made of.
const PL = { chit: ['Chit', 'சீட்டு'], finance: ['Finance', 'நிதி'], investor: ['Investor Borrowings', 'முதலீட்டாளர் கடன்கள்'], property: ['Property & Office', 'சொத்து & அலுவலகம்'],
  commission: ['Commission earned', 'கமிஷன்'], interest: ['Interest collected', 'பெற்ற வட்டி'], charges: ['Charges and fees', 'கட்டணங்கள்'], rentback: ['Rent paid back', 'திருப்பிய வாடகை'], 'V-RENT': ['Rent (V-RENT)', 'வாடகை (V-RENT)'], 'EX-OTHER-INT-E': ['Other interest in (EX-OTHER-INT-E)', 'பிற வட்டி வரவு (EX-OTHER-INT-E)'], 'EX-OTHER-INT': ['Interest to investors (EX-OTHER-INT)', 'முதலீட்டாளர் வட்டி (EX-OTHER-INT)'] };
export const plText = (L, k) => (PL[k] ? L(...PL[k]) : k);
export const plParts = (L, list) => list.map(p => `${plText(L, p.key)} ${p.amountPaise < 0 ? '−' : ''}${inr(Math.abs(p.amountPaise))}`).join(' · ');

const MODE = { cash: ['Cash', 'ரொக்கம்'], upi: ['UPI', 'UPI'], bank: ['Bank', 'வங்கி'] };
// 'none': set against the member's dues, no money moved.
export const modeText = (L, m) => (m === 'none' ? L('Adjusted', 'சரிக்கட்டல்') : MODE[m] ? L(...MODE[m]) : L('Not noted', 'குறிக்கவில்லை'));

// Chit receipts of one day, group, mode and head as one line: a daily collection has hundreds. Everything else stays as it is.
export function gather(lines) {
  const out = [], seen = new Map();
  for (const l of lines) {
    const id = l.auto && !l.gross && ['V-CHIT', '02ND Chit'].includes(l.code) ? ['chit', l.date, l.code, l.groupId, l.mode].join('|') : '', g = id && seen.get(id);
    if (g) { g.amountPaise += l.amountPaise; if (!g.refs.has(l.ref || l.id)) { g.refs.add(l.ref || l.id); g.count++; } continue; }
    const row = id ? { ...l, id, count: 1, refs: new Set([l.ref || l.id]) } : l;
    if (id) seen.set(id, row);
    out.push(row);
  }
  // A late fee is on the receipt it was taken with: one receipt still.
  return out.map(({ refs, ...r }) => (r.count > 1 ? { ...r, party: '', what: '', ref: '' } : r));
}
// Who and what, for the screen, the paper and the CSV: [name, details].
export function particulars(L, l) {
  if (l.transfer) return [l.dir === 'in' ? L('Bank → Cash', 'வங்கி → ரொக்கம்') : L('Cash → Bank', 'ரொக்கம் → வங்கி'), [l.note, l.ref].filter(Boolean).join(' · ')];
  if (l.gross) {
    const who = l.party + (l.groupName ? ` (${l.groupName})` : ''), paid = l.amountPaise - l.adjustedPaise;
    return l.dir === 'in' ? [L(l.what, `பரிசுத் தொகையில் பிடித்த நிலுவை — ${who}`), L('No money moved', 'பணம் கைமாறவில்லை')]
      : [L(l.what, `மொத்தப் பரிசுத் தொகை — ${who}`), paid ? L(`${inr(paid)} paid, ${inr(l.adjustedPaise)} adjusted for dues`, `${inr(paid)} கொடுத்தது, ${inr(l.adjustedPaise)} நிலுவைக்கு`) : L('All adjusted for dues, no money paid', 'முழுவதும் நிலுவைக்கு, பணம் கொடுக்கவில்லை')];
  }
  if (l.count > 1) return [l.groupName || L('Chit collections, no group', 'சீட்டு வசூல், குழு இல்லை'), L(`${l.count} receipts`, `${l.count} ரசீதுகள்`)];
  const what = l.source === 'cash_txn' && l.code && l.what.startsWith(l.code) ? l.note : l.what;
  return [l.party || l.groupName || what, [l.party && l.groupName, l.party || l.groupName ? what : '', l.source === 'expense' ? l.note : '', l.ref].filter(Boolean).join(' · ')];
}

// The totals by how the money moved: [key, English, Tamil, in, out], cash and bank / UPI always, money with no mode noted and dues adjusted only when there is some. They add up to the total of the lines. The dues
// kept back from a prize moved no money and have their own row, so cash and bank stay what really moved. A cash ↔ bank transfer is in neither, so `after` gives what the cash drawer and the account really changed by; null when there was no transfer.
export function split(lines) {
  const add = (f, g = l => l.amountPaise) => lines.filter(f).reduce((t, l) => t + g(l), 0), at = m => (m === 'cash' ? 'cash' : m === 'upi' || m === 'bank' ? 'bank' : 'none'), adj = l => l.adjustedPaise || 0;
  const side = (k, dir) => (k === 'adjusted' ? add(l => l.counts && l.dir === dir, adj) : add(l => l.counts && l.dir === dir && at(l.mode) === k, l => l.amountPaise - adj(l)));
  const rows = [['cash', 'Cash', 'ரொக்கம்'], ['bank', 'Bank / UPI', 'வங்கி / UPI'], ['none', 'Mode not noted', 'முறை குறிக்கவில்லை'], ['adjusted', 'Adjusted from prize, no cash', 'பரிசில் சரிக்கட்டியது, ரொக்கம் இல்லை']]
    .map(([key, en, ta]) => { const inPaise = side(key, 'in'), outPaise = side(key, 'out'); return { key, en, ta, inPaise, outPaise, netPaise: inPaise - outPaise }; }).filter(r => r.key === 'cash' || r.key === 'bank' || r.inPaise || r.outPaise);
  const moved = l => l.transfer && !l.pending, toCash = add(l => moved(l) && l.dir === 'in') - add(l => moved(l) && l.dir === 'out');
  return { rows, after: lines.some(moved) ? [['Cash drawer change, with transfers', 'ரொக்கப் பெட்டி மாற்றம், வங்கி மாற்றம் சேர்த்து', rows[0].netPaise + toCash], ['Bank / UPI change, with transfers', 'வங்கி / UPI மாற்றம், ரொக்க மாற்றம் சேர்த்து', rows[1].netPaise - toCash]] : null };
}
