// Printing a screen (window.print on a list, the day sheet, stock, a report page): the page is fitted to the paper so nothing is cut at the left, right or top.
// Before printing, the screen's content is measured at the paper's width: upright when it fits, sideways when it is wider, and shrunk only when it is wider
// still. Margins are at least 10 mm all round. A bill or Patti screen (it sets its own page: usePrintPage) is left exactly as it is.
const MM = 96 / 25.4, UPRIGHT = 182, SIDEWAYS = 265;   // A4/Letter printable width, less 10-12 mm margins and 8 mm spare
let style = null, zoomed = null;

function widestAt(main, px) {
  const before = [main.style.width, main.style.padding, main.style.boxSizing];   // measured as printed: no screen padding around it
  main.style.width = px + 'px'; main.style.padding = '0'; main.style.boxSizing = 'border-box';
  let w = main.scrollWidth;
  main.querySelectorAll('table, .scroll, .panel').forEach(el => { w = Math.max(w, el.scrollWidth); });
  [main.style.width, main.style.padding, main.style.boxSizing] = before;
  return w;
}

export function fitForPrint(doc = document) {
  undoFit(doc);
  if (doc.querySelector('style[data-print-page]')) return null;   // a bill or Patti: its own page and place on the paper
  const main = doc.querySelector('main');
  if (!main || main.querySelector('.vinvoice, .vpatti, .vi-bulk, .vp-bulk')) return null;   // bills and Pattis print on the small paper's place, as set for them
  const up = UPRIGHT * MM, side = SIDEWAYS * MM, w = widestAt(main, up);
  const sideways = w > up + 1, zoom = w > side + 1 ? side / w : 1;
  style = doc.createElement('style');
  style.setAttribute('data-print-fit', '');
  style.textContent = `@media print{@page{${sideways ? 'size:landscape;' : ''}margin:12mm 10mm}main{width:${zoom < 1 ? w : (sideways ? SIDEWAYS : UPRIGHT) * MM}px!important;max-width:none!important;padding:0!important;box-sizing:border-box!important;margin:${zoom < 1 ? '0' : '0 auto'}!important}`
    + `main .scroll{overflow:visible!important}${zoom < 1 ? `main{zoom:${zoom.toFixed(3)}}` : ''}}`;
  doc.head.appendChild(style);
  zoomed = { sideways, zoom };
  return zoomed;
}
export function undoFit() { if (style) style.remove(); style = null; zoomed = null; }

export function installPrintFit(win = window) {
  win.addEventListener('beforeprint', () => fitForPrint(win.document));
  win.addEventListener('afterprint', () => undoFit(win.document));
}
