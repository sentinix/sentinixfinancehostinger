import React, { useEffect, useRef, useState } from 'react';
import { phoneText } from './chitBook.js';
import { suggestMembers } from './memberPay.js';

// Choose a member by typing part of the name or phone number: matching members are suggested as you type (arrow keys and Enter, or tap one). members: [{ id, name, phone,
// groups? }]; value: the chosen id; onPick(id) ('' when cleared); onQuery(text): told what is typed, so a list on the page can follow the search;
// suggestEmpty: false to suggest only once something is typed (when the page lists everyone anyway).
export default function MemberPicker({ members, value, onPick, onQuery, label, placeholder, autoFocus = false, suggestEmpty = true, L = (en) => en }) {
  const chosen = members.find(m => m.id === value);
  if (label === undefined) label = L('Member', 'உறுப்பினர்');
  if (placeholder === undefined) placeholder = L('Type a name or phone number', 'பெயர் அல்லது போன் நம்பரை டைப் செய்யுங்கள்');
  const [q, setQ] = useState(''), [open, setOpen] = useState(false), [at, setAt] = useState(0), box = useRef(null);
  const list = suggestMembers(members, q, 8);
  useEffect(() => { setAt(0); if (onQuery) onQuery(q); }, [q]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const away = e => { if (box.current && !box.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, []);
  const pick = m => { onPick(m.id); setQ(''); setOpen(false); };
  const key = e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setAt(i => Math.min(list.length - 1, i + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setAt(i => Math.max(0, i - 1)); }
    else if (e.key === 'Enter') { if (open && list[at]) { e.preventDefault(); pick(list[at]); } }
    else if (e.key === 'Escape') setOpen(false);
  };
  const groupsOf = m => (m.groups ? L(` · ${m.groups.length} group${m.groups.length === 1 ? '' : 's'}`, ` · ${m.groups.length} குழு`) : '');
  return (
    <div ref={box} style={{ position: 'relative', maxWidth: 560 }}>
      <label style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 12, letterSpacing: '.04em', textTransform: 'uppercase', color: 'var(--muted)', maxWidth: 560 }}>{label}
        <input role="combobox" aria-expanded={open && list.length > 0} aria-autocomplete="list" autoComplete="off" autoFocus={autoFocus}
          value={open || !chosen ? q : `${chosen.name} · ${phoneText(chosen.phone)}`} placeholder={placeholder}
          style={{ width: '100%', textTransform: 'none', letterSpacing: 0, fontSize: 15, color: 'var(--ink)' }}
          onFocus={() => { setOpen(true); if (chosen) setQ(''); }} onChange={e => { setQ(e.target.value); setOpen(true); }} onKeyDown={key} />
      </label>
      {chosen && !open && <button type="button" className="btn sm" style={{ position: 'absolute', right: 6, bottom: 6 }} aria-label={L('Clear the member', 'உறுப்பினரை நீக்கு')} onClick={() => { onPick(''); setQ(''); setOpen(true); }}>×</button>}
      {open && (q || suggestEmpty) && (list.length > 0 || q) && <ul role="listbox" style={{ position: 'absolute', left: 0, right: 0, maxWidth: 560, top: '100%', zIndex: 30, margin: '2px 0 0', padding: 4, listStyle: 'none',
        background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 8, boxShadow: '0 8px 24px rgba(0,0,0,.12)', maxHeight: 320, overflowY: 'auto' }}>
        {list.map((m, i) => <li key={m.id} role="option" aria-selected={i === at} onMouseDown={e => { e.preventDefault(); pick(m); }} onMouseEnter={() => setAt(i)}
          style={{ padding: '8px 10px', borderRadius: 6, cursor: 'pointer', background: i === at ? 'var(--sunk)' : 'transparent' }}>
          <b>{m.name}</b> <span className="sub">· {phoneText(m.phone)}{groupsOf(m)}</span></li>)}
        {!list.length && <li className="sub" style={{ padding: '8px 10px' }}>{L(`No member matches “${q}”.`, `“${q}” என்ற உறுப்பினர் இல்லை.`)}</li>}
      </ul>}
    </div>
  );
}
