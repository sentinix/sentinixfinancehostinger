import React, { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api/client.js';
import { inr, dateText, matches } from '../finance/fin.js';
import { useLoad, Loading, ErrorBox, FinHead, Stat, Tabs, DataTable, Figures, Empty, confirm, may } from '../finance/ui.jsx';
import { setFinLang } from '../finance/i18n.js';
import BorrowForm from '../investors/BorrowForm.jsx';
import PayInvestor from '../investors/PayInvestor.jsx';
import PickPay from '../investors/PickPay.jsx';
import Transactions from '../investors/Transactions.jsx';
import Ledger from '../investors/Ledger.jsx';
import { setBusiness } from '../chit/exportTable.js';
import { isDaily, modeText, rateText, scheduleText, securityText, stateOf } from '../investors/text.js';

// Investor Borrowings (/investors): money borrowed from outside investors, the interest paid to them and the principal returned. Every figure is the server's (GET /investors).

function Details({ ctx, id, onSaved, onPay, onLedger }) {
  const { L } = ctx, { data, error, reload } = useLoad(() => api(`/investors/borrowings/${id}`), [id]), can = may(ctx, 'invborrow');
  if (!data) return <div className="fsheet"><ErrorBox error={error} retry={reload} />{!error && <Loading />}</div>;
  const b = data.borrowing, live = data.payments.some(p => p.status === 'posted'), [tone, state] = stateOf(L, b);
  const undo = p => confirm(ctx, { title: L(`Reverse payment ${p.voucherNo}?`, `${p.voucherNo} பதிவை ரத்து செய்யவா?`), reason: true, danger: true, confirmLabel: L('Reverse', 'ரத்து செய்'),
    children: <p>{L('It stops counting in the cash, the profit and loss and the interest paid.', 'ரொக்கம், லாப நஷ்டம், செலுத்திய வட்டி ஆகியவற்றில் இது இனி சேராது.')}{p.tdsPaise > 0 && ' ' + L('Its TDS entry is reversed too.', 'அதன் TDS பதிவும் ரத்தாகும்.')}</p>, onConfirm: async reason => { await api(`/investors/payments/${p.id}/reverse`, 'POST', { reason }); ctx.toast(L('Payment reversed', 'ரத்து செய்யப்பட்டது')); onSaved(); } });
  const drop = () => confirm(ctx, { title: L(`Reverse borrowing ${b.no}?`, `${b.no} கடனை ரத்து செய்யவா?`), reason: true, danger: true, confirmLabel: L('Reverse', 'ரத்து செய்'), children: <p>{L(`${inr(b.principalPaise)} from ${b.name} is taken out of the cash or bank again.`, `${b.name} தந்த ${inr(b.principalPaise)} இருப்பிலிருந்து நீக்கப்படும்.`)}</p>,
    onConfirm: async reason => { await api(`/investors/borrowings/${b.id}/reverse`, 'POST', { reason }); ctx.toast(L('Borrowing reversed', 'ரத்து செய்யப்பட்டது')); onSaved(); } });
  return (
    <div className="fsheet">
      <div className="fq-head"><div><small>{b.no}</small><h2>{b.name}</h2></div><span className={'fbadge ' + tone}>{state}</span></div>
      <Figures items={[[L('Borrowed', 'வாங்கியது'), inr(b.principalPaise)], [L('Principal still held', 'மீதமுள்ள அசல்'), inr(b.leftPaise)], [L('Interest rate', 'வட்டி விகிதம்'), rateText(L, b)], [L('Payout schedule', 'வட்டி தரும் முறை'), scheduleText(L, b) + (isDaily(b) && b.leftPaise > 0 ? ` · ${inr(b.payoutPaise)}` : '')], [L('Start date', 'தொடக்க தேதி'), dateText(b.startDate)], [L('Interest to pay now', 'இப்போது தர வேண்டிய வட்டி'), inr(b.duePaise), b.state === 'late' ? 'neg' : ''], [L('Interest paid so far', 'இதுவரை தந்த வட்டி'), inr(b.interestPaidPaise)], [L('TDS deducted', 'பிடித்த TDS'), inr(b.tdsPaise)],
        [L('Received by', 'பெற்ற முறை'), modeText(L, b.mode) + (b.reference ? ` · ${b.reference}` : '')], [L('Phone', 'தொலைபேசி'), b.phone || '–'], [L('PAN', 'PAN'), b.pan || L('Not given', 'தரவில்லை')], [L('Security given', 'கொடுத்த பிணை'), securityText(L, b.security)], b.senior && [L('Senior citizen', 'மூத்த குடிமகன்'), L('Yes', 'ஆம்')], b.note && [L('Note', 'குறிப்பு'), b.note]]} />
      <h3>{L('Payments', 'கொடுத்த தொகைகள்')}</h3>
      {!data.payments.length ? <Empty title={L('Nothing paid yet.', 'இன்னும் எதுவும் தரவில்லை.')} /> : <div className="scroll"><table className="fmini iv-pays"><thead><tr><th>{L('Date', 'தேதி')}</th><th className="r">{L('Interest', 'வட்டி')}</th><th className="r">TDS</th><th className="r">{L('Principal', 'அசல்')}</th><th className="r">{L('Paid out', 'கொடுத்தது')}</th><th /></tr></thead>
        <tbody>{data.payments.map(p => <tr key={p.id} className={p.status === 'reversed' ? 'iv-off' : ''}><td><span className="iv-date">{dateText(p.date)}</span><div className="sub">{p.voucherNo} · {modeText(L, p.mode)}{p.status === 'reversed' && ` · ${L('Reversed', 'ரத்து')}: ${p.reverseReason}`}</div></td><td className="r num">{inr(p.interestPaise)}</td><td className="r num">{p.tdsPaise ? inr(p.tdsPaise) : '–'}</td><td className="r num">{p.principalPaise ? inr(p.principalPaise) : '–'}</td><td className="r num"><b>{inr(p.interestPaise - p.tdsPaise + p.principalPaise)}</b></td>
          <td>{can && p.status === 'posted' && <button type="button" className="btn sm fquiet" onClick={() => undo(p)}>{L('Reverse', 'ரத்து')}</button>}</td></tr>)}</tbody></table></div>}
      <div className="acts">{can && b.state !== 'closed' && <button type="button" className="btn pri" onClick={() => onPay(b)}>{L('Pay Interest / Return Principal', 'வட்டி / அசல் கொடு')}</button>}
        <button type="button" className="btn fquiet" onClick={() => onLedger(b.id)}>{L('Ledger', 'லெட்ஜர்')}</button>
        {can && <button type="button" className="btn fquiet" onClick={() => ctx.openSheet(<BorrowForm ctx={ctx} edit={b} onSaved={onSaved} />)}>{L('Edit details', 'விவரம் திருத்து')}</button>}
        {can && !live && <button type="button" className="btn fquiet" onClick={drop}>{L('Reverse borrowing', 'கடனை ரத்து செய்')}</button>}
        <button type="button" className="btn fquiet" onClick={ctx.closeSheet}>{L('Close', 'மூடு')}</button></div>
    </div>
  );
}

const TABS = ['running', 'due', 'closed', 'transactions', 'ledger'], LISTS = TABS.slice(0, 3);
export default function InvestorBorrowings({ ctx }) {
  setFinLang(ctx.lang);
  setBusiness(ctx.data.settings.business);
  const { L } = ctx, { data, error, loading, reload } = useLoad(() => api('/investors'), []), can = may(ctx, 'invborrow');
  const [params] = useSearchParams(), navigate = useNavigate(), tab = TABS.includes(params.get('tab')) ? params.get('tab') : 'running', who = params.get('who') || '', [version, setVersion] = useState(0), [q, setQ] = useState(''), rows = data ? data.rows : [], c = data && data.cards;
  const closed = r => r.state === 'closed', dueNow = r => ['late', 'due', 'settle'].includes(r.state), inTab = (r, k) => (k === 'closed' ? closed(r) : k === 'due' ? dueNow(r) : !closed(r)), count = k => rows.filter(r => inTab(r, k)).length;
  const shown = useMemo(() => rows.filter(r => inTab(r, tab) && matches(r, q, ['name', 'phone', 'no'])), [rows, tab, q]); // eslint-disable-line react-hooks/exhaustive-deps
  const go = (t, w) => navigate('/investors' + (t === 'running' ? '' : `?tab=${t}${w ? `&who=${encodeURIComponent(w)}` : ''}`)), ledger = id => { ctx.closeSheet(); go('ledger', id); };
  const saved = () => { reload(); setVersion(n => n + 1); };   // the tab on the screen loads again too
  const payOne = ids => { const list = rows.filter(r => !closed(r) && (!ids || ids.includes(r.id))); if (ids && list.length === 1) pay(list[0]); else ctx.openSheet(<PickPay L={L} rows={list} onPick={pay} onBorrow={borrow} onClose={ctx.closeSheet} />); };
  const borrow = () => ctx.openSheet(<BorrowForm ctx={ctx} onSaved={saved} />), pay = b => ctx.openSheet(<PayInvestor ctx={ctx} b={b} onSaved={saved} />), open = b => ctx.openSheet(<Details ctx={ctx} id={b.id} onSaved={saved} onPay={pay} onLedger={ledger} />);
  const cols = [
    { key: 'name', label: L('Investor', 'முதலீட்டாளர்'), render: r => <><button type="button" className="fname iv-name" onClick={() => open(r)}>{r.name}</button><div className="sub">{r.no}{r.phone && ` · ${r.phone}`}</div></> },
    { key: 'leftPaise', label: L('Principal held', 'மீதமுள்ள அசல்'), type: 'money', render: r => <><b>{inr(r.leftPaise)}</b><div className="sub">{rateText(L, r)}</div></> },
    { key: 'fullPaise', label: L('30-day interest', '30 நாள் வட்டி'), type: 'money', render: r => <>{inr(r.fullPaise)}{isDaily(r) && r.leftPaise > 0 && <div className="sub">{L(`${inr(r.payoutPaise)} a day`, `நாளுக்கு ${inr(r.payoutPaise)}`)}</div>}</> },
    { key: 'cycle', label: L('Current cycle', 'நடப்பு சுழற்சி'), nosort: true, render: r => (!r.next ? '–' : isDaily(r) ? <span className="iv-date">{L('Daily', 'தினசரி')}<div className="sub">{L(`next ${dateText(r.next.to)}`, `அடுத்து ${dateText(r.next.to)}`)}</div></span> : <span className="iv-date">{dateText(r.next.from)}<div className="sub">{L(`to ${dateText(r.next.to)}`, `முதல் ${dateText(r.next.to)} வரை`)}</div></span>) },
    { key: 'duePaise', label: L('To pay now', 'இப்போது தர வேண்டியது'), type: 'money', render: r => (r.duePaise > 0 ? <b className={r.state === 'late' ? 'neg' : ''}>{inr(r.duePaise)}</b> : r.aheadPaise > 0 ? <span className="sub">{L(`${inr(r.aheadPaise)} paid ahead`, `${inr(r.aheadPaise)} முன்பணம்`)}</span> : '–') },
    { key: 'security', label: L('Security given', 'கொடுத்த பிணை'), nosort: true, render: r => securityText(L, r.security) },
    { key: 'state', label: L('Status', 'நிலை'), nosort: true, render: r => { const [tone, t] = stateOf(L, r); return <span className={'fbadge ' + tone}>{t}</span>; } },
    { key: 'a', label: L('Action', 'செயல்'), nosort: true, render: r => <span className="iv-row">{can && !closed(r) && <button type="button" className="btn sm pri" onClick={() => pay(r)}>{L('Pay Interest / Return Principal', 'வட்டி / அசல் கொடு')}</button>}<button type="button" className="btn sm fquiet" onClick={() => ledger(r.id)}>{L('Ledger', 'லெட்ஜர்')}</button></span> }
  ];
  return (
    <div className="fin">
      <FinHead title={L('Investor Borrowings', 'முதலீட்டாளர் கடன்கள்')} sub={L('Money you borrowed from outside investors, and what you pay them. Loans you give are in Finance.', 'வெளி முதலீட்டாளர்களிடம் வாங்கிய பணமும் அவர்களுக்குத் தருவதும். நீங்கள் தரும் கடன்கள் நிதிப் பகுதியில்.')}>
        {can && data && <button type="button" className="btn iv-out" onClick={() => payOne()}>{L('Pay Interest / Return Principal', 'வட்டி / அசல் கொடு')}</button>}
        {can && <button type="button" className="btn pri" onClick={borrow}>{L('+ Record Investor Borrowing (Money In)', '+ முதலீட்டாளர் பணம் பதிவு (வரவு)')}</button>}</FinHead>
      <ErrorBox error={error} retry={reload} />
      {loading && !data ? <Loading /> : data && <>
        <div className="fstats fhome">
          <Stat label={L('Total Investor Principal Held', 'முதலீட்டாளர்களின் மொத்த அசல்')} value={inr(c.principalPaise)} hint={L(`${c.investors} active investor${c.investors === 1 ? '' : 's'}${c.borrowings > c.investors ? `, ${c.borrowings} borrowings` : ''}`, `${c.investors} முதலீட்டாளர்கள்`)} />
          <Stat label={L('Monthly Interest Payable (30d)', 'மாத வட்டி (30 நாள்)')} value={inr(c.monthlyPaise)} hint={c.duePaise > 0 ? L(`${inr(c.duePaise)} is to be paid now`, `இப்போது தர வேண்டியது ${inr(c.duePaise)}`) : L('Nothing is waiting to be paid', 'நிலுவை இல்லை')} />
          <Stat label={L(`Interest Paid (FY ${data.year.replace('-', '–')})`, `செலுத்திய வட்டி (${data.year})`)} value={inr(c.interestPaidPaise)} hint={L('An expense in Profit & Loss, before TDS', 'லாப நஷ்டத்தில் செலவு, TDS-க்கு முன்')} />
          <Stat label={L('TDS Deducted on Investor Interest', 'முதலீட்டாளர் வட்டியில் பிடித்த TDS')} value={inr(c.tdsPaise)} hint={c.tdsToDepositPaise > 0 ? L(`This year. ${inr(c.tdsToDepositPaise)} still to deposit, in TDS Payable`, `${inr(c.tdsToDepositPaise)} இன்னும் செலுத்த வேண்டும்`) : L('This year, in TDS Payable', 'இந்த ஆண்டு, TDS பதிவேட்டில்')} />
        </div>
          <div className="fbar fhome-bar"><Tabs label={L('Investors', 'முதலீட்டாளர்கள்')} value={tab} onChange={go} tabs={[['running', L('Active', 'நடப்பு'), count('running')], ['due', L('Interest to pay now', 'வட்டி தர வேண்டியவை'), count('due')], ['closed', L('Closed', 'முடிந்தவை'), count('closed')], ['transactions', L('Transactions', 'பரிவர்த்தனைகள்')], ['ledger', L('Investor Ledger', 'முதலீட்டாளர் லெட்ஜர்')]]} />
            {LISTS.includes(tab) && rows.length > 0 && <input type="search" className="fsearch" value={q} onChange={e => setQ(e.target.value)} placeholder={L('Search name, phone or number', 'பெயர், தொலைபேசி, எண்')} aria-label={L('Search name, phone or number', 'பெயர், தொலைபேசி, எண்')} />}</div>
          {tab === 'transactions' ? <Transactions L={L} today={data.today} version={version} onLedger={ledger} /> : tab === 'ledger' ? <Ledger ctx={ctx} people={data.people} who={who} onWho={id => go('ledger', id)} today={data.today} version={version} canPay={p => can && rows.some(r => p.ids.includes(r.id) && !closed(r))} onPay={p => payOne(p.ids)} />
            : !rows.length ? <div className="panel fstart"><h2>{L('No investor borrowings yet', 'இன்னும் பதிவு இல்லை')}</h2><p>{L('When someone lends money to your business, record it here. Each investor will show with the interest due, every 30 days or every day.', 'யாராவது உங்கள் தொழிலுக்குப் பணம் தந்தால் இங்கே பதியவும். 30 நாளுக்கு ஒருமுறை அல்லது தினமும் தர வேண்டிய வட்டி இங்கே தெரியும்.')}</p>{can && <button type="button" className="btn pri" onClick={borrow}>{L('+ Record Investor Borrowing', '+ பதிவு செய்')}</button>}</div>
            : <DataTable rows={shown} columns={cols} empty={q ? L('No investor matches.', 'யாரும் பொருந்தவில்லை.') : L('Nothing here right now.', 'இப்போது எதுவும் இல்லை.')} />}
      </>}
    </div>
  );
}
