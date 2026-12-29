import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api/client.js';
import { waNumber } from '../auction/collection.js';
import { phoneText } from './chitBook.js';
import { dueGroups, overdueListText, passbookGroup, passbookText, reminderGroups, reminderText, shortRows, waLink, waParts } from './waStatement.js';

// The WhatsApp statement window: three messages to preview, copy or open in WhatsApp. Nothing is sent or saved by the app.
// dues: the dues list (GET /chit/dues) with rows as filtered on the screen: opens on the list of everyone short. memberId (and groupId): opens on that member, on the reminder
// when they owe something, else on the passbook. book: the member's passbook when the screen already has it.
export default function WhatsAppStatement({ L, business, dues = null, memberId = '', groupId = '', book = null, onClose }) {
  const [kind, setKind] = useState(memberId ? '' : 'list'), [who, setWho] = useState(memberId), [gid, setGid] = useState(groupId), [sign, setSign] = useState(true);
  const [data, setData] = useState(book), [list, setList] = useState(dues), [error, setError] = useState(''), [copied, setCopied] = useState('');
  const box = useRef(null);
  useEffect(() => { const back = document.activeElement; box.current?.focus(); return () => back?.focus?.(); }, []);
  useEffect(() => { const k = e => e.key === 'Escape' && onClose(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  const mine = data && data.member.id === who ? data : null;
  useEffect(() => {
    if (!who || mine) return undefined;
    let live = true;
    setError('');
    api(`/chit/members/${encodeURIComponent(who)}/passbook`).then(d => live && setData(d), e => live && setError(e.message));
    return () => { live = false; };
  }, [who]); // eslint-disable-line react-hooks/exhaustive-deps
  const needList = kind === 'list' && !list;
  useEffect(() => {
    if (!needList) return undefined;
    let live = true;
    setError('');
    api('/chit/dues').then(d => live && setList(d), e => live && setError(e.message));
    return () => { live = false; };
  }, [needList]);

  const groups = mine ? mine.groups : [], due = dueGroups(groups), first = groupId && groups.some(g => g.group.id === groupId) ? due.some(g => g.group.id === groupId) : due.length > 0;
  const shown = kind || (mine ? (first ? 'reminder' : 'passbook') : '');
  const people = dues ? shortRows(dues.rows) : [];
  const pick = k => { if (k !== 'list' && !who && people.length) setWho(people[0].memberId); setKind(k); };
  const reminders = reminderGroups(groups, gid).length ? reminderGroups(groups, gid) : due, pg = passbookGroup(groups, gid);
  let text = '', empty = '';
  if (shown === 'list' && list) { if (shortRows(list.rows).length) text = overdueListText({ business, rows: list.rows, today: list.today }, L); else empty = L('Nobody is short.', 'யாருக்கும் நிலுவை இல்லை.'); }
  else if (shown === 'reminder' && mine) { if (reminders.length) text = reminderText({ business, member: mine.member, groups: reminders, today: mine.today, sign }, L); else empty = L(`${mine.member.name} has nothing to pay now.`, `${mine.member.name} இப்போது செலுத்த வேண்டியது எதுவும் இல்லை.`); }
  else if (shown === 'passbook' && mine) { if (pg) text = passbookText({ business, member: mine.member, g: pg, today: mine.today, sign }, L); else empty = L(`${mine.member.name} is not in any chit group.`, `${mine.member.name} எந்த சீட்டு குழுவிலும் இல்லை.`); }

  const number = shown === 'list' || !mine ? '' : waNumber(mine.member.phone), link = waLink(number, text);
  const copy = () => { const t = text; const failed = () => setCopied('failed'); if (!navigator.clipboard) return failed(); return navigator.clipboard.writeText(t).then(() => setCopied(t), failed); };
  const done = copied && copied === text;   // a change to the message takes the tick away
  const kinds = [['reminder', L('Due reminder', 'நிலுவை நினைவூட்டல்')], ['passbook', L('Full passbook', 'முழு பாஸ்புக்')], ['list', L('All overdue (staff)', 'எல்லா நிலுவை (ஊழியர்)')]];
  const choices = shown === 'reminder' ? due : groups;
  return (
    <div className="ac-ov" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className="ac-modal wa-box" role="dialog" aria-modal="true" aria-labelledby="wa-title" tabIndex={-1} ref={box}>
        <div className="wa-head"><h2 id="wa-title">{L('WhatsApp statement', 'WhatsApp அறிக்கை')}</h2><button type="button" className="chit-nav-item" aria-label={L('Close', 'மூடு')} onClick={onClose}>✕</button></div>
        <div className="wa-body">
          <div className="pb-tabs wa-kinds" role="tablist" aria-label={L('Message', 'செய்தி')}>{kinds.map(([k, label]) => <button key={k} type="button" role="tab" aria-selected={shown === k} disabled={k !== 'list' && !who && !people.length} onClick={() => pick(k)}>{label}</button>)}</div>
          {shown !== 'list' && (people.length > 0 || choices.length > 1) && <div className="wa-pick">
            {people.length > 0 && <label>{L('Member', 'உறுப்பினர்')}<select value={who} onChange={e => { setWho(e.target.value); setGid(''); }}>{!people.some(x => x.memberId === who) && mine && <option value={who}>{mine.member.name}</option>}{people.map(x => <option key={x.memberId} value={x.memberId}>{x.name} · {phoneText(x.phone)}</option>)}</select></label>}
            {choices.length > 1 && <label>{L('Chit group', 'சீட்டு குழு')}<select value={shown === 'reminder' ? (reminders.length === 1 ? reminders[0].group.id : '') : pg.group.id} onChange={e => setGid(e.target.value)}>
              {shown === 'reminder' && <option value="">{L('All groups with dues', 'நிலுவை உள்ள எல்லா குழுக்கள்')}</option>}{choices.map(g => <option key={g.group.id} value={g.group.id}>{g.group.name} ({g.group.number})</option>)}</select></label>}
          </div>}
          {error ? <div className="alert" role="alert">{error}</div> : empty ? <p className="note">{empty}</p> : !text ? <p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p> : <>
            <div className="wa-chat"><div className="wa-top"><span>{L('Preview', 'முன்னோட்டம்')}</span><span>{L(`${text.length} letters`, `${text.length} எழுத்துகள்`)}</span></div>
              <div className="wa-bubble" tabIndex={0} role="region" aria-label={L('Message preview', 'செய்தி முன்னோட்டம்')}>{waParts(text).map((p, i) => (p.code ? <code key={i}>{p.text}</code> : <React.Fragment key={i}>{p.bits.map((b, j) => (b.bold ? <b key={j}>{b.text}</b> : b.italic ? <i key={j}>{b.text}</i> : b.text))}</React.Fragment>))}</div></div>
            {shown === 'list' ? <p className="sub">{L('For staff and agents only: it has the names, phones and dues of many members.', 'ஊழியர்களுக்கு மட்டும்: பல உறுப்பினர்களின் பெயர், போன், நிலுவை இதில் உள்ளது.')}</p>
              : <label className="wa-sign"><input type="checkbox" checked={sign} onChange={e => setSign(e.target.checked)} /><span>{L(`End with “${business}” and a thank-you line`, `முடிவில் “${business}” மற்றும் நன்றி வரி`)}</span></label>}
            {shown !== 'list' && !number && <p className="sub">{L('No valid phone number: choose the member in WhatsApp.', 'சரியான போன் நம்பர் இல்லை: WhatsApp-இல் உறுப்பினரைத் தேர்ந்தெடுக்கவும்.')}</p>}
            {!link.fits && <p className="sub">{L('This message is too long to fill in by itself. Open in WhatsApp also copies it: paste it in place of the heading.', 'இந்த செய்தி மிக நீளமானது. “WhatsApp-இல் திற” அதை நகலெடுக்கும்: தலைப்புக்குப் பதிலாக ஒட்டவும்.')}</p>}
            {copied === 'failed' && <p className="neg" role="alert">{L('Could not copy. Select the message above and copy it by hand.', 'நகலெடுக்க முடியவில்லை. மேலே உள்ள செய்தியைத் தேர்ந்தெடுத்து நகலெடுக்கவும்.')}</p>}
            <div className="wa-acts"><button type="button" className="btn wa-copy" onClick={copy}><span aria-live="polite">{done ? L('✓ Copied!', '✓ நகலெடுக்கப்பட்டது!') : L('Copy text', 'செய்தியை நகலெடு')}</span></button>
              <a className="btn pri" target="_blank" rel="noopener noreferrer" href={link.href} onClick={() => { if (!link.fits) copy(); }}>{L('Open in WhatsApp', 'WhatsApp-இல் திற')}</a></div>
          </>}
        </div>
      </div>
    </div>
  );
}
