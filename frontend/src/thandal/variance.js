// Shortage and excess: what a receipt took above (excess) or below (shortage) its days x the daily amount.
// variance is + for an excess and - for a shortage, as the backend keeps it on every receipt and chit.
export const round2 = n => Math.round((Number(n) || 0) * 100) / 100;

// ₹1,200 or ₹1,200.50: whole rupees stay whole, paise are shown when there are any.
export const exact = n => {
  const v = round2(n), whole = Number.isInteger(v);
  return (v < 0 ? '−' : '') + '₹' + Math.abs(v).toLocaleString('en-IN', whole ? {} : { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

// 'Shortage ₹200', 'Excess ₹50' or '' when there is none.
export const varianceText = v => { const x = round2(v); return x < 0 ? `Shortage ${exact(-x)}` : x > 0 ? `Excess ${exact(x)}` : ''; };

// The amount typed for a row: the expected amount while nothing is typed; NaN when what is typed is not a positive amount.
export function amountOf(texts, key, expected) {
  const t = texts[key];
  if (t === undefined || String(t).trim() === '') return expected;
  const n = Number(t);
  return Number.isFinite(n) && n > 0 ? round2(n) : NaN;
}

// What a receipt shows: its shortage or excess. A payment that only cleared an earlier shortage (no days) shows none: it is not an excess.
export const receiptVarianceText = p => (p.days === 0 ? '' : varianceText(p.variance));
