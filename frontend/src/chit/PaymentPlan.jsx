import React, { useState } from 'react';
import { api } from '../api/client.js';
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

// Where a daily or weekly member stands in the month: "Day 2 of 30 · paid ₹380 of ₹11,400 · balance ₹11,020", and what is missed up to today.
export function PlanLine({ L, plan }) {
  if (!spreads(plan) || !plan.targetPaise) return null;
  const { elapsed: n, of } = plan, unit = plan.paymentPlan === 'daily' ? L(`Day ${n} of ${of}`, `நாள் ${n} / ${of}`) : L(`Week ${n} of ${of}`, `வாரம் ${n} / ${of}`);
  return (
    <div className="pp-line"><span>{n ? unit : L('Collection has not started', 'வசூல் இன்னும் தொடங்கவில்லை')} · {L(`paid ${short(plan.paidPaise)} of ${short(plan.targetPaise)}`, `${short(plan.targetPaise)}-இல் ${short(plan.paidPaise)} செலுத்தியது`)}{plan.estimated && L(' (estimate, auction not recorded)', ' (மதிப்பீடு, ஏலம் பதிவாகவில்லை)')} · {L(`balance ${short(plan.remainingPaise)}`, `மீதி ${short(plan.remainingPaise)}`)}</span>
      {plan.remainingPaise === 0 ? <b className="pos">{L('Month paid in full', 'மாதம் முழுதும் செலுத்தப்பட்டது')}</b> : plan.catchUpPaise > 0 ? <b className="neg">{L(`${short(plan.catchUpPaise)} due up to today (${unitsText(plan, plan.behind)})`, `இன்று வரை ${short(plan.catchUpPaise)} பாக்கி (${unitsText(plan, plan.behind, L)})`)}</b> : n > 0 && <b className="pos">{L('Up to date', 'இன்று வரை சரி')}</b>}</div>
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
export function PlanTabs({ L, value, counts, onPick }) {
  return <div className="gw-chips pp-tabs" role="group" aria-label={L('Payment plan', 'செலுத்தும் முறை')}>{['all', ...PLANS].map(k => <button key={k} type="button" className="btn sm quiet" aria-pressed={value === k} onClick={() => onPick(k)}>{k === 'all' ? L('All Members', 'எல்லா உறுப்பினர்கள்') : planText(k, L)}{counts && ` (${counts[k]})`}</button>)}</div>;
}

// The group's setting for daily members: what their month is divided by.
export function CollectionDays({ L, value, onChange }) {
  return <label className="pp-days">{L('Collection days in a month (for daily members)', 'மாதத்தில் வசூல் நாட்கள் (தினசரி உறுப்பினர்களுக்கு)')}<select value={value} onChange={e => onChange(e.target.value)}><option value="30">{L('30 days', '30 நாட்கள்')}</option><option value="26">{L('26 days, no Sundays', '26 நாட்கள், ஞாயிறு தவிர')}</option></select></label>;
}
