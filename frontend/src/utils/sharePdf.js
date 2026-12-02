// Send a paper on screen (a bill, a Patti) as a PDF on WhatsApp. The paper is drawn as it looks (Tamil and the rupee sign included) onto A4
// pages. On a phone (and browsers that can share files) the share sheet opens with the PDF, to pick WhatsApp and the chat. Elsewhere the PDF
// is saved, and WhatsApp opens on the party's number (when known) with the message, to attach the saved PDF.
export async function paperPdf(el, { landscape = false } = {}) {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas'), import('jspdf')]);
  // A paper kept only for printing (hidden on screen, like the Retail bill's) is shown off-screen, at a bill's width, while it is drawn.
  let hidden = el; while (hidden && getComputedStyle(hidden).display !== 'none') hidden = hidden.parentElement;
  const was = hidden ? hidden.getAttribute('style') : null;
  if (hidden) hidden.setAttribute('style', 'display:block;position:fixed;left:-10000px;top:0;width:820px');
  let canvas;
  try { canvas = await html2canvas(el, { scale: 2, backgroundColor: '#ffffff', useCORS: true, logging: false }); }
  finally { if (hidden) { if (was == null) hidden.removeAttribute('style'); else hidden.setAttribute('style', was); } }
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: landscape ? 'landscape' : 'portrait' });
  const pw = doc.internal.pageSize.getWidth(), ph = doc.internal.pageSize.getHeight(), m = 8, w = pw - 2 * m;
  const fullH = canvas.height * w / canvas.width;   // the paper's height at the page's width, in mm
  // A bill or a Patti is one page: a little taller than the page is shrunk to fit it, centred. Only a much longer paper goes on to more pages.
  if (fullH <= (ph - 2 * m) * 1.6) {
    const h = Math.min(fullH, ph - 2 * m), ww = h * canvas.width / canvas.height;
    doc.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', (pw - ww) / 2, m, ww, h);
    return doc.output('blob');
  }
  const pagePx = Math.floor(canvas.width * (ph - 2 * m) / w);   // the height of the paper that fits on one page, in canvas pixels
  for (let y = 0, n = 0; y < canvas.height; y += pagePx, n++) {
    const part = document.createElement('canvas'); part.width = canvas.width; part.height = Math.min(pagePx, canvas.height - y);
    part.getContext('2d').drawImage(canvas, 0, y, canvas.width, part.height, 0, 0, canvas.width, part.height);
    if (n) doc.addPage();
    doc.addImage(part.toDataURL('image/jpeg', 0.92), 'JPEG', m, m, w, part.height * w / canvas.width);
  }
  return doc.output('blob');
}

// The number for a WhatsApp link: digits only, with India's 91 in front of a 10-digit mobile.
export const waNumber = phone => { const d = String(phone || '').replace(/\D/g, '').replace(/^0+/, ''); return d.length === 10 ? '91' + d : d; };

export async function sharePdf({ el, fileName, text, phone, landscape }) {
  const blob = await paperPdf(el, { landscape });
  const file = new File([blob], fileName, { type: 'application/pdf' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: fileName, text }); return 'shared'; }
    catch (e) { if (e && e.name === 'AbortError') return 'cancelled'; }   // otherwise fall through to save and open WhatsApp
  }
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = fileName; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  const n = waNumber(phone);
  window.open((n ? `https://wa.me/${n}` : 'https://wa.me/') + '?text=' + encodeURIComponent(text || ''), '_blank', 'noopener');
  return 'saved';
}
