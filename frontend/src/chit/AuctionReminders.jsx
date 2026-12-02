import React, { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { auctionReminder, dateText } from './chitBook.js';

// Copies text for WhatsApp; says so (or that it could not) through the page's toast.
export const copyText = (text, toast, L = en => en, done) => navigator.clipboard.writeText(text).then(() => toast?.(done || L('Reminder copied', 'நினைவூட்டல் நகலெடுக்கப்பட்டது')), () => toast?.(L('Could not copy', 'நகலெடுக்க முடியவில்லை')));
export const whatsappLink = text => 'https://wa.me/?text=' + encodeURIComponent(text);

// The next auction of every group that has one still to hold: the date, who has not yet taken the auction, and the message to send, with Copy and WhatsApp buttons for each
// and one Copy all. It reads each group's auctions when it is opened.
export default function AuctionReminders({ groups, toast, L = en => en }) {
  const [open, setOpen] = useState(false), [rows, setRows] = useState(null);
  useEffect(() => {
    if (!open || rows) return undefined;
    let live = true;
    Promise.all(groups.filter(g => g.status !== 'completed').map(g => api(`/chit/groups/${g.id}/auctions`).then(d => ({ group: g, r: auctionReminder(g, d) }), e => ({ group: g, error: e.message }))))
      .then(list => live && setRows(list.filter(x => x.error || x.r).sort((a, b) => (a.r ? a.r.date : '9').localeCompare(b.r ? b.r.date : '9') || a.group.name.localeCompare(b.group.name, undefined, { numeric: true }))));
    return () => { live = false; };
  }, [open, rows, groups]);
  const ready = (rows || []).filter(x => x.r);
  return (
    <details className="fold" onToggle={e => setOpen(e.currentTarget.open)}>
      <summary><b>{L('Next auction reminders', 'அடுத்த ஏல நினைவூட்டல்கள்')}</b><span className="sub"> · {L('every group, with the members who have not yet taken the auction', 'ஒவ்வொரு குழுவும், இன்னும் ஏலம் எடுக்காத உறுப்பினர்களுடன்')}</span></summary>
      <div className="fold-body">
        {!rows ? <p className="note">{L('Loading…', 'ஏற்றப்படுகிறது…')}</p> : !rows.length ? <p className="note">{L('No group has an auction left to hold.', 'எந்த குழுவிலும் நடத்த வேண்டிய ஏலம் மீதமில்லை.')}</p> : <>
          <div className="row"><button type="button" className="btn pri" disabled={!ready.length} onClick={() => copyText(ready.map(x => x.r.text).join('\n\n———\n\n'), toast, L)}>{L(`Copy all ${ready.length} reminders`, `${ready.length} நினைவூட்டல்களையும் நகலெடு`)}</button></div>
          <div className="group-cards">{rows.map(x => x.error ? <div key={x.group.id} className="group-card"><h3>{x.group.name}</h3><p className="neg">{x.error}</p></div>
            : <div key={x.group.id} className="group-card">
              <div className="group-card-head"><div><h3>{x.group.name}</h3><span className="sub">{x.group.number} · {L(`month ${x.r.month}`, `மாதம் ${x.r.month}`)} · {dateText(x.r.date)}</span></div>
                <span className={'chip ' + (x.r.pending.length ? 'gold' : 'good')}>{L(`${x.r.pending.length} yet to take`, `${x.r.pending.length} பேர் இன்னும் எடுக்கவில்லை`)}</span></div>
              <pre className="ac-receipt">{x.r.text}</pre>
              <div className="group-card-actions"><button type="button" className="btn sm pri" onClick={() => copyText(x.r.text, toast, L)}>{L('Copy', 'நகலெடு')}</button>
                <a className="btn sm" href={whatsappLink(x.r.text)} target="_blank" rel="noreferrer">WhatsApp</a></div>
            </div>)}</div>
        </>}
      </div>
    </details>
  );
}
