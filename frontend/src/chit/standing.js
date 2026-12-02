// Chit → Member standing: every member with the groups they are in, the auctions they have taken (group, month, auction amount), the groups where they have not
// taken one yet, what they are short in each group and in all, and a score from their shortage. Built from GET /chit/dues (the central dues calculation).
// Score = the share of what has fallen due so far that is paid: 100 when nothing is short, 0 when nothing of it is paid. Money in paise.
import { paiseINR } from './shared.js';
import { phoneText } from './chitBook.js';

const ordinal = n => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
export const scoreOf = (shortPaise, dueSoFarPaise) => (!(dueSoFarPaise > 0) || !(shortPaise > 0) ? 100 : Math.max(0, Math.min(100, Math.round(100 * (1 - shortPaise / dueSoFarPaise)))));
// Grades shown beside the score, with their colours on the screen.
export const GRADES = [
  { min: 100, en: 'Excellent', ta: 'மிகச் சிறப்பு', tone: 'good' },
  { min: 90, en: 'Good', ta: 'நன்று', tone: 'good' },
  { min: 75, en: 'Average', ta: 'சராசரி', tone: 'mid' },
  { min: 50, en: 'Poor', ta: 'குறைவு', tone: 'bad' },
  { min: 0, en: 'Very poor', ta: 'மிகக் குறைவு', tone: 'bad' }
];
export const gradeOf = score => GRADES.find(g => score >= g.min);
export const auctionText = won => (won.length ? won.map(w => `${ordinal(w.month)} month`).join(', ') : 'Not taken');

// One entry per member: { memberId, name, phone, groups: [{ name, taken, won, auctionPaise, shortPaise }], taken, notTaken, shortPaise, dueSoFarPaise, score, grade }.
export function standingRows(rows) {
  return (rows || []).map(p => {
    const groups = (p.groups || []).map(g => ({ id: g.id, name: g.name + (g.placeOf ? ` (place of ${g.placeOf})` : ''), won: g.won || [], taken: (g.won || []).length > 0,
      auctionPaise: (g.won || []).reduce((t, w) => t + (w.auctionPaise || 0), 0), shortPaise: g.shortPaise || 0 })).sort((a, b) => a.name.localeCompare(b.name));
    const shortPaise = groups.reduce((t, g) => t + g.shortPaise, 0), dueSoFarPaise = p.grossDuePaise || 0, score = scoreOf(shortPaise, dueSoFarPaise);
    return { memberId: p.memberId, name: p.name, phone: p.phone || '', groups, taken: groups.filter(g => g.taken).length, notTaken: groups.filter(g => !g.taken).length,
      shortPaise, dueSoFarPaise, score, grade: gradeOf(score) };
  }).filter(m => m.groups.length);
}
export const SORTS = {
  score: (a, b) => a.score - b.score || b.shortPaise - a.shortPaise || a.name.localeCompare(b.name),   // lowest score first: who to follow up
  short: (a, b) => b.shortPaise - a.shortPaise || a.name.localeCompare(b.name),
  name: (a, b) => a.name.localeCompare(b.name)
};

// For Print / PDF / Excel: one line per group of each member; the member's number, name, phone, total shortage and score on their first line.
export function standingTable(list, today = '') {
  const rows = [];
  list.forEach((m, i) => m.groups.forEach((g, j) => rows.push([j ? '' : i + 1, j ? '' : m.name, j ? '' : phoneText(m.phone), g.name, auctionText(g.won), g.taken ? g.auctionPaise : '', g.shortPaise || '',
    j ? '' : m.shortPaise || '', j ? '' : `${m.score} · ${m.grade.en}`])));
  return {
    title: 'Member standing', subtitle: `${list.length} members${today ? ' · as of ' + today.split('-').reverse().join('-') : ''} · score = share of the dues so far that is paid (100 = nothing short)`,
    columns: [{ label: 'No.', num: true }, { label: 'Member' }, { label: 'Phone', nowrap: true }, { label: 'Group' }, { label: 'Auction taken' }, { label: 'Auction amount', money: true },
      { label: 'Shortage', money: true }, { label: 'Total shortage', money: true }, { label: 'Score', nowrap: true }],
    rows, foot: ['', 'TOTAL', '', '', '', list.reduce((t, m) => t + m.groups.reduce((s, g) => s + (g.taken ? g.auctionPaise : 0), 0), 0), list.reduce((t, m) => t + m.shortPaise, 0), list.reduce((t, m) => t + m.shortPaise, 0), '']
  };
}
export const moneyOrDash = p => (p ? paiseINR(p) : '—');
