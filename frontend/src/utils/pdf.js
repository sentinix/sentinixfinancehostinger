import { jsPDF } from 'jspdf';
import { fmtDate } from './format.js';

// Cash in / cash out statement for one chit. The built-in PDF font has no rupee sign, so amounts print as "Rs.".
export function statementPdf(led, business) {
  const { chit: c, member: m, block, rows, totals } = led;
  const rs = n => 'Rs. ' + Math.round(n).toLocaleString('en-IN');
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  let y = 18;
  doc.setFont('helvetica', 'bold'); doc.setFontSize(18); doc.setTextColor(15, 90, 60); doc.text(business, 14, y);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(90);
  doc.text('Cash in and cash out statement', 14, y + 6);
  doc.text('Generated ' + new Date().toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric' }).replace(/\//g, '-'), 196, y, { align: 'right' });
  y += 17; doc.setFontSize(9.5);
  const kv = [
    ['Member', m.name], ['Owner', m.owner], ['Mobile', m.phone], ['Shop', m.shopNo + (block ? ', ' + block.name : '')], ['Scheme', c.schemeName],
    ['Collector', block ? block.collector : '-'], ['Period', c.startDate ? fmtDate(c.startDate) + ' to ' + fmtDate(c.endDate) : 'Not started'],
    ['Chit amount', rs(c.amount)], ['Deduction ' + c.deductionPct + '%', rs(c.deduction)], [c.handoverDate ? 'Handed over' : 'To hand over', rs(c.handover)],
    ['Daily collection', rs(c.daily) + ' x ' + c.days + ' days'], ['Collected', c.paidDays + ' days, ' + rs(c.collected)], ['Balance to collect', rs(c.balance)], ['Late fee', rs(c.lateFee)]
  ];
  kv.forEach((r, i) => { const x = 14 + (i < 7 ? 0 : 95), yy = y + (i % 7) * 5.6; doc.setTextColor(110); doc.text(r[0], x, yy); doc.setTextColor(20); doc.text(String(r[1]), x + 34, yy); });
  y += 7 * 5.6 + 6;
  const head = () => {
    doc.setFillColor(15, 90, 60); doc.rect(14, y - 4.6, 182, 6.6, 'F'); doc.setTextColor(255); doc.setFont('helvetica', 'bold');
    doc.text('Date', 16, y); doc.text('Particulars', 44, y); doc.text('Cash out', 128, y, { align: 'right' }); doc.text('Cash in', 160, y, { align: 'right' }); doc.text('Balance due', 194, y, { align: 'right' });
    doc.setFont('helvetica', 'normal'); y += 7;
  };
  head(); doc.setDrawColor(225);
  if (!rows.length) { doc.setTextColor(120); doc.text('Chit not yet handed over', 16, y); y += 6; }
  rows.forEach(r => {
    if (y > 283) { doc.addPage(); y = 18; head(); }
    if (r.type === 'missed') doc.setTextColor(191, 53, 46); else if (r.type === 'due') doc.setTextColor(120); else doc.setTextColor(20);
    doc.text(fmtDate(r.date), 16, y); doc.text(r.text, 44, y);
    doc.text(r.out ? rs(r.out) : '-', 128, y, { align: 'right' }); doc.text(r.in ? rs(r.in) : '-', 160, y, { align: 'right' }); doc.text(rs(r.balance), 194, y, { align: 'right' });
    doc.line(14, y + 1.6, 196, y + 1.6); y += 5.4;
  });
  if (y > 262) { doc.addPage(); y = 18; }
  y += 4; doc.setFont('helvetica', 'bold'); doc.setTextColor(20);
  [['Total cash out', rs(totals.out)], ['Total cash in', rs(totals.in)], ['Net cash position (in less out)', (totals.net < 0 ? '- ' : '') + rs(Math.abs(totals.net))], ['Balance still to collect', rs(totals.balance)]]
    .forEach(r => { doc.text(r[0], 110, y); doc.text(r[1], 194, y, { align: 'right' }); y += 5.8; });
  doc.save('Statement-' + m.shopNo.replace(/[^A-Za-z0-9-]/g, '') + '.pdf');
}
