import React, { useState } from 'react';
import { api } from '../api/client.js';
import { localToday } from './chitBook.js';
import { PLANS, planText, quickAmounts, short, spreads, unitsText } from './paymentPlan.js';

// Daily / Weekly / Monthly beside a member's name.
export const PlanBadge = ({ L, plan }) => <span className={'chip pp-badge ' + (plan || 'monthly')}>{planText(plan, L)}</span>;

export function PlanSelect({ L, value, onChange, disabled, label }) {
  return <select aria-label={label} value={value} disabled={disabled} onChange={e => onChange(e.target.value)}>{PLANS.map(p => <option key={p} value={p}>{planText(p, L)}</option>)}</select>;
}

// The plan of a member already in the group: saved as soon as it is chosen.
export function PlanEditor({ L, groupId, member, onSaved, toast }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const save = async p => {
    setBusy(true); setError('');
    try { await api(`/chit/groups/${groupId}/plans/${member.id}`, 'PUT', { paymentPlan: p }); toast?.(L(`${member.name} now pays ${planText(p).toLowerCase()}`, `${member.name}: ${planText(p, L)}`)); await onSaved(); } catch (e) { setError(e.message); }
    setBusy(false);
  };
  return <span className="pp-edit"><PlanSelect L={L} label={L(`Payment plan of ${member.name}`, `${member.name}-இன் செலுத்தும் முறை`)} value={member.paymentPlan} disabled={busy} onChange={save} />{error && <span className="neg" role="alert">{error}</span>}</span>;
}

// Where a member stands in the month being collected: the day or week, a progress bar, "Paid ₹2,450 / ₹9,800 (25%) · Remaining ₹7,350", and a status.
export function PlanLine({ L, plan }) {
  if (!plan || !plan.targetPaise) return null;
  const { elapsed: n, of, missed, catchUpPaise: due } = plan, daily = plan.paymentPlan === 'daily', pct = Math.min(100, Math.floor(plan.paidPaise * 100 / plan.targetPaise)), spread = spreads(plan);
  const at = !spread ? '' : localToday() < plan.start ? L('Collection has not started', 'வசூல் இன்னும் தொடங்கவில்லை') : daily ? L(`Day ${n} of ${of}`, `நாள் ${n} / ${of}`) : L(`Week ${n} of ${of}`, `வாரம் ${n} / ${of}`);
  const late = daily ? L(`${missed} day${missed === 1 ? '' : 's'} behind`, `${missed} நாள் பின்தங்கியுள்ளது`) : L(`${missed} week${missed === 1 ? '' : 's'} behind`, `${missed} வாரம் பின்தங்கியுள்ளது`);
  const now = daily ? L("Today's payment due", 'இன்றைய தொகை பாக்கி') : L("This week's payment due", 'இந்த வாரத் தொகை பாக்கி');
  const status = plan.remainingPaise === 0 ? <b className="pos">{L('Month Cleared', 'மாதம் முடிந்தது')}</b>
    : !spread ? !plan.estimated && due > 0 && <b className="neg">{L('Not cleared', 'முழுதும் செலுத்தவில்லை')}</b>
    : due > 0 ? <b className="neg">{missed > 0 ? late : now} · {L(`${short(due)} up to today`, `இன்று வரை ${short(due)}`)}</b> : at && localToday() >= plan.start && <b className="pos">{L('On Track', 'சரியாகச் செல்கிறது')}</b>;
  return (
    <div className="pp-line"><span className="pp-bar" role="progressbar" aria-valuenow={pct} aria-valuemin="0" aria-valuemax="100" aria-label={L('Paid this month', 'இந்த மாதம் செலுத்தியது')}><i style={{ width: pct + '%' }} /></span>
      <span>{at && at + ' · '}{L(`Paid ${short(plan.paidPaise)} / ${short(plan.targetPaise)} (${pct}%)`, `செலுத்தியது ${short(plan.paidPaise)} / ${short(plan.targetPaise)} (${pct}%)`)} · {L(`Remaining ${short(plan.remainingPaise)}`, `மீதி ${short(plan.remainingPaise)}`)}{plan.estimated && L(' · estimate, auction not recorded', ' · மதிப்பீடு, ஏலம் பதிவாகவில்லை')}</span>{status}</div>
  );
}

// The buttons that open a receipt with its amount filled in: everything missed first, one day or week, or any other amount. onOpen(paise): null for the usual amount.
export function PlanButtons({ L, plan, open, onOpen }) {
  const one = Math.min(plan.ratePaise, plan.remainingPaise), due = plan.catchUpPaise;
  return <>
    {due > 0 && <button type="button" className="btn sm pri collect" onClick={() => onOpen(due)}>{L(`+ Collect ${unitsText(plan, plan.behind)} (${short(due)})`, `+ ${unitsText(plan, plan.behind, L)} வசூல் (${short(due)})`)}</button>}
    {one > 0 && one !== due && <button type="button" className="btn sm quiet" onClick={() => onOpen(one)}>{unitsText(plan, 1, L)} ({short(one)})</button>}
    <button type="button" className="btn sm quiet" aria-expanded={open} onClick={() => onOpen(null)}>{L('Other amount', 'வேறு தொகை')}</button></>;
}

// Quick amounts over the amount box. paise: the amount typed now; onPick({ paise, carry }).
export function QuickChips({ L, plan, paise, onPick }) {
  const list = quickAmounts(plan, L);
  if (!list.length) return null;
  return <div className="gw-chips pp-chips" role="group" aria-label={L('Quick amounts', 'விரைவுத் தொகைகள்')}>{list.map(q => <button key={q.key} type="button" className="btn sm quiet" aria-pressed={paise === q.paise} onClick={() => onPick(q)}>{q.label} · {short(q.paise)}</button>)}</div>;
}

// All members / Daily / Weekly / Monthly. counts: { all, daily, weekly, monthly } or null while loading.
// Not shown while every member pays monthly: there is nothing to choose between.
export function PlanTabs({ L, value, counts, onPick }) {
  if (counts && value === 'all' && !counts.daily && !counts.weekly) return null;
  return <div className="gw-chips pp-tabs" role="group" aria-label={L('Payment plan', 'செலுத்தும் முறை')}>{['all', ...PLANS].map(k => <button key={k} type="button" className="btn sm quiet" aria-pressed={value === k} onClick={() => onPick(k)}>{k === 'all' ? L('All Members', 'எல்லா உறுப்பினர்கள்') : planText(k, L)}{counts && ` (${counts[k]})`}</button>)}</div>;
}

// The group's setting for daily members: what their month is divided by.
export function CollectionDays({ L, value, onChange }) {
  return <label className="pp-days">{L('Collection days in a month (for daily members)', 'மாதத்தில் வசூல் நாட்கள் (தினசரி உறுப்பினர்களுக்கு)')}<select value={value} onChange={e => onChange(e.target.value)}><option value="30">{L('30 days', '30 நாட்கள்')}</option><option value="26">{L('26 days, no Sundays', '26 நாட்கள், ஞாயிறு தவிர')}</option></select></label>;
}
