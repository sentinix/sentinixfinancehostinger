import React, { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import ExportBar from '../chit/ExportBar.jsx';
import { Tile, Tiles } from '../chit/Tiles.jsx';
import { paiseINR } from '../chit/shared.js';
import { dateText, localToday } from '../chit/chitBook.js';
import { shiftDay } from '../chit/dayReport.js';

// The table for Print / PDF / Excel: one line per member who paid ahead, under their group, with each group's total and the grand total.
export function advanceTable(r) {
  const rows = [];
  for (const g of r.groups) {
    for (const m of g.members) rows.push([`${g.groupName} · ${g.number}`, m.name, m.dueSoFarPaise, m.collectedPaise, m.advancePaise]);
    rows.push([`${g.groupName} · ${g.number}`, `Group total (${g.members.length})`, '', '', g.advancePaise]);
  }
  return { title: 'Chit advance report', subtitle: `${dateText(r.date)} · members who paid ahead of their dues`,
    columns: [{ label: 'Group' }, { label: 'Member' }, { label: 'Due so far', money: true }, { label: 'Collected', money: true }, { label: 'Advance', money: true }],
    rows, foot: ['Total', `${r.totals.members} members`, '', '', r.totals.advancePaise] };
}

// Chit module · Advance report (beside the Final report): on a day, every member who has paid more than is due so far, group by group.
export default function ChitAdvanceReport({ L, date, onDate }) {
  const day = date || localToday(), [r, setR] = useState(null), [error, setError] = useState(''), [q, setQ] = useState('');
  useEffect(() => { let live = true; setR(null); setError(''); api(`/chit/advance-report?date=${day}`).then(x => live && setR(x)).catch(e => live && setError(e.message)); return () => { live = false; }; }, [day]);
  const want = s => !q.trim() || s.toLowerCase().includes(q.trim().toLowerCase());
  const groups = r ? r.groups.map(g => (want(g.groupName + ' ' + g.number) ? g : { ...g, members: g.members.filter(m => want(m.name)) })).filter(g => g.members.length) : [];
  return (
    <div className="panel">
      {r && <div className="toolbar-end"><ExportBar L={L} make={() => advanceTable(r)} /></div>}
      <div className="row daybar">
        <button type="button" className="btn sm" onClick={() => onDate(shiftDay(day, -1))}>{L('← Previous day', '← முந்தைய நாள்')}</button>
        <input type="date" aria-label={L('Day', 'நாள்')} value={day} max={localToday()} onChange={e => e.target.value && onDate(e.target.value)} style={{ maxWidth: 170 }} />
        <button type="button" className="btn sm" disabled={day >= localToday()} onClick={() => onDate(shiftDay(day, 1))}>{L('Next day →', 'அடுத்த நாள் →')}</button>
        {day !== localToday() && <button type="button" className="btn sm" onClick={() => onDate(localToday())}>{L('Today', 'இன்று')}</button>}
        <input type="search" aria-label={L('Search member or group', 'உறுப்பினர் அல்லது குழு தேடு')} placeholder={L('Search member or group', 'உறுப்பினர் / குழு தேடு')} value={q} onChange={e => setQ(e.target.value)} style={{ maxWidth: 220 }} />
      </div>
      <p className="note">{L('Members who have paid more than is due so far (an advance for the coming months), as on this day. Company members are left out.', 'இந்த நாள் வரை செலுத்த வேண்டியதை விட அதிகம் செலுத்திய உறுப்பினர்கள் (வரும் மாதங்களுக்கான முன்பணம்).')}</p>
      {error && <div className="alert" role="alert">{error}</div>}
      {!r && !error && <p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p>}
      {r && <>
        <Tiles>
          <Tile label={L('Total advance', 'மொத்த முன்பணம்')} value={paiseINR(r.totals.advancePaise)} className="pos" />
          <Tile label={L('Members with advance', 'முன்பணம் உள்ள உறுப்பினர்கள்')} value={r.totals.members} />
          <Tile label={L('Groups', 'குழுக்கள்')} value={r.totals.groups} />
        </Tiles>
        {!groups.length && <p className="note">{L('No member has paid ahead on this day.', 'இந்த நாளில் யாரும் முன்பணம் செலுத்தவில்லை.')}</p>}
        {groups.map(g => <div className="box" key={g.groupId} style={{ minWidth: 0, marginTop: 12 }}>
          <h3 style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}><span>{g.groupName} · {g.number} <small className="sub">{paiseINR(g.valuePaise)} · {L(`month ${g.monthsDue} of ${g.months}`, `${g.months} இல் ${g.monthsDue} மாதம்`)}</small></span>
            <span className="pos">{paiseINR(g.members.reduce((t, m) => t + m.advancePaise, 0))}</span></h3>
          <div className="scroll"><table>
            <thead><tr><th className="l">{L('Member', 'உறுப்பினர்')}</th><th>{L('Due so far', 'இதுவரை செலுத்த வேண்டியது')}</th><th>{L('Collected', 'வசூல்')}</th><th>{L('Advance', 'முன்பணம்')}</th></tr></thead>
            <tbody>{g.members.map((m, i) => <tr key={i} style={{ background: 'var(--gold-soft)' }}><td className="l">{m.name}</td><td style={{ whiteSpace: 'nowrap' }}>{paiseINR(m.dueSoFarPaise)}</td><td style={{ whiteSpace: 'nowrap' }}>{paiseINR(m.collectedPaise)}</td><td style={{ whiteSpace: 'nowrap', fontWeight: 700 }}>{paiseINR(m.advancePaise)}</td></tr>)}</tbody>
          </table></div>
        </div>)}
      </>}
    </div>
  );
}
