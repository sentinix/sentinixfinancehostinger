// The simple Chit menu: what the screen checks, sends and shows. Pure helpers, tested in test/chit-book.test.js.
// The server checks everything again; these only stop obvious mistakes before a request and word the answers.
import { reportsPath } from './reports.js';
import { paiseINR, parsePaise } from './shared.js';
import { blankLateFee, lateFeeBody, lateFeeForm, lateFeeProblem } from './lateFee.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
// A date as DD-MM-YYYY (10-11-2026), the way it is shown and printed everywhere.
export const dateText = d => (DATE.test(d || '') ? `${d.slice(8)}-${d.slice(5, 7)}-${d.slice(0, 4)}` : '');

// ---- Group: name, number, chit value, starting date, number of months and the auction day of every month. The ending date and the auction dates are worked out, the same way as the server.
const lastDayOf = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const pad = n => String(n).padStart(2, '0');
export function auctionDates(startDate, months, auctionDay) {
  const n = Number(months), day = Number(auctionDay);
  if (!DATE.test(startDate || '') || !Number.isInteger(n) || n < 1 || n > 240 || !Number.isInteger(day) || day < 1 || day > 31) return [];
  let y = Number(startDate.slice(0, 4)), m = Number(startDate.slice(5, 7));
  const at = (yy, mm) => `${yy}-${pad(mm)}-${pad(Math.min(day, lastDayOf(yy, mm)))}`;
  if (at(y, m) < startDate) { m += 1; if (m > 12) { m = 1; y += 1; } }
  const out = [];
  for (let i = 0; i < n; i++) { out.push(at(y, m)); m += 1; if (m > 12) { m = 1; y += 1; } }
  return out;
}
// A group's own dates (g.auctionDateList) or, in a form, f.dates: used when the auctions do not all follow the auction day (a pause, one held on another day).
export const hasOwnDates = g => (g.auctionDateList || []).length > 0;
// The dates from month i + 1 on follow the one at i: one a month, on its day.
export const followFrom = (dates, i) => { const d = dates[i]; return [...dates.slice(0, i), ...auctionDates(d, dates.length - i, Number(d.slice(8)))]; };
// The dates of the group being filled in: its own, fitted to the number of months (more months go on after the last one), else worked out.
export function scheduleDates(f) {
  const usual = auctionDates(f.startDate, f.months, f.auctionDay), own = f.dates;
  if (!own || !own.length || !usual.length) return usual;
  if (own.length >= usual.length) return own.slice(0, usual.length);
  const last = own[own.length - 1];
  return DATE.test(last) ? [...own, ...auctionDates(last, usual.length - own.length + 1, Number(last.slice(8))).slice(1)] : [...own, ...usual.slice(own.length)];
}
export const isPattern = f => scheduleDates(f).join() === auctionDates(f.startDate, f.months, f.auctionDay).join();
// One date typed (i counts from 0). from: { dates, startDate } as they were before typing began, so a half-typed date leaves nothing behind. At or past the next month's date it is a
// pause: the later months follow it. Month 1 before the starting date brings the starting date with it.
export function changeDate({ dates, startDate }, i, value) {
  const next = dates.map((d, k) => (k === i ? value : d)), whole = /^(19|20)\d\d-/.test(value);
  return { dates: whole && i + 1 < dates.length && value >= dates[i + 1] ? followFrom(next, i) : next, startDate: i === 0 && whole && value < startDate ? value : startDate };
}
export function datesProblem(f, L = en => en) {
  const d = scheduleDates(f);
  for (let i = 0; i < d.length; i++) {
    if (!/^(19|20)\d\d-\d\d-\d\d$/.test(d[i])) return L(`Choose the auction date of month ${i + 1}`, `மாதம் ${i + 1}-இன் ஏல தேதியைத் தேர்ந்தெடுக்கவும்`);
    if (i && d[i] <= d[i - 1]) return L(`The auction date of month ${i + 1} (${dateText(d[i])}) must be after month ${i} (${dateText(d[i - 1])})`, `மாதம் ${i + 1}-இன் ஏல தேதி (${dateText(d[i])}) மாதம் ${i}-இன் தேதிக்குப் (${dateText(d[i - 1])}) பின் இருக்க வேண்டும்`);
  }
  if (d.length && d[0] < f.startDate) return L(`The first auction (${dateText(d[0])}) cannot be before the starting date`, `முதல் ஏலம் (${dateText(d[0])}) தொடங்கும் தேதிக்கு முன் இருக்க முடியாது`);
  return '';
}
export const ordinal = n => { const v = Number(n), t = v % 100; return v + (t >= 11 && t <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' })[v % 10] || 'th'); };
export const blankGroup = () => ({ name: '', number: '', value: '', startDate: '', months: '', auctionDay: '', dates: null, auctionTime: '', commissionPct: '', minBid: null, bidStep: '', requireGuarantorBeforePayout: false, collectionDaysInMonth: '30', ...blankLateFee() });
export const formOf = g => ({ name: g.name, number: g.number, value: String(g.valuePaise / 100), startDate: g.startDate, months: String(g.months), auctionDay: String(g.auctionDay), dates: hasOwnDates(g) ? g.auctionDateList : null, auctionTime: g.auctionTime || '', commissionPct: bpText(g.commissionBp), minBid: g.minBidPaise ? String(g.minBidPaise / 100) : null, bidStep: g.bidStepPaise ? String(g.bidStepPaise / 100) : '', requireGuarantorBeforePayout: !!g.requireGuarantorBeforePayout, collectionDaysInMonth: String(g.collectionDaysInMonth || 30), ...lateFeeForm(g) });
export function groupProblem(f) {
  const n = String(f.name || '').trim(), num = String(f.number || '').trim();
  if (n.length < 2) return 'Enter the group name';
  if (!num) return 'Enter the group number';
  const v = parsePaise(f.value);
  if (v === null || v < 1) return 'Enter the chit value';
  if (!DATE.test(f.startDate || '')) return 'Choose the starting date';
  const m = Number(f.months), d = Number(f.auctionDay);
  if (String(f.months).trim() === '' || !Number.isInteger(m) || m < 1 || m > 240) return 'Enter the number of months (1 to 240)';
  if (String(f.auctionDay).trim() === '' || !Number.isInteger(d) || d < 1 || d > 31) return 'Enter the auction day of the month (1 to 31)';
  return datesProblem(f) || minBidProblem(f) || lateFeeProblem(f);
}
// The commission of the group being filled in, in rupees as text ('' until there is a value and a commission): the minimum bid unless f.minBid has its own amount.
export function commissionRupees(f) {
  const v = parsePaise(f.value), n = Number(f.commissionPct);
  return v && String(f.commissionPct).trim() && n > 0 && n <= 100 ? String(Math.round(v * Math.round(n * 100) / 10000) / 100) : '';
}
export function minBidProblem(f, L = en => en) {
  if (f.minBid === null || !String(f.minBid).trim()) return '';
  const p = parsePaise(f.minBid), v = parsePaise(f.value), c = Math.round(Number(commissionRupees(f) || 0) * 100);
  if (!p) return L('Enter the minimum bid as an amount of money', 'குறைந்தபட்ச ஏலத் தொகையைச் சரியாக உள்ளிடவும்');
  if (p < c) return L(`The minimum bid cannot be less than the commission, ${paiseINR(c)}`, `குறைந்தபட்ச ஏலத் தொகை கமிஷன் ${paiseINR(c)}-ஐ விடக் குறைவாக இருக்க முடியாது`);
  if (v && p > v) return L('The minimum bid cannot be more than the chit value', 'குறைந்தபட்ச ஏலத் தொகை சீட்டு மதிப்பை விட அதிகமாக இருக்க முடியாது');
  return '';
}
const minBidBody = f => { const p = f.minBid === null ? null : parsePaise(f.minBid); return p && p !== Math.round(Number(commissionRupees(f) || 0) * 100) ? String(p / 100) : ''; };
export const groupBody = f => ({ name: f.name.trim(), number: f.number.trim(), value: String(f.value).replace(/,/g, '').trim(), startDate: f.startDate, months: Number(f.months), auctionDay: Number(f.auctionDay), auctionDates: isPattern(f) ? [] : scheduleDates(f),
  auctionTime: f.auctionTime, commissionPct: f.commissionPct.trim(), minBid: minBidBody(f), bidStep: f.bidStep, requireGuarantorBeforePayout: f.requireGuarantorBeforePayout, collectionDaysInMonth: Number(f.collectionDaysInMonth), ...lateFeeBody(f) });
// The minimum raises a group can choose, in rupees ('' is any higher bid), with the one it has now.
export const bidSteps = now => [...new Set(['', '500', '1000', '2500', '5000', '10000', String(now || '')])];
// '16:00' as 4:00 PM.
export const timeText = t => { const m = /^(\d\d):(\d\d)$/.exec(t || ''); return m ? `${Number(m[1]) % 12 || 12}:${m[2]} ${Number(m[1]) < 12 ? 'AM' : 'PM'}` : ''; };
export const groupChanged = (f, g) => JSON.stringify(groupBody(f)) !== JSON.stringify(groupBody(formOf(g)));
// The line shown under the form while it is filled in: how many auctions, the first and the last (= the ending date).
export function schedulePreview(f) {
  const d = scheduleDates(f);
  if (d.length && !isPattern(f)) return `${d.length} auctions on the dates you set: ${dateText(d[0])} to ${dateText(d[d.length - 1])}. The group ends on ${dateText(d[d.length - 1])}.`;
  return d.length ? `${d.length} auction${d.length === 1 ? '' : 's'}, on the ${ordinal(f.auctionDay)} of every month: ${dateText(d[0])} to ${dateText(d[d.length - 1])}. The group ends on ${dateText(d[d.length - 1])}.` : '';
}
export const groupLine = g => `${paiseINR(g.valuePaise)} · ${g.months} months from ${dateText(g.startDate)} · ${hasOwnDates(g) ? 'auction dates set by hand' : `auction on the ${ordinal(g.auctionDay)} of every month`} · ends ${dateText(g.endDate)}`;

// ---- Members: a name and a phone, two separate fields; rows are added with the + button
export const blankRow = () => ({ name: '', phone: '', isCompany: false });
export const cleanPhone = p => {
  let d = String(p == null ? '' : p).replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2); else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return d;
};
// Nothing in it at all: skipped when saving.
export const rowBlank = r => !String(r.name || '').trim() && !String(r.phone || '').trim() && !r.isCompany;
// What is wrong with a row: the box to correct and why, or null when it is fine. One letter is enough for a name.
const rowIssue = r => (!String(r.name || '').trim() ? { field: 'name', code: 'name' }
  : !cleanPhone(r.phone) ? { field: 'phone', code: 'phone' } : !/^\d{10}$/.test(cleanPhone(r.phone)) ? { field: 'phone', code: 'digits' } : null);
export const issueText = (x, L = en => en) => ({
  name: () => L('Enter the name', 'பெயரை உள்ளிடுங்கள்'), phone: () => L('Enter the phone number', 'தொலைபேசி எண்ணை உள்ளிடுங்கள்'),
  digits: () => L('The phone number must have 10 digits', 'தொலைபேசி எண்ணில் 10 இலக்கங்கள் இருக்க வேண்டும்'),
  same: () => L(`The same number as person ${x.as + 1}`, `நபர் ${x.as + 1}-இன் அதே எண்`)
})[x.code]();
export const rowProblem = r => { const x = rowIssue(r); return x ? issueText(x) : ''; };
// The rows to save (the empty ones are skipped) and everything to correct first, in order: { i: the row, field, code }. The same number twice in the list is caught here.
export function rowsToAdd(rows) {
  const keep = rows.map((r, i) => ({ ...r, i })).filter(r => !rowBlank(r)), seen = new Map(), issues = [];
  for (const r of keep) {
    const x = rowIssue(r), k = cleanPhone(r.phone);
    if (x) issues.push({ i: r.i, ...x });
    else if (seen.has(k)) issues.push({ i: r.i, field: 'phone', code: 'same', as: seen.get(k) });
    else seen.set(k, r.i);
  }
  return { rows: keep, issues: keep.length ? issues : [{ i: 0, field: 'name', code: 'name' }] };
}
// isCompany: the company's own member ("Is company?"), which may win any number of auctions.
export const memberBody = r => ({ name: r.name.trim(), phone: cleanPhone(r.phone), isCompany: !!r.isCompany });
export const phoneText = p => (String(p).length === 10 ? `${p.slice(0, 5)} ${p.slice(5)}` : String(p || ''));

// People on the list who are not yet in this group, for "assign existing".
export const notInGroup = (members, groupId) => members.filter(m => !m.groups.some(g => g.id === groupId));
// The groups a member could still be assigned to.
export const groupsToAssign = (groups, member) => groups.filter(g => !member.groups.some(x => x.id === g.id));
export const inGroupsText = m => (m.groups.length ? m.groups.map(g => g.name).join(', ') : 'Not in any group');

// What happened to each row after saving, in plain words.
export function savedText(results) {
  const ok = results.filter(r => r.ok).length, dups = results.filter(r => r.exists), bad = results.filter(r => !r.ok && !r.exists);
  const parts = [];
  if (ok) parts.push(`${ok} member${ok === 1 ? '' : 's'} added`);
  if (dups.length) parts.push(`${dups.length} already on the list (${dups.map(d => d.exists.name).join(', ')}): use Assign for ${dups.length === 1 ? 'them' : 'those'}`);
  if (bad.length) parts.push(`${bad.length} not saved: ${bad[0].error}`);
  return parts.join('. ') + (parts.length ? '.' : '');
}

// ---- Getting to a group: every group has its own address; lists are sorted with numbers in names as numbers (Group 2 before Group 10).
export const groupPath = id => `/chit/g/${id}`;
export const collectionPath = (id, month) => (id ? `/chit/collection?g=${encodeURIComponent(id)}${month ? `&m=${month}` : ''}` : '/chit/collection');   // the Collection tab, on a group (and month)
export const auctionPath = (id, month) => (id ? `/chit/auction?g=${encodeURIComponent(id)}${month ? `&m=${month}` : ''}` : '/chit/auction');   // the Monthly auction tab, opened on a group (and month)
export const sortedGroups = groups => [...groups].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }) || a.number.localeCompare(b.number, undefined, { numeric: true }));
// Finding a group among many: by part of its name or number, ignoring case.
export const filterGroups = (groups, q) => {
  const t = String(q || '').trim().toLowerCase();
  return t ? groups.filter(g => g.name.toLowerCase().includes(t) || g.number.toLowerCase().includes(t)) : groups;
};

// ---- Auctions: one screen per group. The server works out the figures; these helpers pick the month to show, check the entry and word the results.
export const heldIn = row => (row ? row.auctions.filter(a => a.status === 'held') : []);
// The month to offer first: the first month with no auction yet, or the last month when every month has one (more than one winner in a month is allowed).
export const nextMonth = months => { const m = (months || []).find(r => !heldIn(r).length); return m ? m.month : (months && months.length ? months[months.length - 1].month : 1); };
// The reminder for a group's next auction, from its /auctions data: the first month with no auction held yet, its date, and the members who have not yet taken the auction
// (company seats are left out). text is ready to paste into WhatsApp; null when every month already has its auction.
export function auctionReminder(group, data) {
  const next = ((data && data.months) || []).find(m => !heldIn(m).length);
  if (!next) return null;
  const pending = ((data && data.eligible) || []).filter(m => m.kind !== 'seat').map(m => m.name);
  const lines = [`*Auction reminder: ${group.name}${group.number ? ` (${group.number})` : ''}*`, `Month ${next.month} auction on ${dateText(next.date)}.`, ''];
  if (pending.length) { lines.push(`Members who have not yet taken the auction (${pending.length}):`); pending.forEach((n, i) => lines.push(`${i + 1}. ${n}`)); }
  else lines.push('Every member has already taken the auction.');
  return { month: next.month, date: next.date, pending, text: lines.join('\n') };
}
export const bpText = bp => (bp == null ? '' : String(bp / 100));
// A month's kind: an auction; a company chit month (no auction: the company takes the full value, no commission, everyone pays the full share); the last month (no auction:
// the winner gets the chit value less the commission and the interest entered).
export const AUCTION_TYPES = { auction: 'Auction', company: 'Company chit', last: 'Last month' };
export const typeLabel = t => (t === 'company' ? 'Company chit' : t === 'last' ? 'Last month' : '');
const pctOk = v => { const c = String(v == null ? '' : v).trim(); return c === '' || /^\d{1,3}(\.\d{1,2})?$/.test(c); };
export function auctionProblem({ type = 'auction', month, memberId, amount, commissionPct, interestPct }, valuePaise, months) {
  if (!month) return 'Choose the month';
  if (type === 'last' && months && Number(month) !== Number(months)) return `"Last month" is only for month ${months}`;
  if (!memberId) return 'Choose the winner';
  if (type === 'auction') {
    const a = parsePaise(amount);
    if (a === null || a < 1) return 'Enter the auction amount';
    if (valuePaise && a > valuePaise) return 'The auction amount cannot be more than the chit value';
  }
  if (type !== 'company' && !pctOk(commissionPct)) return 'Enter the commission as a percentage, such as 3';
  if (type === 'last' && (String(interestPct || '').trim() === '' || !pctOk(interestPct))) return 'Enter the interest as a percentage, such as 2';
  return '';
}
// Recording a month's auction with the same dividend as the month before is often a slip (copied, or the auction not held yet): it closes the month, and every member's
// shortage follows. months: the auctions page's months [{ month, auctions, dividendFromId }]. Answers the previous month's dividend (paise) when it is the same, else 0.
export const sameDividendAsBefore = (months, month, dividendPaise) => {
  const m = Number(month);
  if (!(dividendPaise > 0) || !(m > 1)) return 0;
  const prev = (months || []).find(x => x.month === m - 1), first = prev && prev.dividendFromId ? (prev.auctions || []).find(a => a.id === prev.dividendFromId && a.status !== 'reversed') : null;
  return first && first.dividendPaise === dividendPaise ? dividendPaise : 0;
};
export const auctionBody = f => {
  const type = f.type || 'auction', b = { type, month: Number(f.month), memberId: f.memberId };
  if (type === 'auction') b.amount = String(f.amount).replace(/,/g, '').trim();
  if (type !== 'company') b.commissionPct = String(f.commissionPct || '0').trim();
  if (type === 'last') b.interestPct = String(f.interestPct || '0').trim();
  return b;
};
// The query for the figures endpoint (the same fields as the body, without the winner).
export const figuresQuery = f => { const { memberId, ...b } = auctionBody({ ...f, memberId: '' }); return Object.entries(b).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&'); };
// Who can be chosen as the winner, as [{ id, label }]: people first, then the places the company took over from members who left (each wins once, by auction only, so
// not offered for a company chit month). The company's own place is marked when it holds a taken-over place.
export function winnerOptions(eligible, type = 'auction') {
  const holders = new Set(eligible.filter(m => m.kind === 'seat').map(m => m.holderId));
  const people = eligible.filter(m => m.kind !== 'seat').map(m => ({ id: m.id, label: m.isCompany ? `${m.name} · company (may win again)` : holders.has(m.id) ? `${m.name} · company's own place` : m.name }));
  const seats = type === 'company' ? [] : eligible.filter(m => m.kind === 'seat').map(m => ({ id: m.id, label: `${m.name} · taken over (auction only)` }));
  return [...people, ...seats];
}
export const seatProblem = (type, member) => (type === 'company' && member && member.kind === 'seat'
  ? `${member.name} is a place taken over from a member who left, so it must win through an auction, not as a company chit` : '');
// A likely company member among those who can win: a name with the business's first two words or like "… Company", "… Pvt Ltd"; not a seat taken over for someone.
export const companyWinner = (list, business = '') => {
  const key = business.trim().toLowerCase().split(/\s+/).slice(0, 2).join(' ');
  return (list.find(m => m.kind !== 'seat' && !/\(for /i.test(m.name) && ((key && m.name.toLowerCase().includes(key)) || /company|\bco\b|pvt|ltd/i.test(m.name))) || {}).id || '';
};
// The tiles under the entry, in the order of the owner's calculator.
// The figures of an auction, in the calculator's order. fg is what the server worked out (the figures endpoint, or a saved auction); auctionPaise the amount bid.
export const interestText = h => (h == null ? '—' : `${(h / 100).toFixed(2)} %`);
export const figureTiles = (fg, auctionPaise) => {
  if (!fg || fg.ok === false || fg.commissionPaise == null) return [];
  if (fg.type === 'company') return [['Company takes (net payable)', paiseINR(fg.netPayablePaise)], ['Commission', paiseINR(0)], ['Dividend', paiseINR(0)], ['Chit amount (each pays)', paiseINR(fg.contributionPaise)]];
  if (fg.type === 'last') return [['Commission', paiseINR(fg.commissionPaise)], [`Interest ${interestText(fg.interestBp)}`, paiseINR(fg.interestPaise)], ['Company income', paiseINR(fg.commissionPaise + fg.interestPaise)],
    ['Net payable', paiseINR(fg.netPayablePaise)], ['Chit amount (each pays)', paiseINR(fg.contributionPaise)]];
  return [['Commission', paiseINR(fg.commissionPaise)], ['Auction', paiseINR(auctionPaise)], ['Dividend', paiseINR(fg.dividendPaise)],
    ['Net payable', paiseINR(fg.netPayablePaise)], ["Winner's cost / month", interestText(fg.interestHundredths)], ['Chit amount (each pays)', paiseINR(fg.contributionPaise)]];
};
// What an extra winner's auction (a month's winner after the first) brings the company: the discount after commission, less what is left over and any interest.
export const extraWinnerPaise = a => Math.max(0, (a.differencePaise || 0) - (a.leftoverPaise || 0) - (a.interestPaise || 0));
// How the net payable is made up, for the payout panel.
export const netText = a => (a.type === 'company' ? 'the full chit value, company chit' : a.type === 'last'
  ? `chit value − commission ${paiseINR(a.commissionPaise)} − interest ${paiseINR(a.interestPaise)}` : `chit value − auction ${paiseINR(a.auctionPaise)}`);
// The calculator's graph: what the winner would get with no discount (chit value − commission), what they get now, and the difference between the two.
export const chartBars = fg => (fg && fg.chitAmountPaise != null ? [
  { key: 'chit', label: 'Chit amount', paise: fg.chitAmountPaise }, { key: 'net', label: 'Net payable', paise: fg.netPayablePaise }, { key: 'diff', label: 'Difference', paise: fg.chitAmountPaise - fg.netPayablePaise }] : []);
// A member's advance against what they owe: more is excess, less is shortage.
// An earlier month's shortage carried to the month being collected: "Earlier months short ₹2,600 (month 3)".
export const carriedText = (L, r) => {
  const ms = r.previousMonths.map(x => x.month).join(', '), one = r.previousMonths.length === 1;
  return L(`Earlier short ${paiseINR(r.previousShortPaise)} (month${one ? '' : 's'} ${ms})`, `முந்தைய குறைவு ${paiseINR(r.previousShortPaise)} (மாதம் ${ms})`);
};
// How an amount collected is shared out, as the server does it: each earlier month's shortage, oldest first, then the rest to this month (month null).
export function splitOldestFirst(previousMonths, amountPaise) {
  const parts = [];
  let left = amountPaise;
  for (const x of [...previousMonths].sort((a, b) => a.month - b.month)) {
    if (left <= 0) break;
    const take = Math.min(left, x.shortPaise);
    if (take > 0) { parts.push({ month: x.month, amountPaise: take }); left -= take; }
  }
  if (left > 0) parts.push({ month: null, amountPaise: left });
  return parts;
}
export const balanceText = paise => (paise > 0 ? `Excess ${paiseINR(paise)}` : paise < 0 ? `Short ${paiseINR(-paise)}` : 'Settled');
// More than one winner in a month: the dividend is the first winner's only (the others' discount is company income).
export const dueLine = c => (c.dividendsPaise > 0
  ? `Each member owes ${paiseINR(c.basePaise)} − dividend ${paiseINR(c.dividendsPaise)}${(c.winners || c.auctions.length) > 1 ? ` (from ${c.dividendFromName}'s auction, the first of ${c.winners || c.auctions.length} winners)` : ''} = ${paiseINR(c.duePaise)}`
  : `No auction in this month, so each member owes the full ${paiseINR(c.duePaise)}`);
export const monthLine = row => (heldIn(row).length ? `${heldIn(row).length} auction${heldIn(row).length === 1 ? '' : 's'}` : 'No auction yet');

// ---- Members to and from Excel.
const NAME_HEAD = /name|பெயர்/i, PHONE_HEAD = /phone|mobile|contact|cell|whatsapp|கைபேசி|தொலைபேசி|அலைபேசி/i, NUMBER_HEAD = /number|எண்/i;   // a plain "Number" only when there is no Phone column
const cellText = v => (v == null ? '' : typeof v === 'number' ? String(Math.round(v)) : String(v).trim());
// The rows of a sheet (an array of rows of cells, as read-excel-file gives it) -> { rows: [{ name, phone }] } or { error }. The first row is headings (a Name column and a
// Phone / Mobile / Number column, in English or Tamil); a sheet with no headings is read as name then phone. Empty rows are left out; excelRows gives each row's
// row number in the sheet, for pointing at a problem.
export function memberRowsFromTable(table) {
  const t = (table || []).map(r => (r || []).map(cellText));
  if (!t.length) return { error: 'The sheet is empty' };
  const head = t[0];
  let ni = head.findIndex(h => NAME_HEAD.test(h)), pi = head.findIndex((h, i) => i !== ni && PHONE_HEAD.test(h)), body = t.slice(1);
  if (pi < 0) pi = head.findIndex((h, i) => i !== ni && NUMBER_HEAD.test(h) && !/^(s\.?\s*no|sl|serial|வ\.?\s*எண்)/i.test(h));
  let first = 2;   // the Excel row of the first member
  if (ni < 0 && pi < 0) { ni = 0; pi = 1; body = t; first = 1; }   // no headings: name, phone
  if (ni < 0) return { error: 'No Name column: the first row needs a heading called Name' };
  if (pi < 0) return { error: 'No Phone column: the first row needs a heading called Phone (or Mobile)' };
  const kept = body.map((r, i) => [r, i + first]).filter(([r]) => r.some(c => c));
  const rows = kept.map(([r]) => ({ name: r[ni] || '', phone: r[pi] || '' }));
  return rows.length ? { rows, excelRows: kept.map(([, n]) => n) } : { error: 'There are no members in the sheet' };
}
// The member list as a sheet for write-excel-file: Name, Phone (as text, so Excel keeps it as typed) and the groups each person is in.
export function memberSheet(members) {
  const bold = { fontWeight: 'bold' };
  return [[{ value: 'Name', ...bold }, { value: 'Phone', ...bold }, { value: 'Groups', ...bold }],
    ...members.map(m => [{ value: m.name }, { value: String(m.phone) }, { value: (m.groups || []).map(g => g.name).join(', ') }])];
}
export const templateSheet = () => [[{ value: 'Name', fontWeight: 'bold' }, { value: 'Phone', fontWeight: 'bold' }], [{ value: 'Example Person' }, { value: '9876543210' }]];
export const importLine = s => `${s.rows} row${s.rows === 1 ? '' : 's'} · ${s.new} new · ${s.duplicates} already on the list or repeated · ${s.errors} with problems`;
export const excelName = (what, today) => `${String(what).replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'members'}-${today || new Date().toISOString().slice(0, 10)}.xlsx`;

// ---- Collection entries.
export const MODE_TEXT = { cash: 'Cash', upi: 'UPI', bank: 'Bank', company: 'Kept by company' };
export const localToday = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
// One entry of a member's month, in words (a payment from Collect from member is a Payment too): "Payment · UPI", "Advance", "Moved to Diwali 10L · Month 3", "Moved from this group · Month 2".
export function entryLabel(e, groupId) {
  const where = o => (o ? `${o.groupId === groupId ? 'this group' : o.groupName} · Month ${o.month}` : '');
  if (e.kind === 'payment') return `Payment${e.mode ? ' · ' + (MODE_TEXT[e.mode] || e.mode) : ''}`;
  if (e.kind === 'advance') return 'Advance';
  // An automatic move says why: "Applied to month 1 shortage", "Excess moved to month 3" (its note), marked automatic.
  const why = e.auto && e.note ? ` · ${e.note} (automatic)` : '';
  if (e.kind === 'move_out') return `Moved to ${where(e.other)}${why}`;
  if (e.kind === 'move_in') return `Moved from ${where(e.other)}${why}`;
  if (e.kind === 'credit_in') return 'Paid from excess held with the member';
  if (e.kind === 'credit_out') return 'Excess moved to be held with the member';
  if (e.kind === 'deduction') return 'Deducted from auction payout';
  if (e.kind === 'takeover_out' || e.kind === 'takeover_in') return `Taken over${e.note ? ' · ' + e.note : ''}`;   // a member discontinued: "To <seat>" / "From <member>"
  return e.kind;
}
// The same in a list whose amount is the instalment only: with the late fee taken on top of it.
export const historyLabel = (h, groupId) => entryLabel(h, groupId) + (h.lateFeePaise ? ` · late fee ${paiseINR(h.lateFeePaise)} on top` : '');
// Paying an auction winner: what is paid now plus what is kept back for what they owe. Answers the problem in words, or ''.
export function payoutProblem({ cashPaise, deductionPaise, toPayPaise, owedPaise }) {
  if (cashPaise === null || deductionPaise === null) return 'Enter the amounts as money';
  if (!cashPaise && !deductionPaise) return 'Enter the amount paid, or the deduction';
  if (deductionPaise > owedPaise) return `The winner owes only ${paiseINR(owedPaise)} for months already due`;
  if (cashPaise + deductionPaise > toPayPaise) return `Only ${paiseINR(toPayPaise)} is still to pay`;
  return '';
}
// A payout settled in several payments (bank, UPI/GPay, cash): the lines' total (null when an amount is not money) and the request body. A blank line is left out;
// one line goes as before ({ amount, mode, note }), several as { splits: [...] }.
const cleanAmount = t => String(t || '').replace(/,/g, '').trim();
export function payoutLines(lines) {
  const used = lines.filter(x => cleanAmount(x.amount));
  let cashPaise = 0;
  for (const x of used) { const p = parsePaise(x.amount); if (p === null || p < 0) return { cashPaise: null, body: {} }; cashPaise += p; }
  const line = x => ({ amount: cleanAmount(x.amount), mode: x.mode, note: String(x.note || '').trim() });
  return { cashPaise, body: used.length > 1 ? { splits: used.map(line) } : used.length ? line(used[0]) : { amount: '', mode: '', note: '' } };
}
// Where an excess can go: this group's other months (the next month first) and the member's other groups. -> [{ id, name, months: [n…], first }]
export function moveTargets(group, month, otherGroups = []) {
  const mine = Array.from({ length: group.months }, (_, i) => i + 1).filter(m => m !== month);
  const next = month < group.months ? month + 1 : mine[0];
  return [{ id: group.id, name: 'This group', months: mine, first: next }, ...otherGroups.map(g => ({ id: g.id, name: g.name, months: Array.from({ length: g.months }, (_, i) => i + 1), first: Math.min(month, g.months) }))]
    .filter(t => t.months.length);
}

// ---- Payments reports.
export const reportPath = (kind, id) => reportsPath('day', 'payments', { [kind === 'member' ? 'm' : 'g']: id });
// A member's standing: paid ahead (excess) or overdue (shortage), against what was due so far.
export const standingText = p => (p > 0 ? `Ahead ${paiseINR(p)}` : p < 0 ? `Overdue ${paiseINR(-p)}` : 'Up to date');
// A month's state in words (Not Due Yet / Auction Pending / Finalized), the same on every screen and file.
export const statusName = st => (st === 'not_due' ? 'Not Due Yet' : st === 'auction_pending' ? 'Auction Pending' : 'Finalized');
const rupeeCell = p => ({ value: p / 100, type: Number, format: '#,##0.00' });
const head = labels => labels.map(l => ({ value: l, fontWeight: 'bold' }));
const t = v => ({ value: v == null ? '' : String(v) });
// The group report as Excel sheets: Months, Members, Month-wise (member × month paid), History.
export function groupReportSheets(r) {
  const months = [head(['Month', 'Auction date', 'Status', 'Each owes (Estimated Share until finalized)', 'Owed by all (finalized)', 'Estimated Share (not counted)', 'Paid', 'Shortage', 'Advance', 'Members not fully paid']),
    ...r.months.map(m => [t(`Month ${m.month}`), t(m.date), t(statusName(m.status)), rupeeCell(m.duePaise), rupeeCell(m.owedPaise), rupeeCell(m.estimatedSharePaise || 0), rupeeCell(m.paidPaise), rupeeCell(m.shortagePaise), rupeeCell(m.advancePaise != null ? m.advancePaise : m.excessPaise), { value: m.unpaidMembers, type: Number }])];
  const members = [head(['Name', 'Phone', 'Gross due', 'Allocated', 'Gross overdue', 'Advance balance', 'Net outstanding', 'Paid', 'Collected', 'Moved in', 'Moved out', 'Last paid']),
    ...r.members.map(x => [t(x.name + (x.inGroup ? '' : ' (left)')), t(x.phone), rupeeCell(x.grossDuePaise), rupeeCell(x.allocatedPaise), rupeeCell(x.grossOverduePaise), rupeeCell(x.advanceBalancePaise), rupeeCell(x.netOutstandingPaise), rupeeCell(x.paidPaise), rupeeCell(x.collectedPaise), rupeeCell(x.movedInPaise), rupeeCell(x.movedOutPaise), t(x.lastPaid)])];
  const grid = [head(['Name', ...r.months.map(m => `Month ${m.month}`)]), ...r.members.map(x => [t(x.name), ...x.months.map(c => rupeeCell(c.paidPaise))])];
  const history = [head(['Date', 'Member', 'Month', 'Entry', 'Amount', 'Note', 'Status', 'By']),
    ...r.history.map(h => [t(h.date), t(h.memberName), { value: h.month, type: Number }, t(historyLabel(h, r.group.id)), rupeeCell(h.amountPaise), t(h.note), t(h.status === 'reversed' ? 'Reversed: ' + h.reverseReason : ''), t(h.by)])];
  return { data: [months, members, grid, history, ...(r.payouts ? [payoutSheet(r)] : []), ...(r.pl ? [plStatementSheet(r.pl)] : [])],
    sheets: ['Months', 'Members', 'Month-wise paid', 'History', ...(r.payouts ? ['Payouts'] : []), ...(r.pl ? ['Profit and loss'] : [])] };
}
// The member report as Excel sheets: one row per group and month, and the history.
export function memberReportSheets(r) {
  const months = [head(['Group', 'Month', 'Auction date', 'Status', 'Owes (Estimated Share until finalized)', 'Paid', 'Overdue', 'Advance']),
    ...r.groups.flatMap(g => g.months.map(m => [t(g.group.name), { value: m.month, type: Number }, t(m.date), t(statusName(m.status)), rupeeCell(m.duePaise), rupeeCell(m.paidPaise), rupeeCell(m.overduePaise || 0), rupeeCell(m.advancePaise || 0)]))];
  const history = [head(['Date', 'Group', 'Month', 'Entry', 'Amount', 'Note', 'Status']),
    ...r.groups.flatMap(g => g.history.map(h => [t(h.date), t(g.group.name), { value: h.month, type: Number }, t(historyLabel(h, g.group.id)), rupeeCell(h.amountPaise), t(h.note), t(h.status === 'reversed' ? 'Reversed: ' + h.reverseReason : '')]))];
  const won = [head(['Group', 'Month', 'Auction amount', 'Dividend', 'Net payable', 'Received']),
    ...r.groups.flatMap(g => (g.won || []).map(a => [t(g.group.name), { value: a.month, type: Number }, rupeeCell(a.auctionPaise), rupeeCell(a.dividendPaise), rupeeCell(a.netPayablePaise), rupeeCell(a.paidOutPaise)]))];
  return { data: [months, history, won], sheets: ['Months', 'History', 'Auctions'] };
}

// ---- Rounds: a group whose months are over runs again as the next round.
export const STATUS_TEXT = { running: 'Running', completed: 'Completed', upcoming: 'Starts later' };
export const roundText = g => `Round ${g.round || 1}`;
// The next round's form: starts on the first of the month after this round's last month; value, months and auction day as now; every member carried on.
export function nextRoundForm(g, members = []) {
  const [y, m] = String(g.endDate || '').split('-').map(Number);
  const ny = m === 12 ? y + 1 : y, nm = m === 12 ? 1 : m + 1;
  return { startDate: y ? `${ny}-${String(nm).padStart(2, '0')}-01` : '', value: g.valuePaise ? String(g.valuePaise / 100) : '', months: String(g.months || ''), auctionDay: String(g.auctionDay || ''),
    memberIds: members.map(x => x.id) };
}
// Groups to list: earlier rounds that already have a next round are left out unless asked for.
export const currentRounds = (groups, showEarlier) => (showEarlier ? groups : groups.filter(g => !g.hasNext));

// ---- Monthly auction: the auctions falling in one calendar month ('YYYY-MM'), so a month and a group are chosen together.
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const calMonthText = ym => (/^\d{4}-\d{2}$/.test(ym || '') ? `${MONTHS_SHORT[Number(ym.slice(5)) - 1]} ${ym.slice(0, 4)}` : '');
export const shiftCalMonth = (ym, by) => { let y = Number(ym.slice(0, 4)), m = Number(ym.slice(5)) + by; while (m > 12) { m -= 12; y += 1; } while (m < 1) { m += 12; y -= 1; } return `${y}-${pad(m)}`; };
// Every group's auction in that month, by date then name: { group, month, date, firstOpen (the group's first month not held), held, state } where state is 'held' (done), 'next' (the group's first month not held
// yet: ready to start) or 'waiting' (an earlier month of the group is still not held).
export function auctionsInMonth(groups, ym) {
  const out = [];
  for (const g of groups) {
    const dates = g.auctionDates || auctionDates(g.startDate, g.months, g.auctionDay), held = new Set(g.heldMonths || []);
    const first = dates.findIndex((_, i) => !held.has(i + 1)) + 1;
    dates.forEach((date, i) => { if (date.startsWith(ym)) { const month = i + 1; out.push({ group: g, month, date, firstOpen: first, held: held.has(month), state: held.has(month) ? 'held' : month === first ? 'next' : 'waiting' }); } });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.group.name.localeCompare(b.group.name, undefined, { numeric: true }));
}
// Suggestions while typing a group: the name starting with it (spaces ignored, so 10l finds 10 L A), then a word of the name or the number starting with it, then the name or number containing it.
// Running groups before those starting later, completed ones last; then by name. Nothing typed: every group in that order. At most `limit`.
const STATUS_ORDER = { running: 0, upcoming: 1, completed: 2 };
export function suggestGroups(groups, q, limit = 8) {
  const s = String(q || '').trim().toLowerCase(), squash = t => t.toLowerCase().replace(/\s+/g, ''), sq = squash(s);
  const rank = g => {
    const n = g.name.toLowerCase(), no = String(g.number || '').toLowerCase();
    if (!s || n.startsWith(s) || (sq && squash(n).startsWith(sq))) return 0;
    if (n.split(/\s+/).some(w => w.startsWith(s)) || no.startsWith(s)) return 1;
    if (n.includes(s) || no.includes(s) || (sq && squash(n).includes(sq))) return 2;
    return -1;
  };
  const order = sortedGroups(groups);
  return order.map((g, i) => [rank(g), STATUS_ORDER[g.status] ?? 1, i, g]).filter(x => x[0] >= 0)
    .sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]).slice(0, limit).map(x => x[3]);
}

// ---- Discontinuing: the company member to suggest (a name with "company" in it), and the refund state in words.
export const companyGuess = (members, leaverId) => (members.find(m => m.id !== leaverId && m.kind !== 'seat' && /company|co\.|pvt|ltd/i.test(m.name)) || {}).id || '';
export const refundText = x => (x.status === 'reversed' ? 'Undone' : x.refundStatus === 'paid' ? `Refunded ${dateText(x.refundDate)}${x.refundMode ? ' · ' + (MODE_TEXT[x.refundMode] || x.refundMode) : ''}` : 'Refund pending');

// ---- Profit and loss: the statement's lines, in order: [label, paise, kind] (kind: 'in', 'out', 'total', 'income', 'owed').
export function plLines(pl) {
  return [
    ['Collected from members', pl.collectedPaise, 'in'],
    ['Paid out to winners', pl.paidOutPaise, 'out'],
    ['Refunds paid to members who left', pl.refundsPaidPaise, 'out'],
    ['Money held (collected − paid out − refunds)', pl.cashHeldPaise, 'total'],
    ['Commission earned on auctions', pl.commissionPaise, 'income'],
    ['Interest kept in the last month', pl.interestPaise || 0, 'income'],
    ['Dividend left over (does not divide evenly)', pl.leftoverPaise, 'income'],
    ['Extra winners\' discount (winners after the first in a month)', pl.extraWinnersPaise || 0, 'income'],
    ['Kept from refunds (commission on members who left)', pl.refundKeptPaise || 0, 'income'],
    ...(pl.lateFeePaise ? [['Late fees received (on top of the instalments; not in collected or money held)', pl.lateFeePaise, 'income']] : []),
    [`Income (commission + interest + left over + extra winners + kept from refunds${pl.lateFeePaise ? ' + late fees' : ''})`, pl.incomePaise, 'total'],
    ['Still to pay winners', pl.toPayWinnersPaise, 'owed'],
    ['Refunds pending', pl.refundsPendingPaise, 'owed'],
    ['Gross overdue dues from members (finalized months only)', pl.duesOutstandingPaise, 'owed'],
    ['Advance balance held (paid for months not finalized or above a due; not applied)', pl.advanceBalancePaise || 0, 'owed'],
    ['Net outstanding after advances', pl.netDuesOutstandingPaise || 0, 'owed']];
}
const PL_COLUMNS = [['Collected', 'collectedPaise'], ['Paid out', 'paidOutPaise'], ['Refunds paid', 'refundsPaidPaise'], ['Money held', 'cashHeldPaise'], ['Commission', 'commissionPaise'],
  ['Interest', 'interestPaise'], ['Left over', 'leftoverPaise'], ['Extra winners', 'extraWinnersPaise'], ['Kept from refunds', 'refundKeptPaise'], ['Late fees', 'lateFeePaise'], ['Income', 'incomePaise'], ['To pay winners', 'toPayWinnersPaise'], ['Refunds pending', 'refundsPendingPaise'], ['Gross overdue', 'duesOutstandingPaise'], ['Advance balance', 'advanceBalancePaise'], ['Net outstanding', 'netDuesOutstandingPaise']];
// The late fees only once some have been taken. totals: the report's.
export const plColumns = totals => PL_COLUMNS.filter(([, k]) => k !== 'lateFeePaise' || totals.lateFeePaise > 0);
const money = p => ({ value: p / 100, type: Number, format: '#,##0.00' }), bold = v => ({ value: v, fontWeight: 'bold' });
// All groups' profit and loss as one Excel sheet: a line per group and the totals.
export function plSheet(r) {
  const cols = plColumns(r.totals);
  return { data: [[bold('Group'), bold('Number'), ...cols.map(([l]) => bold(l))],
    ...r.rows.map(x => [{ value: x.group.name }, { value: x.group.number }, ...cols.map(([, k]) => money(x[k]))]),
    [bold('Total'), { value: '' }, ...cols.map(([, k]) => ({ ...money(r.totals[k]), fontWeight: 'bold' }))]], sheets: ['Profit and loss'] };
}
// A group's payouts and profit and loss as two more Excel sheets.
export function payoutSheet(r) {
  return [[bold('Date'), bold('Month'), bold('Winner'), bold('Paid by'), bold('Amount'), bold('Note'), bold('Status')],
    ...r.payouts.map(p => [{ value: p.date }, { value: p.month, type: Number }, { value: p.memberName }, { value: MODE_TEXT[p.mode] || p.mode }, money(p.amountPaise), { value: p.note || '' }, { value: p.status === 'reversed' ? 'Reversed: ' + p.reverseReason : '' }])];
}
export const plStatementSheet = pl => [[bold('Profit and loss'), bold('Amount')], ...plLines(pl).map(([l, p, k]) => [k === 'total' ? bold(l) : { value: l }, k === 'total' ? { ...money(p), fontWeight: 'bold' } : money(p)])];

// Whether a member has taken the auction in a group: the month of each standing win, '' when not yet; a company chit month says so; several for a
// company seat. won: [{ month, date, type, auctionPaise }] from GET /chit/groups/:id.
export const wonMonthText = won => (won || []).map(w => `${ordinal(w.month)} month${w.type === 'company' ? ' (company chit)' : ''}`).join(', ');
// The auction amount of the member's wins (added up for a company seat), in paise; '' when not yet.
// What the member receives for the wins (net payable), in paise; blank when not yet or not sent.
export const wonNetPaise = won => ((won || []).length && won.every(w => typeof w.netPayablePaise === 'number') ? won.reduce((t, w) => t + w.netPayablePaise, 0) : '');
// The dividend of the member's wins, in paise; '' when not yet.
// Blank (not 0) when the server did not send the dividend, so a missing figure is never shown as ₹0.
export const wonDividendPaise = won => ((won || []).length && won.every(w => typeof w.dividendPaise === 'number') ? won.reduce((t, w) => t + w.dividendPaise, 0) : '');
export const wonAmountPaise = won => ((won || []).length ? won.reduce((t, w) => t + (w.auctionPaise || 0), 0) : '');

// The group's members in the order they took the auction: by the month of their first win (then its date), and those who have not taken it after them, by name.
export const byWonMonth = members => [...(members || [])].sort((a, b) => {
  const fa = (a.won || [])[0], fb = (b.won || [])[0];
  if (fa && fb) return fa.month - fb.month || String(fa.date || '').localeCompare(String(fb.date || '')) || String(a.name).localeCompare(String(b.name));
  if (fa || fb) return fa ? -1 : 1;
  return String(a.name).localeCompare(String(b.name));
});
