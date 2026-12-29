// One month's auction in a simple Chit group: the figures worked out from the group and what was entered, and the checks on what the browser sends. Pure (no database).
// The same sums as the chit calculator the owner uses: commission = chit value × commission %; difference = auction − commission; dividend = difference ÷ the group's number of
// months (the months, not the number of members); net payable to the winner = chit value − auction; each member pays chit value ÷ months − dividend. All in integer paise.
'use strict';
const { toPaise, toBasisPoints, mulDivRound } = require('./money');
const { isDate } = require('./chitBook');

// held: the company takes the auction in the winner's name, so the amount may be below the commission. There is then no dividend, and the commission is only what the
// auction amount covers, so commission + dividends + net payable is still the chit value.
// { valuePaise, months, auctionPaise, commissionBp, held? } -> the figures, or { error } when the auction cannot be worked out.
function figures({ valuePaise, months, auctionPaise, commissionBp, held = false }) {
  if (!(valuePaise > 0) || !(months >= 1)) return { error: 'The group needs a chit value and a number of months' };
  if (!Number.isSafeInteger(auctionPaise) || auctionPaise <= 0) return { error: 'Enter the auction amount' };
  if (auctionPaise > valuePaise) return { error: 'The auction amount cannot be more than the chit value' };
  if (!Number.isInteger(commissionBp) || commissionBp < 0 || commissionBp > 10000) return { error: 'The commission must be between 0 and 100 %' };
  const fullPaise = mulDivRound(valuePaise, commissionBp, 10000, 'half_up'), commissionPaise = held ? Math.min(fullPaise, auctionPaise) : fullPaise;
  const differencePaise = auctionPaise - commissionPaise;
  if (differencePaise < 0) return { error: 'The auction amount is less than the commission' };
  const dividendPaise = Math.floor(differencePaise / months), baseShare = Math.floor(valuePaise / months);
  return {
    commissionPaise, differencePaise, dividendPaise,
    leftoverPaise: differencePaise - dividendPaise * months,       // what does not divide evenly by the months, shown and not given to anyone
    netPayablePaise: valuePaise - auctionPaise,                    // what the winner receives
    contributionPaise: baseShare - dividendPaise                  // what each member pays this month
  };
}

// The calculator's other figures for an auction in `month` of a group of `months` months:
// - chit amount = chit value − commission (what the group would pay out with no discount);
// - interest rate (per month, in hundredths of a percent) = difference ÷ net payable ÷ the months still to run after this one. For ₹10,00,000, 10 months, 3 %, auction ₹1,00,000
//   in month 2: 70,000 ÷ 9,00,000 ÷ 8 = 0.97 %. None in the last month (nothing left to pay back over) or when the winner gets nothing.
function extraFigures(f, { valuePaise, months, month }) {
  const remaining = months - month, chitAmountPaise = valuePaise - f.commissionPaise;
  const interestHundredths = f.type === 'company' ? null : f.type === 'last' ? (f.interestBp || 0)
    : remaining >= 1 && f.netPayablePaise > 0 ? Math.round((f.differencePaise * 10000) / (f.netPayablePaise * remaining)) : null;
  return { chitAmountPaise, remainingMonths: Math.max(0, remaining), interestHundredths };
}

// A month can have more than one winner (more than one auction and payout), but the dividend comes from ONE auction only: the first one recorded in the month
// that stands (a reversed one is skipped, so the next winner's auction takes its place). The other winners' discount after commission is not shared: the company
// keeps it as income (extraWinnersPaise).
const recordedOrder = (a, b) => new Date(a.createdAt || 0) - new Date(b.createdAt || 0);
function dividendAuction(auctions = []) { return auctions.filter(a => a.status !== 'reversed').sort(recordedOrder)[0] || null; }
// Income from the extra winners: for every standing auction that does not set its month's dividend, its difference after commission, less the part left over and the
// last-month interest (both counted as income already). auctions: any list, of one group or many.
function extraWinnersPaise(auctions = []) {
  const byMonth = new Map();
  for (const a of auctions.filter(x => x.status !== 'reversed')) { const k = `${a.groupId || ''}|${a.month}`; byMonth.set(k, [...(byMonth.get(k) || []), a]); }
  let t = 0;
  for (const list of byMonth.values()) { const first = dividendAuction(list); for (const a of list) if (a !== first) t += Math.max(0, (a.differencePaise || 0) - (a.leftoverPaise || 0) - (a.interestPaise || 0)); }
  return t;
}

// What each member owes in a month: the chit value ÷ months, less the dividend of the month's first standing auction (see dividendAuction). A month with no auction
// (the last month, for one) owes the full share. Never below nothing.
function monthDue({ valuePaise, months }, auctions = []) {
  const basePaise = Math.floor(valuePaise / months), first = dividendAuction(auctions);
  const dividendsPaise = first ? first.dividendPaise : 0;
  return { basePaise, dividendsPaise, dividendFromId: first ? first.id : '', dividendFromName: first ? first.winnerName || '' : '',
    winners: auctions.filter(a => a.status !== 'reversed').length, duePaise: Math.max(0, basePaise - dividendsPaise) };
}

// What each member has paid for the month against what they owe: balance > 0 is excess, < 0 is shortage. members: [{ id, name, phone, spare? }] (a spare place owes nothing); paid: { memberId: paise } for those
// with any entry.
function collection(members, duePaise, paid = {}) {
  const rows = members.map(m => {
    const entered = Object.prototype.hasOwnProperty.call(paid, m.id), paidPaise = entered ? paid[m.id] : 0;
    const owed = m.spare ? 0 : duePaise;   // a spare place owes nothing this month
    return { memberId: m.id, name: m.name, phone: m.phone, entered, paidPaise, duePaise: owed, spare: !!m.spare, balancePaise: paidPaise - owed };
  });
  const sum = f => rows.reduce((t, r) => t + f(r), 0);
  return {
    rows,
    totals: {
      duePaise: sum(r => r.duePaise), paidPaise: sum(r => r.paidPaise),
      excessPaise: sum(r => Math.max(0, r.balancePaise)), shortagePaise: sum(r => Math.max(0, -r.balancePaise)), balancePaise: sum(r => r.balancePaise)
    }
  };
}

// The figures of any kind of month. type 'auction': as figures() above. 'company': a company chit month with no auction: the company takes the full chit value, no
// commission, no dividend, every member pays the full share. 'last': the last month with no auction: the winner gets the chit value less the commission % and the
// interest % entered; the interest is kept by the company as income (like the commission), so there is no dividend and every member pays the full share.
function figuresFor({ type = 'auction', valuePaise, months, auctionPaise = 0, commissionBp = 0, interestBp = 0, held = false }) {
  if (!(valuePaise > 0) || !(months >= 1)) return { error: 'The group needs a chit value and a number of months' };
  if (type === 'company') return { auctionPaise: 0, commissionPaise: 0, interestPaise: 0, differencePaise: 0, dividendPaise: 0, leftoverPaise: 0, netPayablePaise: valuePaise, contributionPaise: Math.floor(valuePaise / months) };
  if (type === 'last') {
    if (!Number.isInteger(interestBp) || interestBp < 0 || interestBp > 10000) return { error: 'The interest must be between 0 and 100 %' };
    if (!Number.isInteger(commissionBp) || commissionBp < 0 || commissionBp > 10000) return { error: 'The commission must be between 0 and 100 %' };
    const commissionPaise = mulDivRound(valuePaise, commissionBp, 10000, 'half_up'), interestPaise = mulDivRound(valuePaise, interestBp, 10000, 'half_up'), total = commissionPaise + interestPaise;
    if (total > valuePaise) return { error: 'The commission and interest together cannot be more than the chit value' };
    return { auctionPaise: total, commissionPaise, interestPaise, differencePaise: interestPaise, dividendPaise: 0, leftoverPaise: 0,
      netPayablePaise: valuePaise - total, contributionPaise: Math.floor(valuePaise / months) };
  }
  const f = figures({ valuePaise, months, auctionPaise, commissionBp, held });
  return f.error ? f : { auctionPaise, interestPaise: 0, ...f };
}

// body: { type?, month, memberId, amount (₹, an auction), commissionPct, interestPct (the last month), date }. `group` has months and valuePaise. Answers { value, errors }:
// value carries the worked-out figures too. A group's own minimum bid (minBidPaise) holds for a member's auction, not for one taken by the company (held).
const minBidText = p => `The auction amount is less than this group's minimum bid, ₹${(p / 100).toLocaleString('en-IN')}`;
function readAuction(body = {}, group, held = false) {
  const b = body || {}, errors = [], type = ['company', 'last'].includes(b.type) ? b.type : 'auction';
  const month = Number(b.month);
  if (!Number.isInteger(month) || month < 1) errors.push('Choose the month');
  else if (month > group.months) errors.push(`This group runs for ${group.months} months, so there is no auction after month ${group.months}`);
  else if (type === 'last' && month !== group.months) errors.push(`"Last month" is only for month ${group.months}`);
  const memberId = String(b.memberId || '').trim();
  if (!memberId) errors.push('Choose the winner');
  let auctionPaise = 0, commissionBp = 0, interestBp = 0;
  if (type === 'auction') { try { auctionPaise = toPaise(b.amount); } catch (e) { errors.push('Enter the auction amount as an amount of money'); } }
  if (type !== 'company') { try { commissionBp = toBasisPoints(b.commissionPct === '' || b.commissionPct == null ? 0 : b.commissionPct); } catch (e) { errors.push('Enter the commission as a percentage (up to two decimals)'); } }
  if (type === 'last') { try { interestBp = toBasisPoints(b.interestPct === '' || b.interestPct == null ? 0 : b.interestPct); } catch (e) { errors.push('Enter the interest as a percentage (up to two decimals)'); } }
  const date = String(b.date || '').trim();
  if (date && !isDate(date)) errors.push('The auction date is not a valid date');
  let f = {};
  if (!errors.length) { f = figuresFor({ type, valuePaise: group.valuePaise, months: group.months, auctionPaise, commissionBp, interestBp, held }); if (f.error) errors.push(f.error);
    else if (type === 'auction' && !held && auctionPaise < (group.minBidPaise || 0)) errors.push(minBidText(group.minBidPaise)); }
  return { value: { type, month, memberId, commissionBp, interestBp, date, ...(f.error ? { auctionPaise } : f) }, errors };
}

// The bids of a bidding room sent with its auction: [{ memberId, amount (₹), at }], each above the one before, the last one the winner's and the auction amount.
// names: { memberId: name } of the group. stepPaise: the group's minimum raise (none: any higher bid). Answers { bids, error }.
const MAX_BIDS = 500;
function readBids(list, { memberId, auctionPaise, commissionPaise }, names, stepPaise = 0, minPaise = 0) {
  if (!Array.isArray(list) || !list.length) return { bids: undefined, error: '' };
  if (list.length > MAX_BIDS) return { bids: undefined, error: `At most ${MAX_BIDS} bids can be kept with an auction` };
  const bids = [];
  for (const x of list) {
    let amountPaise = 0;
    try { amountPaise = toPaise(x && x.amount); } catch (e) { return { bids: undefined, error: 'A bid is not an amount of money' }; }
    const id = String((x && x.memberId) || ''), at = new Date((x && x.at) || NaN);
    if (!names[id]) return { bids: undefined, error: 'Every bid must be from a member of this group' };
    if (bids.length ? amountPaise <= bids[bids.length - 1].amountPaise : amountPaise < Math.max(commissionPaise, minPaise || 0)) return { bids: undefined, error: 'Each bid must be higher than the one before, and the first at least the minimum bid' };
    if (bids.length && amountPaise - bids[bids.length - 1].amountPaise < (stepPaise || 0)) return { bids: undefined, error: `Each bid must be at least ₹${stepPaise / 100} more than the one before` };
    bids.push({ memberId: id, name: names[id], amountPaise, at: Number.isNaN(at.getTime()) ? undefined : at });
  }
  const last = bids[bids.length - 1];
  if (last.memberId !== memberId || last.amountPaise !== auctionPaise) return { bids: undefined, error: 'The highest bid must be the winner\'s and the auction amount' };
  return { bids, error: '' };
}

module.exports = { minBidText, readBids, dividendAuction, extraWinnersPaise, figures, figuresFor, extraFigures, monthDue, collection, readAuction };
