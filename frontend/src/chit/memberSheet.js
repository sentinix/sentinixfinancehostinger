// The Individual Group Report: the office's own 13-column sheet, one line for each member of a chit group, for one auction cycle (the user's layout, 2026-12-29). The auction columns are the
// Auction report's figures (auctionReport.js), so the two always show the same payable and profit; PREVIOUS AMOUNT (shortage) and PULLS AMOUNT (excess) are the server's
// (GET /chit/groups/:id/member-sheet, from the same dues as Dues & shortage and the passbook), in whole rupees.
import { dateText, heldIn } from './chitBook.js';
import { aboutGroup, auctionSchedule, interestFigure, noteText, rupeeText } from './auctionReport.js';
import { fileBase, printPage, tableHtml } from './exportTable.js';
import { reportsPath } from './reports.js';

export const memberSheetPath = (id = '') => reportsPath('groups', 'members', { g: id });

// mark: the two highlighted (yellow) headings. sum: added up in the TOTAL row. show: how a number is written on screen and paper; the CSV has the plain number.
export const COLUMNS = [
  { key: 'no', label: ['SL.NO', 'வ.எண்'], num: true }, { key: 'joined', label: ['DATE', 'தேதி'] }, { key: 'name', label: ['NAME', 'பெயர்'] }, { key: 'group', label: ['CHIT NAME', 'சீட்டு பெயர்'] },
  { key: 'tenure', label: ['TENURE', 'மாதங்கள்'], num: true }, { key: 'cycle', label: ['-', '-'], num: true }, { key: 'auctionDate', label: ['AUCTION DATE', 'ஏல தேதி'] },
  { key: 'auction', label: ['AUCTION AMOUNT', 'ஏலத் தொகை'], num: true, show: rupeeText }, { key: 'payable', label: ['MONTH WISE PAYABLE', 'மாதம் செலுத்த வேண்டியது'], num: true, sum: true, show: rupeeText },
  { key: 'interest', label: ['INT', 'வட்டி %'], num: true }, { key: 'profit', label: ['PROFIT', 'லாபம்'], num: true, sum: true, show: rupeeText },
  { key: 'previous', label: ['PREVIOUS AMOUNT', 'முந்தைய தொகை (நிலுவை)'], num: true, sum: true, mark: true, show: rupeeText }, { key: 'pulls', label: ['PULLS AMOUNT', 'கூடுதல் தொகை (முன்பணம்)'], num: true, sum: true, mark: true, show: rupeeText }
];
export const cellOf = (c, row) => (row[c.key] == null ? '' : c.show ? c.show(row[c.key]) : String(row[c.key]));

const rupees = paise => Math.round(paise / 100);
// The cycle to open on: the one asked for, else the latest auctioned (month 1 before the first auction).
export const cycleFor = (sheet, months, asked) => (Number.isInteger(asked) && asked >= 1 && asked <= months ? asked : sheet.latest || 1);

// group: the group from the list; schedule: GET …/auctions; sheet: GET …/member-sheet; cycle: 1…months. Dates are text as printed; amounts are whole rupees; null is a blank cell.
// A place that owes nothing in the cycle (a spare place) has no payable and no profit.
export function memberRows({ group, schedule, sheet, cycle }) {
  const line = auctionSchedule(schedule).lines.find(l => l.month === cycle && l.note !== 'extra');
  const rows = sheet.members.map(m => {
    const { owes, balancePaise } = m.months[cycle - 1];
    return { key: m.memberId, no: m.no, joined: dateText(m.joined), name: `${m.name} #${m.no}`, group: group.name, tenure: group.months, cycle, auctionDate: dateText(line.date), auction: line.auction,
      payable: owes ? line.payable : 0, interest: line.interest == null ? null : interestFigure(line.interest), profit: owes ? line.profit : line.profit && 0,
      previous: rupees(Math.max(0, -balancePaise)), pulls: rupees(Math.max(0, balancePaise)) };
  });
  const totals = Object.fromEntries(COLUMNS.filter(c => c.sum).map(c => [c.key, rows.reduce((t, r) => t + (r[c.key] || 0), 0)]));
  return { line, rows, totals };
}

// What the two highlighted columns are counted up to, and why an auction cell can be blank.
export function sheetNotes(L, { schedule, sheet, cycle, line }) {
  const next = schedule.months[cycle], asOf = cycle >= sheet.latest || !next
    ? L(`Previous amount (shortage) and Pulls amount (excess) are as of today, ${dateText(sheet.today)}, for the months already auctioned.`, `முந்தைய தொகையும் (நிலுவை) கூடுதல் தொகையும் (முன்பணம்) இன்று ${dateText(sheet.today)} வரை, ஏலம் முடிந்த மாதங்களுக்கு.`)
    : L(`Previous amount (shortage) and Pulls amount (excess) are as they stood when month ${cycle} closed: payments before ${dateText(next.date)}.`, `முந்தைய தொகையும் (நிலுவை) கூடுதல் தொகையும் (முன்பணம்) மாதம் ${cycle} முடிந்தபோது இருந்தவை: ${dateText(next.date)}-க்கு முந்தைய வரவுகள்.`);
  // A past month with no auction recorded is in nobody's dues yet, so money paid for it shows as excess.
  const waiting = schedule.months.filter(m => m.month <= Math.max(cycle, sheet.latest) && m.date && m.date <= sheet.today && !heldIn(m).length).map(m => m.month).join(', ');
  return [line.note ? `${L(`Month ${cycle}`, `மாதம் ${cycle}`)}: ${noteText(L, line.note)}${line.note === 'none' ? L(', the full share is shown', ', முழுப் பங்கு காட்டப்படுகிறது') : ''}.` : '', asOf,
    waiting && L(`Auction not recorded yet for month ${waiting}: its share is not in the shortage, and money paid for it shows as excess.`, `மாதம் ${waiting}: ஏலம் இன்னும் பதிவாகவில்லை; அதன் பங்கு நிலுவையில் இல்லை, அதற்குச் செலுத்தியது கூடுதல் தொகையில் வரும்.`)].filter(Boolean);
}

const labels = L => COLUMNS.map(c => L(...c.label));
const titleOf = (L, group, cycle) => `${L('Individual Group Report', 'தனிக் குழு அறிக்கை')} · ${group.name} · ${L(`Month ${cycle}`, `மாதம் ${cycle}`)}`;
const footOf = (L, totals, text) => COLUMNS.map(c => (c.key === 'name' ? L('TOTAL', 'மொத்தம்') : c.sum ? text(c, totals) : ''));

export function printMemberSheet(L, data) {
  const { group, cycle } = data, { line, rows, totals } = memberRows(data), names = labels(L);
  const table = { title: titleOf(L, group, cycle), subtitle: aboutGroup(L, group), columns: COLUMNS.map((c, i) => ({ label: names[i], num: c.num, mark: c.mark })),
    rows: rows.map(r => COLUMNS.map(c => cellOf(c, r))), foot: footOf(L, totals, cellOf) };
  printPage(table.title, tableHtml(table) + sheetNotes(L, { ...data, line }).map(n => `<p class="sub" style="margin:6px 0 0">${n}</p>`).join(''), { big: true });
}

// The 13 columns and the TOTAL row, amounts as plain numbers. Text that a spreadsheet would run as a formula is kept as text; the mark in front lets Excel read Tamil names.
export function memberSheetCsv(L, data) {
  const { rows, totals } = memberRows(data), text = v => { const s = String(v); return `"${(/^[=+\-@\t\r]./.test(s) ? "'" + s : s).replace(/"/g, '""')}"`; };
  const cell = (c, r) => (r[c.key] == null ? '' : c.num ? String(r[c.key]) : text(r[c.key]));
  return '\uFEFF' + [labels(L).map(text), ...rows.map(r => COLUMNS.map(c => cell(c, r))), footOf(L, totals, cell)].map(r => r.join(',')).join('\r\n') + '\r\n';
}
export const memberSheetFile = (group, cycle) => `${fileBase(`${group.name} ${group.number}`, `month-${cycle}`)}.csv`;
