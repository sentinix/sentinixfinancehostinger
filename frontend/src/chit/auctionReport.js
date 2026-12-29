// The Group-Wise Auction & Month-Wise Payable report, in the office's own five columns, with who took each auction, and its own whole-rupee sums (the user's, 2026-12-29). The auction's commission, its difference
// (auction − commission) and the interest are the server's. The members' dues themselves keep the paise, so a total here can differ from the dues by a few rupees.
import { paiseINR } from './shared.js';
import { dateText, heldIn } from './chitBook.js';
import { getBusiness, printPage, tableHtml } from './exportTable.js';
import { reportsPath } from './reports.js';

export const auctionReportPath = (id = '') => reportsPath('groups', 'auctions', { g: id });

export const HEADINGS = [['AUCTION DATE', 'ஏல தேதி'], ['AUCTION TAKEN BY', 'ஏலம் எடுத்தவர்'], ['AUCTION AMOUNT', 'ஏலத் தொகை'], ['MONTH WISE PAYABLE', 'மாதம் செலுத்த வேண்டியது'], ['INT', 'வட்டி %'], ['PROFIT', 'லாபம்']];
export const rupeeText = r => (r == null ? '' : paiseINR(r * 100).replace('₹', '').replace(/\.00$/, ''));
export const interestFigure = h => (h == null ? '' : (h / 100).toFixed(2));

// Who took it: the member; an auction the company took says so, with the name it was taken in.
const COMPANY = /company|நிறுவன/i;
export const takenBy = (L, l) => (!l.winner ? '' : !l.byCompany || COMPANY.test(l.winner) ? l.winner : `${L('Company', 'நிறுவனம்')} · ${l.winner}`);

// One line per month, all amounts in whole rupees; null is a blank cell.
//   profit  = ROUND((auction − commission) ÷ months)
//   payable = ROUND(chit value ÷ months − the same share before rounding), so it is rounded once, as on the office's sheet; FLOOR(chit value ÷ months) with no auction
// A company chit and a last month given without an auction have no bid. A month's dividend comes from its first winner alone (the app's rule), so any other winner of that month has a
// line with its auction and interest, and no payable or profit. note: none | company | last | extra.
export function auctionSchedule({ group: { valuePaise, months }, months: rows }) {
  const full = Math.floor(valuePaise / (100 * months));
  const lines = rows.flatMap(m => {
    const held = heldIn(m).slice().sort((a, b) => Number(!!a.extraWinner) - Number(!!b.extraWinner)), base = { month: m.month, date: m.date, auction: null, payable: full, interest: null, profit: null, winner: '', byCompany: false };
    if (!held.length) return [{ ...base, key: 'm' + m.month, note: 'none' }];
    return held.map(a => {
      const bid = a.type !== 'company' && a.type !== 'last', x = { ...base, key: a.id, note: a.extraWinner ? 'extra' : bid ? '' : a.type, winner: a.winnerName || '', byCompany: a.type === 'company' || !!a.companyWin || !!a.heldByCompany, ...(bid ? { auction: Math.round(a.auctionPaise / 100), interest: a.interestHundredths } : {}) };
      if (a.extraWinner) return { ...x, payable: null };
      return bid ? { ...x, payable: Math.max(0, Math.round((valuePaise - a.differencePaise) / (100 * months))), profit: Math.round(a.differencePaise / (100 * months)) } : x;
    });
  });
  const sum = k => lines.reduce((t, l) => t + (l[k] || 0), 0);
  return { lines, totals: { auction: sum('auction'), payable: sum('payable'), profit: sum('profit') } };
}

export const noteText = (L, k) => ({ none: L('No auction yet', 'இன்னும் ஏலம் இல்லை'), company: L('Company chit', 'நிறுவன சீட்டு'), last: L('Last month, no auction', 'கடைசி மாதம், ஏலம் இல்லை'), extra: L('Extra winner', 'கூடுதல் வெற்றியாளர்') }[k] || '');
// Under the table on paper and in the message, so the columns stay as they are: which months are blank, and why.
export const noteLines = (L, lines) => ['company', 'last', 'extra', 'none'].map(k => [k, lines.filter(l => l.note === k)]).filter(([, l]) => l.length)
  .map(([k, l]) => `${noteText(L, k)}: ${k === 'none' && l.length > 3 ? L(`${l.length} months from ${dateText(l[0].date)}, full share counted`, `${dateText(l[0].date)} முதல் ${l.length} மாதங்கள், முழுப் பங்கு`) : l.map(x => dateText(x.date)).join(', ')}`);
const plain = p => paiseINR(p).replace(/\.00$/, '');
export const aboutGroup = (L, g) => L(`${g.number} · ${plain(g.valuePaise)} · ${g.months} months · ${dateText(g.startDate)} to ${dateText(g.endDate)}`, `${g.number} · ${plain(g.valuePaise)} · ${g.months} மாதங்கள் · ${dateText(g.startDate)} – ${dateText(g.endDate)}`);

export function scheduleTable(L, group, data) {
  const { lines, totals: T } = auctionSchedule(data);
  return { title: `${L('Auction & month-wise payable', 'ஏலம் & மாதத் தவணை')} · ${group.name}`, subtitle: aboutGroup(L, group),
    columns: HEADINGS.map(([en, ta], i) => ({ label: L(en, ta), num: i > 1 })),
    rows: lines.map(l => [dateText(l.date), takenBy(L, l), rupeeText(l.auction), rupeeText(l.payable), interestFigure(l.interest), rupeeText(l.profit)]),
    foot: [L('TOTAL', 'மொத்தம்'), '', rupeeText(T.auction), rupeeText(T.payable), '', rupeeText(T.profit)], notes: noteLines(L, lines) };
}
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// One group, or many, each on its own page. items: [{ group, data }].
export function printSchedules(L, items) {
  const tables = items.map(x => scheduleTable(L, x.group, x.data));
  printPage(tables.length === 1 ? tables[0].title : L('Auction & month-wise payable, all groups', 'ஏலம் & மாதத் தவணை, அனைத்து குழுக்கள்'),
    tables.map((t, i) => `<section${i ? ' style="break-before:page"' : ''}>${tableHtml(t)}${t.notes.map(n => `<p class="sub" style="margin:6px 0 0">${esc(n)}</p>`).join('')}</section>`).join(''), { portrait: true });
}

// The chart as a WhatsApp message: letters of one width between ``` marks, and short enough (two-digit year, no commas) for a line to stay whole on a phone;
// the names, which can be long, are listed under it.
export function scheduleMessage(L, group, data) {
  const { lines, totals: T } = auctionSchedule(data), n = v => (v == null ? '-' : String(v));
  const rows = [['DATE', 'AUCT', 'PAY', 'INT', 'PROFIT'], ...lines.map(l => [dateText(l.date).replace(/\d\d(\d\d)$/, '$1'), n(l.auction), n(l.payable), l.interest == null ? '-' : interestFigure(l.interest), n(l.profit)])];
  const wide = rows[0].map((_, i) => Math.max(...rows.map(r => r[i].length)));
  const chart = rows.map(r => r.map((c, i) => (i ? c.padStart(wide[i]) : c.padEnd(wide[i]))).join(' ')).join('\n');
  const names = lines.filter(l => l.winner).map(l => `${dateText(l.date).replace(/\d\d(\d\d)$/, '$1')}: ${takenBy(L, l)}`);
  return [getBusiness() && `*${getBusiness()}*`, `*${L('Auction & month-wise payable', 'ஏலம் & மாதத் தவணை')}: ${group.name}*`, aboutGroup(L, group), '', '```' + chart + '```', '', ...(names.length ? [`*${L('Auction taken by', 'ஏலம் எடுத்தவர்')}*`, ...names, ''] : []),
    `${L('Total auction', 'மொத்த ஏலம்')}: ₹${rupeeText(T.auction)}`, `${L('Total payable per member', 'ஒரு உறுப்பினர் மொத்தம் செலுத்துவது')}: ₹${rupeeText(T.payable)}`, `${L('Total profit per member', 'ஒரு உறுப்பினர் மொத்த லாபம்')}: ₹${rupeeText(T.profit)}`,
    ...noteLines(L, lines)].join('\n').replace(/^\n+/, '');
}
