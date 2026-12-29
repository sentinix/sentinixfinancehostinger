import { useEffect, useLayoutEffect, useRef, useState } from 'react';

const PAGE = '@page{size:A4 portrait;margin:12mm}', PAPER = 794;   // PAPER: A4's width in screen pixels

// A4 sheets shown over the screen (.mpb-root) with only the sheets going to the printer: used by the printed passbook and the customer statement. fileName: the name the browser offers
// for the PDF. Answers the box's ref and the zoom that fits the sheet to a phone; the print is always full size.
export default function usePrintSheet({ fileName, onClose }) {
  const box = useRef(null), close = useRef(onClose), [zoom, setZoom] = useState(1);
  close.current = onClose;
  // The paper's own page and margins (a style with data-print-page also keeps utils/printFit.js away), and the page behind left out of the print.
  useEffect(() => {
    const s = document.createElement('style'), back = document.activeElement;
    s.setAttribute('data-print-page', 'A4 portrait'); s.textContent = PAGE;
    document.head.appendChild(s); document.body.classList.add('mpb-open'); box.current?.focus();
    const key = e => e.key === 'Escape' && close.current();
    window.addEventListener('keydown', key);
    return () => { s.remove(); document.body.classList.remove('mpb-open'); window.removeEventListener('keydown', key); back?.focus?.(); };
  }, []);
  // The file name the browser offers for the PDF is the page's title.
  useEffect(() => { if (!fileName) return undefined; const was = document.title; document.title = fileName.replace(/[\\/:*?"<>|]+/g, '-'); return () => { document.title = was; }; }, [fileName]);
  useLayoutEffect(() => {
    const fit = () => box.current && setZoom(Math.min(1, (box.current.clientWidth - 24) / PAPER));
    fit(); window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);
  return { box, zoom };
}
