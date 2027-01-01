import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api/client.js';
import { Tile, Tiles } from '../chit/Tiles.jsx';
import ExportBar from '../chit/ExportBar.jsx';
import BankTransferButton from '../cash/BankTransfer.jsx';
import CashOverview from '../cash/CashOverview.jsx';
import { paiseINR, parsePaise } from '../chit/shared.js';
import { dateText, localToday } from '../chit/chitBook.js';
import { KINDS, kindText, modeText, statusText, differenceText, historyTable, monthlyTable, movesTable, schemesTable, summaryFigures, summaryTable, duesReportHtml, schemesSummary, schemesSummaryTable, commissionTable } from '../cash/cashView.js';
import { printPage, getBusiness, REPORT_STYLE } from '../chit/exportTable.js';

// Cash Management: Actual cash in hand (the day's dashboard), Daily cash transactions and Cash reconciliation history. The physical cash comes only from money that
// really moved in cash (the server works it out); the Final report is a separate screen and is not used here.
const monthStart = d => d.slice(0, 8) + '01';
const useQueryDate = (key, fallback) => { const loc = useLocation(); return new URLSearchParams(loc.search).get(key) || fallback; };
function useLoad(path) {
  const [r, setR] = useState(null), [error, setError] = useState(''), [n, setN] = useState(0);
  useEffect(() => { let live = true; setError(''); api(path).then(x => live && setR(x)).catch(e => live && setError(e.message)); return () => { live = false; }; }, [path, n]);
  return [r, error, () => setN(x => x + 1)];
}
const Money = ({ p, tone }) => (p == null ? <span className="sub">—</span> : <span className={tone || ''}>{paiseINR(p)}</span>);

export default function Cash({ ctx }) {
  const path = useLocation().pathname, L = ctx.L;
  return path === '/cash/transactions' ? <CashTransactions ctx={ctx} L={L} /> : path === '/cash/history' ? <CashHistory ctx={ctx} L={L} /> : path === '/cash/dues-report' ? <DuesReportPage L={L} /> : <CashHome ctx={ctx} L={L} />;
}

// ---- Cash & Bank Management: the three balances and today's money first; counting, entries, other days and the detailed figures are one tap below. An address that names a
// day, a period or a scheme (a link from another page) opens them at once.
function CashHome({ ctx, L }) {
  const { search } = useLocation(), [r, error, reload] = useLoad('/cash/overview'), [open, setOpen] = useState(!!search), [part, setPart] = useState(null), [n, setN] = useState(0);
  const can = (...keys) => (ctx.user && ctx.user.isAdmin) || keys.some(k => ctx.can(k));
  useEffect(() => { if (search) setOpen(true); }, [search]);
  const show = x => { setOpen(true); setPart({ at: x }); };
  return (
    <>
      {error ? <div className="alert" role="alert">{error}</div> : !r ? <div className="panel"><p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p></div>
        : <CashOverview L={L} ctx={ctx} r={r} can={can} onOpen={show} onSaved={() => { reload(); setPart(null); setN(x => x + 1); }} />}
      {r && !r.start && !open && <OpeningNote L={L} can={can('cashapprove')} onOpen={() => show('opening')} />}
      <button type="button" className="cm-more" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? '▾' : '▸'} {L('Count, other days and detailed figures', 'எண்ணிக்கை, பிற நாட்கள், விரிவான கணக்கு')}</button>
      {open && <CashDay key={n} ctx={ctx} L={L} part={part} onChanged={reload} />}
    </>
  );
}
const OpeningNote = ({ L, can, onOpen }) => <div className="alert">{L('Count the notes in the office box once and enter them, so the cash here starts from a real count.', 'அலுவலகப் பெட்டியிலுள்ள ரொக்கத்தை ஒருமுறை எண்ணிப் பதியவும்; அதன் பின் இங்குள்ள ரொக்கம் உண்மையான எண்ணிக்கையிலிருந்து தொடங்கும்.')}
  {can && <> <button type="button" className="btn sm" onClick={onOpen}>{L('Enter the opening cash', 'தொடக்க ரொக்கத்தைப் பதி')}</button></>}</div>;

// ---- Actual cash in hand: the consolidated summary of a day, a month or a date range (optionally one chit scheme), and for a day its count and approval.
function CashDay({ ctx, L, part, onChanged }) {
  const today = localToday(), navigate = useNavigate(), q = new URLSearchParams(useLocation().search);
  const period = ['day', 'month', 'range'].includes(q.get('period')) ? q.get('period') : 'day', groupId = q.get('groupId') || '';
  const date = q.get('date') || today, month = q.get('month') || today.slice(0, 7), from = q.get('from') || monthStart(today), to = q.get('to') || today;
  const go = patch => { const n = new URLSearchParams({ period, date, month, from, to, groupId, ...patch }); for (const [k, v] of [...n]) if (!v) n.delete(k); navigate('/cash?' + n.toString()); };
  const sumPath = period === 'month' ? `/cash/summary?month=${month}` : period === 'range' ? `/cash/summary?from=${from}&to=${to}` : `/cash/summary?from=${date}&to=${date}`;
  const endDay = period === 'month' ? (month === today.slice(0, 7) ? today : null) : period === 'range' ? to : date;
  const [s, sError, reloadSum] = useLoad(sumPath + (groupId ? `&groupId=${groupId}` : ''));
  const [r, error, reload] = useLoad(`/cash/day?date=${period === 'day' ? date : today}`), [schemes, , reloadSchemes] = useLoad(`/cash/schemes?date=${endDay || (s ? s.to : today)}`);
  const [busy, setBusy] = useState(false), [msg, setMsg] = useState(''), can = k => ctx.can(k) || (ctx.user && ctx.user.isAdmin);
  // A button of the first screen asked for one part: go to it once the figures are here.
  const done = useRef(null), ready = !!(r && (s || !r.start));
  useEffect(() => {
    if (!part || !ready || done.current === part) return;
    done.current = part;
    const el = document.getElementById('cash-' + part.at); if (!el) return;
    el.scrollIntoView({ block: 'start', behavior: 'smooth' }); const box = el.querySelector('input,select'); if (box) box.focus({ preventScroll: true });
  }, [part, ready]);
  const run = async (fn, ok) => { setBusy(true); setMsg(''); try { await fn(); reload(); reloadSum(); reloadSchemes(); if (onChanged) onChanged(); if (ok) ctx.toast(ok); return true; } catch (e) { setMsg(e.message); return false; } finally { setBusy(false); } };
  if (error || sError) return <div className="alert" role="alert">{error || sError}</div>;
  if (!r) return <div className="panel"><p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p></div>;
  const row = period === 'day' ? r.row : null, day = r.day, verified = day && day.status === 'verified';
  const scheme = s && groupId ? (s.groups.find(g => g.id === groupId) || {}).name || '' : '';
  return (
    <div className="panel">
      <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 8 }}>
        <span className="row" role="group" aria-label={L('Period', 'காலம்')} style={{ gap: 4 }}>{[['day', 'Daily', 'தினசரி'], ['month', 'Monthly', 'மாதாந்திர'], ['range', 'Date range', 'தேதி வரம்பு']].map(([k, en, ta]) =>
          <button key={k} type="button" className="btn sm choice" aria-pressed={period === k} onClick={() => go({ period: k })}>{L(en, ta)}</button>)}</span>
        {period === 'day' && <label>{L('Date', 'தேதி')}<input type="date" value={date} max={today} onChange={e => e.target.value && go({ date: e.target.value })} style={{ width: 'auto' }} /></label>}
        {period === 'month' && <label>{L('Month', 'மாதம்')}<input type="month" value={month} max={today.slice(0, 7)} onChange={e => e.target.value && go({ month: e.target.value })} style={{ width: 'auto' }} /></label>}
        {period === 'range' && <><label>{L('From', 'முதல்')}<input type="date" value={from} max={to} onChange={e => e.target.value && go({ from: e.target.value })} style={{ width: 'auto' }} /></label>
          <label>{L('To', 'வரை')}<input type="date" value={to} min={from} max={today} onChange={e => e.target.value && go({ to: e.target.value })} style={{ width: 'auto' }} /></label></>}
        <label>{L('Chit scheme', 'சீட்டுத் திட்டம்')}<select value={groupId} onChange={e => go({ groupId: e.target.value })}><option value="">{L('All schemes (company-wide)', 'அனைத்தும் (நிறுவனம் முழுவதும்)')}</option>
          {(s ? s.groups : []).map(g => <option key={g.id} value={g.id}>{g.name} · {paiseINR(g.valuePaise)}</option>)}</select></label>
        {period === 'day' && <button type="button" className="btn sm" onClick={() => go({ date: today })}>{L('Today', 'இன்று')}</button>}
        <BankTransferButton ctx={ctx} date={endDay || (s ? s.to : today)} onSaved={() => { reload(); reloadSum(); reloadSchemes(); if (onChanged) onChanged(); }} />
        <Link className="btn sm" to="/cash/history">{L('History', 'வரலாறு')}</Link>
        {s && s.company && <ExportBar make={() => summaryTable(s, scheme)} L={L} />}
      </div>
      <p className="note">{L('Brought together automatically from the chit collections, payouts, refunds, company auctions, bad-debt collections, Finance, Property and expenses already entered: nothing is entered twice. Only money actually received or paid in cash changes the cash; payouts still to pay, unpaid dues and expected collections never do. UPI and bank are shown apart.',
        'ஏற்கனவே பதிந்த சீட்டு வசூல், வழங்கல், திருப்பித் தரல், நிறுவன ஏலம், வராக்கடன் வசூல், நிதி, சொத்து, செலவுகள் தானாக சேர்க்கப்படுகின்றன: எதையும் மீண்டும் பதிய வேண்டாம். ரொக்கமாக உண்மையில் வந்த / கொடுத்த பணம் மட்டும் கணக்கில். UPI, வங்கி தனியாக.')}</p>
      {msg && <div className="alert" role="alert">{msg}</div>}
      {!r.start ? <div id="cash-opening" className="cm-part"><OpeningForm L={L} can={can('cashapprove')} date={date} busy={busy} onSave={b => run(() => api('/cash/opening', 'POST', b), L('Opening cash saved', 'தொடக்க ரொக்கம் சேமிக்கப்பட்டது'))} /></div>
        : !s ? <p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p>
        : !s.company ? <div className="alert">{L(`Cash in hand starts on ${dateText(r.start.date)}. Choose that day or later.`, `கையிருப்பு ${dateText(r.start.date)} முதல். அந்த நாளோ அதற்குப் பிறகோ தேர்வு செய்யவும்.`)}</div>
        : <>
          <SummaryView s={s} L={L} scheme={scheme} period={period} />
          {row && row.changedPaise !== 0 && <div className="alert" role="alert">{L(`Approved with other figures: the records of this day changed by ${paiseINR(row.changedPaise)} since. Reopen the day to put it right.`, `ஒப்புதலுக்குப் பின் இந்த நாளின் பதிவுகள் ${paiseINR(row.changedPaise)} மாறியுள்ளன. சரிசெய்ய நாளை மீண்டும் திறக்கவும்.`)}</div>}
          {row && <div id="cash-count" className="cm-part"><CountBox L={L} r={r} row={row} day={day} busy={busy} can={can} run={run} date={date} /></div>}
          {row && !verified && can('cashentry') && <div id="cash-entry" className="cm-part"><EntryForm L={L} date={date} busy={busy} groups={schemes ? schemes.rows : []} onSave={b => run(() => api('/cash/transactions', 'POST', b), L('Cash entry saved', 'ரொக்கப் பதிவு சேமிக்கப்பட்டது'))} /></div>}
          {row && <><h3 style={{ marginTop: 18 }}>{L('Every record of the day', 'நாளின் அனைத்துப் பதிவுகள்')}</h3><MovesTable moves={groupId ? r.moves.filter(m => m.groupId === groupId) : r.moves} L={L} /></>}
          {!row && period !== 'day' && <p className="sub" style={{ marginTop: 8 }}>{L('Counting and approving the cash is done day by day: choose Daily.', 'ரொக்கத்தை எண்ணுவதும் ஒப்புதலும் நாள் வாரியாக: தினசரி என்பதைத் தேர்வு செய்யவும்.')}</p>}
        </>}
      {r.toVerify.length > 0 && <div id="cash-verify" className="cm-part"><ToVerify L={L} list={r.toVerify} total={r.toVerifyPaise} can={can('cashcount')} busy={busy} onVerify={(sourceKey, mode) => run(() => api('/cash/verify', 'POST', { sourceKey, mode }), L('Saved', 'சேமிக்கப்பட்டது'))} /></div>}
      {schemes && schemes.rows.length > 0 && <Schemes L={L} r={schemes} />}
      {schemes && schemes.rows.length > 0 && <CommissionBySchemes date={schemes.date} L={L} />}
      {r.start && <p className="sub" style={{ marginTop: 12 }}>{L(`Opening physical cash ${paiseINR(r.start.openingPaise)} on ${dateText(r.start.date)}, entered and verified by ${r.start.verifiedBy}.`, `தொடக்க ரொக்கம் ${paiseINR(r.start.openingPaise)}, ${dateText(r.start.date)}, ${r.start.verifiedBy} சரிபார்த்தது.`)}</p>}
    </div>
  );
}

// The nine figures, how each is made, the commission (retained, not added), the money that is not physical cash, and the breakdown by source that every figure traces to.
export function SummaryView({ s, L, scheme, period }) {
  const k = s.company, d = differenceText(k.differencePaise, L), f = summaryFigures(s), tx = (extra = '') => `/cash/transactions?from=${s.from}&to=${s.to}${s.groupId ? '&groupId=' + s.groupId : ''}${extra}`;
  const tone = { collections: 'pos', otherIn: 'pos', payouts: 'neg', otherOut: 'neg', expected: 'pos' };
  const n = s.nonCash, c = s.commission;
  return (
    <>
      {scheme && <p className="sub"><b>{L(`Scheme ${scheme}:`, `திட்டம் ${scheme}:`)}</b> {L('collections, commission, receipts, payouts and payments are this scheme\'s; the opening, expected available cash, count and difference are company-wide.', 'வசூல், கமிஷன், வரவு, வழங்கல் இந்தத் திட்டத்துடையவை; தொடக்கம், எதிர்பார்ப்பு, எண்ணிக்கை நிறுவனம் முழுவதற்கும்.')}</p>}
      <Tiles>{f.map(([key, en, ta, p]) => <Tile key={key} label={L(en, ta) + (key === 'commission' ? L(' · inside collections, not added', ' · வசூலுக்குள், மீண்டும் சேர்க்கப்படாது') : key === 'counted' && period !== 'day' && k.lastDay ? L(` · ${dateText(k.lastDay)}`, ` · ${dateText(k.lastDay)}`) : '')}
        value={key === 'difference' ? <span className={d.tone}>{p == null ? '—' : d.text}</span> : p == null ? '—' : paiseINR(p)} className={tone[key] || ''} />)}</Tiles>
      <CommissionHeld s={s} L={L} />
      <p className="sub" style={{ margin: '6px 0' }}>
        {k.openingVerified ? L('Opening: the verified opening count, or the day before\'s approved count.', 'தொடக்கம்: சரிபார்த்த தொடக்க எண்ணிக்கை அல்லது முந்தைய நாளின் ஒப்புதல் பெற்ற எண்ணிக்கை.') : <b className="neg">{L('Opening not verified: the day before was not approved, so its expected closing is carried.', 'தொடக்கம் சரிபார்க்கப்படவில்லை: முந்தைய நாள் ஒப்புதல் பெறவில்லை.')}</b>}
        {' '}{L(`Expected available cash = opening ${paiseINR(k.openingPaise)} + cash receipts ${paiseINR(k.receiptsPaise)} − cash payments ${paiseINR(k.paymentsPaise)} = ${paiseINR(k.expectedPaise)}.`, `எதிர்பார்ப்பு = தொடக்கம் ${paiseINR(k.openingPaise)} + ரொக்க வரவு ${paiseINR(k.receiptsPaise)} − ரொக்கச் செலவு ${paiseINR(k.paymentsPaise)} = ${paiseINR(k.expectedPaise)}.`)}
        {period !== 'day' && ' ' + L(`${k.daysApproved} of ${k.days} days approved.`, `${k.days} நாட்களில் ${k.daysApproved} ஒப்புதல்.`)}
      </p>
      <div className="row" style={{ gap: 12, flexWrap: 'wrap', alignItems: 'stretch', marginTop: 8 }}>
        <div className="panel" style={{ flex: '1 1 280px', margin: 0 }}>
          <h3>{L('Commission and income retained', 'கமிஷன் & வைத்துக்கொண்ட வருமானம்')}</h3>
          <p className="sub">{L(`On ${c.auctions} auction(s) held in the period. The winner is paid the chit value less the auction amount and members pay their share less the dividend, so these stay inside the collections (collected and not paid out). They are already in the cash and are never added again.`, `இந்தக் காலத்தில் ${c.auctions} ஏலங்கள். இவை வசூலுக்குள்ளேயே உள்ளன; ரொக்கத்தில் ஏற்கனவே உள்ளன, மீண்டும் சேர்க்கப்படாது.`)}</p>
          <table><tbody>
            <tr><td className="l">{L('Commission', 'கமிஷன்')}</td><td>{paiseINR(c.commissionPaise)}</td></tr>
            <tr><td className="l">{L('Last-month interest', 'கடைசி மாத வட்டி')}</td><td>{paiseINR(c.interestPaise)}</td></tr>
            <tr><td className="l">{L('Undivided amounts', 'பிரிக்கப்படாதது')}</td><td>{paiseINR(c.leftoverPaise)}</td></tr>
            <tr><th className="l">{L('Retained in all', 'மொத்தம்')}</th><th>{paiseINR(c.retainedPaise)}</th></tr></tbody></table>
        </div>
        <div className="panel" style={{ flex: '1 1 280px', margin: 0 }}>
          <h3>{L('Not physical cash (shown apart)', 'ரொக்கம் அல்ல (தனியாக)')}</h3>
          <table><tbody>
            <tr><td className="l"><Link to={tx('&mode=upi')}>{L('UPI received / paid', 'UPI வரவு / செலவு')}</Link></td><td>{paiseINR(n.upiInPaise)} / {paiseINR(n.upiOutPaise)}</td></tr>
            <tr><td className="l"><Link to={tx('&mode=bank')}>{L('Bank received / paid', 'வங்கி வரவு / செலவு')}</Link></td><td>{paiseINR(n.bankInPaise)} / {paiseINR(n.bankOutPaise)}</td></tr>
            {(n.toBankPaise > 0 || n.fromBankPaise > 0) && <tr><td className="l"><Link to={tx('&only=entries')}>{L('Cash deposited / withdrawn', 'வங்கியில் செலுத்தியது / எடுத்தது')}</Link></td><td>{paiseINR(n.toBankPaise)} / {paiseINR(n.fromBankPaise)}</td></tr>}
            <tr><th className="l">{L('Net in the account (UPI + bank)', 'கணக்கில் நிகரம் (UPI + வங்கி)')}</th><th>{paiseINR(n.accountNetPaise)}</th></tr>
            <tr><td className="l"><Link to={tx('&mode=none')}>{L('Settled without money (payouts kept by the company, dues deducted)', 'பணமின்றித் தீர்வு')}</Link></td><td>{paiseINR(n.noMoneyPaise)}</td></tr>
            <tr><td className="l"><Link to={tx('&only=verify')}>{L(`To verify: mode not known (${n.toVerify})`, `சரிபார்க்க (${n.toVerify})`)}</Link></td><td className={n.toVerifyPaise ? 'neg' : ''}>{paiseINR(n.toVerifyPaise)}</td></tr>
            <tr><td className="l">{L(`Waiting for approval (${n.pending})`, `ஒப்புதலுக்காக (${n.pending})`)}</td><td>{paiseINR(n.pendingPaise)}</td></tr></tbody></table>
        </div>
      </div>
      <div className="head" style={{ marginTop: 14 }}><h3>{L('Where every amount comes from', 'ஒவ்வொரு தொகையும் எங்கிருந்து')}</h3></div>
      {!s.breakdown.length ? <p className="note">{L('No money moved in this period.', 'இந்தக் காலத்தில் பண நடமாட்டம் இல்லை.')}</p> : <div className="scroll"><table>
        <thead><tr><th className="l">{L('Source', 'மூலம்')}</th><th>{L('Records', 'பதிவுகள்')}</th><th>{L('Cash (counted)', 'ரொக்கம் (கணக்கில்)')}</th><th>UPI</th><th>{L('Bank', 'வங்கி')}</th><th>{L('No money', 'பணமில்லை')}</th><th>{L('To verify', 'சரிபார்க்க')}</th><th>{L('Waiting', 'காத்திருப்பு')}</th></tr></thead>
        <tbody>{s.breakdown.map(l => <tr key={l.source + l.dir}><td className="l"><Link to={tx(`&source=${l.source}&dir=${l.dir}`)}>{l.dir === 'in' ? L('In', 'வரவு') : L('Out', 'செலவு')} · {l.label}</Link></td><td>{l.records}</td>
          <td><b className={l.cashPaise ? (l.dir === 'in' ? 'pos' : 'neg') : ''}>{paiseINR(l.cashPaise)}</b></td><td>{paiseINR(l.upiPaise)}</td><td>{paiseINR(l.bankPaise)}</td><td className="sub">{paiseINR(l.noMoneyPaise)}</td><td className={l.toVerifyPaise ? 'neg' : ''}>{paiseINR(l.toVerifyPaise)}</td><td>{paiseINR(l.pendingPaise)}</td></tr>)}</tbody>
        <tfoot><tr><th className="l">{L('Net cash (receipts − payments)', 'நிகர ரொக்கம் (வரவு − செலவு)')}</th><th /><th>{paiseINR(s.categories.netPaise)}</th><th colSpan={5} className="sub">{s.check ? L('✓ adds up to the figures above', '✓ மேலுள்ள தொகைகளுடன் ஒத்துப்போகிறது') : L('Does not add up: report this', 'ஒத்துப்போகவில்லை')}</th></tr></tfoot>
      </table></div>}
    </>
  );
}

// The owner's commission (the owner's profit) inside the cash in hand, up to the last day of the period: every auction's commission so far, less what the owner has taken
// out, and the expected cash split into that commission and the chits' own money.
function CommissionHeld({ s, L }) {
  const h = s.commission.held, k = s.company, name = id => (s.groups.find(g => g.id === id) || {}).name || id;
  if (!h) return null;
  return (
    <div className="panel" style={{ marginTop: 10, borderLeft: '5px solid var(--biz)' }}>
      <h3>{L(`Owner's commission up to ${dateText(h.to)}`, `${dateText(h.to)} வரை உரிமையாளர் கமிஷன்`)}{s.groupId ? L(' · this scheme', ' · இந்தத் திட்டம்') : ''}</h3>
      <Tiles>
        <Tile label={L(`Commission earned (${h.auctions} auctions${h.firstDate ? ' since ' + dateText(h.firstDate) : ''})`, `ஈட்டிய கமிஷன் (${h.auctions} ஏலங்கள்)`)} value={paiseINR(h.earnedPaise)} />
        <Tile label={L(`Taken out by the owner (${h.taken})`, `உரிமையாளர் எடுத்தது (${h.taken})`)} value={paiseINR(h.takenPaise)} className={h.takenPaise ? 'neg' : ''} />
        <Tile label={L('Commission held in the cash', 'ரொக்கத்திலுள்ள கமிஷன்')} value={paiseINR(h.balancePaise)} className="pos" />
        {k.commissionHeldPaise != null && <Tile label={L('Rest of the cash: the chits and other businesses', 'மீதி ரொக்கம்: சீட்டு மற்றும் பிற தொழில்கள்')} value={paiseINR(k.chitMoneyPaise)} />}
      </Tiles>
      <p className="sub">{k.commissionHeldPaise != null ? L(`Of the expected available cash ${paiseINR(k.expectedPaise)}, ${paiseINR(h.balancePaise)} is the owner's commission and ${paiseINR(k.chitMoneyPaise)} is the chits' money (to pay winners and refunds) with the cash of Finance, Property and expenses. The commission is already inside the cash; it is shown here on its own, not added.`,
        `எதிர்பார்க்கும் ரொக்கம் ${paiseINR(k.expectedPaise)} இல் ${paiseINR(h.balancePaise)} உரிமையாளர் கமிஷன், ${paiseINR(k.chitMoneyPaise)} சீட்டு, நிதி, சொத்துப் பணம். கமிஷன் ஏற்கனவே ரொக்கத்துக்குள் உள்ளது; தனியாகக் காட்டப்படுகிறது, சேர்க்கப்படவில்லை.`)
        : L('Commission of this scheme up to the day. The cash itself is kept for the whole company.', 'இந்தத் திட்டத்தின் கமிஷன். ரொக்கம் நிறுவனம் முழுவதற்கும்.')}
        {' '}{L('When the owner takes commission out, enter it as Cash paid out, for "Commission taken by the owner".', 'உரிமையாளர் கமிஷன் எடுக்கும்போது, "ரொக்கம் வழங்கப்பட்டது" → "உரிமையாளர் எடுத்த கமிஷன்" எனப் பதியவும்.')}</p>
      {k.chitMoneyPaise < 0 && <div className="alert">{L('The commission held is more than the cash expected: some of it was not collected in cash yet (dues still to come, or paid by UPI / bank), or it was taken out without an entry.', 'கமிஷன் ரொக்கத்தை விட அதிகம்: சில இன்னும் ரொக்கமாக வசூலாகவில்லை அல்லது பதிவின்றி எடுக்கப்பட்டது.')}</div>}
      {!s.groupId && h.byScheme.length > 1 && <details><summary className="sub">{L('Commission by scheme', 'திட்டம் வாரியாக கமிஷன்')}</summary><table><tbody>
        {h.byScheme.map(x => <tr key={x.groupId}><td className="l">{name(x.groupId)}</td><td>{L(`${x.auctions} auctions`, `${x.auctions} ஏலங்கள்`)}</td><td>{paiseINR(x.commissionPaise)}</td></tr>)}</tbody></table></details>}
    </div>
  );
}

function OpeningForm({ L, can, date, busy, onSave }) {
  const [f, setF] = useState({ date, amount: '', note: '' }), p = parsePaise(f.amount);
  if (!can) return <div className="alert">{L('The opening physical cash has not been entered yet. Someone who approves cash must count the cash and enter it first; until then no cash balance is shown.', 'தொடக்க ரொக்கம் இன்னும் பதியப்படவில்லை. ஒப்புதல் அளிப்பவர் ரொக்கத்தை எண்ணி முதலில் பதிய வேண்டும்.')}</div>;
  return (
    <form className="panel" style={{ background: 'var(--gold-soft)' }} onSubmit={e => { e.preventDefault(); if (p != null) onSave({ ...f }); }}>
      <h3>{L('Enter the opening physical cash', 'தொடக்க ரொக்கத்தைப் பதியவும்')}</h3>
      <p className="sub">{L('Count the cash in the office and enter it. Count only the notes and coins in the drawer, not money that is owed.', 'அலுவலகத்திலுள்ள ரொக்கத்தை எண்ணிப் பதியவும். பெட்டியில் உள்ள ரொக்கம் மட்டும்; வர வேண்டிய தொகை சேராது.')}</p>
      <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
        <label>{L('Date counted', 'எண்ணிய தேதி')}<input type="date" value={f.date} max={localToday()} onChange={e => setF({ ...f, date: e.target.value })} /></label>
        <label>{L('Cash counted (₹)', 'எண்ணிய ரொக்கம் (₹)')}<input inputMode="decimal" value={f.amount} onChange={e => setF({ ...f, amount: e.target.value })} required /></label>
        <label style={{ flex: 1, minWidth: 200 }}>{L('Note', 'குறிப்பு')}<input value={f.note} onChange={e => setF({ ...f, note: e.target.value })} /></label>
      </div>
      <button className="btn pri" disabled={busy || p == null} style={{ marginTop: 8 }}>{L('Save opening cash', 'தொடக்க ரொக்கத்தைச் சேமி')}</button>
    </form>
  );
}

function CountBox({ L, row, day, busy, can, run, date }) {
  const [counted, setCounted] = useState(''), [remarks, setRemarks] = useState(''), [reason, setReason] = useState(''), status = day ? day.status : 'open';
  const p = parsePaise(counted), preview = p == null ? null : differenceText(p - row.expectedPaise, L);
  return (
    <div className="panel" style={{ marginTop: 10 }}>
      <h3>{L('End-of-day count', 'நாள் இறுதி எண்ணிக்கை')} · <span className={status === 'verified' ? 'pos' : ''}>{statusText(status, L)}</span></h3>
      {day && day.countedBy && <p className="sub">{L(`Counted by ${day.countedByName || day.countedBy}`, `எண்ணியவர் ${day.countedByName || day.countedBy}`)}{day.remarks ? ` · ${day.remarks}` : ''}{day.approvedBy ? L(` · approved by ${day.approvedByName || day.approvedBy}`, ` · ஒப்புதல் ${day.approvedByName || day.approvedBy}`) : ''}{day.reason ? ` · ${day.reason}` : ''}</p>}
      {status !== 'verified' && can('cashcount') && <form className="row" style={{ gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }} onSubmit={e => { e.preventDefault(); if (p != null) run(() => api(`/cash/days/${date}/count`, 'POST', { counted, remarks }), L('Count saved', 'எண்ணிக்கை சேமிக்கப்பட்டது')).then(ok => { if (ok) { setCounted(''); setRemarks(''); } }); }}>
        <label>{L('Physical cash counted (₹)', 'எண்ணிய ரொக்கம் (₹)')}<input inputMode="decimal" value={counted} onChange={e => setCounted(e.target.value)} style={{ width: '11em' }} /></label>
        <label style={{ flex: 1, minWidth: 180 }}>{L('Remarks', 'குறிப்பு')}<input value={remarks} onChange={e => setRemarks(e.target.value)} /></label>
        <button className="btn pri" disabled={busy || p == null}>{status === 'counted' ? L('Count again', 'மீண்டும் எண்ணு') : L('Save count', 'எண்ணிக்கையைச் சேமி')}</button>
        {preview && <b className={preview.tone} role="status">{preview.text}</b>}
      </form>}
      {status === 'counted' && can('cashapprove') && <form className="row" style={{ gap: 10, flexWrap: 'wrap', alignItems: 'flex-end', marginTop: 8 }} onSubmit={e => { e.preventDefault(); run(() => api(`/cash/days/${date}/approve`, 'POST', { reason }), L('Day approved', 'நாள் ஒப்புதல் பெற்றது')); }}>
        {row.differencePaise !== 0 && <label style={{ flex: 1, minWidth: 220 }}>{L('Explain the surplus or shortage', 'அதிகம் / பற்றாக்குறைக்கான விளக்கம்')}<input value={reason} onChange={e => setReason(e.target.value)} required minLength={5} /></label>}
        <button className="btn pri" disabled={busy}>{L('Approve the day', 'நாளை ஒப்புதல் செய்')}</button>
      </form>}
      {status === 'verified' && can('cashcorrect') && <button type="button" className="btn sm" style={{ marginTop: 8 }} disabled={busy} onClick={() => { const why = window.prompt(L('Why reopen this approved day? (kept in its history)', 'ஏன் மீண்டும் திறக்க வேண்டும்?')); if (why) run(() => api(`/cash/days/${date}/reopen`, 'POST', { reason: why }), L('Day reopened', 'நாள் மீண்டும் திறக்கப்பட்டது')); }}>{L('Reopen the day…', 'நாளை மீண்டும் திற…')}</button>}
      {day && day.corrections && day.corrections.length > 0 && <details style={{ marginTop: 8 }}><summary className="sub">{L(`${day.corrections.length} earlier change(s)`, `${day.corrections.length} முந்தைய மாற்றங்கள்`)}</summary>
        <ul>{day.corrections.map((c, i) => <li key={i} className="sub">{String(c.at).slice(0, 16).replace('T', ' ')} · {c.by} · {c.what} · {c.reason}{c.before && c.before.countedPaise != null ? ` · ${L('counted was', 'முன்பு எண்ணியது')} ${paiseINR(c.before.countedPaise)}` : ''}</li>)}</ul></details>}
    </div>
  );
}

function EntryForm({ L, date, busy, groups, onSave }) {
  const blank = { kind: 'expense', time: '', amount: '', mode: 'cash', category: 'other', groupId: '', memberName: '', reference: '', note: '' };
  const [f, setF] = useState(blank), set = (k, v) => setF({ ...f, [k]: v }), p = parsePaise(f.amount);
  return (
    <form className="panel" style={{ marginTop: 10 }} onSubmit={async e => { e.preventDefault(); if (p == null) return; if (await onSave({ ...f, date })) setF(blank); }}>
      <h3>{L('Add a cash entry', 'ரொக்கப் பதிவு சேர்')}</h3>
      <p className="sub">{L('Only money that is in no other screen. Chit, Finance, Property and Expenses entries are counted from their own screens: do not enter them again. Cash taken to or from the bank: use Cash ↔ Bank Transfer above.', 'வேறு எந்தத் திரையிலும் இல்லாத பணம் மட்டும். சீட்டில் ஏற்கனவே பதிந்த வசூல், வழங்கல் மீண்டும் பதிய வேண்டாம். வங்கியில் செலுத்திய / எடுத்த ரொக்கத்துக்கு மேலுள்ள ரொக்கம் ↔ வங்கி மாற்றம்.')}</p>
      <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
        <label>{L('Type', 'வகை')}<select value={f.kind} onChange={e => set('kind', e.target.value)}>{KINDS.filter(([k]) => k !== 'to_bank' && k !== 'from_bank').map(([k, en, ta]) => <option key={k} value={k}>{L(en, ta)}</option>)}</select></label>
        <label>{L('Time', 'நேரம்')}<input type="time" value={f.time} onChange={e => set('time', e.target.value)} /></label>
        <label>{L('Amount (₹)', 'தொகை (₹)')}<input inputMode="decimal" value={f.amount} onChange={e => set('amount', e.target.value)} required style={{ width: '9em' }} /></label>
        <label>{L('Payment method', 'செலுத்தும் முறை')}<select value={f.mode} onChange={e => set('mode', e.target.value)}><option value="cash">{modeText('cash', L)}</option><option value="upi">UPI</option><option value="bank">{modeText('bank', L)}</option></select></label>
        {(f.kind === 'received' || f.kind === 'paid') && <label>{L('For', 'எதற்காக')}<select value={f.category} onChange={e => set('category', e.target.value)}>
          <option value="other">{L('Other', 'பிற')}</option><option value="collection">{L('Collection not in Chit', 'சீட்டில் இல்லாத வசூல்')}</option><option value="payout">{L('Payout not in Chit', 'சீட்டில் இல்லாத வழங்கல்')}</option>
          {f.kind === 'paid' && <option value="commission">{L('Commission taken by the owner', 'உரிமையாளர் எடுத்த கமிஷன்')}</option>}</select></label>}
        <label>{L('Chit scheme', 'சீட்டுத் திட்டம்')}<select value={f.groupId} onChange={e => set('groupId', e.target.value)}><option value="">—</option>{groups.map(g => <option key={g.groupId} value={g.groupId}>{g.groupName}</option>)}</select></label>
        <label>{L('Member / payee', 'உறுப்பினர் / பெறுநர்')}<input value={f.memberName} onChange={e => set('memberName', e.target.value)} /></label>
        <label>{L('Reference', 'குறிப்பு எண்')}<input value={f.reference} onChange={e => set('reference', e.target.value)} placeholder={L('receipt / voucher no.', 'ரசீது / வவுச்சர் எண்')} /></label>
        <label style={{ flex: 1, minWidth: 200 }}>{L('Description / remarks', 'விவரம்')}<input value={f.note} onChange={e => set('note', e.target.value)} /></label>
      </div>
      {f.mode !== 'cash' && <p className="sub">{L('UPI and bank entries are kept for tracking; they do not change the physical cash.', 'UPI, வங்கி பதிவுகள் கண்காணிப்புக்கு மட்டும்; ரொக்கத்தை மாற்றாது.')}</p>}
      <button className="btn pri" disabled={busy || p == null} style={{ marginTop: 8 }}>{L('Save entry', 'பதிவைச் சேமி')}</button>
    </form>
  );
}

function MovesTable({ moves, L, actions }) {
  if (!moves.length) return <p className="note">{L('No money moved on this day.', 'இந்த நாளில் பண நடமாட்டம் இல்லை.')}</p>;
  return (
    <div className="scroll"><table>
      <thead><tr><th className="l">{L('Date', 'தேதி')}</th><th className="l">{L('What', 'விவரம்')}</th><th className="l">{L('Scheme', 'திட்டம்')}</th><th className="l">{L('Member / payee', 'உறுப்பினர்')}</th><th className="l">{L('Ref.', 'எண்')}</th><th>{L('Mode', 'முறை')}</th><th>{L('In', 'வரவு')}</th><th>{L('Out', 'செலவு')}</th><th className="l">{L('Physical cash', 'ரொக்கம்')}</th>{actions && <th />}</tr></thead>
      <tbody>{moves.map(m => <tr key={m.key} style={m.counts ? undefined : { opacity: 0.75 }}>
        <td className="l" style={{ whiteSpace: 'nowrap' }}>{dateText(m.date)}{m.time ? ' ' + m.time : ''}</td><td className="l">{m.what}</td><td className="l">{m.groupName}</td><td className="l">{m.memberName}</td><td className="l">{m.ref}</td>
        <td>{modeText(m.mode, L)}</td><td>{m.dir === 'in' ? <Money p={m.amountPaise} tone={m.counts ? 'pos' : ''} /> : ''}</td><td>{m.dir === 'out' ? <Money p={m.amountPaise} tone={m.counts ? 'neg' : ''} /> : ''}</td>
        <td className="l">{m.counts ? <b className="pos">{L('Counted', 'கணக்கில்')}</b> : m.toVerify ? <b className="neg">{L('To verify', 'சரிபார்க்க')}</b> : m.pending ? L('Waiting for approval', 'ஒப்புதலுக்காக') : m.mode === 'none' ? L('No money moved', 'பணம் நகரவில்லை') : m.settled ? L('Inside the approved count', 'ஒப்புதல் பெற்ற எண்ணிக்கையில் உள்ளது') : L('Not cash', 'ரொக்கம் அல்ல')}{m.verifiedBy ? <div className="sub">{L('verified by', 'சரிபார்த்தவர்')} {m.verifiedBy}</div> : null}</td>
        {actions && <td>{actions(m)}</td>}</tr>)}</tbody>
    </table></div>
  );
}

function ToVerify({ L, list, total, can, busy, onVerify }) {
  return (
    <div style={{ marginTop: 18 }}>
      <h3 className="neg">{L(`To verify: ${list.length} record(s), ${paiseINR(total)}`, `சரிபார்க்க: ${list.length} பதிவுகள், ${paiseINR(total)}`)}</h3>
      <p className="sub">{L('These records do not say how the money was paid, so they are not counted in the physical cash. Say whether each was cash, UPI or bank; it is then counted once.', 'இந்தப் பதிவுகளில் செலுத்திய முறை இல்லை, எனவே ரொக்கத்தில் சேர்க்கப்படவில்லை. ஒவ்வொன்றும் ரொக்கமா, UPIயா, வங்கியா எனக் குறிப்பிடவும்.')}</p>
      <MovesTable moves={list} L={L} actions={can ? m => <span className="row" style={{ gap: 4 }}>{['cash', 'upi', 'bank'].map(x => <button key={x} type="button" className="btn sm" disabled={busy} onClick={() => onVerify(m.key, x)}>{modeText(x, L)}</button>)}</span> : null} />
    </div>
  );
}

function Schemes({ L, r }) {
  const [open, setOpen] = useState(''), t = k => r.rows.reduce((s, x) => s + (x[k] || 0), 0);
  const cols = [['collectedTodayPaise', 'Cash collected today', 'இன்று ரொக்க வசூல்'], ['collectedMonthPaise', 'Cash collected this chit month', 'இந்தச் சீட்டு மாத ரொக்க வசூல்'], ['paidOutTodayPaise', 'Cash paid out today', 'இன்று ரொக்க வழங்கல்'], ['paidOutMonthPaise', 'Cash paid out this chit month', 'இந்தச் சீட்டு மாத ரொக்க வழங்கல்']];
  const owed = [['unpaidDuesPaise', 'Unpaid member dues', 'செலுத்தப்படாத நிலுவை'], ['pendingPayoutsPaise', 'Pending payouts (to members)', 'வழங்க வேண்டியவை (உறுப்பினர்)'], ['companyPrizePaise', 'Company auction amount', 'நிறுவன ஏலத் தொகை'], ['companyGivenPaise', 'Company auction given out / lent', 'நிறுவன ஏலம் கொடுத்தது'], ['companyReceivedPaise', 'Company auction received back', 'நிறுவன ஏலம் திரும்பப் பெற்றது'], ['companyPendingPaise', 'Company auction pending (to recover)', 'நிறுவன ஏலம் நிலுவை (வர வேண்டியது)'], ['companyWithCompanyPaise', 'Company auction still with the company', 'நிறுவனத்திடம் உள்ள ஏலத் தொகை'], ['otherLiabilitiesPaise', 'Refunds pending', 'திருப்பித் தர வேண்டியவை']];
  const n = cols.length + owed.length + 1;
  return (
    <div style={{ marginTop: 18 }}>
      <div className="head"><h3>{L(`By chit scheme · as of ${dateText(r.date)}`, `சீட்டுத் திட்டம் வாரியாக · ${dateText(r.date)}`)}</h3>
        <span className="row" style={{ gap: 6, flexWrap: 'wrap' }}><DuesReportButton date={r.date} rows={r.rows} L={L} /><ExportBar make={() => schemesTable(r)} L={L} /></span></div>
      <p className="sub">{L('The cash columns are money actually received or paid in cash; each scheme\'s chit month runs from the day after its last auction date (shown under it). Unpaid dues, pending payouts, company auctions and refunds are outstanding amounts as of the day (from the members\' months, the auctions and the payouts): for analysis only, never cash in hand. Tap a scheme to see the members and payouts behind its totals.',
        'ரொக்க நெடுவரிசைகள் உண்மையில் ரொக்கமாக வந்தவை / கொடுத்தவை. நிலுவை, வழங்க வேண்டியவை, நிறுவன ஏலம், திருப்பித் தர வேண்டியவை கணக்குத் தொகைகள் மட்டும், கையிருப்பு அல்ல. விவரத்துக்கு திட்டத்தைத் தட்டவும்.')}</p>
      <div className="scroll"><table>
        <thead><tr><th className="l">{L('Scheme', 'திட்டம்')}</th>{cols.map(([k, en, ta]) => <th key={k}>{L(en, ta)}</th>)}{owed.map(([k, en, ta]) => <th key={k} className="sub">{L(en, ta)}</th>)}</tr></thead>
        <tbody>{r.rows.map(s => <React.Fragment key={s.groupId}>
          <tr style={{ cursor: 'pointer' }} onClick={() => setOpen(open === s.groupId ? '' : s.groupId)} aria-expanded={open === s.groupId}>
            <td className="l"><button type="button" className="btn sm ghost" style={{ padding: 0 }}>{open === s.groupId ? '▾' : '▸'} <b>{s.groupName}</b></button> <span className="sub">· {s.number} · {paiseINR(s.valuePaise)}</span></td>
            {cols.map(([k]) => <td key={k}>{paiseINR(s[k] || 0)}{k === 'collectedMonthPaise' && s.monthFrom && <div className="sub">{L(`from ${dateText(s.monthFrom)}`, `${dateText(s.monthFrom)} முதல்`)}</div>}</td>)}
            <td className={s.unpaidDuesPaise ? 'neg' : 'sub'}>{paiseINR(s.unpaidDuesPaise)}{s.membersUnpaid > 0 && <div className="sub">{L(`${s.membersUnpaid} member(s)`, `${s.membersUnpaid} உறுப்பினர்`)}</div>}</td>
            <td className={s.pendingPayoutsPaise ? 'neg' : 'sub'}>{paiseINR(s.pendingPayoutsPaise)}{s.payoutsPending > 0 && <div className="sub">{L(`${s.payoutsPending} winner(s)`, `${s.payoutsPending} வெற்றியாளர்`)}</div>}</td>
            {owed.slice(2).map(([k]) => <td key={k} className="sub">{paiseINR(s[k] || 0)}{k === 'companyPrizePaise' && s.companyAuctions > 0 && <div className="sub">{L(`${s.companyAuctions} auction(s)`, `${s.companyAuctions} ஏலம்`)}</div>}{k === 'otherLiabilitiesPaise' && s.refundsExcessPaise > 0 && <div className="sub">{L(`left ${paiseINR(s.refundsExitsPaise)} · excess ${paiseINR(s.refundsExcessPaise)}`, `விலகியோர் ${paiseINR(s.refundsExitsPaise)} · கூடுதல் ${paiseINR(s.refundsExcessPaise)}`)}</div>}</td>)}</tr>
          {open === s.groupId && <tr><td colSpan={n} style={{ background: 'var(--gold-soft)' }}><SchemeDetail id={s.groupId} date={r.date} L={L} /></td></tr>}
        </React.Fragment>)}</tbody>
        <tfoot><tr><th className="l">{L('Total', 'மொத்தம்')}</th>{cols.map(([k]) => <th key={k}>{paiseINR(t(k))}</th>)}{owed.map(([k]) => <th key={k} className="sub">{paiseINR(t(k))}</th>)}</tr></tfoot>
      </table></div>
      <SchemesSummary r={r} L={L} />
    </div>
  );
}

// The summary under the table: every scheme's figures brought together, in groups, with what each is made of and the schemes needing attention.
export function SchemesSummary({ r, L }) {
  const s = schemesSummary(r.rows), P = paiseINR, grid = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 12, alignItems: 'stretch' };
  const many = (k, one, more) => `${k} ${k === 1 ? one : more}`;
  const Box = ({ tone, title, children }) => <div className="panel" style={{ margin: 0, borderTop: `4px solid ${tone}` }}><h4 style={{ marginTop: 0 }}>{title}</h4><table style={{ minWidth: 0, width: '100%' }}><tbody>{children}</tbody></table></div>;
  const Row = ({ label, p, strong, cls = '', note }) => <tr><td className="l" style={{ whiteSpace: 'normal' }}>{strong ? <b>{label}</b> : label}{note && <div className="sub">{note}</div>}</td><td className={cls} style={{ whiteSpace: 'nowrap', textAlign: 'right' }}>{strong ? <b>{P(p)}</b> : P(p)}</td></tr>;
  return (
    <div style={{ marginTop: 18 }}>
      <div className="head"><h3>{L(`Summary of all ${s.schemes} schemes · as of ${dateText(r.date)}`, `அனைத்து ${s.schemes} திட்டங்களின் சுருக்கம் · ${dateText(r.date)}`)}</h3><ExportBar make={() => schemesSummaryTable(r)} L={L} /></div>
      <div style={grid}>
        <Box tone="var(--brand)" title={L('Cash actually moved (cash only)', 'உண்மையில் நகர்ந்த ரொக்கம்')}>
          <Row label={L('Collected today', 'இன்று வசூல்')} p={s.cash.collectedTodayPaise} cls="pos" /><Row label={L('Paid out today', 'இன்று வழங்கல்')} p={s.cash.paidOutTodayPaise} cls="neg" />
          <Row label={L('Collected this chit month', 'இந்தச் சீட்டு மாத வசூல்')} p={s.cash.collectedMonthPaise} cls="pos" note={L('each scheme from the day after its last auction', 'ஒவ்வொரு திட்டமும் கடைசி ஏலத்தின் மறுநாள் முதல்')} /><Row label={L('Paid out this chit month', 'இந்தச் சீட்டு மாத வழங்கல்')} p={s.cash.paidOutMonthPaise} cls="neg" />
          <Row label={L('Net cash this chit month', 'இந்தச் சீட்டு மாத நிகர ரொக்கம்')} p={s.cash.netMonthPaise} strong note={L('collected − paid out, in cash', 'வசூல் − வழங்கல்')} />
        </Box>
        <Box tone="var(--bad)" title={L('To collect (owed to the company)', 'வசூலிக்க வேண்டியது')}>
          <Row label={L('Unpaid member dues', 'செலுத்தப்படாத நிலுவை')} p={s.toCollect.duesPaise} cls="neg" note={L(`${many(s.toCollect.membersUnpaid, 'member', 'members')} in ${many(s.toCollect.schemesWithDues, 'scheme', 'schemes')}`, `${s.toCollect.schemesWithDues} திட்டங்களில் ${s.toCollect.membersUnpaid} உறுப்பினர்`)} />
          <Row label={L('Company auction money to recover', 'நிறுவன ஏலம் வர வேண்டியது')} p={s.toCollect.companyPendingPaise} />
          <Row label={L('Total to collect', 'மொத்தம் வசூலிக்க')} p={s.toCollect.totalPaise} strong />
          <Row label={L("Members' advances held", 'உறுப்பினர் முன்பணம்')} p={s.toCollect.advancePaise} note={L('paid for later months; kept apart, not taken off the dues', 'பின் மாதங்களுக்கு; தனியாக')} />
        </Box>
        <Box tone="var(--gold)" title={L('To pay (owed by the company)', 'கொடுக்க வேண்டியது')}>
          <Row label={L('Pending payouts to members', 'உறுப்பினர்களுக்கு வழங்க வேண்டியது')} p={s.toPay.payoutsPaise} note={L(`${many(s.toPay.winners, 'winner', 'winners')} in ${many(s.toPay.schemesWithPayouts, 'scheme', 'schemes')}`, `${s.toPay.schemesWithPayouts} திட்டங்களில் ${s.toPay.winners} வெற்றியாளர்`)} />
          <Row label={L('Refunds to members who left', 'விலகியோருக்குத் திருப்பித் தர')} p={s.toPay.refundsLeftPaise} />
          <Row label={L('To pay back to excess members', 'கூடுதல் உறுப்பினர்களுக்குத் திருப்பித் தர')} p={s.toPay.refundsExcessPaise} />
          <Row label={L('Total to pay', 'மொத்தம் கொடுக்க')} p={s.toPay.totalPaise} strong />
        </Box>
        <Box tone="var(--live)" title={L(`Company auctions (${s.company.auctions})`, `நிறுவன ஏலங்கள் (${s.company.auctions})`)}>
          <Row label={L('Company auction amount', 'நிறுவன ஏலத் தொகை')} p={s.company.amountPaise} /><Row label={L('Given out / lent', 'கொடுத்தது')} p={s.company.givenPaise} />
          <Row label={L('Received back', 'திரும்பப் பெற்றது')} p={s.company.receivedPaise} /><Row label={L('Pending (to recover)', 'வர வேண்டியது')} p={s.company.pendingPaise} />
          <Row label={L('Still with the company', 'நிறுவனத்திடம் உள்ளது')} p={s.company.withCompanyPaise} strong />
        </Box>
      </div>
      <div className="panel" style={{ marginTop: 12, background: s.netOutstandingPaise >= 0 ? 'var(--gold-soft)' : 'var(--bad-soft)' }}>
        <b>{L('Net outstanding position', 'நிகர நிலுவை நிலை')}: <span className={s.netOutstandingPaise >= 0 ? 'pos' : 'neg'}>{P(s.netOutstandingPaise)}</span></b>
        <span className="sub"> = {L('to collect', 'வசூலிக்க')} {P(s.toCollect.totalPaise)} − {L('to pay', 'கொடுக்க')} {P(s.toPay.totalPaise)}. {L('Accounting amounts only: none of it is cash in hand until it is actually received or paid.', 'கணக்குத் தொகைகள் மட்டும்: உண்மையில் வரும் / கொடுக்கும் வரை கையிருப்பு அல்ல.')}</span>
      </div>
      {(s.topDues.length > 0 || s.topPayouts.length > 0) && <div style={{ ...grid, marginTop: 12 }}>
        {s.topDues.length > 0 && <Box tone="var(--bad)" title={L('Schemes with the most dues', 'அதிக நிலுவை உள்ள திட்டங்கள்')}>{s.topDues.map(x => <Row key={x.groupId} label={`${x.groupName} · ${x.number}`} note={L(many(x.members, 'member', 'members'), `${x.members} உறுப்பினர்`)} p={x.amountPaise} cls="neg" />)}</Box>}
        {s.topPayouts.length > 0 && <Box tone="var(--gold)" title={L('Schemes with the most payouts pending', 'அதிக வழங்கல் நிலுவை')}>{s.topPayouts.map(x => <Row key={x.groupId} label={`${x.groupName} · ${x.number}`} note={L(many(x.members, 'winner', 'winners'), `${x.members} வெற்றியாளர்`)} p={x.amountPaise} />)}</Box>}
      </div>}
    </div>
  );
}

// The owner's commission scheme by scheme: earned so far, still to come for the months not auctioned, the full term, taken out, held, and the extra members' money
// (profit too); tap a scheme for its auctions month by month. Read from the auctions recorded; never added to the cash (it is already inside it).
function CommissionBySchemes({ date, L }) {
  const [r, error] = useLoad(`/cash/commission?date=${date}`), [open, setOpen] = useState(''), P = paiseINR;
  if (error) return <div className="alert" role="alert">{error}</div>;
  if (!r) return null;
  const T = r.totals, pct = x => (x.fullTermPaise ? Math.min(100, Math.round(x.earnedPaise * 100 / x.fullTermPaise)) : 0);
  return (
    <div style={{ marginTop: 18 }}>
      <div className="head"><h3>{L(`Owner's commission by scheme · as of ${dateText(r.date)}`, `திட்டம் வாரியாக உரிமையாளர் கமிஷன் · ${dateText(r.date)}`)}</h3><ExportBar make={() => commissionTable(r)} L={L} /></div>
      <p className="sub">{L("The commission of every auction recorded, and what is still to come for the months not auctioned yet (at the last auction's commission, or 3% of the chit value before the first). The extra members' money (members beyond the months) is profit too. Already inside the cash: shown, never added to it.",
        'பதிந்த ஒவ்வொரு ஏலத்தின் கமிஷனும், ஏலம் நடக்காத மாதங்களுக்கு வர வேண்டியதும். கூடுதல் உறுப்பினர் தொகையும் லாபம். ரொக்கத்துக்குள் ஏற்கனவே உள்ளது.')}</p>
      <Tiles>
        <Tile label={L('Commission earned so far', 'இதுவரை கமிஷன்')} value={P(T.earnedPaise)} className="pos" />
        <Tile label={L('Still to come', 'இனி வர வேண்டியது')} value={P(T.stillToComePaise)} />
        <Tile label={L('Full term', 'முழு காலம்')} value={P(T.fullTermPaise)} />
        <Tile label={L('Taken out by the owner', 'உரிமையாளர் எடுத்தது')} value={P(T.takenOutPaise + T.takenOutNoSchemePaise)} className={T.takenOutPaise + T.takenOutNoSchemePaise ? 'neg' : ''} />
        <Tile label={L('Commission held in the cash', 'ரொக்கத்திலுள்ள கமிஷன்')} value={P(T.heldAllPaise)} className="pos" />
        <Tile label={L("Extra members' money collected", 'கூடுதல் உறுப்பினர் தொகை')} value={P(T.excessCollectedPaise)} />
        <Tile label={L('Profit so far (commission + extra members)', 'இதுவரை லாபம்')} value={P(T.profitSoFarPaise)} className="pos" />
      </Tiles>
      {T.takenOutNoSchemePaise > 0 && <p className="sub">{L(`${P(T.takenOutNoSchemePaise)} was taken out with no scheme chosen: it comes off the total held, not off a scheme.`, `${P(T.takenOutNoSchemePaise)} திட்டம் குறிப்பிடாமல் எடுக்கப்பட்டது.`)}</p>}
      <div className="scroll"><table>
        <thead><tr><th className="l">{L('Scheme', 'திட்டம்')}</th><th>{L('Months auctioned', 'ஏலம் நடந்தவை')}</th><th>{L('Per auction', 'ஒரு ஏலத்துக்கு')}</th><th>{L('Earned so far', 'இதுவரை')}</th><th className="l">{L('Progress', 'முன்னேற்றம்')}</th><th>{L('Still to come', 'இனி வர')}</th><th>{L('Full term', 'முழு காலம்')}</th><th>{L('Taken out', 'எடுத்தது')}</th><th>{L('Held in cash', 'ரொக்கத்தில்')}</th><th>{L("Extra members' money", 'கூடுதல் உறுப்பினர்')}</th><th>{L('Profit so far', 'லாபம்')}</th></tr></thead>
        <tbody>{r.rows.map(x => <React.Fragment key={x.groupId}>
          <tr style={{ cursor: 'pointer' }} onClick={() => setOpen(open === x.groupId ? '' : x.groupId)} aria-expanded={open === x.groupId}>
            <td className="l"><button type="button" className="btn sm ghost" style={{ padding: 0 }}>{open === x.groupId ? '▾' : '▸'} <b>{x.groupName}</b></button> <span className="sub">· {x.number} · {P(x.valuePaise)}</span></td>
            <td>{x.monthsAuctioned} / {x.months}</td><td>{P(x.perAuctionPaise)}<div className="sub">{x.ratePct}%</div></td><td className="pos"><b>{P(x.earnedPaise)}</b></td>
            <td className="l" style={{ minWidth: 110 }}><div style={{ height: 8, borderRadius: 4, background: 'var(--line)', overflow: 'hidden' }}><div style={{ width: pct(x) + '%', height: '100%', background: 'var(--brand)' }} /></div><div className="sub">{pct(x)}%</div></td>
            <td>{P(x.stillToComePaise)}</td><td>{P(x.fullTermPaise)}</td><td className={x.takenOutPaise ? 'neg' : 'sub'}>{P(x.takenOutPaise)}</td><td><b>{P(x.heldPaise)}</b></td>
            <td>{P(x.excessCollectedPaise)}{x.excessMembers > 0 && <div className="sub">{L(`${x.excessMembers} extra member(s)`, `${x.excessMembers} கூடுதல்`)}</div>}</td><td className="pos"><b>{P(x.profitSoFarPaise)}</b></td></tr>
          {open === x.groupId && <tr><td colSpan={11} style={{ background: 'var(--gold-soft)' }}>
            {!x.ladder.length ? <p className="sub">{L(`No auction recorded yet. Going forward: ${P(x.perAuctionPaise)} an auction (${x.perAuctionFrom}).`, `இன்னும் ஏலம் இல்லை.`)}</p> : <table>
              <thead><tr><th className="l">{L('Month', 'மாதம்')}</th><th className="l">{L('Who took it', 'எடுத்தவர்')}</th><th>{L('Auction amount', 'ஏலத் தொகை')}</th><th>{L('Net payable', 'வழங்க வேண்டியது')}</th><th>{L('Commission', 'கமிஷன்')}</th><th>{L('Earned so far', 'இதுவரை')}</th></tr></thead>
              <tbody>{x.ladder.map((a, i) => <tr key={i} style={a.company ? { background: 'var(--gold-soft)' } : undefined}><td className="l">M{a.month} · {dateText(a.date)}</td><td className="l">{a.winnerName}{a.company ? <b> · {L('company', 'நிறுவனம்')}</b> : ''}</td>
                <td>{P(a.auctionPaise)}</td><td>{P(a.netPayablePaise)}</td><td className="pos">{P(a.commissionPaise)}</td><td><b>{P(a.cumulativePaise)}</b></td></tr>)}
                {x.remainingMonths > 0 && <tr><td className="l sub" colSpan={4}>{L(`${x.remainingMonths} month(s) still to come × ${P(x.perAuctionPaise)} (${x.perAuctionFrom})`, `${x.remainingMonths} மாதங்கள் × ${P(x.perAuctionPaise)}`)}</td><td className="sub">{P(x.stillToComePaise)}</td><td className="sub">{P(x.fullTermPaise)}</td></tr>}</tbody></table>}
          </td></tr>}
        </React.Fragment>)}</tbody>
        <tfoot><tr><th className="l">{L('Total', 'மொத்தம்')}</th><th /><th /><th>{P(T.earnedPaise)}</th><th /><th>{P(T.stillToComePaise)}</th><th>{P(T.fullTermPaise)}</th><th>{P(T.takenOutPaise)}</th><th>{P(T.heldPaise)}</th><th>{P(T.excessCollectedPaise)}</th><th>{P(T.profitSoFarPaise)}</th></tr></tfoot>
      </table></div>
      <p className="sub">{L('To record commission the owner takes out of the cash: add a cash entry, Cash paid out, for "Commission taken by the owner", and choose the scheme.', 'உரிமையாளர் கமிஷன் எடுத்தால்: ரொக்கம் வழங்கப்பட்டது → "உரிமையாளர் எடுத்த கமிஷன்", திட்டத்தைத் தேர்வு செய்யவும்.')}</p>
    </div>
  );
}

// Dues & Advance Report (its own menu item): the printed report for a chosen day, shown on screen exactly as it prints (collection green, advance yellow, dues red;
// the summary of all schemes and the owner's commission), with Print / Save as PDF.
function DuesReportPage({ L }) {
  const today = localToday(), [date, setDate] = useState(today), [html, setHtml] = useState(''), [error, setError] = useState(''), [height, setHeight] = useState(900);
  useEffect(() => {
    let live = true; setHtml(''); setError('');
    Promise.all([api(`/cash/schemes-report?date=${date}`), api(`/cash/schemes?date=${date}`), api(`/cash/commission?date=${date}`).catch(() => null)])
      .then(([r, s, c]) => { if (live) setHtml((getBusiness() ? `<div class="sub"><b>${getBusiness()}</b></div>` : '') + duesReportHtml(r, L, s.rows, c)); })
      .catch(e => live && setError(e.message));
    return () => { live = false; };
  }, [date]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="panel">
      <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 8 }}>
        <label>{L('As of', 'தேதி')}<input type="date" value={date} max={today} onChange={e => e.target.value && setDate(e.target.value)} style={{ width: 'auto' }} /></label>
        <button type="button" className="btn sm" onClick={() => setDate(today)}>{L('Today', 'இன்று')}</button>
        <button type="button" className="btn pri" disabled={!html} onClick={() => printPage(`Chit dues and advance ${date}`, html)}>{L('Print / Save as PDF', 'அச்சிடு / PDF')}</button>
      </div>
      <p className="sub">{L('Every scheme on the day: the summary, the owner\'s commission, and each member\'s collection (green), advance (yellow) and dues (red). Outstanding amounts, not cash in hand.', 'ஒவ்வொரு திட்டமும்: சுருக்கம், கமிஷன், ஒவ்வொரு உறுப்பினரின் வசூல் (பச்சை), முன்பணம் (மஞ்சள்), நிலுவை (சிவப்பு).')}</p>
      {error && <div className="alert" role="alert">{error}</div>}
      {!html && !error && <p className="note">{L('Preparing the report…', 'அறிக்கை தயாராகிறது…')}</p>}
      {html && <iframe title={L('Dues & Advance Report', 'நிலுவை & முன்பண அறிக்கை')} srcDoc={`<!doctype html><html><head><meta charset="utf-8"><style>${REPORT_STYLE}</style></head><body>${html}</body></html>`}
        style={{ width: '100%', height, border: '1px solid var(--line)', borderRadius: 10, background: '#fff' }}
        onLoad={e => { try { setHeight(e.target.contentDocument.documentElement.scrollHeight + 24); } catch (x) { /* keeps its height */ } }} />}
    </div>
  );
}

// Print the Dues & advance report of every scheme on the day: collection in green, advance in yellow, dues in red, member by member (Save as PDF from the print window).
function DuesReportButton({ date, rows, L }) {
  const [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const go = async () => { setBusy(true); setErr(''); try { const [r, c] = await Promise.all([api(`/cash/schemes-report?date=${date}`), api(`/cash/commission?date=${date}`).catch(() => null)]); printPage(`Chit dues and advance ${date}`, (getBusiness() ? `<div class="sub"><b>${getBusiness()}</b></div>` : '') + duesReportHtml(r, L, rows, c)); } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  return <><button type="button" className="btn sm pri" disabled={busy} onClick={go}>{busy ? L('Preparing…', 'தயாராகிறது…') : L('Print dues & advance report', 'நிலுவை & முன்பண அறிக்கை அச்சிடு')}</button>{err && <span className="neg">{err}</span>}</>;
}

// The records behind one scheme's outstanding totals: members with unpaid instalments (month by month), each winner's payout, refunds pending, company auctions.
export function SchemeDetail({ id, date, L }) {
  const [d, error] = useLoad(`/cash/schemes/${id}?date=${date}`);
  if (error) return <div className="alert" role="alert">{error}</div>;
  if (!d) return <p className="sub">{L('Loading…', 'ஏற்றுகிறது…')}</p>;
  const owing = d.dues.members.filter(m => m.unpaidPaise > 0 || m.advancePaise > 0), pays = d.payouts.rows;
  const PAY = { paid: L('Paid', 'வழங்கப்பட்டது'), part: L('Partly paid', 'பகுதி வழங்கல்'), pending: L('Not paid', 'வழங்கவில்லை') };
  return (
    <div>
      <h4>{L(`Unpaid member dues: ${paiseINR(d.dues.unpaidPaise)} (${d.dues.monthsDue} month(s) due)`, `செலுத்தப்படாத நிலுவை: ${paiseINR(d.dues.unpaidPaise)} (${d.dues.monthsDue} மாதங்கள்)`)}</h4>
      <p className="sub">{L('Each finalized month\'s due less the payments allocated to it, up to the day. Months whose auction is not recorded yet owe nothing; money paid for later months is an advance, shown apart and not taken off the arrears.', 'ஏலம் பதிந்த மாதங்களின் தவணை − அதற்குச் செலுத்தியது. முன்பணம் தனியாக.')}</p>
      {!owing.length ? <p className="sub">{L('Every member has paid every month due.', 'அனைவரும் செலுத்தியுள்ளனர்.')}</p> : <table>
        <thead><tr><th className="l">{L('Member', 'உறுப்பினர்')}</th><th>{L('Due so far', 'இதுவரை தவணை')}</th><th>{L('Paid towards it', 'செலுத்தியது')}</th><th>{L('Unpaid', 'நிலுவை')}</th><th className="l">{L('Unpaid months', 'நிலுவை மாதங்கள்')}</th><th>{L('Advance (apart)', 'முன்பணம்')}</th></tr></thead>
        <tbody>{owing.map(m => <tr key={m.memberId}><td className="l">{m.name}{m.kind === 'seat' ? <span className="sub"> · {L('company seat', 'நிறுவன இடம்')}</span> : ''}</td><td>{paiseINR(m.dueSoFarPaise)}</td><td>{paiseINR(m.allocatedPaise)}</td>
          <td className={m.unpaidPaise ? 'neg' : ''}><b>{paiseINR(m.unpaidPaise)}</b></td><td className="l sub">{m.unpaidMonths.map(x => `M${x.month}${x.date ? ' (' + dateText(x.date) + ')' : ''} ${paiseINR(x.unpaidPaise)}${x.paidPaise ? ' ' + L('of', '/') + ' ' + paiseINR(x.duePaise) : ''}`).join(' · ')}</td><td>{m.advancePaise ? paiseINR(m.advancePaise) : '—'}</td></tr>)}</tbody>
      </table>}
      <h4 style={{ marginTop: 10 }}>{L(`Pending payouts: ${paiseINR(d.payouts.pendingPaise)}`, `வழங்க வேண்டியவை: ${paiseINR(d.payouts.pendingPaise)}`)}</h4>
      {!pays.length ? <p className="sub">{L('No auction with a payout yet.', 'இன்னும் வழங்கல் உள்ள ஏலம் இல்லை.')}</p> : <table>
        <thead><tr><th className="l">{L('Month · winner', 'மாதம் · வெற்றியாளர்')}</th><th>{L('Net payable', 'வழங்க வேண்டியது')}</th><th>{L('Paid (money)', 'வழங்கியது (பணம்)')}</th><th>{L('Deducted for dues', 'நிலுவைக்கு கழித்தது')}</th><th>{L('Kept by the company', 'நிறுவனம் வைத்தது')}</th><th>{L('Pending', 'நிலுவை')}</th><th className="l">{L('Status', 'நிலை')}</th></tr></thead>
        <tbody>{pays.map(p => <tr key={p.auctionId}><td className="l">M{p.month} · {dateText(p.date)} · {p.winnerName}</td><td>{paiseINR(p.netPayablePaise)}</td><td>{paiseINR(p.paidCashPaise)}</td><td>{paiseINR(p.deductedPaise)}</td><td>{paiseINR(p.keptPaise)}</td>
          <td className={p.pendingPaise ? 'neg' : 'pos'}><b>{paiseINR(p.pendingPaise)}</b></td><td className="l">{PAY[p.status]}</td></tr>)}</tbody>
      </table>}
      <h4 style={{ marginTop: 10 }}>{L(`Refunds pending: ${paiseINR(d.refunds.pendingPaise)}`, `திருப்பித் தர வேண்டியவை: ${paiseINR(d.refunds.pendingPaise)}`)}</h4>
      <p className="sub">{L(`Members who left, not refunded by the day: ${paiseINR(d.refunds.exitsPendingPaise)}. Excess members (${d.refunds.excessMembers}): what they paid for the months auctioned, less ${paiseINR(d.refunds.excessPaidBackPaise)} paid back: ${paiseINR(d.refunds.excessToPayPaise)}.`,
        `விலகியோர்: ${paiseINR(d.refunds.exitsPendingPaise)}. கூடுதல் உறுப்பினர்கள் (${d.refunds.excessMembers}): ${paiseINR(d.refunds.excessToPayPaise)}.`)}</p>
      {d.refunds.rows.length > 0 && <ul>{d.refunds.rows.map(x => <li key={x.exitId}>{x.memberName} · {L('left', 'விலகியது')} {dateText(x.date)} · {paiseINR(x.refundPaise)}</li>)}</ul>}
      <h4 style={{ marginTop: 10 }}>{L(`Company auctions (${d.company.auctions}): given ${paiseINR(d.company.givenPaise)} · received ${paiseINR(d.company.receivedPaise)} · pending ${paiseINR(d.company.pendingPaise)} · still with the company ${paiseINR(d.company.withCompanyPaise)}`, `நிறுவன ஏலம் (${d.company.auctions}): கொடுத்தது ${paiseINR(d.company.givenPaise)} · பெற்றது ${paiseINR(d.company.receivedPaise)} · நிலுவை ${paiseINR(d.company.pendingPaise)} · நிறுவனத்திடம் ${paiseINR(d.company.withCompanyPaise)}`)}</h4>
      {!d.company.rows.length ? <p className="sub">{L('No auction of this scheme was taken or won by the company up to the day.', 'இந்தத் திட்டத்தில் நிறுவனம் எடுத்த / வென்ற ஏலம் இல்லை.')}</p> : <>
        <p className="sub">{L('Taken by the company (payout kept): given = paid out of it to later winners. Won by the company\'s member: given = lent out (cash, after interest kept back) and paid out; received = principal and interest recovered; pending = still to recover. Still with the company = prize − given.', 'நிறுவனம் எடுத்தது: கொடுத்தது = பின் வெற்றியாளர்களுக்கு வழங்கியது. நிறுவன உறுப்பினர் வென்றது: கொடுத்தது = கடன், பெற்றது = திரும்ப வந்தது, நிலுவை = வர வேண்டியது.')}</p>
        <table><thead><tr><th className="l">{L('Month · how', 'மாதம் · வகை')}</th><th>{L('Prize', 'தொகை')}</th><th>{L('Given', 'கொடுத்தது')}</th><th>{L('Received', 'பெற்றது')}</th><th>{L('Principal outstanding', 'அசல் நிலுவை')}</th><th>{L('Interest due', 'வட்டி நிலுவை')}</th><th>{L('Pending', 'நிலுவை')}</th><th>{L('Still with the company', 'நிறுவனத்திடம்')}</th><th className="l">{L('Status', 'நிலை')}</th></tr></thead>
          <tbody>{d.company.rows.map(a => <tr key={a.auctionId}><td className="l">{a.ref ? a.ref + ' · ' : ''}M{a.month} · {dateText(a.date)} · {a.kind === 'taken' ? L('taken by the company', 'நிறுவனம் எடுத்தது') : L('won by the company', 'நிறுவனம் வென்றது')} ({a.winnerName})</td>
            <td>{paiseINR(a.prizePaise)}</td><td>{paiseINR(a.givenPaise)}</td><td>{paiseINR(a.receivedPaise)}</td><td>{paiseINR(a.outstandingPaise)}</td><td>{paiseINR(a.interestDuePaise)}</td><td><b>{paiseINR(a.pendingPaise)}</b></td><td>{paiseINR(a.withCompanyPaise)}</td><td className="l">{a.statusText}</td></tr>)}</tbody></table></>}
    </div>
  );
}

// ---- Daily cash transactions: every move of the range (existing records and Cash Management entries), and the entries with their corrections.
function CashTransactions({ ctx, L }) {
  const today = localToday(), q = new URLSearchParams(useLocation().search);
  const [from, setFrom] = useState(q.get('from') || today), [to, setTo] = useState(q.get('to') || today), [mode, setMode] = useState(q.get('mode') || ''), [only, setOnly] = useState(q.get('only') || '');
  const [groupId, setGroupId] = useState(q.get('groupId') || ''), [source, setSource] = useState(q.get('source') || ''), [dir, setDir] = useState(q.get('dir') || '');
  const extra = [['mode', mode], ['only', only], ['groupId', groupId], ['source', source], ['dir', dir]].filter(([, v]) => v).map(([k, v]) => `&${k}=${encodeURIComponent(v)}`).join('');
  const [r, error, reload] = useLoad(`/cash/transactions?from=${from}&to=${to}${extra}`), [msg, setMsg] = useState('');
  const can = k => ctx.can(k) || (ctx.user && ctx.user.isAdmin);
  const act = async (fn, ok) => { setMsg(''); try { await fn(); reload(); ctx.toast(ok); } catch (e) { setMsg(e.message); } };
  const reasonFor = q2 => { const r2 = window.prompt(q2); return r2 && r2.trim().length >= 5 ? r2.trim() : (r2 != null && window.alert(L('Give a reason of at least 5 characters', 'குறைந்தது 5 எழுத்துகள் காரணம் தேவை')), null); };
  return (
    <div className="panel">
      <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 8 }}>
        <label>{L('From', 'முதல்')}<input type="date" value={from} max={to} onChange={e => e.target.value && setFrom(e.target.value)} style={{ width: 'auto' }} /></label>
        <label>{L('To', 'வரை')}<input type="date" value={to} min={from} max={today} onChange={e => e.target.value && setTo(e.target.value)} style={{ width: 'auto' }} /></label>
        <label>{L('Mode', 'முறை')}<select value={mode} onChange={e => setMode(e.target.value)}><option value="">{L('All', 'அனைத்தும்')}</option>{['cash', 'upi', 'bank', 'unknown', 'none'].map(m => <option key={m} value={m}>{modeText(m, L)}</option>)}</select></label>
        {(groupId || source || dir) && <button type="button" className="btn sm" onClick={() => { setGroupId(''); setSource(''); setDir(''); }}>{L('Showing one scheme / source · show all', 'ஒரு திட்டம் / மூலம் மட்டும் · அனைத்தையும் காட்டு')} ✕</button>}
        <span className="row" role="group" style={{ gap: 4 }}>{[['', 'All', 'அனைத்தும்'], ['counted', 'Counted in cash', 'ரொக்கத்தில்'], ['verify', 'To verify', 'சரிபார்க்க'], ['entries', 'Cash entries', 'ரொக்கப் பதிவுகள்']].map(([k, en, ta]) =>
          <button key={k} type="button" className="btn sm choice" aria-pressed={only === k} onClick={() => setOnly(k)}>{L(en, ta)}</button>)}</span>
        <BankTransferButton ctx={ctx} date={to} onSaved={reload} />
        {r && <ExportBar make={() => movesTable(r)} L={L} />}
      </div>
      {(error || msg) && <div className="alert" role="alert">{error || msg}</div>}
      {!r ? <p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p> : <>
        <Tiles>
          <Tile label={L('Cash received', 'ரொக்க வரவு')} value={paiseINR(r.totals.cashInPaise)} className="pos" />
          <Tile label={L('Cash paid', 'ரொக்கச் செலவு')} value={paiseINR(r.totals.cashOutPaise)} className="neg" />
          <Tile label={L('UPI (not cash)', 'UPI (ரொக்கம் அல்ல)')} value={paiseINR(r.totals.upiPaise)} />
          <Tile label={L('Bank (not cash)', 'வங்கி (ரொக்கம் அல்ல)')} value={paiseINR(r.totals.bankPaise)} />
          <Tile label={L('To verify (not counted)', 'சரிபார்க்க (சேர்க்கப்படவில்லை)')} value={paiseINR(r.totals.toVerifyPaise)} className={r.totals.toVerifyPaise ? 'neg' : ''} />
        </Tiles>
        <MovesTable moves={r.moves} L={L} />
        <h3 style={{ marginTop: 18 }}>{L('Cash Management entries', 'ரொக்க நிர்வாகப் பதிவுகள்')}</h3>
        {!r.entries.length ? <p className="note">{L('No entries in these dates.', 'இந்தத் தேதிகளில் பதிவுகள் இல்லை.')}</p> : <div className="scroll"><table>
          <thead><tr><th className="l">{L('Date', 'தேதி')}</th><th className="l">{L('Type', 'வகை')}</th><th>{L('Amount', 'தொகை')}</th><th>{L('Mode', 'முறை')}</th><th className="l">{L('Scheme / member', 'திட்டம் / உறுப்பினர்')}</th><th className="l">{L('Ref. / remarks', 'குறிப்பு')}</th><th className="l">{L('Status', 'நிலை')}</th><th className="l">{L('Entered / approved by', 'பதிந்தவர் / ஒப்புதல்')}</th><th /></tr></thead>
          <tbody>{r.entries.map(t => <tr key={t.id} style={t.status === 'reversed' ? { textDecoration: 'line-through', opacity: 0.6 } : undefined}>
            <td className="l" style={{ whiteSpace: 'nowrap' }}>{dateText(t.date)} {t.time}</td><td className="l">{kindText(t.kind, L)}</td><td>{paiseINR(t.amountPaise)}</td><td>{modeText(t.mode, L)}</td>
            <td className="l">{[t.groupName, t.memberName].filter(Boolean).join(' · ')}</td><td className="l">{[t.reference, t.note].filter(Boolean).join(' · ')}{t.edits && t.edits.length > 0 && <div className="sub">{L(`corrected ${t.edits.length}×: `, `${t.edits.length} முறை திருத்தம்: `)}{t.edits.map(e => `${e.byName || e.by}: ${e.reason} (${L('was', 'முன்பு')} ${paiseINR(e.before.amountPaise)})`).join('; ')}</div>}{t.status === 'reversed' && <div className="sub">{L('reversed', 'ரத்து')}: {t.reverseReason} · {t.reversedBy}</div>}</td>
            <td className="l">{t.status === 'confirmed' ? L('Confirmed', 'உறுதி') : t.status === 'pending' ? <b>{L('Waiting for approval', 'ஒப்புதலுக்காக')}</b> : L('Reversed', 'ரத்து')}</td>
            <td className="l">{t.createdByName || t.createdBy}{t.approvedBy ? ' / ' + (t.approvedByName || t.approvedBy) : ''}<div className="sub">{String(t.createdAt || '').slice(0, 16).replace('T', ' ')}</div></td>
            <td style={{ whiteSpace: 'nowrap' }}>{t.status === 'pending' && can('cashapprove') && <button type="button" className="btn sm" onClick={() => act(() => api(`/cash/transactions/${t.id}/approve`, 'POST'), L('Approved', 'ஒப்புதல்'))}>{L('Approve', 'ஒப்புதல்')}</button>}
              {t.status !== 'reversed' && t.kind !== 'verify' && can('cashcorrect') && <button type="button" className="btn sm" onClick={() => { const a = window.prompt(L('Correct amount (₹)', 'சரியான தொகை (₹)'), (t.amountPaise / 100).toFixed(2)); if (a == null) return; const why = reasonFor(L('Why is it corrected?', 'ஏன் திருத்தம்?')); if (why) act(() => api(`/cash/transactions/${t.id}`, 'PUT', { amount: a, reason: why }), L('Corrected', 'திருத்தப்பட்டது')); }}>{L('Correct', 'திருத்து')}</button>}
              {t.status !== 'reversed' && can('cashcorrect') && <button type="button" className="btn sm" onClick={() => { const why = reasonFor(L('Why is it reversed?', 'ஏன் ரத்து?')); if (why) act(() => api(`/cash/transactions/${t.id}/reverse`, 'POST', { reason: why }), L('Reversed', 'ரத்து செய்யப்பட்டது')); }}>{L('Reverse', 'ரத்து')}</button>}</td></tr>)}</tbody>
        </table></div>}
      </>}
    </div>
  );
}

// ---- Cash reconciliation history: one row per day (open a day to see every move behind it), and the month-by-month summary with each scheme's cash.
function CashHistory({ L }) {
  const today = localToday(), [from, setFrom] = useState(monthStart(today)), [to, setTo] = useState(today), [tab, setTab] = useState('days');
  const [r, error] = useLoad(`/cash/history?from=${from}&to=${to}`), [m] = useLoad(`/cash/monthly?from=${from.slice(0, 4)}-01-01&to=${to}`);
  return (
    <div className="panel">
      <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 8 }}>
        <span className="row" role="group" style={{ gap: 4 }}>{[['days', 'Day by day', 'நாள் வாரியாக'], ['months', 'Month by month', 'மாதம் வாரியாக']].map(([k, en, ta]) =>
          <button key={k} type="button" className="btn sm choice" aria-pressed={tab === k} onClick={() => setTab(k)}>{L(en, ta)}</button>)}</span>
        <label>{L('From', 'முதல்')}<input type="date" value={from} max={to} onChange={e => e.target.value && setFrom(e.target.value)} style={{ width: 'auto' }} /></label>
        <label>{L('To', 'வரை')}<input type="date" value={to} min={from} max={today} onChange={e => e.target.value && setTo(e.target.value)} style={{ width: 'auto' }} /></label>
        {tab === 'days' && r && <ExportBar make={() => historyTable(r)} L={L} />}
        {tab === 'months' && m && <ExportBar make={() => monthlyTable(m)} L={L} />}
      </div>
      {error && <div className="alert" role="alert">{error}</div>}
      {r && !r.start && <div className="alert">{L('The opening physical cash has not been entered yet (Actual cash in hand).', 'தொடக்க ரொக்கம் இன்னும் பதியப்படவில்லை.')}</div>}
      {tab === 'days' && (!r ? <p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p> : r.rows.length > 0 && <div className="scroll"><table>
        <thead><tr><th className="l">{L('Date', 'தேதி')}</th><th>{L('Opening cash', 'தொடக்கம்')}</th><th>{L('Cash receipts', 'ரொக்க வரவு')}</th><th>{L('Cash payments', 'ரொக்கச் செலவு')}</th><th>{L('Expected closing', 'எதிர்பார்ப்பு')}</th><th>{L('Cash counted', 'எண்ணியது')}</th><th>{L('Difference', 'வித்தியாசம்')}</th><th className="l">{L('Status', 'நிலை')}</th><th className="l">{L('Counted by', 'எண்ணியவர்')}</th><th className="l">{L('Approved by', 'ஒப்புதல்')}</th><th className="l">{L('Remarks', 'குறிப்பு')}</th></tr></thead>
        <tbody>{r.rows.map(x => { const d = differenceText(x.differencePaise, L); return <tr key={x.date}>
          <td className="l" style={{ whiteSpace: 'nowrap' }}><Link to={`/cash?date=${x.date}`}>{dateText(x.date)}</Link></td><td>{paiseINR(x.openingPaise)}{!x.openingVerified && <div className="sub">{L('not verified', 'சரிபார்க்கவில்லை')}</div>}</td>
          <td><Link to={`/cash/transactions?from=${x.date}&to=${x.date}`}>{paiseINR(x.receiptsPaise)}</Link></td><td><Link to={`/cash/transactions?from=${x.date}&to=${x.date}`}>{paiseINR(x.paymentsPaise)}</Link></td>
          <td><b>{paiseINR(x.expectedPaise)}</b></td><td><Money p={x.countedPaise} /></td><td className={d.tone}>{x.differencePaise == null ? '—' : d.text}</td>
          <td className="l">{statusText(x.status, L)}{x.changedPaise !== 0 && <div className="neg">{L(`records changed by ${paiseINR(x.changedPaise)} since approval`, `ஒப்புதலுக்குப் பின் ${paiseINR(x.changedPaise)} மாற்றம்`)}</div>}</td>
          <td className="l">{x.countedByName || x.countedBy}</td><td className="l">{x.approvedByName || x.approvedBy}</td><td className="l">{[x.remarks, x.reason].filter(Boolean).join(' · ')}{x.corrections > 0 && <div className="sub">{L(`${x.corrections} earlier change(s)`, `${x.corrections} முந்தைய மாற்றங்கள்`)}</div>}</td></tr>; })}</tbody>
      </table></div>)}
      {tab === 'months' && (!m ? <p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p> : m.months.map(x => <details key={x.month} className="panel" style={{ marginTop: 8 }} open={x.month === to.slice(0, 7)}>
        <summary><b>{x.month}</b> · {L('opening', 'தொடக்கம்')} {paiseINR(x.openingPaise)} · {L('receipts', 'வரவு')} {paiseINR(x.receiptsPaise)} · {L('payments', 'செலவு')} {paiseINR(x.paymentsPaise)} ({L('expenses', 'செலவுகள்')} {paiseINR(x.expensesPaise)}) · {L('expected closing', 'எதிர்பார்ப்பு')} <b>{paiseINR(x.expectedPaise)}</b> · {L('counted', 'எண்ணியது')} <Money p={x.countedPaise} /> · <span className={differenceText(x.differencePaise, L).tone}>{differenceText(x.countedDays ? x.differencePaise : null, L).text}</span> · {L(`${x.verifiedDays}/${x.days} days approved`, `${x.verifiedDays}/${x.days} நாட்கள் ஒப்புதல்`)}</summary>
        <p className="sub"><Link to={`/cash/transactions?from=${x.from}&to=${x.to}`}>{L('Open every transaction of the month', 'மாதத்தின் அனைத்து பரிவர்த்தனைகள்')}</Link></p>
        {x.schemes.length > 0 && <table><thead><tr><th className="l">{L('Scheme', 'திட்டம்')}</th><th>{L('Cash collected', 'ரொக்க வசூல்')}</th><th>{L('Cash paid out', 'ரொக்க வழங்கல்')}</th></tr></thead>
          <tbody>{x.schemes.map(s => <tr key={s.groupId}><td className="l">{s.groupName}</td><td>{paiseINR(s.collectedPaise)}</td><td>{paiseINR(s.paidOutPaise)}</td></tr>)}</tbody></table>}
      </details>))}
    </div>
  );
}
