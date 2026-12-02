import React, { useEffect, useRef, useState } from 'react';
import { suggestGroups, STATUS_TEXT, roundText } from './chitBook.js';
import { paiseINR } from './shared.js';

const STATUS_TA = { running: 'நடக்கிறது', completed: 'முடிந்தது', upcoming: 'பின்னர் தொடங்கும்' };
const about = (g, L) => L(`${g.number} · ${paiseINR(g.valuePaise)} · ${g.months} months${g.round > 1 ? ' · ' + roundText(g) : ''}`, `${g.number} · ${paiseINR(g.valuePaise)} · ${g.months} மாதம்${g.round > 1 ? ' · சுற்று ' + g.round : ''}`);

// Choose a group by typing part of its name or number: matching groups are suggested as you type (arrow keys and Enter, or tap one). Until one is chosen, every group
// is listed below the box, following what is typed, each with a button (action) to open it; renderList(q) draws another list there instead. value: the chosen id;
// onPick(id) ('' when cleared).
export default function GroupPicker({ groups, value, onPick, action = 'Open', renderList, L = (en) => en }) {
  const chosen = groups.find(g => g.id === value);
  const [q, setQ] = useState(''), [open, setOpen] = useState(false), [at, setAt] = useState(0), box = useRef(null);
  const list = suggestGroups(groups, q, groups.length);   // every match: the box scrolls, and a group that starts later must not be cut off after the running ones
  const statusText = s => (STATUS_TEXT[s] ? L(STATUS_TEXT[s], STATUS_TA[s]) : '');
  useEffect(() => { setAt(0); }, [q]);
  useEffect(() => {
    const away = e => { if (box.current && !box.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, []);
  const pick = g => { onPick(g.id); setQ(''); setOpen(false); };
  const key = e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setAt(i => Math.min(list.length - 1, i + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setAt(i => Math.max(0, i - 1)); }
    else if (e.key === 'Enter') { if (open && list[at]) { e.preventDefault(); pick(list[at]); } }
    else if (e.key === 'Escape') setOpen(false);
  };
  return (
    <>
      <div className="picker-row">
      <div ref={box} style={{ position: 'relative', maxWidth: 560, flex: '1 1 320px' }}>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 12, letterSpacing: '.04em', textTransform: 'uppercase', color: 'var(--muted)', maxWidth: 560 }}>{L('Group', 'குழு')}
          <input role="combobox" aria-label={L('Group', 'குழு')} aria-expanded={open && list.length > 0} aria-autocomplete="list" autoComplete="off" autoFocus={!chosen}
            value={open || !chosen ? q : `${chosen.name} · ${chosen.number}`} placeholder={L('Type the group name or number', 'குழு பெயர் அல்லது நம்பரை டைப் செய்யுங்கள்')}
            style={{ width: '100%', textTransform: 'none', letterSpacing: 0, fontSize: 15, color: 'var(--ink)' }}
            onFocus={() => { setOpen(true); if (chosen) setQ(''); }} onChange={e => { setQ(e.target.value); setOpen(true); }} onKeyDown={key} />
        </label>
        {chosen && !open && <button type="button" className="btn sm" style={{ position: 'absolute', right: 6, bottom: 6 }} aria-label={L('Clear the group', 'குழுவை நீக்கு')} onClick={() => { onPick(''); setQ(''); setOpen(true); }}>×</button>}
        {open && q && <ul role="listbox" style={{ position: 'absolute', left: 0, right: 0, top: '100%', zIndex: 30, margin: '2px 0 0', padding: 4, listStyle: 'none',
          background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 8, boxShadow: '0 8px 24px rgba(0,0,0,.12)', maxHeight: 320, overflowY: 'auto' }}>
          {list.map((g, i) => <li key={g.id} role="option" aria-selected={i === at} onMouseDown={e => { e.preventDefault(); pick(g); }} onMouseEnter={() => setAt(i)}
            style={{ padding: '8px 10px', borderRadius: 6, cursor: 'pointer', background: i === at ? 'var(--sunk)' : 'transparent' }}>
            <b>{g.name}</b> <span className="sub">· {about(g, L)} · {statusText(g.status)}</span></li>)}
          {!list.length && <li className="sub" style={{ padding: '8px 10px' }}>{L(`No group matches “${q}”.`, `“${q}” என்ற குழு இல்லை.`)}</li>}
        </ul>}
      </div>
      {chosen && <button type="button" className="btn" onClick={() => onPick('')}>{L('← All groups', '← அனைத்து குழுக்கள்')}</button>}
      </div>
      {!chosen && (renderList ? renderList(q) : <GroupList groups={groups} q={q} onPick={id => onPick(id)} action={action} L={L} />)}
    </>
  );
}

// Every group under the box, following what is typed there: running ones first. Tap a row to open it.
function GroupList({ groups, q, onPick, action, L }) {
  const statusText = s => (STATUS_TEXT[s] ? L(STATUS_TEXT[s], STATUS_TA[s]) : '');
  const list = suggestGroups(groups, q, groups.length);
  if (!list.length) return <p className="note" style={{ marginTop: 10 }}>{L(`No group matches “${q}”.`, `“${q}” என்ற குழு இல்லை.`)}</p>;
  return (
    <div style={{ marginTop: 12 }}>
      <p className="sub" style={{ margin: '0 0 4px' }}>{q ? L(`${list.length} of ${groups.length} groups match`, `${groups.length} குழுக்களில் ${list.length} பொருந்துகின்றன`) : L(`${groups.length} groups`, `${groups.length} குழுக்கள்`)}</p>
      <table>
        <thead><tr><th className="l">{L('Group', 'குழு')}</th><th>{L('Members', 'உறுப்பினர்கள்')}</th></tr></thead>
        <tbody>{list.map(g => <tr key={g.id} onClick={() => onPick(g.id)} style={{ cursor: 'pointer' }}>
          <td className="l" style={{ whiteSpace: 'normal' }}><b>{g.name}</b> <span className={g.status === 'running' ? 'pos' : 'sub'}>· {statusText(g.status)}</span>
            <div className="sub">{about(g, L)}</div>
            <button type="button" className="btn sm pri" style={{ marginTop: 6 }} onClick={e => { e.stopPropagation(); onPick(g.id); }}>{action}</button></td>
          <td>{g.memberCount}</td></tr>)}</tbody>
      </table>
    </div>
  );
}
