import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { api } from '../api/client.js';

// Who collected the money (or went and got none): the login itself unless another name is chosen. value: { name, save }; name '' is the login itself, so nobody has to
// touch it at the counter. Names come from the Field Agents list (Users & Roles) and the logins that collect; any other name can be typed, and kept in the list with `save`.
export const ME = { name: '', save: false };
export const personBody = v => (v && v.name ? { collectedBy: v.name, ...(v.save ? { saveCollector: true } : {}) } : {});
const norm = s => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();

// The names, kept so the next form opens with them at once; forgotten when someone signs in or out (App.jsx).
let kept = null;
export const forgetPeople = () => { kept = null; };
export function usePeople() {
  const [people, setPeople] = useState(kept);
  useEffect(() => { let live = true; api('/collection-agents').then(p => { kept = p; if (live) setPeople(p); }, () => {}); return () => { live = false; }; }, []);
  return people;
}

export default function CollectionPerson({ L, value, onChange, label, offerSave = true }) {
  const people = usePeople(), me = people ? people.me : '', id = useId(), input = useRef(null), list = useRef(null);
  const [typed, setTyped] = useState(null), [box, setBox] = useState(null), [at, setAt] = useState(-1);   // typed: the text while it is being changed (null: the chosen name)
  const names = people ? [{ name: me, me: true }, ...people.names] : [], q = norm(typed), find = s => names.find(n => norm(n.name) === norm(s));
  const shown = q ? names.filter(n => norm(n.name).includes(q)).sort((a, b) => norm(b.name).startsWith(q) - norm(a.name).startsWith(q)) : names;
  const place = () => { const r = input.current && input.current.getBoundingClientRect(); if (!r) return; const below = window.innerHeight - r.bottom, up = below < 180 && r.top > below;
    setBox({ left: r.left, width: r.width, maxHeight: Math.max(120, Math.min(280, (up ? r.top : below) - 12)), ...(up ? { bottom: window.innerHeight - r.top + 2 } : { top: r.bottom + 2 }) }); };
  const open = !!box;
  useEffect(() => {
    if (!open) return undefined;
    const move = e => { if (!(list.current && list.current.contains(e.target))) place(); };
    window.addEventListener('scroll', move, true); window.addEventListener('resize', place);
    return () => { window.removeEventListener('scroll', move, true); window.removeEventListener('resize', place); };
  }, [open]);
  useLayoutEffect(() => { if (open) place(); }, [value.name]);   // the reset link can push the box down
  useEffect(() => { const el = list.current && list.current.children[at]; if (el) el.scrollIntoView({ block: 'nearest' }); }, [at]);
  const take = name => { const n = find(name); onChange(!name.trim() || (n && n.me) ? ME : { name: n ? n.name : name.trim().replace(/\s+/g, ' '), save: !n && value.save }); };
  const close = () => { setBox(null); setTyped(null); setAt(-1); };
  const pick = n => { take(n.name); close(); };
  const type = e => { const v = e.target.value; setTyped(v); take(v); setAt(norm(v) && names.some(n => norm(n.name).includes(norm(v))) ? 0 : -1); if (!open) place(); };
  const key = e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); if (!open) place(); else setAt(i => Math.min(shown.length - 1, i + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setAt(i => Math.max(0, i - 1)); }
    else if (e.key === 'Enter' && open) { e.preventDefault(); if (shown[at]) pick(shown[at]); else close(); }
    else if (e.key === 'Escape' && open) { e.stopPropagation(); close(); }
  };
  const title = label || L('Collection person name', 'வசூலித்தவர் பெயர்');
  if (people && people.locked) return <div className="cp"><span className="cp-label">{title}</span><b className="cp-me">{me}</b></div>;
  const other = !!value.name, fresh = other && !!people && !find(value.name);
  return (
    <div className="cp">
      <div className="cp-top"><label className="cp-label" htmlFor={id}>{title}</label>{other && me && <button type="button" className="cp-reset" onClick={() => { onChange(ME); close(); }}>{L(`Reset to me (${me})`, `எனக்கு மாற்று (${me})`)}</button>}</div>
      <input ref={input} id={id} type="text" role="combobox" aria-expanded={open} aria-autocomplete="list" aria-controls={id + 'l'} autoComplete="off" spellCheck="false" maxLength={80} value={typed ?? (value.name || me)} placeholder={L('Type or choose a name', 'பெயரைத் தட்டச்சு செய்யவும்')}
        onFocus={e => { e.target.select(); place(); }} onClick={() => { if (!open) place(); }} onBlur={close} onChange={type} onKeyDown={key} />
      {open && shown.length > 0 && <ul ref={list} id={id + 'l'} role="listbox" className="ss-list" style={box} onMouseDown={e => e.preventDefault()}>{shown.map((n, i) => <li key={n.name} role="option" aria-selected={norm(n.name) === norm(value.name || me)} className={(i === at ? 'on ' : '') + (norm(n.name) === norm(value.name || me) ? 'cur' : '')}
        onClick={() => pick(n)} onMouseEnter={() => setAt(i)}>{n.name}{n.me ? <small> · {L('me', 'நான்')}</small> : n.phone || n.route ? <small> · {[n.phone, n.route].filter(Boolean).join(' · ')}</small> : null}</li>)}</ul>}
      {offerSave && fresh && typed === null && <label className="check cp-save"><input type="checkbox" checked={value.save} onChange={e => onChange({ ...value, save: e.target.checked })} /> {L(`Add ${value.name} to the Field Agents list`, `${value.name}-ஐ வசூல் முகவர் பட்டியலில் சேர்`)}</label>}
    </div>
  );
}

// Paid or not paid: the first choice on every collection form.
export function PaidSwitch({ L, notPaid, onChange }) {
  return <div className="cp-switch" role="group" aria-label={L('Did they pay?', 'பணம் செலுத்தினாரா?')}>{[[false, L('Paid', 'செலுத்தினார்')], [true, L('Not paid', 'செலுத்தவில்லை')]].map(([v, text]) => <button key={text} type="button" aria-pressed={notPaid === v} onClick={() => onChange(v)}>{text}</button>)}</div>;
}

// Why there was no money, when to ask again and who went. blocked: something outside this form is still missing (the reason for a past date). onSave({ note, remindOn, collectedBy?, saveCollector? }) saves it. No amount is asked: nothing is received.
export function NotPaidForm({ L, who, onWho, busy, today, onSave, onCancel, blocked = false, saveText = '' }) {
  const [note, setNote] = useState(''), [on, setOn] = useState(''), ok = note.trim().length >= 2 && (!on || on >= today);
  const quick = [L('Asked to come later', 'பிறகு வரச் சொன்னார்'), L('No money today', 'இன்று பணம் இல்லை'), L('Shop closed', 'கடை மூடியிருந்தது'), L('Did not answer', 'பதில் இல்லை')];
  const save = () => { if (ok && !busy && !blocked) onSave({ note: note.trim(), remindOn: on, ...personBody(who) }); };
  const enter = e => { if (e.key === 'Enter') { e.preventDefault(); save(); } };
  return (
    <div className="cp-not">
      <div className="cp-why" role="group" aria-label={L('Quick reasons', 'விரைவுக் காரணங்கள்')}>{quick.map(x => <button key={x} type="button" className="btn sm quiet" aria-pressed={note === x} onClick={() => setNote(x)}>{x}</button>)}</div>
      <div className="cp-grid">
        <label className="cp"><span className="cp-label">{L('Remark', 'குறிப்பு')}</span><input type="text" value={note} maxLength={300} onChange={e => setNote(e.target.value)} onKeyDown={enter} placeholder={L('Why did they not pay?', 'ஏன் செலுத்தவில்லை?')} /></label>
        <label className="cp"><span className="cp-label">{L('Ask again on (optional)', 'மீண்டும் கேட்கும் நாள் (விருப்பம்)')}</span><input type="date" value={on} min={today} onChange={e => setOn(e.target.value)} /></label>
        <CollectionPerson L={L} value={who} onChange={onWho} />
      </div>
      <div className="row acts"><button type="button" className="btn pri" disabled={!ok || busy || blocked} onClick={save}>{busy ? L('Saving…', 'சேமிக்கிறது…') : saveText || L('Save remark', 'குறிப்பைச் சேமி')}</button>{onCancel && <button type="button" className="btn fquiet" onClick={onCancel}>{L('Cancel', 'ரத்து செய்')}</button>}</div>
    </div>
  );
}

// A remark beside a member's name. r: { date, note, remindOn, collectedBy }; dateText: how the screen writes dates.
export function RemarkLine({ L, r, dateText }) {
  if (!r) return null;
  return <div className="cp-remark"><b>{L('Not paid', 'செலுத்தவில்லை')}</b> · {dateText(r.date)} · {r.note}{r.remindOn && <> · {L(`ask again ${dateText(r.remindOn)}`, `மீண்டும் கேட்க ${dateText(r.remindOn)}`)}</>}<span> · {r.collectedBy}</span></div>;
}
