// The day collection and payout summary (Chit → Day report), from GET /chit/day-book: the lines of the voucher log, and the same report for Print and CSV. Money in
// paise. Every figure is the server's; only the running total and the totals of the lines shown are added up here.
import { dateText } from './chitBook.js';
import { getBusiness, printPage, tableHtml } from './exportTable.js';

const en = e => e;
export const modeName = (m, L = en) => ({ cash: L('Cash', 'ரொக்கம்'), upi: 'UPI', bank: L('Bank', 'வங்கி'), unknown: L('Not recorded', 'பதிவாகவில்லை'), none: L('No money moved', 'பணம் நகரவில்லை') })[m] || m;
export const entryName = (r, L = en) => ({
  chit_payment: L('Collection', 'வசூல்'), chit_late_fee: L('Late fee', 'தாமதக் கட்டணம்'), chit_wallet: L('Collection, not in any chit', 'வசூல், எந்த சீட்டிலும் இல்லை'), chit_bad_debt: L('Bad debt collected', 'வராக்கடன் வசூல்'),
  chit_payout: L('Prize payout', 'ஏலத் தொகை வழங்கல்'), chit_payout_kept: L('Payout kept by the company', 'நிறுவனம் வைத்துக்கொண்ட தொகை'), chit_payout_deduction: L('Dues taken off the payout', 'வழங்கலில் நிலுவை பிடித்தம்'),
  chit_refund: L('Refund to a member who left', 'விலகியவருக்கு திருப்பியது'), chit_payback: L('Excess paid back', 'கூடுதல் திருப்பியது'),
  chit_company: r.dir === 'in' ? L('Company auction money received back', 'நிறுவன ஏலப் பணம் திரும்பியது') : L('Company auction money given out', 'நிறுவன ஏலப் பணம் கொடுத்தது') })[r.source] || '';
export const groupTitle = (g, L = en) => g.name || L('Not in any chit group', 'எந்த சீட்டுக் குழுவிலும் இல்லை');
export const accountPaise = s => s.upiPaise + s.bankPaise;
export const periodText = r => (r.from === r.to ? dateText(r.from) : `${dateText(r.from)} – ${dateText(r.to)}`);
export const whenText = (r, L = en) => (r.enteredOn ? L(`entered ${dateText(r.enteredOn)}`, `பதிவு ${dateText(r.enteredOn)}`) : r.time);

// The lines of the log for one payment mode ('' = all), each with the running total of money in less money out so far.
export function logRows(rows, mode = '') {
  let run = 0;
  return rows.filter(r => !mode || r.mode === mode).map(r => { const moved = r.mode !== 'none', inPaise = moved && r.dir === 'in' ? r.amountPaise : 0, outPaise = moved && r.dir === 'out' ? r.amountPaise : 0; run += inPaise - outPaise; return { ...r, inPaise, outPaise, runningPaise: run }; });
}

// The cash shown: the whole office's when the reader may see it (as in Cash Management), else what the chits' own entries come to.
export const cashLabel = (r, L = en) => (r.balances.office ? L('Cash in hand (office)', 'கையிருப்பு ரொக்கம் (அலுவலகம்)') : L('Chit cash in hand', 'சீட்டு கையிருப்பு ரொக்கம்'));
export function balanceTable(r, L = en) {
  const B = r.balances, other = B.days.some(d => d.otherCashPaise), otherBank = B.days.some(d => d.otherAccountPaise), moved = B.days.some(d => d.bankedPaise), M = { money: true }, sum = k => B.days.reduce((t, d) => t + d[k], 0), unk = B.days.some(d => d.unknownInPaise || d.unknownOutPaise), keys = ['cashInPaise', 'accountInPaise', ...(unk ? ['unknownInPaise'] : []), 'cashOutPaise', 'accountOutPaise', ...(other ? ['otherCashPaise'] : []), ...(otherBank ? ['otherAccountPaise'] : []), ...(moved ? ['bankedPaise'] : []), ...(unk ? ['unknownOutPaise'] : [])];
  return { title: L('Cash and bank, day by day', 'ரொக்கம் & வங்கி, நாள் வாரியாக'), subtitle: periodText(r),
    columns: [{ label: L('Date', 'தேதி'), nowrap: true }, { label: L('Cash in', 'ரொக்க வரவு'), ...M }, { label: L('Bank / UPI in', 'வங்கி / UPI வரவு'), ...M }, ...(unk ? [{ label: L('In, mode not recorded', 'வரவு, முறை பதிவாகவில்லை'), ...M }] : []), { label: L('Cash out', 'ரொக்க செலவு'), ...M }, { label: L('Bank / UPI out', 'வங்கி / UPI செலவு'), ...M }, ...(other ? [{ label: L('Other cash (not chit)', 'பிற ரொக்கம் (சீட்டு அல்லாதது)'), ...M }] : []), ...(otherBank ? [{ label: L('Other bank / UPI (not chit)', 'பிற வங்கி / UPI (சீட்டு அல்லாதது)'), ...M }] : []), ...(moved ? [{ label: L('Cash moved to bank (− drawn)', 'வங்கிக்கு மாற்றியது (− எடுத்தது)'), ...M }] : []), ...(unk ? [{ label: L('Out, mode not recorded', 'செலவு, முறை பதிவாகவில்லை'), ...M }] : []),
      { label: cashLabel(r, L), ...M }, { label: L('Bank / UPI balance', 'வங்கி / UPI இருப்பு'), ...M }],
    rows: B.days.map(d => [dateText(d.date), ...keys.map(k => d[k]), d.cashPaise, d.accountPaise]), foot: [L('Total', 'மொத்தம்'), ...keys.map(sum), B.closing.cashPaise, B.closing.accountPaise] };
}

// Received and paid out, in cash and through the bank; then, when the office cash is known, how it gets from its opening to its closing. [kind, label, cash, account, unknown, total]
export function tallyRows(r, L = en) {
  const T = r.totals, add = (...list) => ({ cash: list.reduce((t, a) => t + a.cashPaise, 0), acc: list.reduce((t, a) => t + accountPaise(a), 0), unk: list.reduce((t, a) => t + a.unknownPaise, 0) }), i = add(T.collected, T.lateFee, T.otherIn), o = add(T.prize, T.otherOut), d = r.drawer;
  const rows = [['in', L('Received (+)', 'வரவு (+)'), i.cash, i.acc, i.unk, T.inPaise], ['out', L('Paid out (−)', 'செலவு (−)'), o.cash, o.acc, o.unk, T.outPaise], ['net', L('Net of the chits', 'சீட்டுகளின் நிகரம்'), i.cash - o.cash, i.acc - o.acc, i.unk - o.unk, T.netPaise]];
  // Cash taken to the bank or drawn from it: the same amount off one side and on the other, 0 in all.
  const t = r.transfers, move = (label, p) => rows.push(['', label, -p, p, null, 0]);
  if (t && t.toBankPaise) move(L('Cash deposited in the bank', 'வங்கியில் செலுத்திய ரொக்கம்'), t.toBankPaise);
  if (t && t.fromBankPaise) move(L('Cash withdrawn from the bank', 'வங்கியிலிருந்து எடுத்த ரொக்கம்'), -t.fromBankPaise);
  if (!d) return rows;
  const cash = (kind, label, p) => rows.push([kind, label, p, null, null, null]);
  rows.unshift(['', L('Opening cash in the office', 'அலுவலக தொடக்க ரொக்கம்'), d.openingPaise, null, null, null]);
  if (d.otherInPaise) cash('', L('Other cash received (Finance, Property, other)', 'பிற ரொக்க வரவு (நிதி, சொத்து, பிற)'), d.otherInPaise);
  if (d.otherOutPaise) cash('', L('Expenses, loans given and other cash paid', 'செலவுகள், கடன்கள், பிற ரொக்கம்'), -d.otherOutPaise);
  if (d.changedPaise) cash('', L('Less: entries changed after the day was approved', 'கழிக்க: ஒப்புதலுக்குப் பின் மாறிய பதிவுகள்'), -d.changedPaise);
  if (d.countDifferencePaise) cash('', L('Counted more or less on earlier days of the period', 'முந்தைய நாட்களின் எண்ணிக்கை வித்தியாசம்'), d.countDifferencePaise);
  cash('close', L('Cash that should be in the office', 'அலுவலகத்தில் இருக்க வேண்டிய ரொக்கம்'), d.closingPaise);
  if (d.countedPaise != null) { cash('', L('Cash counted', 'எண்ணிய ரொக்கம்'), d.countedPaise); cash(d.differencePaise ? 'bad' : 'good', d.differencePaise < 0 ? L('Shortage', 'பற்றாக்குறை') : d.differencePaise > 0 ? L('Surplus', 'அதிகம்') : L('Difference', 'வித்தியாசம்'), d.differencePaise); }
  return rows;
}

// What the group table shows besides its fixed columns: only what the period has.
export const extraColumns = t => ({ unknown: t.collected.unknownPaise > 0, lateFee: t.lateFee.totalPaise > 0, otherIn: t.otherIn.totalPaise > 0, otherOut: t.otherOut.totalPaise > 0 });

function tallyTable(r, L) {
  const unk = r.totals.collected.unknownPaise + r.totals.lateFee.unknownPaise + r.totals.otherIn.unknownPaise + r.totals.prize.unknownPaise + r.totals.otherOut.unknownPaise > 0;
  return { columns: [{ label: L('Cash and bank tally', 'ரொக்கம் & வங்கி சரிபார்ப்பு') }, { label: L('Cash', 'ரொக்கம்'), money: true }, { label: L('Bank / UPI', 'வங்கி / UPI'), money: true }, ...(unk ? [{ label: L('Mode not recorded', 'முறை பதிவாகவில்லை'), money: true }] : []), { label: L('Total', 'மொத்தம்'), money: true }],
    rows: tallyRows(r, L).map(([, label, c, a, u, t]) => [label, c, a, ...(unk ? [u] : []), t]) };
}
function groupTable(r, L) {
  const T = r.totals, X = extraColumns(T), M = { money: true };
  const line = g => [g.receipts, g.collected.cashPaise, accountPaise(g.collected), ...(X.unknown ? [g.collected.unknownPaise] : []), g.collected.totalPaise, ...(X.lateFee ? [g.lateFee.totalPaise] : []), ...(X.otherIn ? [g.otherIn.totalPaise] : []), g.prize.totalPaise, ...(X.otherOut ? [g.otherOut.totalPaise] : [])];
  return { columns: [{ label: L('Chit group', 'சீட்டுக் குழு') }, { label: L('Receipts', 'ரசீதுகள்'), num: true }, { label: L('Cash', 'ரொக்கம்'), ...M }, { label: L('Bank / UPI', 'வங்கி / UPI'), ...M }, ...(X.unknown ? [{ label: L('Mode not recorded', 'முறை பதிவாகவில்லை'), ...M }] : []), { label: L('Total collected', 'மொத்த வசூல்'), ...M },
    ...(X.lateFee ? [{ label: L('Late fees', 'தாமதக் கட்டணம்'), ...M }] : []), ...(X.otherIn ? [{ label: L('Company money back', 'நிறுவனப் பணம் வரவு'), ...M }] : []), { label: L('Prize payout', 'ஏல வழங்கல்'), ...M }, ...(X.otherOut ? [{ label: L('Other paid out', 'பிற செலவு'), ...M }] : []), { label: L('Dividend, each', 'தள்ளுபடி, ஒருவருக்கு'), ...M }, { label: L('Commission', 'கமிஷன்'), ...M }],
    rows: r.groups.map(g => [groupTitle(g, L) + (g.number ? ` (${g.number})` : ''), ...line(g), g.auctions ? g.dividendPaise : '', g.auctions ? g.commissionPaise : '']), foot: [L('Total', 'மொத்தம்'), ...line(T), '', T.commissionPaise] };
}
function logTable(r, mode, L) {
  const rows = logRows(r.rows, mode), many = r.from !== r.to, M = { money: true }, sum = k => rows.reduce((t, x) => t + x[k], 0);
  return { columns: [{ label: L('Receipt no.', 'ரசீது எண்'), nowrap: true }, ...(many ? [{ label: L('Date', 'தேதி'), nowrap: true }] : []), { label: L('Time', 'நேரம்'), nowrap: true }, { label: L('Member and entry', 'உறுப்பினர் & பதிவு') }, { label: L('Chit group', 'சீட்டுக் குழு') }, { label: L('Mode', 'முறை') }, { label: L('Entered by', 'பதிந்தவர்') },
    { label: L('In (+)', 'வரவு (+)'), ...M }, { label: L('Out (−)', 'செலவு (−)'), ...M }, { label: L('Running total', 'நடப்பு மொத்தம்'), ...M }],
    rows: rows.map(x => [x.voucher, ...(many ? [dateText(x.date)] : []), whenText(x, L), [x.memberName, entryName(x, L) + (x.mode === 'none' ? ` ₹${(x.amountPaise / 100).toLocaleString('en-IN')}` : '')].filter(Boolean).join(' · '), x.groupName + (x.month ? ` · ${L(`month ${x.month}`, `மாதம் ${x.month}`)}` : ''), modeName(x.mode, L), x.by, x.inPaise || '', x.outPaise || '', x.runningPaise]),
    foot: [L('Total', 'மொத்தம்'), ...(many ? [''] : []), '', '', '', '', '', sum('inPaise'), sum('outPaise'), sum('inPaise') - sum('outPaise')] };
}

const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const headings = (r, { mode, groupName }, L) => ({ title: L('Chit day collection and payout summary', 'சீட்டு நாள் வசூல் & வழங்கல் சுருக்கம்'), sub: [periodText(r), groupName || L('All groups', 'எல்லா குழுக்களும்')].join(' · '),
  groups: L('By chit group', 'குழு வாரியாக'), log: L('Day book', 'நாள் புத்தகம்') + (mode ? ` · ${modeName(mode, L)} ${L('only', 'மட்டும்')}` : '') });
export const signatures = L => [L('Collection agent', 'வசூல் முகவர்'), L('Cashier / accountant', 'காசாளர் / கணக்காளர்'), L('Foreman / managing partner', 'ஃபோர்மேன் / நிர்வாக பங்குதாரர்')];

// The register to sign: the tally, the groups, every entry, and the three signature lines (kept together on the last page).
export function printDayBook(r, opts, L = en) {
  const H = headings(r, opts, L), part = (title, t) => `<h2 style="margin-top:16px">${esc(title)}</h2>${tableHtml(t, true)}`;
  printPage(H.title, `<h1>${esc(getBusiness())}</h1><h2>${esc(H.title)}</h2><div class="sub">${esc(H.sub)}</div>${tableHtml(tallyTable(r, L), true)}${r.balances.days.length > 1 ? part(balanceTable(r, L).title, balanceTable(r, L)) : ''}${part(H.groups, groupTable(r, L))}${part(H.log, logTable(r, opts.mode, L))}
<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:32px;padding-top:64px;break-inside:avoid">${signatures(L).map(s => `<div style="border-top:1px solid #0F172A;padding-top:6px;text-align:center;font-size:13px">${esc(s)}</div>`).join('')}</div>`, { big: true });
}

// One CSV with the parts one under the other, amounts as plain rupees. Text that a spreadsheet would run as a formula is kept as text.
export function dayBookCsv(r, opts, L = en) {
  const H = headings(r, opts, L), text = v => { const s = String(v == null ? '' : v); return `"${(/^[=+\-@\t\r]/.test(s) ? "'" + s : s).replace(/"/g, '""')}"`; };
  const cell = (c, v) => (v == null || v === '' ? '' : c.money ? (v / 100).toFixed(2) : c.num ? String(v) : text(v)), line = cells => cells.join(',');
  const part = (title, t) => ['', text(title), line(t.columns.map(c => text(c.label))), ...t.rows.map(x => line(t.columns.map((c, i) => cell(c, x[i])))), ...(t.foot ? [line(t.columns.map((c, i) => cell(c, t.foot[i])))] : [])];
  return '\uFEFF' + [text(H.title), text(H.sub), ...part(L('Tally', 'சரிபார்ப்பு'), tallyTable(r, L)), ...part(balanceTable(r, L).title, balanceTable(r, L)), ...part(H.groups, groupTable(r, L)), ...part(H.log, logTable(r, opts.mode, L))].join('\r\n') + '\r\n';
}
export const csvName = r => `chit-day-summary-${r.from}${r.to === r.from ? '' : '-to-' + r.to}.csv`;
