import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { fmtDate } from '../utils/format.js';

// One report tab as a PDF: a header, the headline figures, then every table with its totals (all rows,
// even where the screen shows only the first few). Landscape A4, page numbers in the footer.
// The built-in PDF font has no rupee sign or Tamil letters: amounts print as "Rs." and other letters as "?".

const rs = n => { const r = Math.round(+n || 0); return (r < 0 ? '-' : '') + 'Rs. ' + Math.abs(r).toLocaleString('en-IN'); };
const plain = v => String(v ?? '').replace(/₹/g, 'Rs. ').replace(/[−–]/g, '-').replace(/…/g, '...').replace(/[^\x20-\x7E\xA0-\xFF—‘’“”•]/g, '?');
const cell = (c, x) => (c.text ? plain(c.text(x)) : c.money ? rs(x[c.k]) : c.date ? fmtDate(x[c.k]) : plain(x[c.k]));
const BRAND = [15, 81, 50];

export function reportPdf({ business, title, range, sections, file }) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 12;
  let y = 16;
  doc.setFont('helvetica', 'bold'); doc.setFontSize(16); doc.setTextColor(...BRAND); doc.text(plain(business), M, y);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(11); doc.setTextColor(60);
  doc.text(plain(`${title} · ${fmtDate(range.from)} to ${fmtDate(range.to)}`), M, y + 6);
  doc.setFontSize(9); doc.setTextColor(120);
  doc.text('Generated ' + new Date().toLocaleString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: 'numeric', minute: '2-digit' }).replace(/\//g, '-'), W - M, y, { align: 'right' });
  y += 14;
  const room = need => { if (y > H - need) { doc.addPage(); y = 16; } };

  for (const s of sections) {
    if (s.kind === 'tiles') {
      autoTable(doc, {
        startY: y, margin: { left: M, right: M }, theme: 'grid',
        body: [s.items.map(([label, value, hint]) => [label.toUpperCase(), value, hint].filter(Boolean).map(plain).join('\n'))],
        styles: { fontSize: 9, cellPadding: 3, textColor: 30, lineColor: 210, valign: 'top' },
        didParseCell: d => { d.cell.styles.fontStyle = 'normal'; }
      });
      y = doc.lastAutoTable.finalY + 8;
    } else if (s.kind === 'note') {
      room(20);
      doc.setFontSize(9); doc.setTextColor(90);
      const lines = doc.splitTextToSize(plain(s.text), W - 2 * M);
      doc.text(lines, M, y); y += lines.length * 4.2 + 5;
    } else if (s.kind === 'table') {
      room(30);
      doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.setTextColor(20); doc.text(plain(s.title), M, y);
      doc.setFont('helvetica', 'normal');
      if (s.note) { doc.setFontSize(8.5); doc.setTextColor(110); doc.text(doc.splitTextToSize(plain(s.note), W - 2 * M), M, y + 4.5); y += 4.5; }
      y += 3;
      if (!s.rows.length) { doc.setFontSize(9); doc.setTextColor(120); doc.text(plain(s.empty), M, y + 4); y += 12; continue; }
      const right = Object.fromEntries(s.cols.map((c, i) => [i, { halign: c.money || c.r ? 'right' : 'left' }]));
      autoTable(doc, {
        startY: y, margin: { left: M, right: M, top: 16 },
        head: [s.cols.map(c => plain(c.h))],
        body: s.rows.map(x => s.cols.map(c => cell(c, x))),
        foot: s.totals ? [s.cols.map((c, i) => (c.sum ? (c.money ? rs(s.totals[c.k]) : String(Math.round(s.totals[c.k] * 100) / 100)) : i === 0 ? 'Total' : ''))] : undefined,
        showFoot: 'lastPage',
        styles: { fontSize: 8.5, cellPadding: 2, textColor: 30, lineColor: 225, lineWidth: 0.1 },
        headStyles: { fillColor: BRAND, textColor: 255, fontStyle: 'bold' },
        footStyles: { fillColor: [241, 245, 249], textColor: 20, fontStyle: 'bold' },
        columnStyles: right,
        didParseCell: d => { if (d.section !== 'body') d.cell.styles.halign = right[d.column.index].halign; }
      });
      y = doc.lastAutoTable.finalY + 10;
    }
  }

  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i); doc.setFontSize(8); doc.setTextColor(140);
    doc.text(plain(`${business} · ${title}`), M, H - 6);
    doc.text(`Page ${i} of ${pages}`, W - M, H - 6, { align: 'right' });
  }
  doc.save(file);
}
