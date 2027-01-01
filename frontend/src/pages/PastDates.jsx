import React, { useCallback, useEffect, useState } from 'react';
import { Link, NavLink, useParams } from 'react-router-dom';
import { api } from '../api/client.js';
import { dateText, localToday } from '../chit/chitBook.js';
import { changeLines as investorLines, changeTitle as investorTitle } from '../investors/text.js';
import { financeLines, financeTitle } from '../finance/approvalText.js';
import { approvalBusinesses, approvalName } from '../utils/approvals.js';

const STATE = { pending: ['Waiting', 'காத்திருக்கிறது', ''], approved: ['Approved · usable today', 'அனுமதி · இன்று பயன்படுத்தலாம்', 'pos'], expired: ['Approved · expired', 'அனுமதி · காலாவதி', 'sub'], applied: ['Approved · change made', 'அனுமதி · மாற்றம் செய்யப்பட்டது', 'pos'], rejected: ['Rejected', 'நிராகரிப்பு', 'neg'] };
const isFinance = c => c.action.startsWith('finance_'), changeTitle = (L, c) => (isFinance(c) ? financeTitle : investorTitle)(L, c), changeLines = (L, c) => (isFinance(c) ? financeLines : investorLines)(L, c);
const yesterday = () => { const d = new Date(localToday() + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); };

// Approvals (the highlighted box at the top of the menu): past-date requests, business by business (/approvals/chit, /approvals/finance…). Only the Owner keys in or changes an earlier day freely. The business admin asks here for one date with a reason; the
// Owner approves or rejects it on this same screen. An approval works for the one who asked, for that date, until the end of the day it was approved
// (GET /date-unlocks, POST /date-unlocks, POST /date-unlocks/:id/approve | reject).

// only: one business, inside another page (the Chit Reports page), without the tabs.
export default function PastDates({ ctx, waiting = {}, only = '' }) {
  const { L, toast } = ctx, tabs = only ? [only] : approvalBusinesses(ctx.user), { biz } = useParams(), business = tabs.includes(biz) ? biz : tabs[0];
  const [all, setAll] = useState(null), [error, setError] = useState(''), [busy, setBusy] = useState(false), [f, setF] = useState({ date: yesterday(), reason: '' }), [notes, setNotes] = useState({});
  const load = useCallback(() => api('/date-unlocks').then(x => { setAll(x); setError(''); }).catch(e => setError(e.message)), []);
  const r = all && { ...all, rows: all.rows.filter(x => x.business === business) };
  useEffect(() => { load(); }, [load]);
  const run = async (path, body, done) => { setBusy(true); setError(''); try { await api(path, 'POST', body); toast?.(done); await load(); window.dispatchEvent(new Event('approvals-changed')); return true; } catch (e) { setError(e.message); return false; } finally { setBusy(false); } };
  const ask = async e => { e.preventDefault(); if (await run('/date-unlocks', { ...f, business }, L('Asked: waiting for the Owner', 'கோரப்பட்டது: உரிமையாளர் அனுமதிக்குக் காத்திருக்கிறது'))) setF({ date: yesterday(), reason: '' }); };
  const bad = !f.date || f.date >= localToday() ? L('Choose a past date', 'பழைய தேதியைத் தேர்ந்தெடுக்கவும்') : f.reason.trim().length < 3 ? L('Give a reason', 'காரணம் தரவும்') : '';
  const pending = r ? r.rows.filter(x => x.state === 'pending') : [], rest = r ? r.rows.filter(x => x.state !== 'pending') : [];
  const row = (x, answer) => <tr key={x.id}>
    <td className="l"><b>{dateText(x.date)}</b></td>
    {r.canApprove && <td className="l">{x.requestedName || x.requestedBy}</td>}
    <td className="l" style={{ whiteSpace: 'normal' }}>{x.change && <div className="iv-change"><b>{changeTitle(L, x.change)}</b>{changeLines(L, x.change).map(([k, a, b]) => <span key={k}>{k}: {a !== '' && <><s>{a}</s> → </>}<b>{b}</b></span>)}</div>}{x.reason}</td>
    <td className="l"><span className="sub">{dateText(x.requestedOn)}</span></td>
    <td className="l" style={{ whiteSpace: 'normal' }}>{answer ? <span className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
      <button type="button" className="btn sm pri" disabled={busy} onClick={() => run(`/date-unlocks/${x.id}/approve`, { note: notes[x.id] || '' }, x.change ? (isFinance(x.change) ? L('Approved: the entry is saved', 'அனுமதிக்கப்பட்டது: பதிவு சேமிக்கப்பட்டது') : L('Approved: the change is made', 'அனுமதிக்கப்பட்டது: மாற்றம் செய்யப்பட்டது')) : L('Approved for today', 'இன்றைக்கு அனுமதிக்கப்பட்டது'))}>{L('Approve', 'அனுமதி')}</button>
      <input aria-label={L('Reason to reject', 'நிராகரிக்கக் காரணம்')} placeholder={L('Reason (to reject)', 'காரணம் (நிராகரிக்க)')} value={notes[x.id] || ''} onChange={e => setNotes(n => ({ ...n, [x.id]: e.target.value }))} style={{ width: '12em' }} />
      <button type="button" className="btn sm" disabled={busy || (notes[x.id] || '').trim().length < 3} onClick={() => run(`/date-unlocks/${x.id}/reject`, { note: notes[x.id] }, L('Rejected', 'நிராகரிக்கப்பட்டது'))}>{L('Reject', 'நிராகரி')}</button></span>
      : <><span className={STATE[x.state][2]}>{x.state === 'applied' && isFinance(x.change) ? L('Approved · entry saved', 'அனுமதி · பதிவு சேமிக்கப்பட்டது') : L(STATE[x.state][0], STATE[x.state][1])}</span>{x.answeredBy && <span className="sub"> · {x.answeredByName || x.answeredBy}{x.answer ? `: ${x.answer}` : ''}</span>}</>}</td></tr>;
  const head = <thead><tr><th className="l">{L('Date asked for', 'கோரிய தேதி')}</th>{r && r.canApprove && <th className="l">{L('Asked by', 'கோரியவர்')}</th>}<th className="l">{L('Reason', 'காரணம்')}</th><th className="l">{L('Asked on', 'கோரிய நாள்')}</th><th className="l">{L('Status', 'நிலை')}</th></tr></thead>;
  return (
    <div className="grid" style={{ gap: 14, gridTemplateColumns: 'minmax(0,1fr)' }}>
      {tabs.length > 1 && <div className="appr-tabs" role="tablist">{tabs.map(b => <NavLink key={b} to={'/approvals/' + b} role="tab" aria-selected={b === business} className={'appr-tab biz-' + b}>{approvalName(L, b)}{waiting[b] > 0 && <span className="appr-count">{waiting[b]}</span>}</NavLink>)}</div>}
      <div className="panel"><div className="head"><h2>{only ? L('Past-date approvals', 'பழைய தேதி அனுமதி') : `${L('Approvals', 'அனுமதிகள்')} · ${approvalName(L, business)}`}</h2>{only && approvalBusinesses(ctx.user).filter(b => b !== only).map(b => <Link key={b} to={'/approvals/' + b}>{`${approvalName(L, b)}: ${L('requests', 'கோரிக்கைகள்')}`}{waiting[b] > 0 ? ` (${waiting[b]})` : ''} →</Link>)}</div>
        {(!r || r.canApprove || r.canAsk.includes(business)) && <p className="note">{L('Collections and changes are for today. To key in or correct an earlier day, ask the Owner for that date. Once approved you can work on that date until the end of today. Collection staff work on today only.',
          'வசூலும் திருத்தங்களும் இன்றைய தேதிக்கு மட்டும். முந்தைய நாளுக்குப் பதிவு செய்ய அல்லது திருத்த, அந்தத் தேதிக்கு உரிமையாளரிடம் அனுமதி கேளுங்கள். அனுமதி கிடைத்ததும் இன்று முழுவதும் அந்தத் தேதியில் பணியாற்றலாம்.')}</p>}
        {business === 'investors' && <p className="note">{L('A correction sent from Investor Borrowings shows what it was and what it will be. Approving it makes that one change; the date stays closed.', 'முதலீட்டாளர் பகுதியிலிருந்து வரும் திருத்தத்தில் முன்பு இருந்ததும் மாறப்போவதும் தெரியும். அனுமதித்தால் அந்த ஒரு மாற்றம் மட்டும் நடக்கும்; தேதி திறக்காது.')}</p>}
        {business === 'finance' && <p className="note">{L('A receipt or Not paid remark with a past collection date comes here from the Collect window. Approving it saves that one entry under its own date; the date stays closed.', 'பழைய வசூல் தேதியுள்ள ரசீது அல்லது செலுத்தவில்லை குறிப்பு வசூல் பகுதியிலிருந்து இங்கே வரும். அனுமதித்தால் அந்த ஒரு பதிவு மட்டும் அதன் தேதியில் சேமிக்கப்படும்; தேதி திறக்காது.')}</p>}
        {r && !r.canApprove && r.canAsk.includes(business) && <form className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }} onSubmit={ask}>
          <label>{L('Date', 'தேதி')}<input type="date" value={f.date} max={yesterday()} onChange={e => setF(v => ({ ...v, date: e.target.value }))} /></label>
          <label style={{ flex: 1, minWidth: '14em' }}>{L('Reason', 'காரணம்')}<input value={f.reason} maxLength={200} placeholder={L('e.g. collection of that day not entered', 'எ.கா. அன்றைய வசூல் பதியவில்லை')} onChange={e => setF(v => ({ ...v, reason: e.target.value }))} /></label>
          <button className="btn pri" disabled={busy || !!bad} title={bad}>{L('Ask the Owner', 'உரிமையாளரிடம் கேள்')}</button>
        </form>}
        {r && r.canApprove && <p className="note"><b>{L('You are the Owner: past dates are open to you. Approve or reject the requests below.', 'நீங்கள் உரிமையாளர்: பழைய தேதிகள் உங்களுக்குத் திறந்தவை. கீழே உள்ள கோரிக்கைகளை அனுமதிக்கவும் அல்லது நிராகரிக்கவும்.')}</b></p>}
      </div>
      {error && <div className="alert" role="alert">{error}</div>}
      {!r ? <p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p> : <>
        <div className="panel"><div className="head"><h3>{L(`Waiting (${pending.length})`, `காத்திருப்பவை (${pending.length})`)}</h3></div>
          {pending.length ? <div className="scroll"><table>{head}<tbody>{pending.map(x => row(x, r.canApprove))}</tbody></table></div> : <p className="note">{L('Nothing waiting.', 'காத்திருப்பது எதுவும் இல்லை.')}</p>}</div>
        <div className="panel"><div className="head"><h3>{L('Answered', 'பதிலளிக்கப்பட்டவை')}</h3></div>
          {rest.length ? <div className="scroll"><table>{head}<tbody>{rest.map(x => row(x, false))}</tbody></table></div> : <p className="note">{L('None yet.', 'இன்னும் இல்லை.')}</p>}</div>
      </>}
    </div>
  );
}
