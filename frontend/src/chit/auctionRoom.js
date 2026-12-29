// The bidding room: which month it runs for, who can bid, and the checks on a bid. Pure, but for the bids of a room still open, which are kept on this device so a
// reload or a closed window loses nothing. The figures (commission, dividend, net payable) always come from the server.
import { auctionPath, heldIn } from './chitBook.js';
import { paiseINR, parsePaise } from './shared.js';

export const roomPath = (id, month) => auctionPath(id, month) + '&room=1';
// The month asked for when it has no auction yet, else the first month without one; 0 when every month has its auction.
export function roomMonth(data, month) {
  const open = data.months.filter(m => !heldIn(m).length), asked = open.find(m => m.month === Number(month));
  return asked ? asked.month : open.length ? open[0].month : 0;
}
// Everyone in the group's auctions: [{ id, name, lock }] with the ones who can bid first. lock: '' or why they cannot ('won', 'debt', 'company').
export function bidders(data, month) {
  const can = data.eligible.map(m => ({ id: m.id, name: m.name, lock: m.isCompany ? 'company' : m.badDebtPaise > 0 && m.kind !== 'seat' && month !== data.group.months ? 'debt' : '' }));
  const ids = new Set(can.map(m => m.id)), won = new Map();
  for (const a of data.months.flatMap(heldIn)) if (!ids.has(a.winnerId)) won.set(a.winnerId, { id: a.winnerId, name: a.winnerName, lock: 'won' });
  return [...can.filter(m => !m.lock), ...can.filter(m => m.lock), ...won.values()];
}
// What the next bid is measured from: the highest bid, or the minimum bid (the commission, or the group's own higher amount) before the first bid.
export const highest = bids => (bids.length ? bids[bids.length - 1] : null);
export function bidProblem({ amount, memberId, bids, floorPaise, valuePaise, stepPaise }, L = en => en) {
  const p = parsePaise(amount), top = highest(bids);
  if (!memberId) return L('Choose the bidding member', 'ஏலம் கேட்கும் உறுப்பினரைத் தேர்ந்தெடுக்கவும்');
  if (!p) return L('Enter the bid amount', 'ஏலத் தொகையை உள்ளிடவும்');
  if (top && p <= top.paise) return L(`The bid must be more than ${paiseINR(top.paise)}`, `ஏலத் தொகை ${paiseINR(top.paise)}-ஐ விட அதிகமாக இருக்க வேண்டும்`);
  if (top && p < top.paise + (stepPaise || 0)) return L(`The bid must be at least ${paiseINR(top.paise + stepPaise)}: this group raises by ${paiseINR(stepPaise)} or more`, `ஏலத் தொகை குறைந்தது ${paiseINR(top.paise + stepPaise)} இருக்க வேண்டும்: இந்த குழுவில் குறைந்தபட்ச உயர்வு ${paiseINR(stepPaise)}`);
  if (!top && p < floorPaise) return L(`The first bid must be at least the minimum bid, ${paiseINR(floorPaise)}`, `முதல் ஏலம் குறைந்தபட்ச ஏலத் தொகை ${paiseINR(floorPaise)} ஆவது இருக்க வேண்டும்`);
  if (p > valuePaise) return L('The bid cannot be more than the chit value', 'ஏலத் தொகை சீட்டு மதிப்பை விட அதிகமாக இருக்க முடியாது');
  return '';
}
export const commissionOf = (valuePaise, pct) => { const n = Number(pct); return String(pct).trim() !== '' && Number.isFinite(n) && n >= 0 && n <= 100 ? Math.round(valuePaise * Math.round(n * 100) / 10000) : null; };
export const bidTime = at => { const d = new Date(at); return at && !Number.isNaN(d.getTime()) ? d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : ''; };

const KEY = (groupId, month) => `nf-room:${groupId}:${month}`;
export function savedRoom(groupId, month) {
  try { const r = JSON.parse(localStorage.getItem(KEY(groupId, month)) || 'null'); return r && Array.isArray(r.bids) ? r : null; } catch (e) { return null; }
}
export function keepRoom(groupId, month, room) {
  try { if (room && room.bids.length) localStorage.setItem(KEY(groupId, month), JSON.stringify(room)); else localStorage.removeItem(KEY(groupId, month)); } catch (e) { /* storage full or blocked: the room still works until it is closed */ }
}
