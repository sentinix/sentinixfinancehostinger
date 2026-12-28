// Chit → Full report: the daily paper report for one day (the server works everything out: GET /chit/full-report). Pure helpers: the sections as tables for the
// screen and for Print / PDF / Excel, each with its TOTAL line. Money in paise.
import { dateText } from './chitBook.js';
import { paiseINR } from './shared.js';
import { getBusiness, fileBase, printPage } from './exportTable.js';

export const fullReportPath = date => (date ? `/chit/full-report?d=${encodeURIComponent(date)}` : '/chit/full-report');
const STATUS = { finalized: 'Final', auction_pending: 'Auction Pending', not_due: 'Not Due Yet' };
const sum = (list, k) => list.reduce((t, x) => t + (typeof k === 'function' ? k(x) : x[k] || 0), 0);
const M = true;
// Days from the auction to the report day while the payout is not paid in full (blank once it is, or when the auction is not yet past).
const unpaidDays = (s, day) => {
  const days = Math.round((Date.parse(day) - Date.parse(s.date)) / 864e5);
  return s.paidOutPaise < s.payoutRequiredPaise && days > 0 ? ` · ${days} day${days === 1 ? '' : 's'} not paid` : '';
};

// Each section: { key, title, note, columns: [{ label, money }], rows: [[…]], foot, mark: [row indexes to highlight] }.
export function fullSections(r) {
  const T = r.totals, F = r.fund, co = r.company;
  const collections = { key: 'collections', title: 'Collection & payout (each group, that day)',
    note: 'The month auctioned that day, or the month being collected (no payout). Total collection − dues = remaining; remaining − payout = balance. A short balance comes from the group\'s excess payments, then the company fund.',
    columns: [{ label: 'Group' }, { label: 'Month' }, { label: 'Collection', money: M }, { label: 'Excess', money: M }, { label: 'Total collection', money: M }, { label: 'Dues', money: M },
      { label: 'Remaining', money: M }, { label: 'Payout', money: M }, { label: 'Balance', money: M }, { label: 'From excess payments', money: M }, { label: 'From company fund', money: M }, { label: 'Received today', money: M }],
    rows: r.collections.map(c => [c.groupName, `M${c.month} · ${dateText(c.date)} · ${c.auctionedToday ? 'auction today' : STATUS[c.status] || c.status}`, c.collectionPaise, c.excessPaise, c.totalPaise, c.duesPaise,
      c.remainingPaise, c.payoutPaise, c.balancePaise, c.fromExcessPaise, c.fromCompanyPaise, c.receivedTodayPaise]),
    foot: ['TOTAL', '', ...['collectionPaise', 'excessPaise', 'totalPaise', 'duesPaise', 'remainingPaise', 'payoutPaise', 'balancePaise', 'fromExcessPaise', 'fromCompanyPaise', 'receivedTodayPaise'].map(k => T.collections[k])],
    mark: r.collections.map((c, i) => (c.fromCompanyPaise > 0 ? i : -1)).filter(i => i >= 0) };
  const excess = { key: 'excess', title: 'Excess (members beyond the months)', note: 'Each extra member pays a share every month; counted for months whose auction is recorded.',
    columns: [{ label: 'Group' }, { label: 'Excess count' }, { label: 'Months' }, { label: 'Latest month' }, { label: 'Due', money: M }, { label: 'Collected', money: M }, { label: 'Short', money: M }, { label: 'Category · status' }],
    rows: r.excess.map(x => [`${x.groupName} · ${x.groupNumber}`, x.count, x.months, x.lastMonth ? `Month ${x.lastMonth} · ${dateText(x.lastDate)}` : '', x.duePaise, x.collectedPaise, x.shortPaise, `${x.category} · ${x.status}`]),
    foot: ['TOTAL', T.excess.count, '', '', T.excess.duePaise, T.excess.collectedPaise, T.excess.shortPaise, ''], mark: r.excess.map((_, i) => i) };
  const shortage = { key: 'shortage', title: 'Shortage after auction',
    note: 'Each payout is funded from its own month\'s collection first, then the group\'s excess payments; the rest (shortage) from the company fund. Funded = paid from the company fund.',
    columns: [{ label: 'Group' }, { label: 'Month' }, { label: 'Auction date', black: true }, { label: 'Winner' }, { label: 'Payout required', money: M }, { label: 'From month', money: M }, { label: 'From excess payments', money: M },
      { label: 'Shortage (company fund)', money: M }, { label: 'Paid out', money: M }, { label: 'Funded by company', money: M }, { label: 'Unfunded', money: M }, { label: 'Funding' }],
    rows: r.shortages.map(s => [s.groupName, s.month, dateText(s.date), `${s.winnerName}${s.isCompany ? ` (COMPANY ${s.companyRef})` : ''}${unpaidDays(s, r.date)}`, s.payoutRequiredPaise, s.fromMonthPaise, s.fromExcessPaise, s.shortagePaise, s.paidOutPaise, s.fundedPaise, s.unfundedPaise,
      s.allocations.map(a => `${dateText(a.date)} ${a.mode ? a.mode.toUpperCase() : ''} ${paiseINR(a.amountPaise)}${a.fromCompanyPaise ? ` (company ${paiseINR(a.fromCompanyPaise)})` : ''}`).join('; ')]),
    foot: ['TOTAL', '', '', '', ...['payoutRequiredPaise', 'fromMonthPaise', 'fromExcessPaise', 'shortagePaise', 'paidOutPaise', 'fundedPaise', 'unfundedPaise'].map(k => T.shortages[k]), ''],
    mark: r.shortages.map((s, i) => (s.isCompany ? i : -1)).filter(i => i >= 0) };
  const company = { key: 'company', title: 'Company auctions (taken by the company when no member took the auction)',
    note: 'The auction amount, the payout and the company\'s own result are separate figures. Realized = interest kept + received − written off.',
    columns: [{ label: 'Ref · group · month' }, { label: 'Member' }, { label: 'Auction date' }, { label: 'Auction amount', money: M }, { label: 'Dividend', money: M }, { label: 'Net payable', money: M }, { label: 'Disbursed', money: M },
      { label: 'Recovered', money: M }, { label: 'Interest', money: M }, { label: 'Outstanding', money: M }, { label: 'Realized', money: M }, { label: 'Status' }],
    rows: co.auctions.map(a => [`${a.ref} · ${a.groupName} · M${a.month}`, a.winnerName, dateText(a.date), a.auctionPaise, a.dividendPaise, a.netPayablePaise, a.cashOutPaise, a.recoveredPaise,
      a.interestKeptPaise + a.interestReceivedPaise, a.outstandingPaise, a.realizedPaise, a.statusText]),
    foot: ['TOTAL', '', '', co.totals.auctionPaise, sum(co.auctions, 'dividendPaise'), co.totals.netPayablePaise, co.totals.cashOutPaise, co.totals.recoveredPaise, co.totals.interestKeptPaise + co.totals.interestReceivedPaise,
      co.totals.outstandingPaise, co.totals.realizedPaise, ''] };
  const C = T.collections;
  const fund = { key: 'fund', title: 'Common company fund (that day\'s payouts)', note: 'Where that day\'s payouts come from: the month\'s own collection, then the group\'s excess payments, then the company fund.',
    columns: [{ label: 'Item' }, { label: 'Amount', money: M }],
    rows: [['From month collection', C.fromMonthPaise || 0], ['From excess payments', C.fromExcessPaise || 0], ['From company fund', C.fromCompanyPaise || 0]],
    foot: ['Paid out', F.payoutsTodayPaise] };
  // The overall summary, like the paper sheet: overall collection − due = cash in hand; less payouts = grand total. One line per group.
  const S = r.summary || { rows: [], totals: {} }, ST = S.totals;
  const summary = { key: 'summary', title: 'Overall summary (every month up to the day)',
    note: 'Overall collection = what members owe for every month up to the day (auction recorded). Due = still unpaid. Cash in hand = overall collection − due. Less payouts = paid to winners so far. Less excess members = what the members ticked as excess in Collection paid for the months auctioned (still to pay them; a payment for a month not auctioned yet is advance). Excess members paid + this month\'s collection (what every member paid ahead: towards the month still being collected, whose auction is not entered yet, or above the due on months auctioned) = the cash as the office counts it (the last column).',
    columns: [{ label: 'Group' }, { label: 'Overall collection', money: M }, { label: 'Due', money: M }, { label: 'Cash in hand', money: M }, { label: 'Less payouts', money: M }, { label: 'Less excess members', money: M }, { label: 'Grand total', money: M },
      { label: 'Excess members paid', money: M }, { label: 'This month\'s collection', money: M }, { label: 'Total (excess members paid + this month)', money: M }],
    rows: S.rows.map(x => [x.groupName, x.overallPaise, x.duePaise, x.cashInHandPaise, x.payoutsPaise, x.excessOwedPaise || 0, x.grandPaise, x.excessPaidPaise || 0, x.monthCollectionPaise || 0, (x.excessPaidPaise || 0) + (x.monthCollectionPaise || 0)]),
    foot: ['TOTAL', ST.overallPaise || 0, ST.duePaise || 0, ST.cashInHandPaise || 0, ST.payoutsPaise || 0, ST.excessOwedPaise || 0, ST.grandPaise || 0, ST.excessPaidPaise || 0, ST.monthCollectionPaise || 0, (ST.excessPaidPaise || 0) + (ST.monthCollectionPaise || 0)] };
  return [summary, collections, excess, shortage, company, fund];
}

const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const cell = (col, v) => (v == null || v === '' ? '' : col.money ? (v < 0 ? '−' + paiseINR(-v) : paiseINR(v)) : String(v));
const title = r => `Full report · ${dateText(r.date)}`;

// Print (and Save as PDF from it): every section on A4 landscape, headings repeated on each page, the excess rows and company auctions highlighted.
export function fullReportHtml(r) {
  const style = `<style>@page{size:A4 landscape;margin:10mm}body{margin:0;font-size:11px}h1{font-size:16px}h2{font-size:13px;margin:14px 0 2px;break-after:avoid}.sub{font-size:10px}
table{margin-top:4px;font-size:10px}th,td{border:1px solid #CBD5E1;padding:3px 4px}thead{display:table-header-group}tr{break-inside:avoid}tr.mark td{background:#FEF3C7}.neg{color:#b00}.ok{color:#15803D}.blk{color:#000}</style>`;
  const sec = s => `<h2>${esc(s.title)}</h2><div class="sub">${esc(s.note || '')}</div><table><thead><tr>${s.columns.map(c => `<th${c.money ? ' class="r"' : ''}>${esc(c.label)}</th>`).join('')}</tr></thead>
<tbody>${s.rows.map((row, i) => `<tr${(s.mark || []).includes(i) ? ' class="mark"' : ''}>${s.columns.map((c, j) => `<td${c.money ? ' class="r"' : c.black ? ' class="blk"' : ''}>${esc(cell(c, row[j]))}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${s.columns.length}">None</td></tr>`}</tbody>
${s.foot ? `<tfoot><tr>${s.columns.map((c, j) => `<td${c.money ? ' class="r"' : ''}>${esc(cell(c, s.foot[j]))}</td>`).join('')}</tr></tfoot>` : ''}</table>`;
  const checks = (r.checks || []).map(c => `<li class="${c.ok ? 'ok' : 'neg'}">${c.ok ? '✓' : '✗'} ${esc(c.what)}: ${esc(paiseINR(c.a))}${c.ok ? '' : ` vs ${esc(paiseINR(c.b))}`}</li>`).join('');
  return `${style}<h1>${esc(getBusiness())} · ${esc(title(r))}</h1>${fullSections(r).map(sec).join('')}<h2>Checks</h2><ul class="sub">${checks}</ul>`;
}
export const printFull = r => printPage(title(r), fullReportHtml(r));

// PDF: the same sections one after another (jsPDF + autoTable add pages as needed); ₹ prints as Rs. in the built-in font.
export async function pdfFull(r) {
  const [{ jsPDF }, at] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const autoTable = typeof at.default === 'function' ? at.default : (at.default && at.default.default) || at.autoTable;
  const safe = s => String(s).replace(/₹/g, 'Rs. ').replace(/−/g, '-').replace(/[^\x20-\x7E]/g, '-');
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape' });
  doc.setFontSize(13); doc.text(safe(`${getBusiness()} · ${title(r)}`), 10, 12);
  let y = 16;
  for (const s of fullSections(r)) {
    if (y > 180) { doc.addPage(); y = 12; }
    doc.setFontSize(10); doc.text(safe(s.title), 10, y + 4);
    autoTable(doc, { startY: y + 6, margin: { left: 10, right: 10 }, theme: 'grid', styles: { fontSize: 7, cellPadding: 1 }, headStyles: { fillColor: [15, 81, 50] }, footStyles: { fillColor: [241, 245, 249], textColor: 20, fontStyle: 'bold' },
      head: [s.columns.map(c => safe(c.label))], body: s.rows.length ? s.rows.map(row => s.columns.map((c, j) => safe(cell(c, row[j])))) : [[safe('None')]],
      foot: s.foot ? [s.columns.map((c, j) => safe(cell(c, s.foot[j])))] : undefined, showFoot: 'lastPage',
      columnStyles: Object.fromEntries(s.columns.map((c, i) => [i, c.money ? { halign: 'right' } : {}])),
      didParseCell: d => { if (d.section === 'body' && (s.mark || []).includes(d.row.index)) d.cell.styles.fillColor = [254, 243, 199]; } });
    y = doc.lastAutoTable.finalY + 6;
  }
  doc.save(fileBase(title(r)) + '.pdf');
  return 'pdf';
}

// Excel: one sheet per section, amounts as numbers.
export async function excelFull(r) {
  const { default: writeExcelFile } = await import('write-excel-file/browser');
  const sheets = fullSections(r).map(s => {
    const v = (c, x, bold) => (x == null || x === '' ? { value: '' } : c.money ? { value: x / 100, type: Number, format: '#,##0.00', ...(bold ? { fontWeight: 'bold' } : {}) } : { value: String(x), ...(bold ? { fontWeight: 'bold' } : {}) });
    const data = [[{ value: `${title(r)} · ${s.title}`, fontWeight: 'bold' }], [{ value: '' }], s.columns.map(c => ({ value: c.label, fontWeight: 'bold' })),
      ...s.rows.map((row, i) => s.columns.map((c, j) => ({ ...v(c, row[j]), ...((s.mark || []).includes(i) ? { backgroundColor: '#FEF3C7' } : {}) }))), ...(s.foot ? [s.columns.map((c, j) => v(c, s.foot[j], true))] : [])];
    return { data, sheet: s.key, columns: s.columns.map((c, i) => ({ width: i === 0 ? 34 : c.money ? 15 : 18 })) };
  });
  await writeExcelFile(sheets).toFile(fileBase(title(r)) + '.xlsx');
  return 'excel';
}
