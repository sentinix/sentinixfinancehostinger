import React, { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { paiseINR } from './shared.js';
import { dateText, entryLabel, MODE_TEXT } from './chitBook.js';

// One member's month, change by change (newest first): each entry added (who, when, receipt, how paid, where a move went or came from), every correction of its amount,
// date or mode (before → after, who, why) and every delete (who, why). Read from GET /chit/groups/:id/collection/:month/activity.
const when = at => { if (!at) return ''; if (at.length <= 10) return dateText(at); const d = new Date(at); return isNaN(d) ? at : d.toLocaleString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }); };
const amt = p => (p < 0 ? '−' + paiseINR(-p) : paiseINR(p));
export default function MonthActivity({ L, groupId, month, memberId }) {
  const [d, setD] = useState(null), [err, setErr] = useState('');
  useEffect(() => { api(`/chit/groups/${groupId}/collection/${month}/activity?memberId=${memberId}`).then(setD).catch(e => setErr(e.message)); }, [groupId, month, memberId]);
  if (err) return <p className="neg">{err}</p>;
  if (!d) return <p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p>;
  const what = e => entryLabel(e.entry, groupId) + (e.entry.receiptNo ? ` · ${L('Receipt', 'ரசீது')} ${e.entry.receiptNo}` : '') + (e.entry.collectedBy ? ` · ${L('collected by', 'வசூலித்தவர்')} ${e.entry.collectedBy}` : '') + (e.entry.note ? ` · ${e.entry.note}` : '');
  const change = e => [e.from.amountPaise !== e.to.amountPaise ? `${amt(e.from.amountPaise)} → ${amt(e.to.amountPaise)}` : '', (e.from.lateFeePaise || 0) !== (e.to.lateFeePaise || 0) ? `${L('late fee', 'தாமதக் கட்டணம்')} ${paiseINR(e.from.lateFeePaise || 0)} → ${paiseINR(e.to.lateFeePaise || 0)}` : '', e.from.date !== e.to.date ? `${dateText(e.from.date)} → ${dateText(e.to.date)}` : '',
    (e.from.mode || '') !== (e.to.mode || '') ? `${MODE_TEXT[e.from.mode] || e.from.mode || '–'} → ${MODE_TEXT[e.to.mode] || e.to.mode || '–'}` : '', e.from.collectedBy && e.from.collectedBy !== e.to.collectedBy ? `${e.from.collectedBy} → ${e.to.collectedBy}` : ''].filter(Boolean).join(' · ');
  // Each entry: how many times it was corrected afterwards, and whether it was deleted (shown on its Added row).
  const fate = {};
  for (const e of d.events) { const f = fate[e.entry.id] = fate[e.entry.id] || { edits: 0, deleted: false, now: e.entry }; if (e.type === 'edited') f.edits += 1; if (e.type === 'deleted') f.deleted = true; f.now = e.entry; }
  const fateOf = e => { const f = fate[e.entry.id] || { edits: 0 }; return <div style={{ marginTop: 3 }}>
    {f.edits > 0 ? <span className="fbadge gold">{L(`Edited ${f.edits}×`, `${f.edits} முறை திருத்தப்பட்டது`)} · {L('now', 'இப்போது')} {amt(f.now.amountPaise)}{f.now.date !== e.entry.date ? ` · ${dateText(f.now.date)}` : ''}</span>
      : <span className="fbadge mute">{L('Not edited', 'திருத்தப்படவில்லை')}</span>}
    {f.deleted && <> <span className="fbadge bad">{L('Deleted later', 'பின்னர் நீக்கப்பட்டது')}</span></>}</div>; };
  const TYPE = { added: [L('Added', 'சேர்க்கப்பட்டது'), 'good'], edited: [L('Corrected', 'திருத்தப்பட்டது'), 'gold'], deleted: [L('Deleted', 'நீக்கப்பட்டது'), 'bad'] };
  return (
    <div className="panel" style={{ marginTop: 8 }}>
      <b>{L(`Activity: ${d.member.name} · ${d.group.name} · Month ${d.month}`, `செயல்பாடு: ${d.member.name} · மாதம் ${d.month}`)}</b>
      <span className="sub"> · {d.entries} {L('entries', 'பதிவுகள்')} · {L('paid now', 'இப்போது செலுத்தியது')} {paiseINR(d.paidPaise)}</span>
      {!d.events.length ? <p className="note">{L('Nothing entered for this month.', 'இந்த மாதம் பதிவு இல்லை.')}</p> : <div className="scroll"><table style={{ marginTop: 6 }}>
        <thead><tr><th className="l">{L('When', 'எப்போது')}</th><th className="l">{L('What happened', 'என்ன')}</th><th className="l">{L('Entry', 'பதிவு')}</th><th>{L('Amount', 'தொகை')}</th><th className="l">{L('By', 'யார்')}</th><th className="l">{L('Why', 'ஏன்')}</th></tr></thead>
        <tbody>{d.events.map((e, i) => <tr key={i}>
          <td className="l" style={{ whiteSpace: 'nowrap' }}>{when(e.at)}</td>
          <td className="l"><span className={'fbadge ' + TYPE[e.type][1]}>{TYPE[e.type][0]}</span>{e.type === 'edited' && <div className="sub">{change(e)}</div>}{e.type === 'added' && fateOf(e)}</td>
          <td className="l">{what(e)}<div className="sub">{L('for', 'தேதி')} {dateText(e.entry.date)}{e.entry.mode ? ' · ' + (MODE_TEXT[e.entry.mode] || e.entry.mode) : ''}</div></td>
          <td className={e.entry.amountPaise < 0 ? 'neg' : ''}>{amt(e.type === 'edited' ? e.to.amountPaise : e.entry.amountPaise)}{e.entry.lateFeePaise > 0 && e.type !== 'edited' && <div className="sub">+ {L('late fee', 'தாமதக் கட்டணம்')} {paiseINR(e.entry.lateFeePaise)}</div>}</td>
          <td className="l">{e.by || '–'}</td><td className="l">{e.reason || ''}</td></tr>)}</tbody></table></div>}
    </div>
  );
}
