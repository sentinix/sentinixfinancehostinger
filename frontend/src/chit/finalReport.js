// Chit → Final report: the office's daily sheet for one day (the server works everything out: GET /chit/final-report). Pure helpers: the sections as tables for the
// screen and for Print / PDF / Excel, each with its TOTAL line. Left: each group's month being collected (paid towards it so far), the excess members, the company rows, the payouts not given;
// right: what members still owe, by group and month; then total = left − dues and grand total = total − that day's payouts. Money in paise.
import { reportsPath } from './reports.js';
import { dateText } from './chitBook.js';
import { paiseINR } from './shared.js';
import { getBusiness, fileBase, printPage } from './exportTable.js';

export const finalReportPath = date => reportsPath('groups', 'final', { d: date });
const M = true;
// Days a member has been short: from the auction date of the earliest month they still owe for to the report day (blank with no date, e.g. bad debt, or on the day itself).
export const dueDays = (since, day) => {
  const n = since && day ? Math.round((Date.parse(day) - Date.parse(since)) / 864e5) : 0;
  return n > 0 ? `${n} day${n === 1 ? '' : 's'}` : '';
};
// The Days of the balance amount in a colour by how long it is unpaid, so the longest stand out: up to 7 days pale amber, 8–30 gold, over 30 red.
// screen: the same as theme colours, so they follow light and dark.
export function daysTone(v) {
  const n = parseInt(v, 10);
  if (!(n > 0)) return null;
  return n > 30 ? { bg: '#B91C1C', text: '#FFFFFF', rgb: [185, 28, 28], textRgb: [255, 255, 255], screen: ['var(--bad)', 'var(--overdue-ink)'] }
    : n > 7 ? { bg: '#D97706', text: '#0F172A', rgb: [217, 119, 6], textRgb: [15, 23, 42], screen: ['var(--gold)', 'var(--accent-ink)'] }
      : { bg: '#FEF3C7', text: '#B45309', rgb: [254, 243, 199], textRgb: [180, 83, 9], screen: ['var(--pending-strong)', 'var(--gold-ink)'] };
}
// A group heading of the balance amount split into the group's name and its date(s) · month, which are shown in black.
export function headParts(text) {
  const t = String(text == null ? '' : text), i = t.indexOf(' · ');
  return i < 0 ? [t, ''] : [t.slice(0, i), t.slice(i)];
}

// Each section: { key, title, note, columns: [{ label, money }], rows: [[…]], foot, mark: [row indexes highlighted], heads: [row indexes that are headings] }.
export function finalSections(r) {
  const T = r.totals;
  const collections = { key: 'collections', tone: 'green', title: 'Collection (each group, the month being collected)',
    note: 'Each group with the month being collected (on its auction day the month stays here for its payout): what members paid towards that month and the months after it, and above the due on months already auctioned. The excess members\' money for months already auctioned is on their own Excess line. A finished group stays until it is settled.',
    columns: [{ label: 'Group' }, { label: 'Month' }, { label: 'Date' }, { label: 'Collection amount', money: M }],
    rows: r.collections.flatMap(c => {
      const p = c.parts, who = list => list.map(x => `${x.name} (${x.monthText})`).join(', ');
      const more = p && (p.aheadPaise || p.abovePaise) ? [['', `Of this ${paiseINR(p.monthPaise)} is for ${c.monthText}` + (p.aheadPaise ? ` · ${paiseINR(p.aheadPaise)} paid ahead for later months: ${who(p.ahead)}` : '') + (p.abovePaise ? ` · ${paiseINR(p.abovePaise)} paid above the due on earlier months: ${who(p.above)}` : ''), '', '']] : [];
      if (p && p.cashInHandRepaidPaise) more.push(['', `${paiseINR(p.cashInHandRepaidPaise)} paid by members towards the month left with no winner is paid back to the cash in hand (off this amount; see Taken from cash in hand)`, '', '']);
      return [[c.groupName, c.monthText + (c.auctioned ? ' (auctioned)' : ''), dateText(c.date), c.amountPaise], ...more];
    }),
    foot: ['TOTAL', '', '', T.collectionsPaise] };
  const excess = { key: 'excess', tone: 'yellow', title: 'Excess', note: 'Only the groups with members ticked as excess in Collection: how many, and what those members paid for the months auctioned (a group is listed even when nothing is paid yet). A group with none ticked is not listed.',
    columns: [{ label: 'Group' }, { label: 'Excess' }, { label: 'Months' }, { label: 'Amount', money: M }],
    rows: r.excess.map(x => [`${x.groupName} Excess${x.ticked ? ' (ticked members, paid)' : ''}${x.completed ? ' · group completed: pay back to close' : ''}`, x.count, x.months, x.amountPaise]), foot: ['TOTAL', r.excess.reduce((t, x) => t + (x.count || 0), 0), '', T.excessPaise], mark: r.excess.map((_, i) => i) };
  const company = { key: 'company', title: 'Company (auctions taken by the company)', note: 'Auctions the company took: in a member\'s name when nobody else bid, or won by the company\'s own member. The payout is not paid to a person, so the money stays with the company, less what was paid from it to later winners or lent out before the day.',
    columns: [{ label: 'Name' }, { label: 'Month' }, { label: 'Group' }, { label: 'In the name of' }, { label: 'Amount', money: M }],
    rows: (r.company || []).map(c => ['COMPANY', c.month, c.groupName, `${c.nameUsed} · ${dateText(c.date)}${c.usedPaise ? ` · ${paiseINR(c.usedPaise)} ${c.companyAuction ? 'lent out or paid' : 'paid to later winners'}` : ''}`, c.amountPaise]),
    foot: ['TOTAL', '', '', '', T.companyPaise || 0] };
  const unpaid = { key: 'unpaid', title: 'Payout not given (winners still to be paid)', note: 'Winners of earlier months whose payout has not been paid in full: the money is still in hand, so it is on the left, like the company rows. What was paid before the day is already taken off.',
    columns: [{ label: 'Name' }, { label: 'Month' }, { label: 'Group' }, { label: 'Auction' }, { label: 'Amount', money: M }],
    rows: (r.unpaid || []).map(u => [u.winnerName, u.month, u.groupName, `${dateText(u.date)}${u.paidPaise ? ` · ${paiseINR(u.paidPaise)} paid` : ''}`, u.amountPaise]),
    foot: ['TOTAL', '', '', '', T.unpaidPaise || 0] };
  // Winners of today's auctions whose payout is not given yet: listed to see who is still to be paid; it is in no total (their payout comes out of the group's Collection line).
  const sameDay = { key: 'sameDay', title: "Today's auction winners · payout not given yet", note: "Winners of the auctions held today. Their payout comes out of that group's Collection line, so it is listed here only and is in no total. From tomorrow they move to Payout not given, until paid.",
    columns: [{ label: 'Name' }, { label: 'Month' }, { label: 'Group' }, { label: 'Auction' }, { label: 'To pay', money: M }],
    rows: (r.sameDay || []).map(u => [u.winnerName, u.month, u.groupName, `${dateText(u.date)}${u.paidPaise ? ` · ${paiseINR(u.paidPaise)} paid` : ''}`, u.amountPaise]),
    foot: ['TOTAL (not in any total)', '', '', '', (r.sameDay || []).reduce((t, u) => t + u.amountPaise, 0)] };
  // The balance amount: one yellow heading line per group, then each member once with what they still owe for all the group's finalized months together.
  const rows = [], heads = [], byGroup = new Map();
  for (const b of r.dues) {
    const k = b.groupId || b.groupName, g = byGroup.get(k) || { name: b.groupName, months: [], people: new Map() };
    g.months.push(b);
    for (const x of b.rows) {
      const m = g.people.get(x.memberId || x.name) || { name: x.name, shortPaise: 0, since: '' };
      m.shortPaise += x.shortPaise;
      if (x.shortPaise > 0 && b.date && (!m.since || b.date < m.since)) m.since = b.date;
      g.people.set(x.memberId || x.name, m);
    }
    byGroup.set(k, g);
  }
  // The groups in alphabetical order (numbers in names counted as numbers: 5 L A before 20 L B), each group's members alphabetical; the bad debt block, which is
  // not a chit group, stays last.
  const ordered = [...byGroup.values()].sort((x, y) => (x.months[0].badDebt ? 1 : 0) - (y.months[0].badDebt ? 1 : 0) || x.name.localeCompare(y.name, undefined, { numeric: true, sensitivity: 'base' }));
  for (const g of ordered) {
    heads.push(rows.length);
    const first = g.months[0], last = g.months[g.months.length - 1];
    rows.push([g.months[0].badDebt ? g.name : [g.name, ...(g.months.length > 1 ? [`${[dateText(first.date), first.monthText].filter(Boolean).join(' · ')} to ${[dateText(last.date), last.monthText].filter(Boolean).join(' · ')}`] : [dateText(first.date), first.monthText].filter(Boolean))].join(' · '), '', '']);
    for (const m of [...g.people.values()].sort((a, c) => a.name.localeCompare(c.name, undefined, { numeric: true, sensitivity: 'base' }))) rows.push([m.name, dueDays(m.since, r.date), m.shortPaise]);
  }
  const dues = { key: 'dues', tone: 'red', title: 'Cash in hand / balance amount', note: 'What members still owe for finalized months, one block per group (every month added together). Members ticked as excess are listed too when they are short. Days = days since the auction of the earliest month still owed: yellow up to 7 days, orange 8 to 30, dark red over 30.',
    columns: [{ label: 'Member' }, { label: 'Days', nowrap: true, days: true }, { label: 'Amount', money: M }], rows, heads, foot: ['TOTAL', '', T.duePaise] };
  const cashTaken = { key: 'cashTaken', title: 'Taken from cash in hand', note: 'A month with two or more auctions whose collection was not enough: the rest of the extra winner\'s payout was taken from the cash in hand (Chit → Extra auctions). It comes off the total from the day after, less what the group\'s members have paid back since through the month left with no winner.',
    columns: [{ label: 'Group' }, { label: 'Month' }, { label: 'Winner' }, { label: 'Taken', money: M }, { label: 'Paid back', money: M }, { label: 'Amount', money: M }],
    rows: (r.cashTaken || []).map(x => [x.groupName, x.monthText || x.month, `${x.winnerName} · ${dateText(x.date)}`, x.takenPaise, x.repaidPaise, x.amountPaise]), foot: ['TOTAL', '', '', '', '', T.cashInHandPaise || 0] };
  const badCollected = { key: 'badCollected', title: 'Bad debt collected', note: 'Money collected from members against bad debt (balances left in completed chits): it is in hand, so it is on the left.',
    columns: [{ label: 'Member' }, { label: 'Previous chit' }, { label: 'Amount', money: M }],
    rows: (r.badCollected || []).map(x => [x.name, x.previousChit, x.amountPaise]), foot: ['TOTAL', '', T.badCollectedPaise || 0] };
  const payouts = { key: 'payouts', title: 'Paid out that day', note: 'Money paid to auction winners that day (less any deduction for their dues).',
    columns: [{ label: 'Group' }, { label: 'Month' }, { label: 'Winner' }, { label: 'Mode' }, { label: 'Amount', money: M }],
    rows: r.payouts.map(p => [p.groupName, p.month, p.winnerName + (p.fromHeldMonth ? ` (from the company's month ${p.fromHeldMonth})` : ''), (p.mode || 'cash').toUpperCase(), p.amountPaise]), foot: ['TOTAL', '', '', '', T.payoutsPaise] };
  const totals = { key: 'totals', title: 'Totals', note: 'Left total = collection + excess + company + payouts not given (+ bad debt collected); total = left − balance amount (bad debt included) − taken from cash in hand; grand total = total − paid out that day (payouts not given are still cash in hand, so they are not taken off; what was paid today to a winner of an earlier month was in hand at the start of the day, so it is in the left total and comes off here).',
    columns: [{ label: 'Item' }, { label: 'Amount', money: M }],
    rows: [[`Left total (collection + excess + company + payouts not given${T.payoutsEarlierPaise ? ' + paid today to earlier winners' : ''} + bad debt collected)`, T.leftPaise], ['Less balance amount (shortage, bad debt included)', T.duePaise], ...(T.cashInHandPaise ? [['Less taken from cash in hand (not yet paid back)', T.cashInHandPaise]] : []), ['TOTAL', T.totalPaise], ['Less paid out that day', T.payoutsPaise]],
    foot: ['GRAND TOTAL', T.grandPaise] };
  return [collections, excess, company, unpaid, ...((r.sameDay || []).length ? [sameDay] : []), ...((r.badCollected || []).length ? [badCollected] : []), dues, ...((r.cashTaken || []).length ? [cashTaken] : []), payouts, totals];
}

// Each category (section) numbered 1, 2, 3… on its own, for the screen, print, PDF and Excel; in the balance amount the numbering starts again under every group heading.
// The totals line and empty sections are left as they are.
export function numbered(s) {
  if (!s.rows.length || s.key === 'totals') return s;
  const heads = s.heads || []; let n = 0;
  const rows = s.rows.map((row, i) => (heads.includes(i) ? (n = 0, ['', ...row]) : [++n, ...row]));
  return { ...s, numbered: true, titleCol: 1, columns: [{ label: 'No.' }, ...s.columns], rows, foot: s.foot ? ['', ...s.foot] : s.foot };
}
export const numberedSections = r => finalSections(r).map(numbered);

// Colours of the report: green = collection, yellow = excess members, red = shortage members (screen, print, PDF and Excel).
export const TONE = {
  green: { bg: '#DCFCE7', head: '#BBF7D0', text: '#15803D', rgb: [220, 252, 231], headRgb: [187, 247, 208], textRgb: [21, 128, 61] },
  yellow: { bg: '#FEF3C7', head: '#FDE68A', text: '#B45309', rgb: [254, 243, 199], headRgb: [253, 230, 138], textRgb: [180, 83, 9] },
  red: { bg: '#FEE2E2', head: '#FECACA', text: '#B91C1C', rgb: [254, 226, 226], headRgb: [254, 202, 202], textRgb: [185, 28, 28] },
};
// The same on the screen, as theme colours, so they follow light and dark.
export const TONE_SCREEN = {
  green: { bg: 'var(--good-soft)', head: 'var(--paid-strong)', text: 'var(--good)' },
  yellow: { bg: 'var(--gold-soft)', head: 'var(--pending-strong)', text: 'var(--gold-ink)' },
  red: { bg: 'var(--bad-soft)', head: 'var(--overdue-strong)', text: 'var(--bad)' },
};
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const cell = (col, v) => (v == null || v === '' ? '' : col.money ? (v < 0 ? '−' + paiseINR(-v) : paiseINR(v)) : String(v));
const title = r => `Final report · ${dateText(r.date)}`;

// Print (and Save as PDF from it): on A4 like the paper sheet: the left side and the balance amount side by side, the totals below.
export function finalReportHtml(r) {
  const tc = Object.entries(TONE).map(([k, t]) => `tr.${k} td{background:${t.bg};color:${t.text};font-weight:600}tr.${k}.hd td{background:${t.head};font-weight:800}tr.${k}.ft td{background:${t.head};color:${t.text}}`).join('');
  const style = `<style>@page{size:A4 landscape;margin:10mm}body{margin:0;font-size:14px;line-height:1.3;color:#000}h1{font-size:22px;margin:0 0 4px}h2{font-size:16px;margin:12px 0 3px;break-after:avoid}
.cols{display:grid;grid-template-columns:1fr 1fr;gap:16px;align-items:start}table{margin-top:4px;font-size:13.5px;width:100%;border-collapse:collapse}th,td{border:1px solid #94A3B8;padding:4px 6px;vertical-align:top}th{background:#F1F5F9;font-weight:800}
td.r,th.r{text-align:right;white-space:nowrap}td.n{white-space:nowrap}thead{display:table-header-group}tr{break-inside:avoid}tr.mark td{font-weight:bold}tfoot td{font-weight:800}.grand td{font-size:16px;font-weight:800}${tc}</style>`;
  const sec = s => `<h2>${esc(s.title)}</h2><table><thead><tr>${s.columns.map(c => `<th${c.money ? ' class="r"' : ''}>${esc(c.label)}</th>`).join('')}</tr></thead>
<tbody>${s.rows.map((row, i) => `<tr${s.tone ? ` class="${s.tone}${(s.heads || []).includes(i) ? ' hd' : ''}"` : (s.mark || []).includes(i) ? ' class="mark"' : ''}>${s.columns.map((c, j) => { const d = c.days ? daysTone(row[j]) : null, hp = (s.heads || []).includes(i) && j === (s.titleCol || 0) ? headParts(row[j]) : null;
    return `<td${c.money ? ' class="r"' : c.nowrap ? ' class="n"' : ''}${d ? ` style="background:${d.bg};color:${d.text};font-weight:800"` : ''}>${hp ? `${esc(hp[0])}<span style="color:#000">${esc(hp[1])}</span>` : esc(cell(c, row[j]))}</td>`; }).join('')}</tr>`).join('') || `<tr><td colspan="${s.columns.length}">None</td></tr>`}</tbody>
${s.foot ? `<tfoot><tr${s.key === 'totals' ? ' class="grand"' : s.tone ? ` class="${s.tone} ft"` : ''}>${s.columns.map((c, j) => `<td${c.money ? ' class="r"' : ''}>${esc(cell(c, s.foot[j]))}</td>`).join('')}</tr></tfoot>` : ''}</table>`;
  const s = Object.fromEntries(numberedSections(r).map(x => [x.key, x]));
  return `${style}<h1>${esc(getBusiness())} · ${esc(title(r))}</h1><div class="cols"><div>${sec(s.collections)}${sec(s.excess)}${sec(s.company)}${sec(s.unpaid)}${s.sameDay ? sec(s.sameDay) : ''}${s.badCollected ? sec(s.badCollected) : ''}</div><div>${sec(s.dues)}${s.cashTaken ? sec(s.cashTaken) : ''}</div></div>${sec(s.payouts)}${sec(s.totals)}`;
}
export const printFinal = r => printPage(title(r), finalReportHtml(r));

// PDF: the same sections one after another (jsPDF + autoTable add pages as needed); ₹ prints as Rs. in the built-in font.
export async function pdfFinal(r) {
  const [{ jsPDF }, at] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const autoTable = typeof at.default === 'function' ? at.default : (at.default && at.default.default) || at.autoTable;
  const safe = s => String(s).replace(/₹/g, 'Rs. ').replace(/−/g, '-').replace(/[^\x20-\x7E]/g, '-');
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape' });
  doc.setFontSize(16); doc.text(safe(`${getBusiness()} · ${title(r)}`), 10, 12);
  let y = 16;
  for (const s of numberedSections(r)) {
    if (y > 175) { doc.addPage(); y = 12; }
    doc.setFontSize(12); doc.text(safe(s.title), 10, y + 4);
    autoTable(doc, { startY: y + 6, margin: { left: 10, right: 10 }, theme: 'grid', styles: { fontSize: 11, cellPadding: 1.8, textColor: 0 }, headStyles: { fillColor: [15, 81, 50] }, footStyles: { fillColor: s.tone ? TONE[s.tone].headRgb : [241, 245, 249], textColor: s.tone ? TONE[s.tone].textRgb : 20, fontStyle: 'bold' },
      head: [s.columns.map(c => safe(c.label))], body: s.rows.length ? s.rows.map(row => s.columns.map((c, j) => safe(cell(c, row[j])))) : [[safe('None')]],
      foot: s.foot ? [s.columns.map((c, j) => safe(cell(c, s.foot[j])))] : undefined, showFoot: 'lastPage',
      columnStyles: Object.fromEntries(s.columns.map((c, i) => [i, c.money ? { halign: 'right' } : {}])),
      didParseCell: d => {
        if (d.section !== 'body') return;
        const t = s.tone ? TONE[s.tone] : (s.mark || []).includes(d.row.index) ? TONE.yellow : null;
        if (t) { d.cell.styles.fillColor = (s.heads || []).includes(d.row.index) ? t.headRgb : t.rgb; d.cell.styles.textColor = t.textRgb; d.cell.styles.fontStyle = 'bold'; }
        const c = s.columns[d.column.index], dt = c && c.days ? daysTone(s.rows[d.row.index] && s.rows[d.row.index][d.column.index]) : null;
        if (dt) { d.cell.styles.fillColor = dt.rgb; d.cell.styles.textColor = dt.textRgb; d.cell.styles.fontStyle = 'bold'; }
      } });
    y = doc.lastAutoTable.finalY + 6;
  }
  doc.save(fileBase(title(r)) + '.pdf');
  return 'pdf';
}

// Excel: one sheet per section, amounts as numbers.
export async function excelFinal(r) {
  const { default: writeExcelFile } = await import('write-excel-file/browser');
  const sheets = numberedSections(r).map(s => {
    const v = (c, x, bold) => (x == null || x === '' ? { value: '' } : c.money ? { value: x / 100, type: Number, format: '#,##0.00', ...(bold ? { fontWeight: 'bold' } : {}) } : { value: String(x), ...(bold ? { fontWeight: 'bold' } : {}) });
    const data = [[{ value: `${title(r)} · ${s.title}`, fontWeight: 'bold' }], [{ value: '' }], s.columns.map(c => ({ value: c.label, fontWeight: 'bold' })),
      ...s.rows.map((row, i) => { const t = s.tone ? TONE[s.tone] : (s.mark || []).includes(i) ? TONE.yellow : null; return s.columns.map((c, j) => { const dt = c.days ? daysTone(row[j]) : null; return { ...v(c, row[j], !!t), ...(t ? { backgroundColor: (s.heads || []).includes(i) ? t.head : t.bg, color: t.text } : {}), ...(dt ? { backgroundColor: dt.bg, color: dt.text, fontWeight: 'bold' } : {}) }; }); }), ...(s.foot ? [s.columns.map((c, j) => v(c, s.foot[j], true))] : [])];
    return { data, sheet: s.key, columns: s.columns.map((c, i) => ({ width: s.numbered && i === 0 ? 6 : i === (s.numbered ? 1 : 0) ? 34 : c.money ? 15 : 18 })) };
  });
  await writeExcelFile(sheets).toFile(fileBase(title(r)) + '.xlsx');
  return 'excel';
}
