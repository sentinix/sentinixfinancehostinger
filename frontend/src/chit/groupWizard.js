// New chit group: what is still missing on each step, the next free number, and the sums shown beside the form. Pure.
// The sums are the server's own (services/chitAuction.js figures): the dividend is shared by the group's months and comes off the same month's instalment.
import { parsePaise } from './shared.js';
import { blankGroup, datesProblem, minBidProblem } from './chitBook.js';
import { commissionOf } from './auctionRoom.js';
import { lateFeeProblem } from './lateFee.js';

export const freshGroup = () => ({ ...blankGroup(), auctionTime: '16:00', commissionPct: '3', bidStep: '2500', requireGuarantorBeforePayout: true });
export const VALUES = [100000, 200000, 500000, 700000, 1000000, 2500000, 5000000, 7500000, 10000000], MONTHS = [10, 20, 25, 40], SAMPLE_PCT = 20;

const wholeIn = (v, min, max) => { const n = Number(v); return String(v).trim() !== '' && Number.isInteger(n) && n >= min && n <= max; };
const numbers = groups => new Set(groups.map(g => g.number));
// What stops a step from being finished, or ''.
export function stepProblem(step, f, groups, L = en => en) {
  if (step === 1) {
    if (f.name.trim().length < 2) return L('Enter the group name', 'குழு பெயரை உள்ளிடவும்');
    if (!f.number.trim()) return L('Enter the group number', 'குழு எண்ணை உள்ளிடவும்');
    if (numbers(groups).has(f.number.trim())) return L(`The number ${f.number.trim()} is already used by another group`, `${f.number.trim()} என்ற எண் வேறு குழுவில் உள்ளது`);
    if (!parsePaise(f.value)) return L('Enter the chit value', 'சீட்டு மதிப்பை உள்ளிடவும்');
    if (!wholeIn(f.months, 1, 240)) return L('Enter the number of months (1 to 240)', 'மாதங்களின் எண்ணிக்கையை உள்ளிடவும் (1 முதல் 240)');
  }
  if (step === 2) {
    if (f.commissionPct.trim() && !/^\d{1,3}(\.\d{1,2})?$/.test(f.commissionPct.trim()) || commissionOf(100, f.commissionPct.trim() || 0) === null) return L('Enter the commission as a percentage, such as 5', 'கமிஷனை சதவீதமாக உள்ளிடவும், எ.கா. 5');
    const min = minBidProblem(f, L);
    if (min) return min;
    if (Number(f.bidStep) * 100 > parsePaise(f.value)) return L('The minimum raise cannot be more than the chit value', 'குறைந்தபட்ச உயர்வு சீட்டு மதிப்பை விட அதிகமாக இருக்க முடியாது');
    const late = lateFeeProblem(f, L);
    if (late) return late;
  }
  if (step === 3) {
    if (!/^[12]\d{3}-\d{2}-\d{2}$/.test(f.startDate)) return L('Choose the starting date', 'தொடங்கும் தேதியைத் தேர்ந்தெடுக்கவும்');
    if (!wholeIn(f.auctionDay, 1, 31)) return L('Enter the auction day of the month (1 to 31)', 'மாதத்தின் ஏல நாளை உள்ளிடவும் (1 முதல் 31)');
    return datesProblem(f, L);
  }
  return '';
}

// The number after the highest one in use, written the same way (GRP-104 -> GRP-105); '' when no group's number ends in digits. Next rounds (-R2) are left out.
export function nextNumber(groups) {
  let best = null;
  for (const g of groups) { const m = /^(.*?)(\d{1,9})$/.exec(g.number); if (m && !/-R\d+$/.test(g.number) && (!best || Number(m[2]) > Number(best[2]))) best = m; }
  const next = best ? best[1] + String(Number(best[2]) + 1).padStart(best[2].length, '0') : '';
  return next.length <= 20 && !numbers(groups).has(next) ? next : '';
}

// The sums of the group as filled in so far, in paise; null until there is a value and a number of months. sample: an auction at SAMPLE_PCT of the value, null when that is below the commission.
export function preview(f) {
  const value = parsePaise(f.value), months = Number(f.months);
  if (!value || !wholeIn(f.months, 1, 240)) return null;
  const base = Math.floor(value / months), commission = f.commissionPct.trim() ? commissionOf(value, f.commissionPct) : null, bid = Math.round(value * SAMPLE_PCT / 100), floor = Math.max(commission || 0, (f.minBid !== null && parsePaise(f.minBid)) || 0) || commission;
  const dividend = commission !== null && bid >= floor ? Math.floor((bid - commission) / months) : null;
  return { value, months, base, uneven: value - base * months, commission, floor, allCommission: commission === null ? null : commission * months, sample: dividend === null ? null : { bid, dividend, pays: base - dividend, gets: value - bid } };
}
