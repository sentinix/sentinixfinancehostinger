import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api/client.js';
import { dateText, localToday } from '../chit/chitBook.js';
import { modeName } from '../chit/dayBook.js';
import { setBusiness } from '../chit/exportTable.js';
import HandoverSummary from '../cash/HandoverSummary.jsx';
import { HANDOVER_STAFF, bizName, countsOf, difference, groupsText, handoverPath, printSlip, readCount, rupees, signed, stamp } from '../cash/handoverView.js';

// Agent cash handover: the chit and Finance cash one person collected on a day, counted note by note and signed for by the office cashier. An agent sees and sends only their own;
// the cashier approves with their own password. The server works out what must be handed over; approving adds nothing to the office cash (receipts are already in it).
const receiptsText = (n, L) => L(`${n} receipt${n === 1 ? '' : 's'}`, `${n} ரசீது`);

function Card({ tone = '', label, chip, value, children }) {
  return <div className={'db-card ' + tone}><div className="db-card-top"><span>{label}</span>{chip}</div><b>{value}</b><div className="db-card-foot"><span>{children}</span></div></div>;
}

function Cards({ a, expected, counted, L }) {
  const diff = counted == null ? null : counted - expected, d = difference(diff, L), handed = a.cashPaise - a.waitingPaise;
  return (
    <div className="db-cards">
      <Card tone="cash ho-main" label={L('Cash to hand over', 'ஒப்படைக்க வேண்டிய ரொக்கம்')} chip={<span className="chip db-cash">{receiptsText(a.waitingPaise ? a.waitingReceipts : a.cashReceipts, L)}</span>} value={rupees(expected)}>
        {a.waitingPaise > 0 && handed > 0 ? L(`${rupees(handed)} of this day already handed over`, `இந்த நாளில் ${rupees(handed)} ஏற்கனவே ஒப்படைக்கப்பட்டது`) : L('Must match the notes counted', 'எண்ணும் நோட்டுகளுடன் பொருந்த வேண்டும்')}</Card>
      <Card tone="in" label={L('UPI and bank receipts', 'UPI & வங்கி ரசீதுகள்')} chip={<span className="chip good">{receiptsText(a.accountReceipts, L)}</span>} value={rupees(a.accountPaise)}>{L('Not cash. Check these in the bank account', 'ரொக்கம் அல்ல. வங்கிக் கணக்கில் சரிபார்க்கவும்')}</Card>
      <Card tone="ho-plain" label={L('Cash counted', 'எண்ணிய ரொக்கம்')} value={counted == null ? '—' : rupees(counted)}>{L('Notes and coins', 'நோட்டுகள் & நாணயங்கள்')}</Card>
      <Card tone={'ho-diff ' + d.key} label={L('Difference', 'வித்தியாசம்')} chip={<span className="chip">{d.label}</span>} value={diff == null ? '—' : signed(diff)}>{L('All collections of the day', 'இந்த நாளின் மொத்த வசூல்')}: <strong>{rupees(a.totalPaise)}</strong></Card>
    </div>
  );
}

function CountForm({ r, a, f, setF, count, busy, error, onSubmit, L }) {
  const diff = count.countedPaise - a.waitingPaise, off = count.started && count.valid && diff !== 0, approve = r.can.approve, sent = a.handovers.find(h => h.status === 'sent');
  const set = n => e => setF({ ...f, counts: { ...f.counts, [n]: e.target.value.replace(/\D/g, '').slice(0, 5) } });
  const ready = count.started && count.valid && (!off || f.note.trim().length >= 5) && (!approve || f.password);
  return (
    <form className="panel ho-form" onSubmit={e => { e.preventDefault(); if (ready && !busy) onSubmit(); }}>
      <div className="ho-head"><div><h2>{L('Count the cash', 'ரொக்கத்தை எண்ணவும்')}</h2><p className="sub">{L('How many notes of each kind', 'ஒவ்வொரு நோட்டும் எத்தனை')}</p></div>
        <button type="button" className="btn sm quiet" onClick={() => setF({ ...f, counts: {}, coins: '' })}>{L('Clear', 'அழி')}</button></div>
      {sent && <p className="note">{a.own ? L(`You sent ${rupees(sent.sentPaise)} to the cashier on ${stamp(sent.sentAt)}. It waits for approval. You can send a new count.`, `${stamp(sent.sentAt)} அன்று ${rupees(sent.sentPaise)} காசாளருக்கு அனுப்பினீர்கள். ஒப்புதலுக்காக உள்ளது. புதிய எண்ணிக்கையும் அனுப்பலாம்.`)
        : L(`${a.name} counted ${rupees(sent.sentPaise)} and sent it on ${stamp(sent.sentAt)}. Count the notes yourself before approving.`, `${a.name} ${rupees(sent.sentPaise)} எண்ணி ${stamp(sent.sentAt)} அன்று அனுப்பினார். ஒப்புதலுக்கு முன் நீங்களே எண்ணவும்.`)}</p>}
      <div className="ho-notes">
        {r.notes.map(n => <label key={n}><span>₹{n} ×</span><input type="text" inputMode="numeric" autoComplete="off" placeholder="0" aria-label={L(`Number of ₹${n} notes`, `₹${n} நோட்டுகள்`)} value={f.counts[n] ?? ''} onChange={set(n)} /><b>{rupees(n * 100 * Number(f.counts[n] || 0))}</b></label>)}
        <label><span>{L('Coins (₹)', 'நாணயம் (₹)')}</span><input type="text" inputMode="decimal" autoComplete="off" placeholder="0" value={f.coins} onChange={e => setF({ ...f, coins: e.target.value.replace(/[^\d.]/g, '').slice(0, 10) })} /><b>{rupees(readCount([], {}, f.coins).countedPaise)}</b></label>
      </div>
      <div className="ho-sum"><div><span>{L('Cash to hand over', 'ஒப்படைக்க வேண்டிய ரொக்கம்')}</span><b>{rupees(a.waitingPaise)}</b></div><div className="big"><span>{L('Cash counted', 'எண்ணிய ரொக்கம்')}</span><b>{rupees(count.countedPaise)}</b></div></div>
      {!count.valid && <div className="alert" role="alert">{L('Check the coins amount', 'நாணயத் தொகையைச் சரிபார்க்கவும்')}</div>}
      {off && <label className={'ho-why ' + (diff < 0 ? 'short' : 'extra')}><span>{diff < 0 ? L(`Why is it ${rupees(-diff)} short?`, `${rupees(-diff)} ஏன் குறைகிறது?`) : L(`Why is it ${rupees(diff)} extra?`, `${rupees(diff)} ஏன் அதிகம்?`)}</span>
        <input type="text" maxLength={300} value={f.note} onChange={e => setF({ ...f, note: e.target.value })} placeholder={L('Reason, needed to continue', 'காரணம் தேவை')} /></label>}
      {approve && <label className="ho-pass"><span>{L('Your password, to sign for this cash', 'இந்த ரொக்கத்துக்கு ஒப்புதல் தர உங்கள் கடவுச்சொல்')}</span><input type="password" autoComplete="current-password" value={f.password} onChange={e => setF({ ...f, password: e.target.value })} /></label>}
      {error && <div className="alert" role="alert">{error}</div>}
      <button className="btn pri ho-go" disabled={!ready || busy}>{busy ? L('Saving…', 'சேமிக்கிறது…') : approve ? L(`Approve ${rupees(count.countedPaise)} received`, `${rupees(count.countedPaise)} பெற்றதை ஒப்புக்கொள்`) : L(`Send ${rupees(count.countedPaise)} to the cashier`, `${rupees(count.countedPaise)} காசாளருக்கு அனுப்பு`)}</button>
    </form>
  );
}

function Handover({ h, canReverse, onReverse, L }) {
  const [open, setOpen] = useState(false), [reason, setReason] = useState(''), d = difference(h.differencePaise, L), gone = h.status === 'reversed';
  return (
    <div className={'panel ho-done' + (gone ? ' gone' : '')}>
      <div className="ho-head"><h2>{gone ? L('Reversed', 'ரத்து செய்யப்பட்டது') : L('Handed over', 'ஒப்படைக்கப்பட்டது')} · {h.no}</h2><span className={'chip ho-' + d.key}>{d.label}{h.differencePaise ? ' ' + rupees(Math.abs(h.differencePaise)) : ''}</span></div>
      <p><b className="ho-amt">{rupees(h.countedPaise)}</b> {L(`received by ${h.approvedByName}`, `பெற்றவர் ${h.approvedByName}`)} <span className="sub">{stamp(h.approvedAt)}</span></p>
      {h.sentPaise != null && h.sentPaise !== h.countedPaise && <p className="sub">{L(`${h.agentName} had counted ${rupees(h.sentPaise)}`, `${h.agentName} எண்ணியது ${rupees(h.sentPaise)}`)}</p>}
      {h.note && <p className="sub">{L('Reason', 'காரணம்')}: {h.note}</p>}
      {gone && <p className="sub">{L(`Reversed by ${h.reversedBy}`, `ரத்து செய்தவர் ${h.reversedBy}`)} · {stamp(h.reversedAt)} · {h.reverseReason}</p>}
      {h.changedPaise !== 0 && <div className="alert" role="alert">{L(`Its receipts were changed after approval: they now come to ${signed(h.changedPaise)} against what was signed. Reverse it and count again.`, `ஒப்புதலுக்குப் பின் ரசீதுகள் மாறின: வித்தியாசம் ${signed(h.changedPaise)}. ரத்து செய்து மீண்டும் எண்ணவும்.`)}</div>}
      {canReverse && !gone && (open ? <form className="ho-rev" onSubmit={e => { e.preventDefault(); onReverse(h.id, reason); }}><input type="text" aria-label={L('Reason', 'காரணம்')} placeholder={L('Why is it reversed?', 'ஏன் ரத்து?')} maxLength={300} value={reason} onChange={e => setReason(e.target.value)} />
        <button className="btn sm" disabled={reason.trim().length < 5}>{L('Reverse', 'ரத்து செய்')}</button><button type="button" className="btn sm quiet" onClick={() => setOpen(false)}>{L('Cancel', 'வேண்டாம்')}</button></form>
        : <button type="button" className="btn sm quiet" onClick={() => setOpen(true)}>{L('Reverse this handover', 'இந்த ஒப்படைப்பை ரத்து செய்')}</button>)}
    </div>
  );
}

function Receipts({ a, L }) {
  return (
    <div className="panel"><h2>{L(`Receipts of ${a.name}`, `${a.name} ரசீதுகள்`)} ({a.receipts.length})</h2><p className="sub">{L('Check the cash receipts against the notes, and the UPI ones against the bank account.', 'ரொக்க ரசீதுகளை நோட்டுகளுடனும், UPI ரசீதுகளை வங்கிக் கணக்குடனும் சரிபார்க்கவும்.')}</p>
      <div className="scroll db-cardrows db-log ho-log" style={{ marginTop: 10 }}><table>
        <thead><tr><th className="l">{L('Receipt', 'ரசீது')}</th><th className="l">{L('Name and group or loan', 'பெயர் & குழு / கடன்')}</th><th className="l">{L('Mode', 'முறை')}</th><th>{L('Amount', 'தொகை')}</th></tr></thead>
        <tbody>{a.receipts.map(x => <tr key={x.id}>
          <td className="l ho-no"><b>{x.receiptNo || '—'}</b><div className="sub">{x.enteredOn ? L(`entered ${dateText(x.enteredOn)}`, `பதிவு ${dateText(x.enteredOn)}`) : x.time}</div>{x.enteredBy && <div className="sub">{L(`entered by ${x.enteredBy}`, `பதிந்தவர் ${x.enteredBy}`)}</div>}</td>
          <td className="l db-name"><b>{x.memberName}</b><div className="sub">{x.what === 'bad_debt' ? L('Bad debt', 'வராக்கடன்') : [bizName(x.module, L), groupsText(x)].filter(Boolean).join(' · ')}</div></td>
          <td className="l ho-mode"><span className={'chip db-' + x.mode}>{modeName(x.mode, L)}</span>{x.handover && x.waitingPaise === 0 && <div className="sub">{L('Handed over', 'ஒப்படைத்தது')}</div>}</td>
          <td className="ho-sumcell"><b>{rupees(x.amountPaise)}</b></td></tr>)}</tbody>
        <tfoot><tr><td className="l db-name" colSpan={3}>{L('Total collected', 'மொத்த வசூல்')}</td><td className="ho-sumcell db-in">{rupees(a.totalPaise)}</td></tr></tfoot></table></div>
    </div>
  );
}

const EMPTY = { counts: {}, coins: '', note: '', password: '' };
// The office opens on everyone's day (HandoverSummary) and counts one person from there; anyone else sees their own count.
export default function AgentHandover({ ctx }) {
  const [sp, setSp] = useSearchParams(), now = localToday(), staff = !ctx.user.collectorOnly && HANDOVER_STAFF.some(ctx.can);
  setBusiness(ctx.data && ctx.data.settings && ctx.data.settings.business);   // the name on the printed slip and sheet
  if (!staff || sp.get('a')) return <OnePerson ctx={ctx} staff={staff} />;
  const at = { d: sp.get('d') || '', m: ['chit', 'finance'].includes(sp.get('m')) ? sp.get('m') : '', s: sp.get('s') || '' };
  const go = o => setSp(Object.fromEntries(Object.entries({ ...at, ...o }).filter(([k, v]) => v && !(k === 'd' && v === now))), { replace: true });
  return <HandoverSummary L={ctx.L} date={at.d || now} now={now} module={at.m} person={at.s} onGo={go} />;
}

function OnePerson({ ctx, staff }) {
  const { L } = ctx, [sp, setSp] = useSearchParams(), now = localToday(), date = sp.get('d') || now, asked = sp.get('a') || '';
  const [r, setR] = useState(null), [error, setError] = useState(''), [f, setF] = useState(EMPTY), [busy, setBusy] = useState(false), [msg, setMsg] = useState('');
  const go = (d, a = '') => setSp({ ...(d !== now ? { d } : {}), ...(a ? { a } : {}), ...(sp.get('m') ? { m: sp.get('m') } : {}) }, { replace: true });
  const path = `/cash/handover?date=${date}${asked ? `&agent=${encodeURIComponent(asked)}` : ''}`;
  // A new day or person starts with what the agent counted and sent, when they did (the cashier counts the notes against it).
  const show = x => { setR(x); const s = x.agent && x.agent.handovers.find(h => h.status === 'sent'); setF(s ? { ...EMPTY, ...countsOf(s), note: s.note } : EMPTY); };
  useEffect(() => { let live = true; setR(null); setError(''); setMsg(''); api(path).then(x => live && show(x), e => live && setError(e.message)); return () => { live = false; }; }, [path]);
  const a = r && r.agent, count = r ? readCount(r.notes, f.counts, f.coins) : null, approved = a ? a.handovers.filter(h => h.status === 'approved') : [];
  const open = !!a && a.waitingPaise > 0, canCount = open && (r.can.approve || r.can.send), counted = canCount && count.started && count.valid, sum = k => approved.reduce((t, h) => t + h[k], 0);
  const run = async (fn, done) => { setBusy(true); setMsg(''); try { show(await fn()); ctx.toast(done); } catch (e) { setMsg(e.message); if (e.data && e.data.code === 'changed') api(path).then(setR, () => {}); } finally { setBusy(false); } };
  const submit = () => run(() => api(r.can.approve ? '/cash/handover/approve' : '/cash/handover/send', 'POST', { date, agent: a.username, counts: f.counts, coins: f.coins, note: count.countedPaise === a.waitingPaise ? '' : f.note, expectedPaise: a.waitingPaise, ...(r.can.approve ? { password: f.password } : {}) }),
    r.can.approve ? L('Handover approved', 'ஒப்படைப்பு ஒப்புக்கொள்ளப்பட்டது') : L('Sent to the cashier', 'காசாளருக்கு அனுப்பப்பட்டது'));
  const draft = counted ? { counts: f.counts, coinsPaise: readCount([], {}, f.coins).countedPaise, countedPaise: count.countedPaise, expectedPaise: a.waitingPaise, note: count.countedPaise === a.waitingPaise ? '' : f.note } : null;
  return (
    <div className="ac"><div className="grid db ho" style={{ gap: 14 }}>
      {staff && <Link className="ho-back" to={handoverPath({ date: date === now ? '' : date, module: sp.get('m') || '' })}>‹ {L('All collection persons', 'அனைத்து வசூலிப்பவர்கள்')}</Link>}
      <div className="ho-title"><div><h1>{L('Agent cash handover', 'முகவர் ரொக்க ஒப்படைப்பு')}</h1><p className="sub">{r && !r.seesAll ? L('Count the cash you collected for Chit and Finance and send it to the cashier.', 'நீங்கள் வசூலித்த சீட்டு, நிதி ரொக்கத்தை எண்ணி காசாளருக்கு அனுப்பவும்.') : L('Count the Chit and Finance cash an agent brings in, and sign for it.', 'முகவர் கொண்டுவரும் சீட்டு, நிதி ரொக்கத்தை எண்ணி ஒப்புதல் தரவும்.')}</p></div>
        <div className="ho-pick">
          {r && r.seesAll && r.agents.length > 0 && <select aria-label={L('Agent', 'முகவர்')} value={a ? a.username : ''} onChange={e => go(date, e.target.value)}>{r.agents.map(x => <option key={x.username} value={x.username}>{x.name} · {x.waitingPaise ? rupees(x.waitingPaise) + (x.sent ? L(' · sent', ' · அனுப்பியது') : '') : x.handed ? L('handed over', 'ஒப்படைத்தது') : L('no cash', 'ரொக்கம் இல்லை')}</option>)}</select>}
          <input type="date" aria-label={L('Collection day', 'வசூல் நாள்')} value={date} max={now} onChange={e => e.target.value && go(e.target.value, asked)} />
          <button type="button" className="btn pri" disabled={!a || !(approved.length || draft)} onClick={() => printSlip(r, draft, L)}>{L('Print slip', 'சீட்டு அச்சிடு')}</button>
        </div></div>
      {error && <div className="alert" role="alert">{error}</div>}
      {!r && !error && <p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p>}
      {r && r.noNamePaise > 0 && <p className="note">{L(`${rupees(r.noNamePaise)} of cash on this day has no name on it, so it is not under any agent.`, `இந்த நாளின் ${rupees(r.noNamePaise)} ரொக்கத்துக்குப் பெயர் பதிவாகவில்லை; எந்த முகவரின் கீழும் இல்லை.`)}</p>}
      {a && a.earlier.length > 0 && <div className="alert ho-early">{L('Cash of earlier days not handed over yet:', 'முந்தைய நாட்களின் ஒப்படைக்காத ரொக்கம்:')} {a.earlier.map(x => <button key={x.date} type="button" className="btn sm" onClick={() => go(x.date, a.username)}>{dateText(x.date)} · {rupees(x.waitingPaise)}</button>)}</div>}
      {r && (!a || !(a.receipts.length || a.handovers.length)) && <div className="panel"><p className="note">{r.seesAll ? L('Nobody collected money on this day.', 'இந்த நாளில் வசூல் இல்லை.') : L('You have no collections on this day.', 'இந்த நாளில் உங்கள் வசூல் இல்லை.')}</p></div>}
      {a && (a.receipts.length > 0 || a.handovers.length > 0) && <>
        <Cards a={a} L={L} expected={open || !approved.length ? a.waitingPaise : sum('expectedPaise')} counted={open ? (counted ? count.countedPaise : null) : approved.length ? sum('countedPaise') : null} />
        {a.unknownPaise > 0 && <p className="note neg">{L(`${rupees(a.unknownPaise)} has no payment mode recorded, so it is not in the cash to hand over. Set its mode in Cash Management first.`, `${rupees(a.unknownPaise)} தொகைக்கு முறை பதிவாகவில்லை; ஒப்படைக்கும் ரொக்கத்தில் இல்லை. முதலில் பண நிர்வாகத்தில் முறையைக் குறிக்கவும்.`)}</p>}
        {a.otherCash.length > 0 && <p className="note">{a.own ? L('Chit and Finance cash only. You also took cash for', 'சீட்டு, நிதி ரொக்கம் மட்டும். நீங்கள் பிற தொழில்களுக்கும் ரொக்கம் பெற்றீர்கள்:') : L('Chit and Finance cash only. This person also took cash for', 'சீட்டு, நிதி ரொக்கம் மட்டும். இவர் பிற தொழில்களுக்கும் ரொக்கம் பெற்றார்:')} {a.otherCash.map(x => bizName(x.business, L) + (x.amountPaise == null ? '' : ` ${rupees(x.amountPaise)}`)).join(', ')}{L(' on this day. Keep it apart from this count.', '. அதை இதில் சேர்க்க வேண்டாம்.')}</p>}
        <div className="ho-cols">
          <div className="ho-side">
            {canCount ? <CountForm {...{ r, a, f, setF, count, busy, L }} error={msg} onSubmit={submit} />
              : open ? <div className="panel"><p className="note">{a.own ? L('This is cash you collected. Another person who may count the office cash has to approve it.', 'இது நீங்கள் வசூலித்த ரொக்கம். வேறொருவர் ஒப்புதல் தர வேண்டும்.') : L('You can see this, but approving needs the permission to count the office cash.', 'நீங்கள் பார்க்கலாம்; ஒப்புதல் தர ரொக்கம் எண்ணும் அனுமதி தேவை.')}</p></div>
              : !a.handovers.length && <div className="panel"><p className="note">{L('No cash to hand over for this day.', 'இந்த நாளில் ஒப்படைக்க ரொக்கம் இல்லை.')}</p></div>}
            {!canCount && msg && <div className="alert" role="alert">{msg}</div>}
            {a.handovers.filter(h => h.status !== 'sent').reverse().map(h => <Handover key={h.id} h={h} L={L} canReverse={r.can.reverse} onReverse={(id, reason) => run(() => api(`/cash/handover/${id}/reverse`, 'POST', { reason }), L('Handover reversed', 'ஒப்படைப்பு ரத்து செய்யப்பட்டது'))} />)}
          </div>
          <Receipts a={a} L={L} />
        </div>
        <p className="sub">{L('Approving does not add this money to the office cash again: every cash receipt is already in Cash Management from the moment it is saved. A shortage shows there when the office cash is counted.', 'ஒப்புதல் தருவதால் அலுவலக ரொக்கத்தில் மீண்டும் சேராது: ஒவ்வொரு ரொக்க ரசீதும் சேமித்த உடனே பண நிர்வாகத்தில் சேர்ந்துவிடும். பற்றாக்குறை அலுவலக ரொக்கத்தை எண்ணும்போது தெரியும்.')}</p>
      </>}
    </div></div>
  );
}
