// Money in integer paise. Nothing in here uses floating-point arithmetic on amounts: values are parsed from text digits,
// and multiplications and divisions run on BigInt, so ₹1,538.46 is always 153846 and a split always adds up exactly.
// Rounding is always chosen by the caller (half_up, half_even, floor, ceil); nothing rounds silently.
'use strict';

class MoneyError extends Error { constructor(message) { super(message); this.name = 'MoneyError'; } }
const MODES = ['half_up', 'half_even', 'floor', 'ceil'];
const bad = message => { throw new MoneyError(message); };
const safe = (big, what) => {
  if (big > BigInt(Number.MAX_SAFE_INTEGER) || big < -BigInt(Number.MAX_SAFE_INTEGER)) bad(what + ' is too large');
  return Number(big);
};
const isInt = v => Number.isSafeInteger(v);

// Rupees (a number or text such as "1,538.46") to paise. At most two decimal places; anything else is refused, never rounded.
function toPaise(rupees) {
  if (typeof rupees === 'number') {
    if (!Number.isFinite(rupees)) bad('Amount is not a number');
    const scaled = rupees * 100, whole = Math.round(scaled);
    if (Math.abs(scaled - whole) > 1e-6) bad('Amount cannot have more than 2 decimal places');
    if (!isInt(whole)) bad('Amount is too large');
    return whole === 0 ? 0 : whole;
  }
  const m = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(String(rupees ?? '').trim().replace(/,/g, ''));
  if (!m) bad('Amount must be a number with at most 2 decimal places');
  const paise = BigInt(m[2]) * 100n + BigInt((m[3] || '').padEnd(2, '0'));
  return safe(m[1] ? -paise : paise, 'Amount') || 0;
}

// Paise to a plain rupee string, always with two decimals: 153846 -> "1538.46".
function rupees(paise) {
  if (!isInt(paise)) bad('Paise must be a whole number');
  const neg = paise < 0, a = Math.abs(paise);
  return (neg ? '-' : '') + Math.floor(a / 100) + '.' + String(a % 100).padStart(2, '0');
}

// Paise to the Indian format: 12345678 -> "₹1,23,456.78".
function formatINR(paise) {
  const r = rupees(paise), neg = r.startsWith('-'), [whole, frac] = r.replace('-', '').split('.');
  const last3 = whole.slice(-3), rest = whole.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return (neg ? '-' : '') + '₹' + (rest ? rest + ',' : '') + last3 + '.' + frac;
}

// num ÷ den on BigInts, rounded as asked. half_up rounds a .5 away from zero; half_even to the even neighbour.
function roundDiv(num, den, mode) {
  if (den === 0n) bad('Cannot divide by zero');
  if (!MODES.includes(mode)) bad('Unknown rounding mode: ' + mode);
  const neg = (num < 0n) !== (den < 0n) && num !== 0n;
  const n = num < 0n ? -num : num, d = den < 0n ? -den : den;
  let q = n / d;
  const r = n % d;
  if (r !== 0n) {
    if (mode === 'half_up' && 2n * r >= d) q += 1n;
    else if (mode === 'half_even' && (2n * r > d || (2n * r === d && q % 2n === 1n))) q += 1n;
    else if (mode === 'floor' && neg) q += 1n;   // the magnitude grows when flooring a negative
    else if (mode === 'ceil' && !neg) q += 1n;
  }
  return safe(neg ? -q : q, 'Result') || 0;
}

// (a × b) ÷ c on whole numbers, rounded once, as asked.
function mulDivRound(a, b, c, mode = 'half_up') {
  if (![a, b, c].every(isInt)) bad('mulDivRound needs whole numbers');
  return roundDiv(BigInt(a) * BigInt(b), BigInt(c), mode);
}

// (n1 × n2 × …) ÷ (d1 × d2 × …), rounded ONCE at the end: for chains such as principal × rate × days ÷ (100 × 365).
function mulManyDivRound(numerators, denominators, mode = 'half_up') {
  if (![...numerators, ...denominators].every(isInt)) bad('mulManyDivRound needs whole numbers');
  return roundDiv(numerators.reduce((t, v) => t * BigInt(v), 1n), denominators.reduce((t, v) => t * BigInt(v), 1n), mode);
}

// A percentage with at most two decimals ("3", 2.5, "12.75") as basis points: 3 -> 300.
const toBasisPoints = pct => toPaise(pct);

// pct percent of an amount in paise, rounded as asked.
const percentOf = (paise, pct, mode = 'half_up') => mulDivRound(paise, toBasisPoints(pct), 10000, mode);

// Share a total among n equal parts so the parts add up exactly. The leftover paise (fewer than n) go one each to the
// first (or last) parts: ₹20,000 ÷ 13 is 2 shares of ₹1,538.47 and 11 of ₹1,538.46.
function splitEqual(totalPaise, n, { remainder = 'first' } = {}) {
  if (!isInt(totalPaise) || totalPaise < 0) bad('The total must be a whole number of paise, not negative');
  if (!isInt(n) || n < 1) bad('Split among at least one part');
  if (!['first', 'last'].includes(remainder)) bad('remainder must be first or last');
  const base = Math.floor(totalPaise / n), left = totalPaise - base * n, out = new Array(n).fill(base);
  for (let i = 0; i < left; i++) out[remainder === 'first' ? i : n - 1 - i] += 1;
  return out;
}

// Share a total in proportion to whole-number weights (the largest-remainder method), so the parts add up exactly.
// Ties on the leftover go to the lower position.
function allocateProportional(totalPaise, weights) {
  if (!isInt(totalPaise) || totalPaise < 0) bad('The total must be a whole number of paise, not negative');
  if (!Array.isArray(weights) || !weights.length || !weights.every(w => isInt(w) && w >= 0)) bad('Weights must be non-negative whole numbers');
  const sum = weights.reduce((t, w) => t + w, 0);
  if (sum === 0) bad('At least one weight must be above zero');
  const T = BigInt(totalPaise), S = BigInt(sum);
  const parts = weights.map((w, i) => ({ i, floor: (T * BigInt(w)) / S, rem: (T * BigInt(w)) % S }));
  let left = totalPaise - parts.reduce((t, p) => t + Number(p.floor), 0);
  const order = [...parts].sort((a, b) => (a.rem === b.rem ? a.i - b.i : a.rem > b.rem ? -1 : 1));
  const out = parts.map(p => Number(p.floor));
  for (const p of order) { if (left <= 0) break; out[p.i] += 1; left -= 1; }
  return out;
}

const sum = list => list.reduce((t, v) => t + v, 0);

module.exports = { MoneyError, MODES, toPaise, rupees, formatINR, roundDiv, mulDivRound, mulManyDivRound, toBasisPoints, percentOf, splitEqual, allocateProportional, sum };
