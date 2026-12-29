// Collection: what the group collected today and where it went, as one line: "Collected today ₹3,00,000.00 from 4 members · ₹1,00,000.00 to earlier months'
// shortage (months 6, 7) · ₹2,00,000.00 to this month". t: the collection's `today` (GET /chit/groups/:id/collection/:month). Empty when nothing came in today.
import { paiseINR } from './shared.js';

export function todayLine(t, L = en => en) {
  if (!t || !t.totalPaise) return '';
  const parts = [L(`Collected today ${paiseINR(t.totalPaise)} from ${t.members} member${t.members === 1 ? '' : 's'}`, `இன்று வசூல் ${paiseINR(t.totalPaise)} (${t.members} பேர்)`)];
  if (t.toEarlierPaise) parts.push(L(`${paiseINR(t.toEarlierPaise)} to earlier months' shortage (month${t.earlierMonths.length === 1 ? '' : 's'} ${t.earlierMonths.join(', ')})`, `${paiseINR(t.toEarlierPaise)} முந்தைய மாத குறைவுக்கு (மாதம் ${t.earlierMonths.join(', ')})`));
  if (t.toThisMonthPaise) parts.push(L(`${paiseINR(t.toThisMonthPaise)} to this month`, `${paiseINR(t.toThisMonthPaise)} இந்த மாதத்துக்கு`));
  if (t.toLaterPaise) parts.push(L(`${paiseINR(t.toLaterPaise)} to later months (advance)`, `${paiseINR(t.toLaterPaise)} அடுத்த மாதங்களுக்கு (முன்பணம்)`));
  if (t.lateFeePaise) parts.push(L(`late fees ${paiseINR(t.lateFeePaise)} on top`, `கூடுதலாக தாமதக் கட்டணம் ${paiseINR(t.lateFeePaise)}`));
  return parts.join(' · ');
}

// One member's payment today, by the months it filled: "Month 6 ₹3,200.00 (shortage) + Month 8 ₹49,400.00".
export function filledText(parts, L = en => en) {
  const tag = k => (k === 'earlier' ? L(' (shortage)', ' (குறைவு)') : k === 'later' ? L(' (advance)', ' (முன்பணம்)') : '');
  return (parts || []).map(x => `${L(`Month ${x.month}`, `மாதம் ${x.month}`)} ${paiseINR(x.amountPaise)}${tag(x.kind)}`).join(' + ');
}
