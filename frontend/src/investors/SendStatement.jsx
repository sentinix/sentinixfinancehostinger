import React, { useState } from 'react';
import { waNumber } from '../auction/collection.js';
import { plain, waLink, waParts } from '../chit/waStatement.js';
import { dateText, inr } from '../finance/fin.js';
import { cycleText, modeText } from './text.js';

const RECENT = 6;   // the latest payments listed in the message, so it stays short enough to open in WhatsApp
// The WhatsApp statement to an investor. d: GET /investors/ledger. Every figure is the ledger's; the PAN is never in it.
export function statementText({ d, business }, L) {
  const { investor: p, summary: s } = d, line = (k, v) => `${k}: *${inr(v)}*`, paid = d.rows.filter(r => r.kind === 'interest' || r.kind === 'principal').slice(-RECENT), next = d.borrowings.filter(b => b.next && b.next.amountPaise > 0);
  return [`*${L('INVESTOR ACCOUNT STATEMENT', 'முதலீட்டாளர் கணக்கு அறிக்கை')}*`, L(`As of ${dateText(d.to)}`, `${dateText(d.to)} நிலவரப்படி`), '', L(`Dear *${plain(p.name)}* (${d.borrowings.map(b => b.no).join(', ')}),`, `அன்புள்ள *${plain(p.name)}* (${d.borrowings.map(b => b.no).join(', ')}),`), '',
    line(L('Total borrowed from you', 'உங்களிடம் வாங்கியது'), s.borrowedPaise), s.returnedPaise > 0 && line(L('Principal returned', 'திருப்பிய அசல்'), s.returnedPaise), line(L('Principal with us now', 'இப்போது எங்களிடம் உள்ள அசல்'), s.heldPaise), '',
    line(L('Interest paid so far', 'இதுவரை தந்த வட்டி'), s.interestPaise), s.tdsPaise > 0 && line(L('Out of it, TDS deducted', 'இதில் பிடித்த TDS'), s.tdsPaise), s.owedPaise > 0 && line(L('Interest still to be paid to you', 'உங்களுக்குத் தர வேண்டிய வட்டி'), s.owedPaise), s.owedPaise < 0 && line(L('Interest paid ahead', 'முன்பணமாகத் தந்த வட்டி'), -s.owedPaise),
    ...(paid.length ? ['', `*${L('Latest payments', 'கடைசியாகத் தந்தவை')}*`, ...paid.map(r => `${dateText(r.date)}: ${inr(r.paidPaise)} ${r.kind === 'interest' ? L('interest', 'வட்டி') + (r.from ? ` (${cycleText(r)})` : '') + (r.tdsPaise ? L(`, after TDS ${inr(r.tdsPaise)}`, `, TDS ${inr(r.tdsPaise)} கழித்து`) : '') : L('principal', 'அசல்')}, ${modeText(L, r.mode)}, ${r.ref}`)] : []),
    ...(next.length ? ['', ...next.map(b => `${L('Next interest', 'அடுத்த வட்டி')}${next.length > 1 ? ` (${b.no})` : ''}: *${inr(b.next.amountPaise)}* ${L(`on ${dateText(b.next.to)}`, `${dateText(b.next.to)} அன்று`)}`)] : []), '', L('Please tell us of any mistake. Thank you!', 'பிழை இருந்தால் தெரிவிக்கவும். நன்றி!'), `— *${plain(business)}*`].filter(x => x !== false).join('\n');
}

// Preview, copy, or open it in WhatsApp; the person presses send there. The app itself sends nothing.
export default function SendStatement({ L, d, business, onClose }) {
  const [copied, setCopied] = useState(''), text = statementText({ d, business }, L), number = waNumber(d.investor.phone), link = waLink(number, text);
  const copy = () => { const no = () => setCopied('no'); if (!navigator.clipboard) return no(); return navigator.clipboard.writeText(text).then(() => setCopied('yes'), no); };
  return <div className="fsheet">
    <div className="fq-head"><div><small>{L('WhatsApp statement', 'WhatsApp அறிக்கை')}</small><h2>{d.investor.name}</h2></div></div>
    <div className="wa-chat"><div className="wa-bubble" tabIndex={0} role="region" aria-label={L('Message preview', 'செய்தி முன்னோட்டம்')}>{waParts(text).map((p, i) => (p.code ? <code key={i}>{p.text}</code> : <React.Fragment key={i}>{p.bits.map((b, j) => (b.bold ? <b key={j}>{b.text}</b> : b.italic ? <i key={j}>{b.text}</i> : b.text))}</React.Fragment>))}</div></div>
    {!number && <p className="sub">{L('No valid phone number: choose the investor in WhatsApp.', 'சரியான போன் நம்பர் இல்லை: WhatsApp-இல் தேர்ந்தெடுக்கவும்.')}</p>}
    {!link.fits && <p className="sub">{L('This message is long. Open in WhatsApp also copies it: paste it there.', 'செய்தி நீளமானது. “WhatsApp-இல் திற” அதை நகலெடுக்கும்: அங்கே ஒட்டவும்.')}</p>}
    {copied === 'no' && <p className="neg" role="alert">{L('Could not copy. Select the message above and copy it by hand.', 'நகலெடுக்க முடியவில்லை. மேலே உள்ள செய்தியைத் தேர்ந்தெடுத்து நகலெடுக்கவும்.')}</p>}
    <div className="acts"><a className="btn pri" target="_blank" rel="noopener noreferrer" href={link.href} onClick={() => { if (!link.fits) copy(); }}>{L('Open in WhatsApp', 'WhatsApp-இல் திற')}</a><button type="button" className="btn fquiet" onClick={copy}>{copied === 'yes' ? L('✓ Copied', '✓ நகலெடுக்கப்பட்டது') : L('Copy text', 'நகலெடு')}</button><button type="button" className="btn fquiet" onClick={onClose}>{L('Close', 'மூடு')}</button></div>
  </div>;
}
