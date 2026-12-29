import React, { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import ExportBar from '../chit/ExportBar.jsx';
import { Tile, Tiles } from '../chit/Tiles.jsx';
import { paiseINR } from '../chit/shared.js';
import { dateText, localToday } from '../chit/chitBook.js';
import { shiftDay } from '../chit/dayReport.js';
import { PLANS, planText } from '../chit/paymentPlan.js';

const sumOf = members => members.reduce((t, m) => t + m.advancePaise, 0);
// How far a daily or weekly member is ahead of what their plan asks for by this day: "₹760.00 · 2 days".
export const aheadText = (m, L = en => en) => (m.paymentPlan === 'monthly' || !(m.aheadPaise > 0) ? '' : paiseINR(m.aheadPaise) + (m.aheadBy ? ' · ' + (m.paymentPlan === 'daily' ? L(`${m.aheadBy} day${m.aheadBy === 1 ? '' : 's'}`, `${m.aheadBy} நாள்`) : L(`${m.aheadBy} week${m.aheadBy === 1 ? '' : 's'}`, `${m.aheadBy} வாரம்`)) : ''));
// The table for Print / PDF / Excel: one line per member who paid ahead, under their group, with each group's total and the grand total.
export function advanceTable(r) {
  const rows = [];
  for (const g of r.groups) {
    for (const m of g.members) rows.push([`${g.groupName} · ${g.number}`, m.name, planText(m.paymentPlan), m.dueSoFarPaise, m.collectedPaise, m.advancePaise, aheadText(m)]);
    rows.push([`${g.groupName} · ${g.number}`, `Group total (${g.members.length})`, '', '', '', sumOf(g.members), '']);
  }
  return { title: 'Chit advance report', subtitle: `${dateText(r.date)} · members who paid ahead of their dues`,
    columns: [{ label: 'Group' }, { label: 'Member' }, { label: 'Pays' }, { label: 'Due so far', money: true }, { label: 'Collected', money: true }, { label: 'Advance', money: true }, { label: 'Ahead of plan' }],
    rows, foot: ['Total', `${r.groups.reduce((t, g) => t + g.members.length, 0)} members`, '', '', '', r.groups.reduce((t, g) => t + sumOf(g.members), 0), ''] };
}

// Chit module · Advance report (beside the Final report): on a day, every member who has paid more than is due so far, group by group.
export default function ChitAdvanceReport({ L, date, onDate }) {
  const day = date || localToday(), [r, setR] = useState(null), [error, setError] = useState(''), [q, setQ] = useState(''), [plan, setPlan] = useState('');
  useEffect(() => { let live = true; setR(null); setError(''); api(`/chit/advance-report?date=${day}`).then(x => live && setR(x)).catch(e => live && setError(e.message)); return () => { live = false; }; }, [day]);
  const want = s => !q.trim() || s.toLowerCase().includes(q.trim().toLowerCase());
  const groups = r ? r.groups.map(g => ({ ...g, members: g.members.filter(m => (!plan || m.paymentPlan === plan) && (want(g.groupName + ' ' + g.number) || want(m.name))) })).filter(g => g.members.length) : [];
  const people = groups.flatMap(g => g.members), ahead = people.filter(m => m.paymentPlan !== 'monthly' && m.aheadPaise > 0);
  return (
    <div className="panel">
      {r && <div className="toolbar-end"><ExportBar L={L} make={() => advanceTable({ ...r, groups })} /></div>}
      <div className="row daybar">
        <button type="button" className="btn sm" onClick={() => onDate(shiftDay(day, -1))}>{L('← Previous day', '← முந்தைய நாள்')}</button>
        <input type="date" aria-label={L('Day', 'நாள்')} value={day} max={localToday()} onChange={e => e.target.value && onDate(e.target.value)} style={{ maxWidth: 170 }} />
        <button type="button" className="btn sm" disabled={day >= localToday()} onClick={() => onDate(shiftDay(day, 1))}>{L('Next day →', 'அடுத்த நாள் →')}</button>
        {day !== localToday() && <button type="button" className="btn sm" onClick={() => onDate(localToday())}>{L('Today', 'இன்று')}</button>}
        <input type="search" aria-label={L('Search member or group', 'உறுப்பினர் அல்லது குழு தேடு')} placeholder={L('Search member or group', 'உறுப்பினர் / குழு தேடு')} value={q} onChange={e => setQ(e.target.value)} style={{ maxWidth: 220 }} />
      </div>
      <div className="gw-chips pp-tabs" role="group" aria-label={L('Payment plan', 'செலுத்தும் முறை')} style={{ margin: '8px 0' }}>{['', ...PLANS].map(p => <button key={p} type="button" className="btn sm quiet" aria-pressed={plan === p} onClick={() => setPlan(p)}>{p ? planText(p, L) : L('All plans', 'அனைத்தும்')}</button>)}</div>
      <p className="note">{L('Advance: paid above everything due so far, for the coming months. Ahead of plan: a daily or weekly member who has paid more than their days or weeks so far ask for; it is not added to the advance. Company members are left out.', 'முன்பணம்: இதுவரை செலுத்த வேண்டியதை விட அதிகம். திட்டத்தை விட முன்: தினசரி அல்லது வாராந்திர உறுப்பினர் இதுவரையிலான நாட்கள்/வாரங்களை விட அதிகம் செலுத்தியது; முன்பணத்தில் சேராது. நிறுவன உறுப்பினர்கள் இல்லை.')}</p>
      {error && <div className="alert" role="alert">{error}</div>}
      {!r && !error && <p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p>}
      {r && <>
        <Tiles>
          <Tile label={L('Total advance', 'மொத்த முன்பணம்')} value={paiseINR(sumOf(people))} className="pos" />
          <Tile label={L('Members with advance', 'முன்பணம் உள்ள உறுப்பினர்கள்')} value={people.filter(m => m.advancePaise > 0).length} />
          <Tile label={L('Daily / weekly members ahead of plan', 'திட்டத்தை விட முன் உள்ள தினசரி / வாராந்திர உறுப்பினர்கள்')} value={ahead.length} />
          <Tile label={L('Groups', 'குழுக்கள்')} value={groups.length} />
        </Tiles>
        {!groups.length && <p className="note">{L('No member has paid ahead on this day.', 'இந்த நாளில் யாரும் முன்பணம் செலுத்தவில்லை.')}</p>}
        {groups.map(g => <div className="box" key={g.groupId} style={{ minWidth: 0, marginTop: 12 }}>
          <h3 style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}><span>{g.groupName} · {g.number} <small className="sub">{paiseINR(g.valuePaise)} · {L(`month ${g.monthsDue} of ${g.months}`, `${g.months} இல் ${g.monthsDue} மாதம்`)}</small></span>
            <span className="pos">{paiseINR(sumOf(g.members))}</span></h3>
          <div className="scroll"><table>
            <thead><tr><th className="l">{L('Member', 'உறுப்பினர்')}</th><th className="l">{L('Pays', 'முறை')}</th><th>{L('Due so far', 'இதுவரை செலுத்த வேண்டியது')}</th><th>{L('Collected', 'வசூல்')}</th><th>{L('Advance', 'முன்பணம்')}</th><th>{L('Ahead of plan', 'திட்டத்தை விட முன்')}</th></tr></thead>
            <tbody>{g.members.map((m, i) => <tr key={i} style={{ background: 'var(--gold-soft)' }}><td className="l">{m.name}</td><td className="l">{planText(m.paymentPlan, L)}</td><td style={{ whiteSpace: 'nowrap' }}>{paiseINR(m.dueSoFarPaise)}</td><td style={{ whiteSpace: 'nowrap' }}>{paiseINR(m.collectedPaise)}</td><td style={{ whiteSpace: 'nowrap', fontWeight: 700 }}>{m.advancePaise ? paiseINR(m.advancePaise) : '—'}</td><td style={{ whiteSpace: 'nowrap' }}>{aheadText(m, L) || '—'}</td></tr>)}</tbody>
          </table></div>
        </div>)}
      </>}
    </div>
  );
}
