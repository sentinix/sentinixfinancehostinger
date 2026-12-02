import React, { useEffect, useMemo, useRef, useState } from 'react';

// A drop-down you can type in: opening it lists every option, typing narrows the list to the options containing what was typed (capitals and spaces do not matter),
// the arrow keys and Enter, or a tap, choose one. Used wherever a list can be long (members, groups, months). options: [{ value, label }]; emptyLabel adds a first
// option with value '' (for example "Not now"); onChange(value) gets the chosen value as text.
const squash = t => String(t || '').toLowerCase().replace(/\s+/g, '');

export default function SearchSelect({ value, options, onChange, emptyLabel, placeholder, ariaLabel, L = en => en, disabled = false, className = '', tabPicks = false, typeToPick = false }) {
  const all = useMemo(() => (emptyLabel ? [{ value: '', label: emptyLabel }, ...options] : options), [options, emptyLabel]);
  const ph = placeholder === undefined ? L('Type to search…', 'தேட தட்டச்சு செய்யுங்கள்…') : placeholder;
  const chosen = all.find(o => String(o.value) === String(value));
  const [q, setQ] = useState(''), [open, setOpen] = useState(false), [at, setAt] = useState(0), [box, setBox] = useState(null), wrap = useRef(null), input = useRef(null), list = useRef(null);
  const s = squash(q);
  const shown = useMemo(() => {
    if (!s) return all;
    // Ranking: an option whose code is exactly what was typed first ("9" → "9 · ULLZALA…" before "19 · …"), then those starting with it, then the rest. A leading ★ (a usual vegetable) is ignored.
    const core = o => squash(o.label).replace(/^★/, ''), hit = all.filter(o => squash(o.label).includes(s)), rank = o => (core(o).startsWith(s + '·') ? 0 : core(o).startsWith(s) ? 1 : 2);
    return hit.map((o, i) => [o, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(x => x[0]);
  }, [all, s]);
  useEffect(() => { setAt(0); }, [q, open]);
  useEffect(() => {
    if (!open) return undefined;
    const away = e => { if (wrap.current && !wrap.current.contains(e.target) && !(list.current && list.current.contains(e.target))) close(); };
    const move = e => { if (!(list.current && list.current.contains(e.target))) close(); };
    document.addEventListener('mousedown', away); window.addEventListener('scroll', move, true); window.addEventListener('resize', close);
    return () => { document.removeEventListener('mousedown', away); window.removeEventListener('scroll', move, true); window.removeEventListener('resize', close); };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const el = list.current && list.current.children[at]; if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' }); }, [at]);
  function close() { setOpen(false); setQ(''); }
  const show = () => {
    if (disabled) return;
    const r = input.current.getBoundingClientRect(), below = window.innerHeight - r.bottom, room = Math.max(160, Math.min(320, below > 200 ? below - 12 : r.top - 12));
    setBox(below > 200 ? { left: r.left, top: r.bottom + 2, width: Math.max(r.width, 220), maxHeight: room } : { left: r.left, bottom: window.innerHeight - r.top + 2, width: Math.max(r.width, 220), maxHeight: room });
    setOpen(true);
  };
  const pick = o => { onChange(String(o.value)); close(); };
  const key = e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); if (!open) show(); else setAt(i => Math.min(shown.length - 1, i + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setAt(i => Math.max(0, i - 1)); }
    else if (e.key === 'Enter') { if (open && typeToPick && !q) { close(); return; } if (open) { e.preventDefault(); if (shown[at]) pick(shown[at]); } }   // typeToPick: Enter on an empty box picks nothing (moves on)
    else if (e.key === 'Escape') close();
    else if (e.key === 'Tab') { if (tabPicks && open && q && shown[at]) onChange(String(shown[at].value)); close(); }   // tabPicks: Tab takes the highlighted match you typed, like Enter, and moves on
  };
  return (
    <span ref={wrap} className={'ss ' + className}>
      <input ref={input} type="text" role="combobox" aria-label={ariaLabel} aria-expanded={open} aria-autocomplete="list" autoComplete="off" disabled={disabled} spellCheck="false"
        value={open ? q : (chosen && chosen.value !== '' ? chosen.label : '')} placeholder={open ? L('Type to search…', 'தேட தட்டச்சு செய்யுங்கள்…') : (chosen && chosen.value === '' ? chosen.label : ph)}
        onFocus={show} onClick={() => { if (!open) show(); }} onChange={e => { setQ(e.target.value); if (!open) show(); }} onKeyDown={key} />
      <span className="ss-arrow" aria-hidden="true">▾</span>
      {open && box && <ul ref={list} role="listbox" className="ss-list" style={box}>
        {shown.map((o, i) => <li key={String(o.value)} role="option" aria-selected={String(o.value) === String(value)} className={(i === at ? 'on ' : '') + (String(o.value) === String(value) ? 'cur ' : '') + (o.cls || '')}
          onMouseDown={e => { e.preventDefault(); pick(o); }} onMouseEnter={() => setAt(i)}>{o.label}</li>)}
        {!shown.length && <li className="none">{L(`No match for “${q}”`, `“${q}” க்குப் பொருத்தம் இல்லை`)}</li>}
      </ul>}
    </span>
  );
}
