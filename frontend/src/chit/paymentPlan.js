// How a member pays in a chit group: daily, weekly or monthly. Pure helpers: the server works out every figure (services/chitPlan.js); this words them and picks the quick amounts.
// plan: { paymentPlan, month, elapsed, of, estimated, targetPaise, paidPaise, remainingPaise, ratePaise, catchUpPaise, behind, previousShortPaise }.
import { paiseINR } from './shared.js';

export const PLANS = ['daily', 'weekly', 'monthly'];
export const short = p => paiseINR(p).replace(/\.00$/, '');
export const planText = (p, L = en => en) => ({ daily: L('Daily', 'தினசரி'), weekly: L('Weekly', 'வாராந்திர') })[p] || L('Monthly', 'மாதாந்திர');
export const spreads = plan => !!plan && plan.paymentPlan !== 'monthly';   // pays through the month
export const unitsText = (plan, n, L = en => en) => (plan.paymentPlan === 'daily' ? L(`${n} Day${n === 1 ? '' : 's'}`, `${n} நாள்`) : plan.paymentPlan === 'weekly' ? L(`${n} Week${n === 1 ? '' : 's'}`, `${n} வாரம்`) : L('This month', 'இந்த மாதம்'));
export const collectionPlanPath = p => (p && p !== 'all' ? `/chit/collection?plan=${p}` : '/chit/collection');

// The quick amounts of a receipt: [{ key, label, paise, carry }]. carry: the money pays earlier months first (as a monthly member's always does); otherwise all of it goes to the month being collected.
export function quickAmounts(plan, L = en => en) {
  if (!plan) return [];
  const { ratePaise, remainingPaise, catchUpPaise, previousShortPaise: before } = plan, one = Math.min(ratePaise, remainingPaise), out = [];
  const add = (key, label, paise, carry = false) => { if (paise > 0) out.push({ key, label, paise, carry }); };
  if (!spreads(plan)) {
    if (before > 0) add('all', L('All dues', 'எல்லா நிலுவையும்'), before + catchUpPaise, true);
    else add('month', L('Full month balance', 'முழு மாத மீதி'), remainingPaise, true);
    return out;
  }
  add('one', unitsText(plan, 1, L), one);
  if (catchUpPaise !== one) add('catchup', L(`Catch-up: ${unitsText(plan, plan.behind)}`, `விடுபட்டது சேர்த்து: ${unitsText(plan, plan.behind, L)}`), catchUpPaise);
  if (remainingPaise !== one && remainingPaise !== catchUpPaise) add('month', L('Full month balance', 'முழு மாத மீதி'), remainingPaise);
  if (before > 0) add('earlier', L('Earlier months + catch-up', 'முந்தைய மாதங்கள் + விடுபட்டது'), before + catchUpPaise, true);
  return out;
}
// The amount a receipt opens with: everything missed up to today, or the next day or week when nothing is.
export const openingPaise = plan => plan.catchUpPaise || Math.min(plan.ratePaise, plan.remainingPaise);

// Every member's place in every group (GET /chit/groups-dues), except those with nothing more to collect.
export function planTickets(groups) {
  return groups.flatMap(g => g.members.filter(m => m.plan && (m.plan.remainingPaise > 0 || m.shortPaise > 0 || g.status !== 'completed')).map(m => ({ key: g.id + '|' + m.memberId, group: g, member: m, plan: m.plan })))
    .sort((a, b) => (b.plan.catchUpPaise > 0) - (a.plan.catchUpPaise > 0) || b.plan.catchUpPaise - a.plan.catchUpPaise || a.member.name.localeCompare(b.member.name) || a.group.name.localeCompare(b.group.name, undefined, { numeric: true }));
}
