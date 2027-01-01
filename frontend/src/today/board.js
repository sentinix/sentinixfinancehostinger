// The owner's Today page: its words, the WhatsApp follow-up and the printed summary. Pure: every figure is the server's (GET /today); nothing is worked out a second way.
import { waNumber } from '../auction/collection.js';
import { dateText } from '../chit/chitBook.js';
import { getBusiness, printPage, tableHtml } from '../chit/exportTable.js';
import { plain, waLink } from '../chit/waStatement.js';
import { calMonthText } from '../chit/chitBook.js';

export const rupees = p => (p < 0 ? '−' : '') + '₹' + (Math.abs(p) / 100).toLocaleString('en-IN', Math.abs(p) % 100 ? { minimumFractionDigits: 2 } : {});
export const net = p => (p > 0 ? '+' : '') + rupees(p);

export const BOX = L => ({
  chit: L('Chit Operations', 'சீட்டு'), finance: L('Finance Lending', 'நிதிக் கடன்'), investor: L('Investor Borrowings', 'முதலீட்டாளர் கடன்கள்'), office: L('Property, Office & Partner', 'சொத்து, அலுவலகம் & பங்குதாரர்')
});
const PART = L => ({
  chit: { collections: L('Collections', 'வசூல்'), payouts: L('Winner payouts', 'வெற்றியாளர் தொகை'), refunds: L('Excess refunds', 'கூடுதல் திருப்பியது') },
  finance: { interest: L('Interest', 'வட்டி'), principal: L('Principal returned', 'அசல் வரவு'), loans: L('New loans', 'புதிய கடன்') },
  investor: { borrowed: L('New funds', 'புதிய பணம்'), interest: L('Interest paid', 'கொடுத்த வட்டி'), principal: L('Principal returned', 'அசல் திருப்பியது') },
  office: { rent: L('Rent', 'வாடகை'), share: L('Share', 'பங்கு'), expenses: L('Office expenses', 'அலுவலகச் செலவு'), anna: L('Anna', 'அண்ணா'), anni: L('Anni', 'அண்ணி'), veg: L('Veg cash', 'காய்கறி ரொக்கம்') }
});
export const partText = (L, box, key) => PART(L)[box][key] || L('Other', 'மற்றவை');

export const EVENING = 19 * 60;   // 7:00 PM: cash still not verified is shown in red from then on
// Minutes since midnight in India, whatever the clock of the computer is set to.
export function istMinutes(now = new Date()) {
  const [h, m] = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now).split(':').map(Number);
  return h * 60 + m;
}
const dayDiff = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const days = (L, n) => L(`${n} day${n === 1 ? '' : 's'}`, `${n} நாள்`);

export const promiseText = (L, p, today) => { const n = dayDiff(p.promisedOn, today); return n > 0 ? L(`Promised ${dateText(p.promisedOn)}, ${days(L, n)} ago`, `${dateText(p.promisedOn)} தருவதாகச் சொன்னார், ${days(L, n)} ஆகிறது`) : L('Promised to pay today', 'இன்று தருவதாகச் சொன்னார்'); };
export const promiseOwes = (L, p) => (p.amountPaise > 0 ? rupees(p.amountPaise) : L(`Principal ${rupees(p.principalOutPaise)}`, `அசல் ${rupees(p.principalOutPaise)}`));
export const promiseWhere = p => (p.module === 'chit' ? p.groups.map(g => g.name).join(', ') : p.loanNo);

// The follow-up to someone who promised a day and has not paid: WhatsApp opens on their number with it filled in; the person presses send there.
export function followUpText(p, { business, today }, L) {
  const past = p.promisedOn < today, who = `*${plain(p.name)}*`;
  return [`*${L('PAYMENT REMINDER', 'பணம் செலுத்த நினைவூட்டல்')}*`, '', L(`Dear ${who},`, `அன்புள்ள ${who},`),
    past ? L(`You told us you would pay on ${dateText(p.promisedOn)}. We have not received it yet.`, `${dateText(p.promisedOn)} அன்று செலுத்துவதாகக் கூறியிருந்தீர்கள். இன்னும் எங்களுக்கு வரவில்லை.`) : L(`You told us you would pay today, ${dateText(today)}.`, `இன்று (${dateText(today)}) செலுத்துவதாகக் கூறியிருந்தீர்கள்.`), '',
    ...(p.module === 'chit' ? p.groups.map(g => `• ${plain(g.name)} (${plain(g.number)}): *${rupees(g.shortPaise)}*`) : [`${L('Loan', 'கடன்')}: *${plain(p.loanNo)}*`]),
    ...(p.amountPaise > 0 ? [`*${L('Total to pay now', 'இப்போது செலுத்த வேண்டியது')}: ${rupees(p.amountPaise)}*`] : []), '',
    L('Kindly arrange the payment today.', 'தயவுசெய்து இன்று செலுத்தவும்.'), '', `— *${plain(business)}*`, `_${L('Please ignore if already paid. Thank you!', 'ஏற்கனவே செலுத்தியிருந்தால் பொருட்படுத்த வேண்டாம். நன்றி!')}_`].join('\n');
}
export const followUpLink = (p, o, L) => waLink(waNumber(p.phone), followUpText(p, o, L)).href;

export const heldPaise = h => h.todayPaise + h.earlier.reduce((t, e) => t + e.waitingPaise, 0);
export const lateHandover = (h, minutes) => h.earlier.length > 0 || minutes >= EVENING;
export const handoverText = (L, h) => [h.todayPaise > 0 && L(`${rupees(h.todayPaise)} cash today`, `இன்று ${rupees(h.todayPaise)} ரொக்கம்`), h.earlier.length > 0 && L(`${rupees(heldPaise(h) - h.todayPaise)} from earlier, since ${dateText(h.earlier[0].date)}`, `${dateText(h.earlier[0].date)} முதல் பழையது ${rupees(heldPaise(h) - h.todayPaise)}`),
  h.sent && L('count sent', 'எண்ணிக்கை அனுப்பப்பட்டது')].filter(Boolean).join(' · ');

const challan = year => (year < '2026-27' ? '281' : '281N');   // the challan's name from 1 April 2026
export const dueTitle = (L, d) => (d.kind === 'investor' ? d.borrowing.name : d.kind === 'winner' ? d.name : L(`TDS challan ${challan(d.year)}`, `TDS சலான் ${challan(d.year)}`));
export const dueWhat = (L, d) => (d.kind === 'investor' ? d.borrowing.payoutFrequency === 'DAILY' ? L(`Daily interest · ${d.borrowing.no}`, `தினசரி வட்டி · ${d.borrowing.no}`) : L(`30-day interest · ${d.borrowing.no}`, `30 நாள் வட்டி · ${d.borrowing.no}`) : d.kind === 'winner' ? L(`Winner payout · ${d.groupName}, month ${d.month}`, `வெற்றியாளர் தொகை · ${d.groupName}, மாதம் ${d.month}`)
  : L(`Deducted in ${calMonthText(d.month)} · ${d.entries} ${d.entries === 1 ? 'entry' : 'entries'}`, `${calMonthText(d.month)} பிடித்தது · ${d.entries} பதிவு`));
export function dueWhen(L, d) {
  if (d.kind === 'winner') return d.daysLeft < 0 ? L(`Auction ${dateText(d.dueDate)}, ${days(L, -d.daysLeft)} ago`, `ஏலம் ${dateText(d.dueDate)}, ${days(L, -d.daysLeft)} ஆகிறது`) : L('Auction today', 'இன்று ஏலம்');
  return d.daysLeft < 0 ? L(`${days(L, -d.daysLeft)} late, was due ${dateText(d.dueDate)}`, `${days(L, -d.daysLeft)} தாமதம், கடைசி நாள் ${dateText(d.dueDate)}`) : d.daysLeft === 0 ? L('Due today', 'இன்று கடைசி நாள்') : L(`Due ${dateText(d.dueDate)}, in ${days(L, d.daysLeft)}`, `${dateText(d.dueDate)}, இன்னும் ${days(L, d.daysLeft)}`);
}
// A payout has no last day of its own, so only a dated deadline turns red.
export const duePast = d => d.kind !== 'winner' && d.daysLeft < 0;
export const ledgerChallan = d => `/client-ledger?tab=tds&challan=${d.month}`;

// The one-page summary to print: the balances, the four boxes and every alert.
export function printSummary(d, { time, minutes }, L) {
  const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])), M = { money: true }, out = [], part = (title, columns, rows, foot) => out.push(`<h2 style="margin-top:14px">${esc(title)}</h2>` + tableHtml({ columns, rows, foot }, true));
  out.push(`<h1>${esc(getBusiness())}</h1><h2>${esc(L('Owner Summary', 'உரிமையாளர் சுருக்கம்'))}</h2><div class="sub">${esc(`${dateText(d.today)} · ${time}`)}</div>`);
  if (d.money) {
    const m = d.money, names = BOX(L), side = (b, dir) => b[dir].filter(x => x.amountPaise).map(x => `${partText(L, b.key, x.key)} ${rupees(x.amountPaise)}`).join(', '), sum = k => d.boxes.reduce((t, b) => t + b[k], 0);
    part(L('Money now', 'இப்போதைய இருப்பு'), [{ label: L('Physical cash in office box', 'அலுவலகப் பெட்டியில் ரொக்கம்'), ...M }, { label: L('Bank / UPI balance', 'வங்கி / UPI இருப்பு'), ...M }, { label: L('Total available funds', 'மொத்த இருப்பு'), ...M }], [[m.cashPaise, m.accountPaise, m.totalPaise]]);
    part(L("Today's money", 'இன்றைய பணம்'), [{ label: L('Business', 'தொழில்') }, { label: L('Varavu (In)', 'வரவு'), ...M }, { label: L('Outward (Out)', 'செலவு'), ...M }, { label: L('Net flow', 'நிகரம்'), ...M }, { label: L('What it was', 'விவரம்'), wide: true }],
      d.boxes.map(b => [names[b.key], b.inPaise, b.outPaise, b.netPaise, [side(b, 'in') && L('In: ', 'வரவு: ') + side(b, 'in'), side(b, 'out') && L('Out: ', 'செலவு: ') + side(b, 'out')].filter(Boolean).join('. ')]), [L('Total', 'மொத்தம்'), sum('inPaise'), sum('outPaise'), sum('netPaise'), '']);
  }
  const who = { label: L('Name', 'பெயர்') }, amount = { label: L('Amount', 'தொகை'), num: true };
  if (d.promises.length) part(`${L('Broken payment promises', 'காப்பாற்றாத வாக்குறுதிகள்')} (${d.promises.length})`, [who, { label: L('Phone', 'போன்'), nowrap: true }, { label: L('Chit / loan', 'சீட்டு / கடன்') }, { label: L('Promise', 'வாக்குறுதி') }, { label: L('Remark', 'குறிப்பு') }, amount], d.promises.map(p => [p.name, p.phone, promiseWhere(p), promiseText(L, p, d.today), p.note, promiseOwes(L, p)]));
  if (d.handovers.length) part(`${L('Agent cash not verified', 'சரிபார்க்காத முகவர் ரொக்கம்')} (${d.handovers.length})`, [who, { label: L('Cash', 'ரொக்கம்') }, amount], d.handovers.map(h => [h.name + (lateHandover(h, minutes) ? L(' (late)', ' (தாமதம்)') : ''), handoverText(L, h), rupees(heldPaise(h))]));
  if (d.deadlines.length) part(`${L('Payments and deadlines', 'செலுத்த வேண்டியவை')} (${d.deadlines.length})`, [who, { label: L('What for', 'எதற்கு') }, { label: L('When', 'எப்போது') }, amount], d.deadlines.map(x => [dueTitle(L, x), dueWhat(L, x), dueWhen(L, x), rupees(x.amountPaise)]));
  if (!d.promises.length && !d.handovers.length && !d.deadlines.length) out.push(`<p>${esc(L('Nothing needs attention now.', 'இப்போது கவனிக்க வேண்டியது எதுவும் இல்லை.'))}</p>`);
  printPage(L('Owner Summary', 'உரிமையாளர் சுருக்கம்') + ' ' + d.today, out.join(''), { portrait: true });
}
