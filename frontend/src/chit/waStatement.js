// The three WhatsApp messages of the statement window (WhatsAppStatement.jsx): a member's due reminder, a member's passbook, and the list of everyone who is short for the
// staff. Pure: every figure comes from the server (GET /chit/members/:id/passbook and GET /chit/dues); nothing is worked out a second way.
// WhatsApp marks: *bold*, _italic_ and ``` around lines of equal-width letters.
import { dateText, phoneText } from './chitBook.js';
import { openGroup, rupees, shownMonths, unpaidMonths } from './passbook.js';

const FENCE = '```', en = t => t;
export const plain = t => String(t || '').replace(/[*_~`]/g, ' ').replace(/\s+/g, ' ').trim();   // a mark inside a name would break the bold around it
const sum = (list, f) => list.reduce((t, x) => t + f(x), 0);
const footer = (business, L) => ['', `— *${plain(business)}*`, `_${L('Please ignore if already paid. Thank you!', 'ஏற்கனவே செலுத்தியிருந்தால் பொருட்படுத்த வேண்டாம். நன்றி!')}_`];

export const dueGroups = groups => groups.filter(g => g.shortPaise > 0);
// The groups a reminder is about: the one asked for, or every group with dues.
export const reminderGroups = (groups, groupId) => dueGroups(groups).filter(g => !groupId || g.group.id === groupId);

// What one member has to pay, month by month: the full share less that month's dividend, less what they have paid of it. The late fee is a line of its own, only when the
// server says one would be charged today (it is on for the group and the member's last day, extra days included, is over).
export function reminderText({ business, member, groups, today, sign = true }, L = en) {
  const due = sum(groups, g => g.shortPaise), fee = sum(groups, g => g.lateFeePaise || 0), out = [];
  out.push(`*${L('CHIT INSTALMENT REMINDER', 'சீட்டு தவணை நினைவூட்டல்')}*`, L(`As of ${dateText(today)}`, `${dateText(today)} நிலவரப்படி`), '', L(`Dear *${plain(member.name)}*,`, `அன்புள்ள *${plain(member.name)}*,`));
  for (const g of groups) {
    out.push('', `${L('Group', 'குழு')}: *${plain(g.group.name)}* (${plain(g.group.number)})`);
    for (const m of unpaidMonths(g)) out.push(`• ${L(`Month ${m.month}`, `மாதம் ${m.month}`)} (${dateText(m.date)}): *${rupees(m.shortPaise)}*`,
      `   ${L('Share', 'பங்கு')} ${rupees(m.basePaise)} − ${L('Dividend', 'ஈவு')} ${rupees(m.dividendPaise)}${m.paidPaise > 0 ? ` − ${L('Paid', 'செலுத்தியது')} ${rupees(m.paidPaise)}` : ''}`);
    if (groups.length > 1) out.push(`   ${L('Due in this group', 'இந்த குழுவில் நிலுவை')}: ${rupees(g.shortPaise)}`);
  }
  out.push('', `*${L('Total balance due', 'மொத்த நிலுவை')}: ${rupees(due)}*`);
  if (fee > 0) out.push(`${L('Late fee if paid today', 'இன்று செலுத்தினால் தாமதக் கட்டணம்')}: ${rupees(fee)}`, `*${L('Total with late fee', 'தாமதக் கட்டணத்துடன் மொத்தம்')}: ${rupees(due + fee)}*`);
  out.push(L('Kindly arrange payment at your earliest convenience.', 'விரைவில் செலுத்துமாறு கேட்டுக்கொள்கிறோம்.'));
  return [...out, ...(sign ? footer(business, L) : [])].join('\n');
}

// One group's months in columns: the month, its dividend, what was paid and, on a line under it, what is still due. The words come last, so letters of any width leave the figures in line.
function ledgerLines(g, L) {
  const rows = [];
  for (const m of shownMonths(g).reverse()) {
    const no = 'M' + String(m.month).padStart(2, '0');
    if (m.spare) { rows.push([no, '-', '-', '']); continue; }
    if (m.state === 'auction_pending' || m.state === 'not_due') {   // not final: no dividend yet and nothing due; only money paid ahead is known
      if (m.paidPaise > 0) rows.push([no, '-', rupees(m.paidPaise), L('Advance', 'முன்பணம்')]);
      else if (m.state === 'auction_pending') rows.push([no, '-', '-', L('Not final', 'முடிவாகவில்லை')]);
      continue;
    }
    if (m.paidPaise > 0 || !m.shortPaise) rows.push([no, rupees(m.dividendPaise), rupees(m.paidPaise), L('Paid', 'செலுத்தியது')]);
    if (m.shortPaise > 0) rows.push([m.paidPaise > 0 ? '' : no, m.paidPaise > 0 ? '' : rupees(m.dividendPaise), rupees(m.shortPaise), L('Due', 'நிலுவை')]);
  }
  const wide = i => Math.max(...rows.map(r => r[i].length)), b = wide(1), c = wide(2);
  return rows.map(r => `${r[0].padEnd(3)} ${r[1].padStart(b)} ${r[2].padStart(c)} ${r[3]}`.trimEnd());
}

export function passbookText({ business, member, g, today, sign = true }, L = en) {
  const lines = ledgerLines(g, L);
  return [`*${L('CHIT PASSBOOK STATEMENT', 'சீட்டு பாஸ்புக் அறிக்கை')}*`, L(`As of ${dateText(today)}`, `${dateText(today)} நிலவரப்படி`), '',
    `${L('Member', 'உறுப்பினர்')}: *${plain(member.name)}*`, `${L('Group', 'குழு')}: *${plain(g.group.name)}* (${plain(g.group.number)})`,
    `${L('Chit value', 'சீட்டு மதிப்பு')}: ${rupees(g.group.valuePaise)} · ${L(`${g.group.months} months`, `${g.group.months} மாதங்கள்`)}`, '',
    `• ${L('Total paid', 'மொத்தம் செலுத்தியது')}: *${rupees(g.paidPaise)}*`,
    ...(g.advancePaise > 0 ? [`• ${L('Of it, paid in advance', 'இதில் முன்பணம்')}: ${rupees(g.advancePaise)}`] : []),
    `• ${L('Dividend saved', 'பெற்ற ஈவு')}: *${rupees(g.dividendPaise)}*`,
    `• ${L('Balance due', 'நிலுவை')}: *${rupees(g.shortPaise)}*`,
    ...(g.lateFeePaise > 0 ? [`• ${L('Late fee if paid today', 'இன்று செலுத்தினால் தாமதக் கட்டணம்')}: ${rupees(g.lateFeePaise)}`] : []),
    ...(lines.length ? ['', `*${L('Month · Dividend · Amount', 'மாதம் · ஈவு · தொகை')}*`, FENCE + '\n' + lines.join('\n') + '\n' + FENCE] : []),
    ...(sign ? footer(business, L) : [])].join('\n');
}

// Everyone on the list who is short, for the staff and the field agents: the phone number, each group with the months short, and whether they have taken that chit (prized).
export const shortRows = rows => rows.filter(x => !x.isCompany && x.kind !== 'seat' && x.shortPaise > 0);
export function overdueListText({ business, rows, today }, L = en) {
  const list = shortRows(rows), fee = sum(list, x => x.lateFeePaise || 0), months = n => L(`${n} month${n === 1 ? '' : 's'} short`, `${n} மாதம் நிலுவை`);
  return [`*${L('OVERDUE & SHORTAGE LIST', 'நிலுவை பட்டியல்')} (${dateText(today)})*`, `*${plain(business)}*`,
    ...list.flatMap((x, i) => { const groups = x.groups.filter(g => g.shortPaise > 0);
      return ['', `${i + 1}. *${plain(x.name)}*${x.phone ? ` · ${phoneText(x.phone)}` : ''}`,
        ...groups.map(g => `   ${plain(g.name)}${(g.won || []).length ? ` [${L('PRIZED', 'சீட்டு எடுத்தவர்')}]` : ''}: ${months(g.overdueMonths)}, *${rupees(g.shortPaise)}*`),
        ...(groups.length > 1 ? [`   ${L('Total', 'மொத்தம்')}: *${rupees(x.shortPaise)}*`] : [])]; }),
    '', '------------------------------', `*${L('Members short', 'நிலுவை உள்ள உறுப்பினர்கள்')}:* ${list.length}`, `*${L('Total overdue', 'மொத்த நிலுவை')}:* ${rupees(sum(list, x => x.shortPaise))}`,
    ...(fee > 0 ? [`${L('Late fees if paid today', 'இன்று செலுத்தினால் தாமதக் கட்டணம்')}: ${rupees(fee)}`] : [])].join('\n');
}

// The group a passbook message is about.
export const passbookGroup = (groups, groupId) => openGroup(groups, groupId);

// The WhatsApp link. A long message may be cut in a link: then only its heading is filled in, and the whole message (copied by the button) is pasted over it.
const LINK_MAX = 6000;
export function waLink(number, text) {
  const full = `https://wa.me/${number || ''}?text=${encodeURIComponent(text)}`;
  return full.length <= LINK_MAX ? { href: full, fits: true } : { href: `https://wa.me/${number || ''}?text=${encodeURIComponent(text.split('\n')[0])}`, fits: false };
}

// The message as WhatsApp shows it, for the preview: [{ code: true, text }] or lines of [{ text, bold?, italic? }].
export function waParts(text) {
  return text.split(FENCE).map((t, i) => (i % 2 ? { code: true, text: t.replace(/^\n|\n$/g, '') }
    : { bits: t.split(/(\*[^*\n]+\*|_[^_\n]+_)/).filter(Boolean).map(s => (/^\*[^*\n]+\*$/.test(s) ? { text: s.slice(1, -1), bold: true } : /^_[^_\n]+_$/.test(s) ? { text: s.slice(1, -1), italic: true } : { text: s })) }));
}
