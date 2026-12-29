// Chit → Collection report: the lines behind each group's Collection amount (GET /chit/collection-report), one per member and month with the group's total,
// so the figure can be checked against the paper. Pure helpers: the sections as tables for the screen and for Print / PDF / Excel. Money in paise.
import { reportsPath } from './reports.js';
import { dateText } from './chitBook.js';
import { paiseINR } from './shared.js';
import { getBusiness, fileBase, printPage } from './exportTable.js';

export const collectionReportPath = date => reportsPath('day', 'collections', { d: date });
const M = true;
const MODE = { cash: 'Cash', upi: 'UPI', bank: 'Bank' };
const ENTRY = { payment: 'Payment', advance: 'Payment (advance)', move_in: 'Moved in', move_out: 'Moved out', takeover_in: 'Taken over (in)', takeover_out: 'Taken over (out)', credit_in: 'Held excess used', credit_out: 'Held excess given', deduction: 'Deducted from payout' };
// How an entry was made: a payment says how it was paid and its receipt; a transfer says what it is and, for money moved out, the receipt of the payment it came from.
const how = p => [ENTRY[p.kind] || p.kind, p.move ? '' : MODE[p.mode] || p.mode, p.move ? '' : p.receiptNo, p.move && p.move.original && p.move.original.receiptNo ? `of receipt ${p.move.original.receiptNo}` : ''].filter(Boolean).join(' · ');
// Where a transfer went or came from, as recorded: never guessed ("Destination not recorded" when the entry does not say).
const where = p => (!p.move ? '' : p.move.recorded ? `${p.move.direction === 'out' ? 'To' : 'From'} ${p.move.where}` : p.move.direction === 'out' ? 'Destination not recorded' : 'Source not recorded');
const entryRow = (p, member, month) => [p.date ? dateText(p.date) : '', member, month, how(p), where(p)];

// Each section: { key, title, note, columns: [{ label, money }], rows: [[…]], foot, mark: [row indexes highlighted] }. First the summary (one line per group), then, for each group, every
// entry that makes up its amount (date, how it was paid, receipt, where a transfer went or came from, its reference), the money of the period that is not counted with the reason,
// and the transfers that were reversed. So the figures can be ticked against the receipts and the paper.
export function collectionSections(r) {
  const lines = g => new Set(g.rows.map(x => x.memberId)).size;
  const summary = { key: 'summary', title: 'Collection summary',
    note: 'Each group\'s Collection amount: what members paid towards the month being collected and the months after it, and above the due on months already auctioned. A transfer between months or groups is not new cash: it is shown apart from the cash received.',
    columns: [{ label: 'Group' }, { label: 'Month' }, { label: 'Members' }, { label: 'Cash received', money: M }, { label: 'Transfers, net', money: M }, { label: 'Collection amount', money: M }],
    rows: r.groups.map(g => [g.groupName, g.monthText, lines(g), g.cashPaise || 0, g.transferPaise || 0, g.totalPaise]),
    foot: ['TOTAL', '', r.groups.reduce((t, g) => t + lines(g), 0), r.cashPaise || 0, r.transferPaise || 0, r.totalPaise] };
  const groups = r.groups.flatMap(g => {
    const rows = [], mark = [], notes = [];
    for (const x of g.rows) {
      const paid = x.payments && x.payments.length ? x.payments : [{ date: x.date, kind: 'payment', amountPaise: x.amountPaise }];
      for (const p of paid) { if (x.excess) mark.push(rows.length); rows.push([...entryRow(p, x.memberName, x.month), p.amountPaise, x.kind === 'towards' ? p.amountPaise : '']); }
      if (x.kind === 'towards') {   // a month whose entries add up below nothing is counted as nothing
        const diff = x.amountPaise - paid.reduce((t, p) => t + p.amountPaise, 0);
        if (diff) { if (x.excess) mark.push(rows.length); rows.push(['', x.memberName, x.month, 'Counted as nothing: the month is below zero', '', '', diff]); }
      }
      if (x.kind === 'above') { if (x.excess) mark.push(rows.length); rows.push(['', x.memberName, x.month, `Above the due: paid ${paiseINR(x.paidPaise)} less due ${paiseINR(x.duePaise)}`, '', '', x.amountPaise]); }
    }
    if (g.rows.some(x => x.excess)) notes.push('Yellow rows are money from members ticked as excess, paid for this month or later ones.');
    if (g.rows.some(x => x.kind === 'above')) notes.push('"Above the due" lines count only what was paid over the month\'s due, not the whole payment.');
    const rec = g.reconciliation;
    if (rec && rec.periodEntries) notes.push(rec.ok ? `All ${rec.periodEntries} entries of the period are listed here or under "not counted", none twice.` : `CHECK: ${rec.unlisted} entries of the period are not listed and ${rec.countedTwice} are listed twice.`);
    const counted = { key: g.groupId, title: `${g.groupName} · ${g.monthText} month`, note: notes.join(' '),
      columns: [{ label: 'Date paid' }, { label: 'Member' }, { label: 'Month' }, { label: 'How' }, { label: 'Moved to / from' }, { label: 'Paid', money: M }, { label: 'Counted', money: M }],
      rows, foot: ['TOTAL', `${g.rows.length} line${g.rows.length === 1 ? '' : 's'}`, '', `Cash ${paiseINR(g.cashPaise || 0)} · transfers ${paiseINR(g.transferPaise || 0)}`, '', '', g.totalPaise], mark };
    const out = [counted], nc = g.notCounted || [], rv = g.reversedTransfers || [];
    if (nc.length) out.push({ key: g.groupId + '-not', title: `${g.groupName} · received since ${g.notCountedFrom ? dateText(g.notCountedFrom) : 'the start'} but not counted`,
      note: 'Money that came in since the last auction and is not in the amount above, with the reason. Together with the lines above, every payment of the period is listed.',
      columns: [{ label: 'Date paid' }, { label: 'Member' }, { label: 'Month' }, { label: 'How' }, { label: 'Moved to / from' }, { label: 'Paid', money: M }, { label: 'Why not counted' }],
      rows: nc.map(x => [...entryRow(x, x.memberName, x.month), x.amountPaise, x.reason]),
      foot: ['TOTAL', `${nc.length} entr${nc.length === 1 ? 'y' : 'ies'}`, '', '', '', g.notCountedPaise, ''], mark: [] });
    if (rv.length) out.push({ key: g.groupId + '-rev', title: `${g.groupName} · transfers reversed (no effect on any figure)`,
      note: 'Reversed transfers stay on record with who reversed them and why; a reversed entry is never counted.',
      columns: [{ label: 'Date' }, { label: 'Member' }, { label: 'Month' }, { label: 'What' }, { label: 'Moved to / from' }, { label: 'Reversal amount', money: M }, { label: 'Reversal' }],
      rows: rv.map(x => [...entryRow(x, x.memberName, x.month).slice(0, 3), ENTRY[x.kind] || x.kind, where(x), x.reversalPaise,
        `${x.reason || 'no reason recorded'}${x.reversedAt ? ', ' + dateText(x.reversedAt) : ''}${x.reversedBy ? ' by ' + x.reversedBy : ''}`]),
      foot: ['TOTAL', `${rv.length} entr${rv.length === 1 ? 'y' : 'ies'}`, '', '', '', rv.reduce((t, x) => t + x.reversalPaise, 0), ''], mark: [] });
    return out;
  });
  // Bad debt collected (money from completed chits) up to the day: not part of any group's Collection amount, so it has a section of its own. Always listed, so it is clear
  // whether anything was collected and whether the server has sent it at all.
  const bd = r.badDebt, badRows = bd && bd.rows ? bd.rows : [];
  const badDebt = [{ key: 'bad-debt', title: 'Bad debt collected (completed chits)',
    note: bd ? (badRows.length ? 'Money collected from members who owe from chits that are already completed. It is listed apart and is not part of any group\'s Collection amount above.'
      : 'No bad debt has been collected up to this day.') : 'The server has not sent the bad debt collected yet (it may still be updating): refresh in a minute.',
    columns: [{ label: 'Name' }, { label: 'Date collected' }, { label: 'How' }, { label: 'Collected', money: M }],
    rows: badRows.map(x => [x.name + (x.shopNo ? ' · Shop ' + x.shopNo : '') + (x.previousChit ? ' · ' + x.previousChit : ''), dateText(x.date), [MODE[x.mode] || x.mode, x.receiptNo, x.note].filter(Boolean).join(' · '), x.amountPaise]),
    foot: ['TOTAL', `${badRows.length} collection${badRows.length === 1 ? '' : 's'}`, '', bd ? bd.totalPaise : 0], mark: [] }];
  return [summary, ...badDebt, ...groups];
}

// Each category (section) numbered 1, 2, 3… on its own, for the screen, print, PDF and Excel, starting again under every group heading.
// The totals line and empty sections are left as they are.
export function numbered(s) {
  if (!s.rows.length || s.key === 'totals') return s;
  const heads = s.heads || []; let n = 0;
  const rows = s.rows.map((row, i) => (heads.includes(i) ? (n = 0, ['', ...row]) : [++n, ...row]));
  return { ...s, numbered: true, titleCol: 1, columns: [{ label: 'No.' }, ...s.columns], rows, foot: s.foot ? ['', ...s.foot] : s.foot };
}
export const numberedCollection = r => collectionSections(r).map(numbered);

const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const cell = (col, v) => (v == null || v === '' ? '' : col.money ? (v < 0 ? '−' + paiseINR(-v) : paiseINR(v)) : String(v));
const title = r => `Collection report · ${dateText(r.date)}`;

// Print (and Save as PDF from it): A4, the summary first, then each group on its own block.
export function collectionReportHtml(r) {
  const style = `<style>@page{size:A4;margin:10mm}body{margin:0;font-size:11px}h1{font-size:16px}h2{font-size:12px;margin:12px 0 2px;break-after:avoid}p{margin:2px 0;font-size:10px}
table{margin-top:4px;font-size:10px;width:100%}th,td{border:1px solid #CBD5E1;padding:3px 4px}thead{display:table-header-group}tr{break-inside:avoid}tr.mark td{background:#FEF3C7}tfoot td{font-weight:bold}</style>`;
  const sec = s => `<h2>${esc(s.title)}</h2>${s.note ? `<p>${esc(s.note)}</p>` : ''}<table><thead><tr>${s.columns.map(c => `<th${c.money ? ' class="r"' : ''}>${esc(c.label)}</th>`).join('')}</tr></thead>
<tbody>${s.rows.map((row, i) => `<tr${(s.mark || []).includes(i) ? ' class="mark"' : ''}>${s.columns.map((c, j) => `<td${c.money ? ' class="r"' : ''}>${esc(cell(c, row[j]))}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${s.columns.length}">None</td></tr>`}</tbody>
<tfoot><tr>${s.columns.map((c, j) => `<td${c.money ? ' class="r"' : ''}>${esc(cell(c, s.foot[j]))}</td>`).join('')}</tr></tfoot></table>`;
  return `${style}<h1>${esc(getBusiness())} · ${esc(title(r))}</h1>${numberedCollection(r).map(sec).join('')}`;
}
export const printCollection = r => printPage(title(r), collectionReportHtml(r));

// PDF: the sections one after another; ₹ prints as Rs. in the built-in font.
export async function pdfCollection(r) {
  const [{ jsPDF }, at] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const autoTable = typeof at.default === 'function' ? at.default : (at.default && at.default.default) || at.autoTable;
  const safe = s => String(s).replace(/₹/g, 'Rs. ').replace(/−/g, '-').replace(/[^\x20-\x7E]/g, '-');
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  doc.setFontSize(13); doc.text(safe(`${getBusiness()} · ${title(r)}`), 10, 12);
  let y = 16;
  for (const s of numberedCollection(r)) {
    if (y > 255) { doc.addPage(); y = 12; }
    doc.setFontSize(10); doc.text(safe(s.title), 10, y + 4);
    autoTable(doc, { startY: y + 6, margin: { left: 10, right: 10 }, theme: 'grid', styles: { fontSize: 8, cellPadding: 1 }, headStyles: { fillColor: [15, 81, 50] }, footStyles: { fillColor: [241, 245, 249], textColor: 20, fontStyle: 'bold' },
      head: [s.columns.map(c => safe(c.label))], body: s.rows.length ? s.rows.map(row => s.columns.map((c, j) => safe(cell(c, row[j])))) : [[safe('None')]],
      foot: [s.columns.map((c, j) => safe(cell(c, s.foot[j])))], showFoot: 'lastPage', columnStyles: Object.fromEntries(s.columns.map((c, i) => [i, c.money ? { halign: 'right' } : {}])),
      didParseCell: d => { if (d.section === 'body' && (s.mark || []).includes(d.row.index)) d.cell.styles.fillColor = [254, 243, 199]; } });
    y = doc.lastAutoTable.finalY + 6;
  }
  doc.save(fileBase(title(r)) + '.pdf');
  return 'pdf';
}

// Excel: one sheet per section, amounts as numbers (sheet names are cut to Excel's 31 characters).
export async function excelCollection(r) {
  const { default: writeExcelFile } = await import('write-excel-file/browser');
  const sheets = numberedCollection(r).map((s, n) => {
    const v = (c, x, bold) => (x == null || x === '' ? { value: '' } : c.money ? { value: x / 100, type: Number, format: '#,##0.00', ...(bold ? { fontWeight: 'bold' } : {}) } : { value: String(x), ...(bold ? { fontWeight: 'bold' } : {}) });
    const data = [[{ value: `${title(r)} · ${s.title}`, fontWeight: 'bold' }], [{ value: '' }], s.columns.map(c => ({ value: c.label, fontWeight: 'bold' })),
      ...s.rows.map((row, i) => s.columns.map((c, j) => ({ ...v(c, row[j], false), ...((s.mark || []).includes(i) ? { backgroundColor: '#FEF3C7' } : {}) }))), s.columns.map((c, j) => v(c, s.foot[j], true))];
    return { data, sheet: (n === 0 ? 'Summary' : s.title.split(' · ')[0]).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) + (n ? ` ${n}`.slice(0, 3) : ''), columns: s.columns.map((c, i) => ({ width: i === 0 ? 6 : i === 2 ? 24 : c.money ? 15 : 16 })) };
  });
  await writeExcelFile(sheets).toFile(fileBase(title(r)) + '.xlsx');
  return 'excel';
}
