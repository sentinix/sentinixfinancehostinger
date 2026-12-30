import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { dateText } from '../chit/chitBook.js';
import { modeName } from '../chit/dayBook.js';
import { HANDOVER_STAFF, bizName, daySheet, difference, groupsText, handoverPath, linesOf, printSheet, rupees, stamp } from './handoverView.js';

// The day end sheet of the Agent cash handover: every collection person's receipts and "not paid" visits, chit and Finance, on one table. It signs nothing itself:
// "Verify Cash Handover" opens that person's count (pages/AgentHandover.jsx), and "Cash received" here is that approved handover.
export default function HandoverSummary({ L, date, now, module, person, onGo }) {
  const [r, setR] = useState(null), [error, setError] = useState('');
  useEffect(() => { let live = true; setR(null); setError(''); api(`/cash/handover/summary?date=${date}`).then(x => live && setR(x), e => live && setError(e.message)); return () => { live = false; }; }, [date]);
  const s = r ? daySheet(r, module) : null, picked = s && s.rows.find(p => p.username === person), lines = s ? (picked ? [picked] : s.rows).flatMap(p => linesOf(p)) : [], t = s && s.total;
  const pick = u => onGo({ s: u === person ? '' : u });
  const label = x => ({ 'data-label': x });
  return (
    <div className="ac"><div className="grid db ho" style={{ gap: 14 }}>
      <div className="ho-title"><div><h1>{L('Agent cash handover', 'முகவர் ரொக்க ஒப்படைப்பு')}</h1><p className="sub">{L('What each collection person brought in on the day, and whether their cash was received.', 'அந்த நாளில் ஒவ்வொருவரும் வசூலித்தது, அவர்களின் ரொக்கம் பெறப்பட்டதா என்பது.')}</p></div>
        <div className="ho-pick">
          <div className="filters seg" role="group" aria-label={L('Business', 'தொழில்')}>{[['', L('All', 'அனைத்தும்')], ['chit', L('Chit', 'சீட்டு')], ['finance', bizName('finance', L)]].map(([k, text]) => <button key={k} type="button" aria-pressed={module === k} onClick={() => onGo({ m: k })}>{text}</button>)}</div>
          <input type="date" aria-label={L('Collection day', 'வசூல் நாள்')} value={date} max={now} onChange={e => e.target.value && onGo({ d: e.target.value, s: '' })} />
          <button type="button" className="btn pri" disabled={!s || !s.rows.length} onClick={() => printSheet(r, s, picked, module, L)}>{L('Print sheet', 'தாளை அச்சிடு')}</button>
        </div></div>
      {error && <div className="alert" role="alert">{error}</div>}
      {!r && !error && <p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p>}
      {r && r.noNamePaise > 0 && <p className="note">{L(`${rupees(r.noNamePaise)} of cash on this day has no name on it, so it is not under any agent.`, `இந்த நாளின் ${rupees(r.noNamePaise)} ரொக்கத்துக்குப் பெயர் பதிவாகவில்லை; எந்த முகவரின் கீழும் இல்லை.`)}</p>}
      {s && !s.rows.length && <div className="panel"><p className="note">{L('No collections or visits on this day.', 'இந்த நாளில் வசூலோ வருகையோ இல்லை.')}</p></div>}
      {s && s.rows.length > 0 && <>
        <div className="panel"><div className="scroll db-cardrows hs"><table>
          <thead><tr><th className="l">{L('Collection person', 'வசூலித்தவர்')}</th><th className="l">{L('Receipts / not paid', 'ரசீது / செலுத்தாதவர்')}</th><th>{L('Cash to hand over', 'ஒப்படைக்க வேண்டிய ரொக்கம்')}</th><th>{L('Bank / UPI', 'வங்கி / UPI')}</th><th>{L('Total collected', 'மொத்த வசூல்')}</th><th className="l">{L('Cashier check', 'காசாளர் சரிபார்ப்பு')}</th></tr></thead>
          <tbody>{s.rows.map(p => <tr key={p.username} className={p.username === person ? 'on' : ''} onClick={() => pick(p.username)}>
            <td className="l db-name"><button type="button" className="hs-name" aria-pressed={p.username === person} onClick={e => { e.stopPropagation(); pick(p.username); }}>{p.name}</button>{p.role && <div className="sub">{p.role}</div>}</td>
            <td className="l" {...label(L('Receipts', 'ரசீதுகள்'))}><Counts t={p.sum} L={L} /></td>
            <td className="hs-cash" {...label(L('Cash', 'ரொக்கம்'))}><b>{rupees(p.sum.cashPaise)}</b></td>
            <td {...label(L('Bank / UPI', 'வங்கி / UPI'))}>{rupees(p.sum.accountPaise)}</td>
            <td {...label(L('Total', 'மொத்தம்'))}><b>{rupees(p.sum.totalPaise)}</b>{p.sum.unknownPaise > 0 && <div className="sub neg">{L(`${rupees(p.sum.unknownPaise)} with no payment mode`, `${rupees(p.sum.unknownPaise)} முறை பதிவாகவில்லை`)}</div>}</td>
            <td className="l hs-check" onClick={e => e.stopPropagation()}><Check p={p} date={date} now={now} module={module} can={r.can.approve} L={L} /></td></tr>)}</tbody>
          <tfoot><tr><td className="l db-name">{L(`Total (${s.rows.length})`, `மொத்தம் (${s.rows.length})`)}</td><td className="l" {...label(L('Receipts', 'ரசீதுகள்'))}><Counts t={t} L={L} /></td><td className="hs-cash" {...label(L('Cash', 'ரொக்கம்'))}>{rupees(t.cashPaise)}</td><td {...label(L('Bank / UPI', 'வங்கி / UPI'))}>{rupees(t.accountPaise)}</td><td {...label(L('Total', 'மொத்தம்'))}>{rupees(t.totalPaise)}</td><td className="hs-check" /></tr></tfoot></table></div>
          {module && <p className="sub" style={{ marginTop: 8 }}>{L('The amounts here are of one business. A person hands over their Chit and Finance cash together, in one count.', 'இங்குள்ள தொகைகள் ஒரு தொழிலுக்கு மட்டும். சீட்டு, நிதி ரொக்கம் ஒரே எண்ணிக்கையில் ஒப்படைக்கப்படும்.')}</p>}</div>
        <div className="panel"><div className="ho-head"><h2>{picked ? L(`Receipts and visits of ${picked.name}`, `${picked.name}: ரசீதுகள் & வருகைகள்`) : L('Receipts and visits of everyone', 'அனைவரின் ரசீதுகள் & வருகைகள்')} ({lines.length})</h2>{picked && <button type="button" className="btn sm quiet" onClick={() => onGo({ s: '' })}>{L('Show everyone', 'அனைவரையும் காட்டு')}</button>}</div>
          <div className="scroll db-cardrows hs" style={{ marginTop: 10 }}><table>
            <thead><tr><th className="l">{L('Name', 'பெயர்')}</th><th className="l">{L('Collection person', 'வசூலித்தவர்')}</th><th className="l">{L('Receipt', 'ரசீது')}</th><th className="l">{L('Mode', 'முறை')}</th><th>{L('Amount', 'தொகை')}</th></tr></thead>
            <tbody>{lines.map(x => <tr key={x.key}>
              <td className="l db-name"><b>{x.memberName}</b><div className="sub">{bizName(x.module, L)}{x.what === 'bad_debt' ? ' · ' + L('Bad debt', 'வராக்கடன்') : groupsText(x) && ' · ' + groupsText(x)}</div>{x.note && <div className="cp-remark">{x.note}{x.remindOn && ' · ' + L(`ask again ${dateText(x.remindOn)}`, `மீண்டும் கேட்க ${dateText(x.remindOn)}`)}</div>}</td>
              <td className="l" {...label(L('Collected by', 'வசூலித்தவர்'))}>{x.person}{x.enteredBy && <div className="sub">{L(`entered by ${x.enteredBy}`, `பதிந்தவர் ${x.enteredBy}`)}</div>}</td>
              <td className="l" {...label(L('Receipt', 'ரசீது'))}>{x.visit ? '—' : x.receiptNo || '—'}<div className="sub">{x.enteredOn ? L(`entered ${dateText(x.enteredOn)}`, `பதிவு ${dateText(x.enteredOn)}`) : x.time}</div></td>
              <td className="l" {...label(L('Mode', 'முறை'))}>{x.visit ? <span className="chip bad">{L('Not paid', 'செலுத்தவில்லை')}</span> : <span className={'chip db-' + x.mode}>{modeName(x.mode, L)}</span>}</td>
              <td {...label(L('Amount', 'தொகை'))}>{x.visit ? '—' : <b>{rupees(x.amountPaise)}</b>}</td></tr>)}</tbody></table></div></div>
      </>}
    </div></div>
  );
}

const Counts = ({ t, L }) => <><b className="hs-paid">{L(`${t.receipts} paid`, `${t.receipts} செலுத்தியது`)}</b>{t.visits > 0 && <> <span className="chip bad">{L(`${t.visits} not paid`, `${t.visits} செலுத்தவில்லை`)}</span></>}</>;

// Whether this person's cash of the day was received: always all of it, chit and Finance together, whichever business is chosen above.
function Check({ p, date, now, module, can, L }) {
  const to = handoverPath({ date: date === now ? '' : date, agent: p.username, module }), last = p.handovers[p.handovers.length - 1], diff = p.handovers.reduce((t, h) => t + h.differencePaise, 0), changed = p.handovers.some(h => h.changedPaise !== 0);
  if (p.waitingPaise > 0) return <>
    {p.own ? <span className="sub">{L('Your own cash. Someone else has to verify it.', 'உங்கள் சொந்த வசூல். வேறொருவர் சரிபார்க்க வேண்டும்.')}</span> : can ? <Link className="btn sm pri" to={to}>{L('Verify Cash Handover', 'ரொக்கத்தைச் சரிபார்')}</Link> : <span className="chip">{L('Not received yet', 'இன்னும் பெறவில்லை')}</span>}
    <div className="sub">{last ? L(`${rupees(p.waitingPaise)} more after ${last.no}`, `${last.no}-க்குப் பின் மேலும் ${rupees(p.waitingPaise)}`) : module ? L(`${rupees(p.waitingPaise)} in all`, `மொத்தம் ${rupees(p.waitingPaise)}`) : p.sent ? L('Count sent, waiting for you', 'எண்ணிக்கை அனுப்பப்பட்டது') : ''}</div></>;
  if (!last) return <span className="sub">{L('No cash', 'ரொக்கம் இல்லை')}</span>;
  return <><Link className="chip good" to={to}>✓ {L('Cash received', 'ரொக்கம் பெறப்பட்டது')}</Link>{diff !== 0 && <> <span className={'chip ho-' + difference(diff).key}>{difference(diff, L).label} {rupees(Math.abs(diff))}</span></>}
    <div className="sub">{last.no} · {last.approvedByName} · {stamp(last.approvedAt)}</div>{changed && <div className="sub neg">{L('Receipts changed after this. Open and check.', 'இதன் பின் ரசீதுகள் மாறின. திறந்து பார்க்கவும்.')}</div>}</>;
}

// On the Chit and Finance collection screens, for those who may see everyone's cash.
export function HandoverLink({ ctx, module }) {
  if (ctx.user.collectorOnly || !HANDOVER_STAFF.some(ctx.can)) return null;
  return <Link className="btn sm quiet hs-link" to={handoverPath({ module })}>{ctx.L('Agent-wise cash handover', 'முகவர் வாரி ரொக்க ஒப்படைப்பு')}</Link>;
}
