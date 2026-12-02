// A number box that takes a sum: type "=188*3.5" (or "= 2500 + 300") and the box becomes 658 when you leave it or press Enter. Only + - * / x ( ) and numbers are read: nothing is run.
export function evalFormula(text) {
  const s = String(text == null ? '' : text).trim();
  if (!s.startsWith('=')) return null;
  const src = s.slice(1).replace(/,/g, '').replace(/[×xX]/g, '*').replace(/÷/g, '/').replace(/\s+/g, '');
  if (!src) return null;
  let i = 0;
  const peek = () => src[i];
  function number() {
    const m = /^\d*\.?\d+|^\d+\.?/.exec(src.slice(i));
    if (!m) throw new Error('number');
    i += m[0].length; return Number(m[0]);
  }
  function atom() {
    if (peek() === '(') { i++; const v = expr(); if (peek() !== ')') throw new Error('close'); i++; return v; }
    if (peek() === '-') { i++; return -atom(); }
    if (peek() === '+') { i++; return atom(); }
    return number();
  }
  function term() { let v = atom(); while (peek() === '*' || peek() === '/') { const op = src[i++], r = atom(); v = op === '*' ? v * r : v / r; } return v; }
  function expr() { let v = term(); while (peek() === '+' || peek() === '-') { const op = src[i++], r = term(); v = op === '+' ? v + r : v - r; } return v; }
  try {
    const v = expr();
    if (i !== src.length || !Number.isFinite(v)) return null;
    const r = Math.round(v * 1000) / 1000;
    return String(r);
  } catch (e) { return null; }
}

// Every number box of the screens takes a sum, without each screen having to know: when a box is left (or Enter is pressed) holding "=...", it is replaced by the result and the
// screen is told as if it was typed. Passwords and search boxes are left alone.
export function installFormulaBoxes(doc = document) {
  const set = (el, value) => {
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set;
    setter.call(el, value); el.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const work = e => {
    const el = e.target;
    if (!el || el.tagName !== 'INPUT' || ['password', 'search', 'email', 'checkbox', 'radio', 'file', 'date', 'time'].includes(el.type) || el.dataset.noCalc !== undefined) return;
    if (e.type === 'keydown' && e.key !== 'Enter') return;
    const r = evalFormula(el.value);
    if (r !== null) set(el, r);
  };
  doc.addEventListener('focusout', work, true);
  doc.addEventListener('keydown', work, true);
}
