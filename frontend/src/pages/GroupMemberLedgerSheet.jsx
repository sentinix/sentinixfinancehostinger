import React, { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import SearchSelect from '../components/SearchSelect.jsx';
import { download } from '../utils/format.js';
import { dateText, sortedGroups } from '../chit/chitBook.js';
import { aboutGroup } from '../chit/auctionReport.js';
import { COLUMNS, cellOf, cycleFor, memberRows, memberSheetCsv, memberSheetFile, printMemberSheet, sheetNotes } from '../chit/memberSheet.js';

const cls = c => [c.num ? 'n' : '', c.mark ? 'gms-hi' : ''].join(' ').trim() || undefined;

function Sheet({ L, group, schedule, sheet, asked, onCycle }) {
  const cycle = cycleFor(sheet, group.months, asked), data = { group, schedule, sheet, cycle }, { line, rows, totals } = memberRows(data);
  return (
    <>
      <div className="head"><div><h3>{group.name}</h3><span className="sub">{aboutGroup(L, group)}</span></div>
        <span className="row">
          <label className="inline">{L('Auction cycle', 'ஏல மாதம்')} <select value={cycle} onChange={e => onCycle(e.target.value)}>
            {schedule.months.map(m => <option key={m.month} value={m.month}>{L(`Month ${m.month}`, `மாதம் ${m.month}`)} · {dateText(m.date)}{m.month === sheet.latest ? L(' · latest', ' · சமீபத்தியது') : ''}</option>)}</select></label>
          <button type="button" className="btn" disabled={!rows.length} onClick={() => download(memberSheetFile(group, cycle), memberSheetCsv(L, data), 'text/csv;charset=utf-8')}>{L('Export Excel (.csv)', 'Excel பதிவிறக்கு (.csv)')}</button>
          <button type="button" className="btn pri" disabled={!rows.length} onClick={() => printMemberSheet(L, data)}>{L('Print / PDF', 'அச்சிடு / PDF')}</button></span></div>
      {!rows.length ? <p className="note">{L('No member in this group yet.', 'இந்த குழுவில் இன்னும் உறுப்பினர் இல்லை.')}</p> : <div className="scroll"><table className="gas-table gms-table">
        <thead><tr>{COLUMNS.map(c => <th key={c.key} className={cls(c)}>{L(...c.label)}</th>)}</tr></thead>
        <tbody>{rows.map(r => <tr key={r.key}>{COLUMNS.map(c => <td key={c.key} className={cls({ num: c.num })}>{cellOf(c, r)}</td>)}</tr>)}</tbody>
        <tfoot><tr>{COLUMNS.map(c => <th key={c.key} className={cls({ num: c.num })}>{c.key === 'name' ? L('TOTAL', 'மொத்தம்') : c.sum ? cellOf(c, totals) : ''}</th>)}</tr></tfoot>
      </table></div>}
      {sheetNotes(L, { ...data, line }).map(n => <p key={n} className="note">{n}</p>)}
      <p className="note">{L('Whole rupees; dues and passbooks keep the paise. # is the member’s place in the group.', 'முழு ரூபாயில்; நிலுவையும் பாஸ்புக்கும் பைசாவுடன். # என்பது குழுவில் உறுப்பினரின் இடம்.')}</p>
    </>
  );
}

// Reports & Cash Tally → Individual Group Report: every member of the group chosen (?g=) on one line, for one auction cycle (?c=, the latest auctioned to begin with).
export default function GroupMemberLedgerSheet({ L, groups, id, cycle, onPick }) {
  const list = sortedGroups(groups), group = list.find(g => g.id === id) || list.find(g => g.status === 'running') || list[0], gid = group ? group.id : '';
  const [data, setData] = useState(null), [error, setError] = useState('');
  useEffect(() => {
    setData(null); setError('');
    if (!gid) return undefined;
    let live = true; const at = `/chit/groups/${encodeURIComponent(gid)}`;
    Promise.all([api(`${at}/auctions`), api(`${at}/member-sheet`)]).then(([schedule, sheet]) => live && setData({ schedule, sheet }), e => live && setError(e.message));
    return () => { live = false; };
  }, [gid]);
  if (!group) return <div className="panel"><p className="note">{L('No chit group yet.', 'இன்னும் சீட்டு குழு இல்லை.')}</p></div>;
  return (
    <div className="panel">
      <div className="gas-bar"><label>{L('Chit group', 'சீட்டு குழு')}<SearchSelect L={L} ariaLabel={L('Chit group', 'சீட்டு குழு')} value={gid} onChange={g => onPick(g, '')} options={list.map(g => ({ value: g.id, label: `${g.name} · ${g.number}` }))} /></label></div>
      {error ? <div className="alert" role="alert">{error}</div> : !data || data.sheet.group.id !== gid ? <p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p>
        : <Sheet L={L} group={group} {...data} asked={cycle} onCycle={c => onPick(gid, c)} />}
    </div>
  );
}
