// The guarantor of a member's place in a chit group, and when a payout has to wait for it. Pure (no database).
'use strict';
const { normalizePhone } = require('./phone');
const text = v => String(v == null ? '' : v).trim();

const NONE = { name: '', phone: '', notes: '', verified: false, verifiedBy: '', verifiedAt: '' };
const guarantorOf = (group, memberId) => { const g = (group.guarantors || []).find(x => x.memberId === memberId); return g ? { ...NONE, ...g, memberId: undefined } : { ...NONE }; };

// Whether the winner of this auction must have a verified guarantor before money goes out. Never for the company itself: its own member, a place it took over
// (kind 'seat'), or an auction it took in a member's name (the payout stays with the company).
const guarantorNeeded = (group, auction, winner) => !!group.requireGuarantorBeforePayout && !auction.companyWin && !auction.heldByCompany && auction.type !== 'company' && !(winner && (winner.isCompany || winner.kind === 'seat'));
const guarantorMissing = (group, auction, winner) => guarantorNeeded(group, auction, winner) && !guarantorOf(group, auction.winnerId).verified;

// body: { name, phone?, notes?, verified }. Answers { value, errors }. A verified guarantor has a name, and is never the member.
function readGuarantor(body, member) {
  const b = body || {}, errors = [], name = text(b.name), phone = text(b.phone) ? normalizePhone(b.phone) : '', notes = text(b.notes), verified = b.verified === true;
  if (name.length > 80) errors.push('The guarantor\'s name can have at most 80 letters');
  if ((verified || phone || notes) && name.length < 2) errors.push('Enter the guarantor\'s name');
  if (text(b.phone) && !/^\d{10}$/.test(phone)) errors.push('Enter the guarantor\'s phone as a 10-digit number');
  if (phone && phone === normalizePhone(member.phone)) errors.push('The guarantor\'s phone is the member\'s own: a member cannot be their own guarantor');
  if (notes.length > 200) errors.push('The notes can have at most 200 letters');
  return { value: { name, phone, notes, verified }, errors };
}

module.exports = { guarantorOf, guarantorNeeded, guarantorMissing, readGuarantor };
