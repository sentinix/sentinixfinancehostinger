// Print, PDF and Excel for Chit → Month sheet, laid out like the paper sheet: a title band (group – value – Nth month, the auction day), a gridded table with
// a column for every member and a row for every day, plain whole numbers (47,500, not ₹47,500.00), winners' columns shaded, and TOTAL / AMOUNT DUE / BALANCE in
// bold with a short balance in red. Print and PDF fit one A4 landscape page; Excel keeps the exact amounts as numbers, with the headings frozen.
import { printPage, getBusiness, fileBase, needsBrowserPdf } from './exportTable.js';
import { dateText } from './chitBook.js';
import { ordinal, sheetDate, sheetRows } from './monthSheet.js';

const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// Paise → '47,500' (Indian grouping; paise shown only when there are some); blank for nothing; a plain '-' for below zero, which every font has.
export const sheetNum = p => (p == null || p === 0 ? '' : (p < 0 ? '-' : '') + (Math.abs(p) / 100).toLocaleString('en-IN', { minimumFractionDigits: p % 100 ? 2 : 0, maximumFractionDigits: 2 }));
const footNum = p => (p === 0 ? '0' : sheetNum(p));

// Everything the three outputs share: the title lines, the column heads, the day rows and the three foot rows (amounts in paise).
export function sheetGrid(s) {
  const value = (s.group.valuePaise / 100).toLocaleString('en-IN');
  return {
    title: `${s.group.name} - ${value} - ${ordinal(s.month)} Month`,
    subtitle: `${s.group.ownDates ? 'This' : `Every month ${ordinal(s.group.auctionDay)} auction · this`} auction ${dateText(s.auctionDate)} · ${sheetDate(s.from)} to ${sheetDate(s.to)}`,
    note: s.dueIsEstimate ? '* Amount due is an estimate: this month’s auction is not recorded yet.' : '',
    heads: s.members.map(m => ({ no: m.no, name: m.name, extra: [m.wonMonth ? `won ${ordinal(m.wonMonth)}` : '', m.inGroup ? '' : 'left'].filter(Boolean).join(', '), won: !!m.wonMonth })),
    rows: sheetRows(s).map(r => ({ label: r.label, extra: r.key === 'before' || r.key === 'after', cells: r.cells, total: r.total })),
    foot: [
      { label: 'TOTAL', cells: s.members.map(m => m.paidPaise), total: s.totals.paidPaise },
      { label: `AMOUNT DUE${s.dueIsEstimate ? ' *' : ''}`, cells: s.members.map(m => m.duePaise), total: s.totals.duePaise },
      { label: 'BALANCE', cells: s.members.map(m => m.balancePaise), total: s.totals.balancePaise, signed: true }
    ]
  };
}
const fileName = (g, ext) => fileBase(g.title.replace(/ - /g, ' ')) + ext;
// Smaller print the more members there are, so the sheet stays on one page.
const fontFor = n => (n <= 10 ? 9 : n <= 16 ? 8 : n <= 24 ? 7 : n <= 32 ? 6 : 5);

const PRINT_STYLE = `@page{size:A4 landscape;margin:10mm}body{margin:8mm;font-family:system-ui,"Noto Sans Tamil",sans-serif;color:#000}
.band{text-align:center;border:1.5px solid #000;border-bottom:0;padding:4px}.band b{font-size:15px;display:block}.band span{font-size:11px}
table.sheet{border-collapse:collapse;width:100%;table-layout:fixed;margin-top:0}.sheet th{background:#fff}.sheet th,.sheet td{border:1px solid #000;padding:1px 3px;text-align:right;white-space:nowrap;overflow:hidden}
.sheet thead th{text-align:center;vertical-align:bottom;white-space:normal;font-weight:700;line-height:1.15}.sheet thead small{display:block;font-weight:400}
.sheet .l{text-align:left}.sheet th.won,.sheet td.won{background:#e6e6e6}.sheet .x td{font-style:italic}.sheet td.t{font-weight:700}
.sheet tfoot td{font-weight:700;border-top:1.5px solid #000}.sheet .neg{color:#c00}.biz{font-size:11px;color:#444}.note{font-size:10px;margin-top:3px}
@media print{body{margin:0}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}}`;
export function sheetHtml(g) {
  const fs = fontFor(g.heads.length), won = g.heads.map(h => (h.won ? ' won' : ''));
  const td = (p, i, cls = '') => `<td class="${(won[i] || '') + cls}">${esc(p)}</td>`;
  return `<style>${PRINT_STYLE}.sheet{font-size:${fs}px}</style>${getBusiness() ? `<div class="biz">${esc(getBusiness())}</div>` : ''}
<div class="band"><b>${esc(g.title)}</b><span>${esc(g.subtitle)}</span></div>
<table class="sheet"><colgroup><col style="width:${Math.max(7, 70 / (g.heads.length + 2))}%">${g.heads.map(() => '<col>').join('')}<col></colgroup>
<thead><tr><th class="l">Date</th>${g.heads.map((h, i) => `<th class="${won[i]}">${h.no}<br>${esc(h.name)}${h.extra ? `<small>(${esc(h.extra)})</small>` : ''}</th>`).join('')}<th>Total</th></tr></thead>
<tbody>${g.rows.map(r => `<tr${r.extra ? ' class="x"' : ''}><td class="l">${esc(r.label)}</td>${r.cells.map((p, i) => td(sheetNum(p), i)).join('')}<td class="t">${esc(sheetNum(r.total))}</td></tr>`).join('')}</tbody>
<tfoot>${g.foot.map(f => `<tr><td class="l">${esc(f.label)}</td>${f.cells.map((p, i) => td(footNum(p), i, f.signed && p < 0 ? ' neg' : '')).join('')}<td class="${f.signed && f.total < 0 ? 'neg' : ''}">${esc(footNum(f.total))}</td></tr>`).join('')}</tfoot></table>
${g.note ? `<div class="note">${esc(g.note)}</div>` : ''}`;
}
export const printSheet = s => { const g = sheetGrid(s); printPage(g.title, sheetHtml(g)); };

export async function pdfSheet(s) {
  const g = sheetGrid(s);
  // The built-in PDF font has no Tamil letters: such a sheet goes through the print window (Save as PDF), which keeps every letter.
  if (needsBrowserPdf({ title: g.title, subtitle: '', rows: [g.heads.map(h => h.name)] })) { printPage(g.title, sheetHtml(g)); return 'print'; }
  const [{ jsPDF }, at] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const autoTable = typeof at.default === 'function' ? at.default : (at.default && at.default.default) || at.autoTable;
  const safe = t => String(t).replace(/·/g, '|').replace(/[’]/g, "'").replace(/[^\x20-\x7E]/g, '-');
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape' }), W = doc.internal.pageSize.getWidth(), M = 8;
  const fs = fontFor(g.heads.length), n = g.heads.length;
  if (getBusiness()) { doc.setFontSize(8); doc.setTextColor(80); doc.text(safe(getBusiness()), M, M + 1); doc.setTextColor(0); }
  doc.setLineWidth(0.4); doc.rect(M, M + 2, W - 2 * M, 11);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(13); doc.text(safe(g.title), W / 2, M + 7, { align: 'center' });
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.text(safe(g.subtitle), W / 2, M + 11.3, { align: 'center' });
  // Rows shrink with the number of days so a 31-day month still fits the page.
  const lines = g.rows.length + g.foot.length, pad = lines > 34 ? 0.5 : lines > 28 ? 0.7 : 1;
  const won = new Set(g.heads.map((h, i) => (h.won ? i + 1 : -1)));
  autoTable(doc, {
    startY: M + 13, margin: { left: M, right: M, bottom: 6 }, theme: 'grid', tableWidth: W - 2 * M,
    head: [['Date', ...g.heads.map(h => `${h.no}\n${safe(h.name)}${h.extra ? `\n(${h.extra})` : ''}`), 'Total']],
    body: g.rows.map(r => [safe(r.label), ...r.cells.map(sheetNum), sheetNum(r.total)]),
    foot: g.foot.map(f => [f.label, ...f.cells.map(footNum), footNum(f.total)]),
    showFoot: 'lastPage',
    styles: { fontSize: fs, cellPadding: { top: pad, bottom: pad, left: 0.8, right: 0.8 }, halign: 'right', lineColor: 0, lineWidth: 0.2, textColor: 0, overflow: 'linebreak' },
    headStyles: { fillColor: 255, textColor: 0, fontStyle: 'bold', halign: 'center', valign: 'bottom', lineWidth: 0.3 },
    footStyles: { fillColor: 255, textColor: 0, fontStyle: 'bold', lineWidth: 0.3 },
    columnStyles: { 0: { halign: 'left', cellWidth: fs * 2.7 }, [n + 1]: { fontStyle: 'bold' } },
    didParseCell: d => {
      if (d.column.index === 0) d.cell.styles.halign = 'left';
      if (won.has(d.column.index)) d.cell.styles.fillColor = 232;
      if (d.section === 'body' && g.rows[d.row.index] && g.rows[d.row.index].extra) d.cell.styles.fontStyle = 'italic';
      if (d.section === 'foot' && g.foot[d.row.index].signed && d.column.index > 0 && String(d.cell.raw).startsWith('-')) d.cell.styles.textColor = [200, 0, 0];
    }
  });
  if (g.note) { doc.setFontSize(7.5); doc.text(safe(g.note), M, Math.min(doc.lastAutoTable.finalY + 4, doc.internal.pageSize.getHeight() - 3)); }
  doc.save(fileName(g, '.pdf'));
  return 'pdf';
}

// The Excel rows: title and subtitle across the sheet, a blank line, the heads, the days, the three foot lines. Amounts are real numbers in rupees.
export function sheetExcelRows(g) {
  const width = g.heads.length + 2, span = (value, more) => [{ value, columnSpan: width, align: 'center', ...more }, ...Array(width - 1).fill(null)];
  const shade = i => (g.heads[i] && g.heads[i].won ? { backgroundColor: '#E6E6E6' } : {});
  const box = { borderStyle: 'thin', borderColor: '#000000' };
  const num = (p, more = {}) => (p == null || (p === 0 && !more.zero) ? { value: null, ...box, ...more } : { value: p / 100, type: Number, format: p % 100 ? '#,##0.00' : '#,##0', ...box, ...more });
  const rows = [span(g.title, { fontWeight: 'bold', fontSize: 14 }), span(g.subtitle, {}), ...(g.note ? [span(g.note, { fontStyle: 'italic' })] : []), [{ value: null }],
    [{ value: 'Date', fontWeight: 'bold', alignVertical: 'bottom', ...box }, ...g.heads.map((h, i) => ({ value: `${h.no}. ${h.name}${h.extra ? ` (${h.extra})` : ''}`, fontWeight: 'bold', wrap: true, align: 'center', alignVertical: 'bottom', ...box, ...shade(i) })),
      { value: 'Total', fontWeight: 'bold', align: 'center', alignVertical: 'bottom', ...box }]];
  for (const r of g.rows) rows.push([{ value: r.label, ...box, ...(r.extra ? { fontStyle: 'italic' } : {}) }, ...r.cells.map((p, i) => num(p, shade(i))), num(r.total, { fontWeight: 'bold' })]);
  for (const f of g.foot) {
    const red = p => (f.signed && p < 0 ? { textColor: '#C00000' } : {});
    rows.push([{ value: f.label, fontWeight: 'bold', ...box, topBorderStyle: 'medium' }, ...f.cells.map((p, i) => num(p, { fontWeight: 'bold', zero: true, topBorderStyle: 'medium', ...shade(i), ...red(p) })),
      num(f.total, { fontWeight: 'bold', zero: true, topBorderStyle: 'medium', ...red(f.total) })]);
  }
  return { rows, headRow: g.note ? 5 : 4, columns: [{ width: 13 }, ...g.heads.map(() => ({ width: 12 })), { width: 13 }] };
}
export async function excelSheet(s) {
  const g = sheetGrid(s), { rows, headRow, columns } = sheetExcelRows(g);
  const { default: writeExcelFile } = await import('write-excel-file/browser');
  await writeExcelFile(rows, { sheet: `${ordinal(s.month)} month`, columns, stickyRowsCount: headRow, stickyColumnsCount: 1, orientation: 'landscape' }).toFile(fileName(g, '.xlsx'));
  return 'excel';
}
