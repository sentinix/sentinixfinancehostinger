// Arrival register, By area: Print, PDF and Excel laid out as on the screen. One row per area: the area, then "N arrival(s) · N farmer(s): names" with the
// area's arrival lines in a table under it (Arrival, Farmer, Vegetable, Kg, Boxes, Buyer, Status), then the area's weight, value and boxes; the total at the foot.
// r = { title, subtitle, areas: [{ area, arrivals, farmers: [names], lines: [{ no, farmer, vegetable, kg, boxes, buyer, status }], kg, valuePaise, boxes }],
//       total: { kg, valuePaise, boxes }, labels: {...} } — kg as text ("42 kg"), boxes as numbers, value in paise.
import { paiseINR } from '../chit/shared.js';
import { printPage, getBusiness, fileBase, needsBrowserPdf } from '../chit/exportTable.js';

const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const EN = { area: 'Area', lines: 'Arrivals · farmers', weight: 'Weight', value: 'Value', boxes: 'Boxes', arrival: 'Arrival', farmer: 'Farmer', vegetable: 'Vegetable', kg: 'Kg',
  buyer: 'Buyer', status: 'Status', arrivals: 'arrival(s)', farmers: 'farmer(s)', total: 'Total', noArea: 'No area' };
const lab = r => ({ ...EN, ...(r.labels || {}) });
export const summaryText = (a, W) => `${a.arrivals} ${W.arrivals} · ${a.farmers.length} ${W.farmers}: ${a.farmers.join(', ')}`;

// The screen's look on paper: dark green headings with white capitals, the area's lines in their own bordered table, A4 sideways.
const STYLE = `.area{border-collapse:collapse;width:100%;margin-top:12px;font-size:13px;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.area>thead>tr>th{background:#1f6b3f;color:#fff;text-transform:uppercase;font-size:13px;letter-spacing:.3px;padding:8px 10px;text-align:left;border:0}
.area>thead>tr>th.r{text-align:right}
.area>tbody>tr{break-inside:auto}.area>tbody>tr>td{border:0;border-bottom:1px solid #c3d1c7;padding:10px;vertical-align:middle;background:none}
.area>tbody>tr>td.a{font-weight:700;white-space:nowrap}.area>tbody>tr>td.r{text-align:right;white-space:nowrap}
.area>tfoot td{font-weight:700;background:#e3ede6;border-top:2px solid #13211a;padding:8px 10px}.area>tfoot td.r{text-align:right;white-space:nowrap}
.sum{color:#3b4a41;font-size:13px;margin-bottom:4px}.sum b{color:#13211a}
.lines{border-collapse:collapse;width:100%;margin:0;font-size:13px;border:1px solid #c3d1c7}
.lines th{background:#1f6b3f;color:#fff;text-transform:uppercase;font-size:13px;padding:5px 8px;text-align:left;border:0;white-space:nowrap}
.lines td{padding:5px 8px;border:0;border-bottom:1px solid #dde6e0;white-space:nowrap;background:none}
.lines tr{break-inside:avoid}.lines tbody tr td{background:none}.lines .r{text-align:right}
@page{size:portrait;margin:10mm}`;   // upright (a sideways page came out head down on the back of a two-sided sheet)

export function areaHtml(r) {
  const W = lab(r);
  const lines = a => `<table class="lines"><thead><tr><th>${esc(W.arrival)}</th><th>${esc(W.farmer)}</th><th>${esc(W.vegetable)}</th><th class="r">${esc(W.kg)}</th><th class="r">${esc(W.boxes)}</th><th>${esc(W.buyer)}</th><th>${esc(W.status)}</th></tr></thead>
<tbody>${a.lines.map(l => `<tr><td><b>${esc(l.no)}</b></td><td>${esc(l.farmer)}</td><td>${esc(l.vegetable)}</td><td class="r">${esc(l.kg)}</td><td class="r">${esc(l.boxes || '')}</td><td>${esc(l.buyer || '–')}</td><td>${esc(l.status)}</td></tr>`).join('')}</tbody></table>`;
  return `<style>${STYLE}</style><h1>${esc(getBusiness())}</h1><h2>${esc(r.title)}</h2><div class="sub">${esc(r.subtitle || '')}</div>
<table class="area"><thead><tr><th>${esc(W.area)}</th><th>${esc(W.lines)}</th><th class="r">${esc(W.weight)}</th><th class="r">${esc(W.value)}</th><th class="r">${esc(W.boxes)}</th></tr></thead>
<tbody>${r.areas.map(a => `<tr><td class="a">${esc(a.area || W.noArea)}</td><td><div class="sum"><b>${esc(`${a.arrivals} ${W.arrivals}`)}</b> · ${esc(`${a.farmers.length} ${W.farmers}: ${a.farmers.join(', ')}`)}</div>${lines(a)}</td><td class="r">${esc(a.kg)}</td><td class="r">${esc(paiseINR(a.valuePaise))}</td><td class="r">${esc(a.boxes)}</td></tr>`).join('')}</tbody>
<tfoot><tr><td>${esc(W.total)}</td><td></td><td class="r">${esc(r.total.kg)}</td><td class="r">${esc(paiseINR(r.total.valuePaise))}</td><td class="r">${esc(r.total.boxes)}</td></tr></tfoot></table>`;
}
export const printArea = r => printPage(r.title, areaHtml(r));

// The text a PDF or the Tamil check looks at.
const texts = r => [r.title, r.subtitle, ...Object.values(lab(r)), ...r.areas.flatMap(a => [a.area, ...a.farmers, ...a.lines.flatMap(l => [l.no, l.farmer, l.vegetable, l.buyer, l.status])])];

// PDF: the same table, the area and its weight, value and boxes standing beside all of its lines. With Tamil letters it goes through the print window (Save as PDF).
export async function pdfArea(r) {
  if (needsBrowserPdf({ title: '', subtitle: '', rows: [texts(r)] })) { printArea(r); return 'print'; }
  const W = lab(r);
  const [{ jsPDF }, at] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const autoTable = typeof at.default === 'function' ? at.default : (at.default && at.default.default) || at.autoTable;
  const safe = s => String(s == null ? '' : s).replace(/₹/g, 'Rs. ').replace(/−/g, '-').replace(/[–·…]/g, '-');
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  doc.setFontSize(14); doc.text(safe(getBusiness()), 14, 15); doc.setFontSize(11); doc.text(safe(r.title), 14, 21);
  doc.setFontSize(9); doc.setTextColor(90); doc.text(safe(r.subtitle || ''), 14, 26); doc.setTextColor(0);
  const body = [];
  for (const a of r.areas) {
    const n = a.lines.length + 1, side = (v, extra = {}) => ({ content: safe(v), rowSpan: n, styles: { valign: 'middle', ...extra } });
    body.push([side(a.area || W.noArea, { fontStyle: 'bold' }), { content: safe(summaryText(a, W)), colSpan: 7, styles: { fontStyle: 'bold', fillColor: [240, 245, 241] } },
      side(a.kg, { halign: 'right' }), side(paiseINR(a.valuePaise), { halign: 'right' }), side(a.boxes, { halign: 'right' })]);
    for (const l of a.lines) body.push([{ content: safe(l.no), styles: { fontStyle: 'bold' } }, safe(l.farmer), safe(l.vegetable), { content: safe(l.kg), styles: { halign: 'right' } },
      { content: safe(l.boxes || ''), styles: { halign: 'right' } }, safe(l.buyer || '-'), safe(l.status)]);
  }
  const head = [W.area, W.arrival, W.farmer, W.vegetable, W.kg, W.boxes, W.buyer, W.status, W.weight, W.value, W.boxes].map(h => safe(h).toUpperCase());
  const right = { 4: { halign: 'right' }, 5: { halign: 'right' }, 8: { halign: 'right' }, 9: { halign: 'right' }, 10: { halign: 'right' } };
  autoTable(doc, { startY: 30, head: [head.map((h, i) => ({ content: h, styles: right[i] || {} }))], body,
    foot: [[{ content: safe(W.total) }, { content: '', colSpan: 7 }, { content: safe(r.total.kg), styles: { halign: 'right' } }, { content: safe(paiseINR(r.total.valuePaise)), styles: { halign: 'right' } }, { content: safe(r.total.boxes), styles: { halign: 'right' } }]],
    styles: { fontSize: 9, cellPadding: 1.4, lineColor: [195, 209, 199], lineWidth: 0.1 }, headStyles: { fillColor: [31, 107, 63], textColor: 255, fontSize: 8.5 },
    footStyles: { fillColor: [227, 237, 230], textColor: 20, fontStyle: 'bold' }, showFoot: 'lastPage' });
  doc.save(fileBase(r.title) + '.pdf');
  return 'pdf';
}

// Excel: the same order — each area's summary row (area, arrivals and farmers, weight, value, boxes) with its lines under it, and the total at the end.
export function areaExcelRows(r) {
  const W = lab(r), t = v => ({ value: v == null ? '' : String(v) }), b = v => ({ value: v == null ? '' : String(v), fontWeight: 'bold' });
  const num = (v, bold) => ({ value: Number(v) || 0, type: Number, ...(bold ? { fontWeight: 'bold' } : {}) });
  const money = (p, bold) => ({ value: (p || 0) / 100, type: Number, format: '#,##0.00', ...(bold ? { fontWeight: 'bold' } : {}) });
  const kgNum = s => Number(String(s).replace(/[^\d.-]/g, '')) || 0;
  const rows = [[W.area, W.lines, W.arrival, W.farmer, W.vegetable, W.kg, W.boxes, W.buyer, W.status, W.weight + ' (kg)', W.value, W.boxes].map(b)];
  for (const a of r.areas) {
    rows.push([b(a.area || W.noArea), b(summaryText(a, W)), t(''), t(''), t(''), t(''), t(''), t(''), t(''), num(kgNum(a.kg), true), money(a.valuePaise, true), num(a.boxes, true)]);
    for (const l of a.lines) rows.push([t(''), t(''), b(l.no), t(l.farmer), t(l.vegetable), num(kgNum(l.kg)), l.boxes ? num(l.boxes) : t(''), t(l.buyer || '–'), t(l.status), t(''), t(''), t('')]);
  }
  rows.push([b(W.total), t(''), t(''), t(''), t(''), t(''), t(''), t(''), t(''), num(kgNum(r.total.kg), true), money(r.total.valuePaise, true), num(r.total.boxes, true)]);
  return rows;
}
export async function excelArea(r) {
  const { default: writeExcelFile } = await import('write-excel-file/browser');
  await writeExcelFile(areaExcelRows(r), { sheet: String(r.title).slice(0, 30).replace(/[\\/?*[\]:]/g, ' ') }).toFile(fileBase(r.title) + '.xlsx');
}
