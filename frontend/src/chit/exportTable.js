// Print, PDF and Excel for any table in the Chit menu. A table is { title, subtitle, columns: [{ label, money, num }], rows: [[value…]], foot: [value…] }: money
// columns hold paise (shown as ₹, saved to Excel as numbers), num columns plain numbers, the rest text. The built-in PDF font has no Tamil letters (and no ₹, which
// prints as "Rs."), so a table with Tamil text is saved as PDF through the browser's print window (Save as PDF), which keeps every letter.
import { paiseINR } from './shared.js';

let business = '';
export const setBusiness = name => { business = name || ''; };
export const getBusiness = () => business;
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const cellText = (col, v) => (v == null || v === '' ? '' : col.money ? paiseINR(v) : String(v));
export const fileBase = (title, today = new Date().toISOString().slice(0, 10)) => `${String(title).replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'report'}-${today}`;
export const needsBrowserPdf = t => [t.title, t.subtitle, ...(t.letterhead ? Object.entries(t.letterhead).filter(([k]) => k !== 'logo').map(([, v]) => v) : []), ...t.rows.flat(), ...(t.foot || [])].some(v => typeof v === 'string' && /[^\x20-\x7E₹−–·…]/.test(v));

const STYLE = `body{font-family:system-ui,"Noto Sans Tamil",sans-serif;color:#0F172A;margin:24px}h1{font-size:18px;margin:0}h2{font-size:15px;margin:4px 0 2px}.sub{color:#64748B;font-size:13px}
table{border-collapse:collapse;width:100%;margin-top:12px;font-size:13px;border:1px solid #94A3B8}th,td{border:1px solid #CBD5E1;padding:7px 10px;text-align:left;vertical-align:middle}th{background:#F1F5F9;font-weight:700;font-size:13px}thead{display:table-header-group}tfoot{display:table-row-group}tfoot td{font-weight:700;background:#F1F5F9;border-top:2px solid #0F172A}tr{break-inside:avoid}tbody tr:nth-child(even) td{background:#F8FAFC}td.r,th.r{text-align:right}td.c,th.c{text-align:center;width:48px}td.n,th.n{white-space:nowrap}tfoot td{font-weight:700;background:#F1F5F9;border-top:2px solid #0F172A}
.lh{display:flex;align-items:center;gap:14px;border-bottom:2px solid #0F172A;padding-bottom:8px;margin-bottom:10px}.lh img{width:64px;height:64px;object-fit:contain}.lh .lt{flex:1;text-align:center}.lh .bl{font-size:12px}.lh .nm{font-size:22px;font-weight:700;margin:2px 0}.lh .en{font-size:14px;font-weight:700}.lh .ln{font-size:12px;color:#334155}.lh .sp{width:64px}.rt{display:flex;justify-content:space-between;align-items:baseline;gap:12px}.rt h2{margin:0}
@media print{@page{margin:12mm 10mm}body{margin:0 auto}button{display:none}}
@media screen{html{padding:16px}}
*{-webkit-print-color-adjust:exact;print-color-adjust:exact}tbody tr.vrow-high td{background:#FEE2E2;color:#B91C1C}tbody tr.vrow-high td:first-child{font-weight:700;color:#B91C1C;box-shadow:inset 4px 0 0 #B91C1C}`;
// A row to act on now (rowClass 'vrow-high', e.g. a HIGH alert): red on the page and on paper.
// Every printed report table: the rows at 14px, the headings and the date line at 12px ("12/14").
// A wide report printed big (opts.big, the Vegetables arrival reports): A4 sideways, tighter cells, the rows at 14px and the headings and date line at 12px, so
// many columns fit the paper without Chrome shrinking the letters.
// Sideways on the paper the printer has (not forced to A4): on narrower paper (Letter) an A4 page was centred and both sides were cut off.
// A report printed upright (opts.portrait, e.g. a customer's or farmer's statement): portrait on the printer's paper, the cells a little tighter so the columns fit.
const PORTRAIT = '@page{size:portrait;margin:12mm 10mm}th,td{padding:4px 5px}td,th,.sub{font-size:13px}';   // every printed report is set in 13 px
// Every printed report is portrait: a sideways page printed on both sides came out head down on its back (the printer turns it on the long edge). A wide report (big) is set tighter and, if still wider, shrunk to fit.
const BIGP = '@page{size:portrait;margin:12mm 10mm}th,td{padding:3px 4px}td,th,.sub{font-size:13px}';
// A table wider than the paper (long names, many amounts that never break) was cut off at the right edge. The page is laid out at the paper's
// printable width (the narrower of A4 and Letter, less the margins: 190 mm upright, 259 mm sideways) and, when a table is still wider, the whole page is shrunk
// to fit. (Laid out at A4's 277 mm sideways, Letter paper cut the left side off.)
// The page is laid out a little narrower than the paper allows and centred (8 mm spare in all), so a printer that cannot print right up to the margin, or a print
// window set to other margins, no longer cuts off the left edge (the first letters of each name were lost on A4).
const FIT = 'function fitWidth(mm){mm-=16;var pw=mm*96/25.4,b=document.body,st=b.style;st.margin="0 auto";st.width=pw+"px";st.zoom="";var tb=[].slice.call(document.querySelectorAll("table")),cells=[].slice.call(document.querySelectorAll("th,td"));cells.forEach(function(c){if(!c.dataset.fs){c.dataset.fs=parseFloat(getComputedStyle(c).fontSize);c.dataset.pd=parseFloat(getComputedStyle(c).paddingLeft)}});var wide=function(){var w=0;tb.forEach(function(t){t.style.width="auto";w=Math.max(w,t.getBoundingClientRect().width);t.style.width=""});return w},k=1,set=function(){cells.forEach(function(c){c.style.paddingLeft=c.style.paddingRight=Math.max(2,c.dataset.pd*k)+"px"})};set();while(wide()>pw&&k>0){k-=0.1;set()}var w=wide();if(w>pw){st.width=w+"px";st.margin="0 auto";st.zoom=(pw/w).toFixed(3)}}'
// A page in a new window, printed straight away (the window offers Save as PDF too).
// Every printed page fits the paper's width (A4 or Letter, 10-12 mm margins and 8 mm spare): sideways when the report asks for it (big, or its own @page says
// landscape), upright otherwise; a page still wider is shrunk to fit, so nothing is cut off at the left or right.
// The printed reports' own look, for showing a report on screen as it will print (an iframe preview).
export const REPORT_STYLE = STYLE;
export function printPage(title, bodyHtml, opts = {}) {
  const landscape = false;   // always upright (see BIGP): the back of a two-sided sheet is then the same way up as the front
  const w = window.open('', '_blank');
  if (!w) { alert('Allow pop-ups for this site to print.'); return; }
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Sans+Tamil:wght@400;700&display=swap"><style>${STYLE}${opts.portrait ? PORTRAIT : opts.big ? BIGP : ''}</style></head><body>${bodyHtml}<style>@page{size:portrait;margin:12mm}</style><script>${FIT}window.onload=()=>{(document.fonts?document.fonts.ready:Promise.resolve()).then(()=>{fitWidth(${landscape ? 273 : 186});window.print();})};window.onbeforeprint=()=>{fitWidth(${landscape ? 273 : 186})}<\/script></body></html>`);
  w.document.close();
}
// A shop letterhead, as on the bill (t.letterhead: { logo, blessing, name, nameTa, tagline, taglineTa, shopNo, address, phone, proprietor }), then the title and date line.
const letterheadHtml = (h, t) => {
  const line = [h.shopNo ? `Shop No. ${h.shopNo}` : '', h.address].filter(Boolean).join(', ');
  return `<div class="lh">${h.logo ? `<img src="${esc(h.logo)}" alt="">` : '<div class="sp"></div>'}<div class="lt">${h.blessing ? `<div class="bl">${esc(h.blessing)}</div>` : ''}<div class="nm">${esc(h.nameTa || h.name)}</div>
${h.nameTa && h.name ? `<div class="en">${esc(h.name)}</div>` : ''}${h.taglineTa ? `<div class="ln">${esc(h.taglineTa)}</div>` : ''}${h.tagline ? `<div class="ln">${esc(h.tagline)}</div>` : ''}${line ? `<div class="ln">${esc(line)}</div>` : ''}
${h.phone ? `<div class="ln">Mobile: ${esc(h.phone)}</div>` : ''}${h.proprietor ? `<div class="ln">Proprietor: <b>${esc(h.proprietor)}</b></div>` : ''}</div><div class="sp"></div></div>
<div class="rt"><h2>${esc(t.title)}</h2><div class="sub">${esc(t.subtitle || '')}</div></div>`;
};
// A column marked mark has its heading in yellow.
// bare: the table alone, for a page that has several under one heading.
export function tableHtml(t, bare = false) {
  // dropEmpty: a column empty on every row (and in the total) is left off the paper, so the rest print bigger.
  if (t.dropEmpty) { const keep = t.columns.map((c, i) => t.rows.some(r => r[i] != null && r[i] !== '') || (t.foot && t.foot[i] != null && t.foot[i] !== '')); if (keep.some(k => !k)) t = { ...t, columns: t.columns.filter((c, i) => keep[i]), rows: t.rows.map(r => r.filter((v, i) => keep[i])), foot: t.foot ? t.foot.filter((v, i) => keep[i]) : t.foot }; }
  // Amounts and numbers on the right, and they (and a column marked nowrap, e.g. a phone number) never break over two lines.
  // A column marked lines keeps the line breaks of its text (one item per line).
  const right = c => (c.center ? ' class="c n"' : c.money || c.num ? ' class="r n"' : c.lines ? ' style="white-space:pre"' : c.nowrap ? ' class="n"' : c.wide ? ` style="min-width:${t.wideMm || 42}mm"` : '');   // wide: a reason, given room (t.wideMm: less room, so a wide report keeps its size)
  return `${bare ? '' : t.letterhead ? letterheadHtml(t.letterhead, t) : `<h1>${esc(business)}</h1><h2>${esc(t.title)}</h2><div class="sub">${esc(t.subtitle || '')}</div>`}
<table><thead><tr>${t.columns.map(c => `<th${right(c).replace(' n"', '"').replace(' class="n"', '')}${c.mark ? ' style="background:#FDE68A"' : ''}>${esc(c.label)}</th>`).join('')}</tr></thead>
<tbody>${t.rows.map((r, k) => `<tr${t.rowClass && t.rowClass[k] ? ` class="${esc(t.rowClass[k])}"` : ''}>${t.columns.map((c, i) => { const tx = cellText(c, r[i]), cl = right(c); return `<td${cl || (/^\d{1,2}[-/]\d{1,2}[-/]\d{4}$/.test(String(tx)) ? ' class="n"' : '')}>${esc(tx)}</td>`; }).join('')}</tr>`).join('')}</tbody>
${t.foot ? `<tfoot><tr>${t.columns.map((c, i) => `<td${right(c)}>${esc(cellText(c, t.foot[i]))}</td>`).join('')}</tr></tfoot>` : ''}</table>`;
}
export const printTable = t => printPage(t.title, tableHtml(t), { big: !!t.big, portrait: !!t.portrait });

export async function pdfTable(t) {
  if (needsBrowserPdf(t)) { printTable(t); return 'print'; }
  const [{ jsPDF }, at] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const autoTable = typeof at.default === 'function' ? at.default : (at.default && at.default.default) || at.autoTable;
  const safe = s => String(s).replace(/₹/g, 'Rs. ').replace(/−/g, '-').replace(/[–·…]/g, '-');
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });   // upright, so the back of a two-sided sheet is the same way up
  let startY = 30;
  if (t.letterhead) {   // the shop's heading, centred, with its logo on the left (as on the bill)
    const h = t.letterhead, W = doc.internal.pageSize.getWidth(), mid = W / 2;
    if (h.logo && /^data:image\/(png|jpeg);base64,/.test(h.logo)) { try { doc.addImage(h.logo, h.logo.includes('png') ? 'PNG' : 'JPEG', 14, 8, 20, 20); } catch (e) { /* a logo that cannot be drawn is left off */ } }
    let y = 13; doc.setFontSize(16); doc.setFont(undefined, 'bold'); doc.text(safe(h.name || business), mid, y, { align: 'center' }); doc.setFont(undefined, 'normal'); doc.setFontSize(9);
    for (const x of [h.tagline, [h.shopNo ? 'Shop No. ' + h.shopNo : '', h.address].filter(Boolean).join(', '), h.phone ? 'Mobile: ' + h.phone : '', h.proprietor ? 'Proprietor: ' + h.proprietor : ''].filter(Boolean)) { y += 4.5; doc.text(safe(x), mid, y, { align: 'center' }); }
    y = Math.max(y, 28) + 3; doc.setLineWidth(0.5); doc.line(14, y, W - 14, y);
    y += 6; doc.setFontSize(12); doc.setFont(undefined, 'bold'); doc.text(safe(t.title), 14, y); doc.setFont(undefined, 'normal'); doc.setFontSize(9); doc.setTextColor(90); doc.text(safe(t.subtitle || ''), W - 14, y, { align: 'right' }); doc.setTextColor(0);
    startY = y + 4;
  } else {
    doc.setFontSize(14); doc.text(safe(business), 14, 15); doc.setFontSize(11); doc.text(safe(t.title), 14, 21);
    doc.setFontSize(9); doc.setTextColor(90); doc.text(safe(t.subtitle || ''), 14, 26); doc.setTextColor(0);
  }
  autoTable(doc, { startY, head: [t.columns.map(c => safe(c.label))], body: t.rows.map(r => t.columns.map((c, i) => safe(cellText(c, r[i])))),
    foot: t.foot ? [t.columns.map((c, i) => safe(cellText(c, t.foot[i])))] : undefined, showFoot: 'lastPage', styles: { fontSize: 10, cellPadding: t.columns.length > 7 ? 1 : 1.4 }, headStyles: { fillColor: [15, 81, 50], fontSize: 10 },
    footStyles: { fillColor: [241, 245, 249], textColor: 20, fontStyle: 'bold' },
    didParseCell: d => { if (d.section === 'body' && t.rowClass && t.rowClass[d.row.index] === 'vrow-high') { d.cell.styles.fillColor = [254, 226, 226]; d.cell.styles.textColor = [185, 28, 28]; if (d.column.index === 0) d.cell.styles.fontStyle = 'bold'; } }, columnStyles: Object.fromEntries(t.columns.map((c, i) => [i, c.money || c.num ? { halign: 'right' } : {}])) });
  doc.save(fileBase(t.title) + '.pdf');
  return 'pdf';
}

export function excelRows(t) {
  const cell = (c, v, bold) => (v == null || v === '' ? { value: '' } : c.money ? { value: v / 100, type: Number, format: '#,##0.00', ...(bold ? { fontWeight: 'bold' } : {}) }
    : c.num ? { value: Number(v), type: Number, ...(bold ? { fontWeight: 'bold' } : {}) } : { value: String(v), ...(bold ? { fontWeight: 'bold' } : {}) });
  return [t.columns.map(c => ({ value: c.label, fontWeight: 'bold' })), ...t.rows.map(r => t.columns.map((c, i) => cell(c, r[i]))), ...(t.foot ? [t.columns.map((c, i) => cell(c, t.foot[i], true))] : [])];
}
export async function excelTable(t) {
  const { default: writeExcelFile } = await import('write-excel-file/browser');
  await writeExcelFile(excelRows(t), { sheet: String(t.title).slice(0, 30).replace(/[\\/?*[\]:]/g, ' ') }).toFile(fileBase(t.title) + '.xlsx');
}
