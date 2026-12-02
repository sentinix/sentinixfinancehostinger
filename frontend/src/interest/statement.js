import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { statementData, passbookData, waNumber, nice, num } from './calc.js';

// Builds and downloads the statement of account PDF for one loan.
export function downloadStatement(loan, paid, today, days) {
  const D = statementData(loan, paid, today, days);
  const doc = new jsPDF();
  doc.setFontSize(16);
  doc.text('Statement of Account', 14, 18);
  doc.setFontSize(10);
  const info = [
    ['Client', loan.name],
    ['Phone', loan.phone || '-'],
    ['Loan date', nice(loan.start)],
    ['Loan amount', 'Rs. ' + num(loan.principal)],
    ['Interest', loan.method === 'perday' ? `Rs. ${num(loan.perDay)} per day on the full loan, lower in proportion after a part repayment, every day until repaid` : `${loan.rate}% per month, ${loan.method === 'daily' ? 'daily basis' : 'monthly on balance'}`],
    ['Due day', loan.method === 'perday' ? 'Every day' : String(loan.dueDay)],
    ['Statement date', nice(today)],
  ];
  info.forEach((r, i) => {
    doc.setFont(undefined, 'bold'); doc.text(r[0], 14, 28 + i * 6);
    doc.setFont(undefined, 'normal'); doc.text(String(r[1]), 50, 28 + i * 6);
  });
  autoTable(doc, {
    startY: 74,
    head: [['Date', 'Particulars', 'Interest due (Rs.)', 'Interest received (Rs.)', 'Principal received (Rs.)', 'Principal balance (Rs.)']],
    body: D.rows,
    foot: [['', 'Total', num(D.charged), num(D.received), num(D.principalPaid), num(D.balance)]],
    styles: { fontSize: 9 },
    headStyles: { fillColor: [11, 92, 122] },
    footStyles: { fillColor: [228, 238, 243], textColor: 20 },
    columnStyles: { 2: { halign: 'right' }, 3: { halign: 'right' }, 4: { halign: 'right' }, 5: { halign: 'right' } },
  });
  let y = doc.lastAutoTable.finalY + 10;
  if (y > 250) { doc.addPage(); y = 20; }
  [
    ['Principal outstanding', D.balance],
    ['Interest pending', D.interestPending],
    ['Total due as on ' + nice(today), D.totalDue],
  ].forEach((r, i) => {
    doc.setFont(undefined, i === 2 ? 'bold' : 'normal');
    doc.text(r[0], 14, y + i * 6);
    doc.text('Rs. ' + num(r[1]), 196, y + i * 6, { align: 'right' });
  });
  const name = loan.name.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'client';
  doc.save(`Statement-${name}-${today}.pdf`);
}

const STATUS = { paid: 'Paid', missed: 'Missed', due: 'Due today' };

// The daily passbook PDF for a per-day loan, every day, its interest, paid or missed: { doc, file name }.
function buildPassbook(loan, days, today) {
  const P = passbookData(loan, days, today), v = P.view;
  const doc = new jsPDF();
  doc.setFontSize(16);
  doc.text('Daily Passbook', 14, 18);
  doc.setFontSize(10);
  const info = [
    ['Client', loan.name + (loan.phone ? '  ·  ' + loan.phone : '')],
    ['Loan', `Rs. ${num(loan.principal)} given on ${nice(loan.start)}`],
    ['Interest', `Rs. ${num(loan.perDay)} per day on the full loan, every day until repaid` + (v.rateNow && v.rateNow < loan.perDay ? ` (now Rs. ${num(v.rateNow)} after part repayment)` : '')],
    ['Principal balance', `Rs. ${num(P.balance)}` + (v.closed ? `  (repaid on ${nice(v.closedOn)})` : '')],
    ['Passbook date', nice(today)],
  ];
  info.forEach((r, i) => {
    doc.setFont(undefined, 'bold'); doc.text(r[0], 14, 28 + i * 6);
    doc.setFont(undefined, 'normal'); doc.text(String(r[1]), 50, 28 + i * 6);
  });
  // Totals in a box, before the day-by-day table.
  const tiles = [['Days charged', `${P.days}`, `Rs. ${num(P.charged)}`], ['Days paid', `${P.paidDays}`, `Rs. ${num(P.paid)}`],
    ['Days missed', `${P.missedDays}`, `Rs. ${num(v.missedAmount)}`], ['Interest owed now', '', `Rs. ${num(v.owed)}`]];
  tiles.forEach(([k, n, amt], i) => {
    const x = 14 + i * 46, y = 60;
    doc.setDrawColor(200); doc.setFillColor(i === 2 && P.missedDays ? 252 : 244, i === 2 && P.missedDays ? 232 : 247, i === 2 && P.missedDays ? 230 : 246);
    doc.roundedRect(x, y, 44, 16, 2, 2, 'FD');
    doc.setFontSize(8); doc.setTextColor(90); doc.text(k.toUpperCase(), x + 3, y + 5);
    doc.setFontSize(11); doc.setTextColor(20); doc.setFont(undefined, 'bold'); doc.text(`${n ? n + ' · ' : ''}${amt}`, x + 3, y + 12); doc.setFont(undefined, 'normal');
  });
  doc.setFontSize(10);
  autoTable(doc, {
    startY: 82,
    head: [['Date', 'Interest (Rs.)', 'Status', 'Received on', 'Received (Rs.)', 'Unpaid so far (Rs.)']],
    body: P.rows.map(r => r.kind === 'repayment'
      ? [nice(r.date), { content: r.text, colSpan: 4, styles: { fontStyle: 'italic', textColor: [11, 92, 122] } }, num(r.unpaid)]
      : [nice(r.date), num(r.due), STATUS[r.status], r.received ? nice(r.received) : '', r.paid ? num(r.paid) : '', num(r.unpaid)]),
    foot: [['Total', num(P.charged), `${P.paidDays} paid, ${P.missedDays} missed`, '', num(P.paid), num(P.unpaid)]],
    styles: { fontSize: 9 },
    headStyles: { fillColor: [11, 92, 122] },
    footStyles: { fillColor: [228, 238, 243], textColor: 20 },
    columnStyles: { 1: { halign: 'right' }, 4: { halign: 'right' }, 5: { halign: 'right' } },
    // The status in the passbook colours: green paid, red missed, amber due today.
    didParseCell: d => {
      if (d.section === 'foot' && [1, 4, 5].includes(d.column.index)) d.cell.styles.halign = 'right';
      if (d.section !== 'body' || d.column.index !== 2) return;
      const c = { Paid: [[28, 122, 69], [220, 241, 227]], Missed: [[179, 50, 43], [251, 229, 226]], 'Due today': [[154, 91, 0], [251, 238, 211]] }[d.cell.raw];
      if (c) { d.cell.styles.textColor = c[0]; d.cell.styles.fillColor = c[1]; d.cell.styles.fontStyle = 'bold'; }
    },
  });
  const name = loan.name.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'client';
  return { doc, fileName: `Passbook-${name}-${today}.pdf`, data: P };
}

export function downloadPassbook(loan, days, today) {
  const { doc, fileName } = buildPassbook(loan, days, today);
  doc.save(fileName);
}

// Shares the passbook PDF with the client on WhatsApp. On a phone the share sheet opens with the PDF attached (pick
// WhatsApp, then the client). Where a browser cannot share files (most computers), the PDF is downloaded and WhatsApp
// opens on the client's number with the message typed, to attach the downloaded file. Returns 'shared', 'opened' or 'cancelled'.
export async function sharePassbook(loan, days, today, business) {
  const { doc, fileName, data: P } = buildPassbook(loan, days, today), v = P.view;
  const text = `${business ? business + ': ' : ''}Daily interest passbook for ${loan.name} as on ${nice(today)}.\n` +
    `Loan Rs. ${num(loan.principal)}, balance Rs. ${num(P.balance)}. ${P.paidDays} days paid (Rs. ${num(P.paid)})` +
    (P.missedDays ? `, ${P.missedDays} days missed (Rs. ${num(v.missedAmount)})` : '') + `. Interest owed now: Rs. ${num(v.owed)}.`;
  const file = new File([doc.output('blob')], fileName, { type: 'application/pdf' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: fileName, text }); return 'shared'; }
    catch (e) { if (e && e.name === 'AbortError') return 'cancelled'; /* fall back to WhatsApp below */ }
  }
  doc.save(fileName);
  // A full mobile number opens that chat; without one, WhatsApp asks which contact to send to.
  const to = waNumber(loan.phone), msg = encodeURIComponent(text + '\n(Passbook PDF attached.)');
  window.open(to.length >= 11 ? `https://wa.me/${to}?text=${msg}` : `https://wa.me/?text=${msg}`, '_blank', 'noopener');
  return to.length >= 11 ? 'opened' : 'opened-no-number';
}
