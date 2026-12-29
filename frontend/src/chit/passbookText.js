// The words of a member's passbook, on the screen (pages/ChitPassbook.jsx) and on paper (PrintableMemberPassbook.jsx).
import { MODE_TEXT } from './chitBook.js';

export const PILL = L => ({ paid: ['good', L('Paid', 'செலுத்தியது')], pending: ['gold', L('Pending', 'நிலுவை')], overdue: ['bad', L('Overdue', 'தாமதம்')], auction_pending: ['', L('Auction not recorded', 'ஏலம் பதிவாகவில்லை')], not_due: ['', L('Not due yet', 'தவணை வரவில்லை')] });
export const monthText = (L, m) => L(`Month ${m}`, `மாதம் ${m}`);
export const modeText = (L, m) => (m === 'cash' ? L('Cash', 'ரொக்கம்') : m === 'bank' ? L('Bank', 'வங்கி') : MODE_TEXT[m] || m);
// How one entry of a month came: the way it was paid, or where it was moved from or to.
export function entryText(L, e) {
  const at = `${e.otherGroup ? e.otherGroup + ' · ' : ''}${e.otherMonth ? monthText(L, e.otherMonth) : ''}`;
  if (e.kind === 'payment' || e.kind === 'advance') return modeText(L, e.mode) || L('Mode not recorded', 'முறை பதிவாகவில்லை');
  if (e.kind === 'deduction') return L('Taken off the auction payout', 'ஏல வழங்கலில் கழித்தது');
  if (e.kind === 'move_in') return L(`Moved from ${at || 'another month'}`, `${at || 'வேறு மாதம்'}-இலிருந்து மாற்றியது`);
  if (e.kind === 'move_out') return L(`Moved to ${at || 'another month'}`, `${at || 'வேறு மாதம்'}-க்கு மாற்றியது`);
  if (e.kind === 'credit_in' || e.kind === 'credit_out') return L('Old amount', 'பழைய தொகை');
  return L('Place taken over', 'இடம் மாற்றம்');
}
