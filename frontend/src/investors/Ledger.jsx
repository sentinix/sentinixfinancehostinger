import React, { useState } from 'react';
import { api } from '../api/client.js';
import { dateText, inr } from '../finance/fin.js';
import { DataTable, Empty, ErrorBox, Figures, Loading, Stat, useLoad } from '../finance/ui.jsx';
import Dates from './Dates.jsx';
import StatementPrint from './StatementPrint.jsx';
import SendStatement from './SendStatement.jsx';
import { RowActions, editEntry } from './entries.jsx';
import { isDaily, ledgerRows, ledgerText, modeText, periodHead, rateText, securityText } from './text.js';

// One investor's account over all their borrowings (GET /investors/ledger), from the first day to today unless other dates are chosen. who: the id of any of their borrowings.
export default function Ledger({ ctx, people, who, onWho, today, version, canPay, onPay, can, onSaved }) {
  const { L } = ctx, business = ctx.data.settings.business, at = people.find(p => p.ids.includes(who)) || people[0], id = at ? at.id : '';
  const [range, setRange] = useState(null), [paper, setPaper] = useState(false), all = { from: at ? at.start : today, to: today }, dates = range || all;
  const { data, error, reload } = useLoad(() => (id ? api(`/investors/ledger?${new URLSearchParams({ who: id, ...(range || {}) })}`) : Promise.resolve(null)), [id, range && range.from, range && range.to, version]);
  if (!at) return <Empty title={L('No investors yet. Record a borrowing first.', 'இன்னும் முதலீட்டாளர் இல்லை. முதலில் கடனைப் பதியவும்.')} />;
  const d = data && data.investor.id === id ? data : null, s = d && d.summary;
  const cols = d && [
    { key: 'date', label: L('Date', 'தேதி'), type: 'date', nosort: true }, { key: 'kind', label: L('Particulars', 'விவரம்'), nosort: true, render: r => <>{ledgerText(L, r)}<div className="sub">{[r.ref, d.borrowings.length > 1 && r.ref !== r.borrowingNo && r.borrowingNo, r.reference, r.note].filter(Boolean).join(' · ')}</div></> },
    { key: 'cycle', label: periodHead(L, d), nosort: true, render: r => (r.from ? <span className="iv-date">{dateText(r.from)}{r.to !== r.from && <div className="sub">{L(`to ${dateText(r.to)}`, `முதல் ${dateText(r.to)} வரை`)}</div>}</span> : '–') },
    { key: 'duePaise', label: L('Interest due', 'தர வேண்டிய வட்டி'), type: 'money', nosort: true, render: r => (r.duePaise ? inr(r.duePaise) : '–') }, { key: 'inPaise', label: L('Money in (Cr)', 'வரவு (Cr)'), type: 'money', nosort: true, render: r => (r.inPaise ? <b>{inr(r.inPaise)}</b> : '–') },
    { key: 'paidPaise', label: L('Paid (Dr)', 'கொடுத்தது (Dr)'), type: 'money', nosort: true, render: r => (r.paidPaise ? <b>{inr(r.paidPaise)}</b> : '–') }, { key: 'tdsPaise', label: 'TDS', type: 'money', nosort: true, render: r => (r.tdsPaise ? inr(r.tdsPaise) : '–') },
    { key: 'mode', label: L('Mode', 'முறை'), nosort: true, render: r => (r.mode ? modeText(L, r.mode) : '–') }, { key: 'balancePaise', label: L('Principal balance', 'அசல் இருப்பு'), type: 'money', nosort: true, render: r => <b>{inr(r.balancePaise)}</b> },
    can && { key: 'a', label: L('Action', 'செயல்'), nosort: true, render: r => (r.paymentId || r.kind === 'borrowed' ? <RowActions ctx={ctx} r={r} onSaved={onSaved} /> : '') }].filter(Boolean);
  return <>
    <div className="iv-filter">
      <label className="iv-who">{L('Investor', 'முதலீட்டாளர்')}<select value={id} onChange={e => { setRange(null); onWho(e.target.value); }}>{people.map(p => <option key={p.id} value={p.id}>{p.name} ({p.nos.join(', ')})</option>)}</select></label>
      <Dates L={L} today={today} range={dates} onRange={setRange} first={[L('From the first day', 'முதல் நாளிலிருந்து'), all]} />
      <div className="iv-acts">{canPay(at) && <button type="button" className="btn fquiet" onClick={() => onPay(at)}>{L('Pay', 'பணம் கொடு')}</button>}<button type="button" className="btn fquiet" disabled={!d} onClick={() => setPaper(true)}>{L('Print A4 Statement', 'A4 அறிக்கை அச்சிடு')}</button>
        <button type="button" className="btn pri" disabled={!d} onClick={() => ctx.openSheet(<SendStatement L={L} d={d} business={business} onClose={ctx.closeSheet} />)}>{L('Send Statement (WhatsApp)', 'WhatsApp-இல் அனுப்பு')}</button></div>
    </div>
    <ErrorBox error={error} retry={reload} />
    {!d ? !error && <Loading /> : <>
      <div className="panel iv-person"><div className="iv-top"><h2>{d.investor.name}</h2>{can && <span className="iv-row">{d.borrowings.map(b => <button key={b.id} type="button" className="btn sm fquiet" onClick={() => editEntry(ctx, b.id, '', onSaved)}>{d.borrowings.length > 1 ? L(`Edit Details ${b.no}`, `${b.no} விவரம் திருத்து`) : L('Edit Details', 'விவரம் திருத்து')}</button>)}</span>}</div><Figures items={[[L('ID', 'எண்'), d.borrowings.map(b => b.no).join(', ') || '–'], [L('Phone', 'தொலைபேசி'), d.investor.phone || '–'], ['PAN', d.investor.pan || L('Not given', 'தரவில்லை')], [L('Interest rate', 'வட்டி விகிதம்'), [...new Set(d.borrowings.map(b => rateText(L, b) + (isDaily(b) ? L(', paid daily', ', தினமும்') : '')))].join(', ') || '–'],
        [L('Promissory note / cheque', 'பத்திரம் / காசோலை'), d.borrowings.map(b => (d.borrowings.length > 1 ? `${b.no}: ` : '') + securityText(L, b.security)).join('; ') || '–']]} /></div>
      <div className="fstats fhome iv-strip"><Stat label={L('Total Borrowed', 'மொத்தக் கடன்')} value={inr(s.borrowedPaise)} /><Stat label={L('Principal Returned', 'திருப்பிய அசல்')} value={inr(s.returnedPaise)} /><Stat label={L('Current Principal Held', 'மீதமுள்ள அசல்')} value={inr(s.heldPaise)} />
        <Stat label={L('Total Interest Paid', 'செலுத்திய மொத்த வட்டி')} value={inr(s.interestPaise)} hint={s.owedPaise > 0 ? L(`${inr(s.owedPaise)} still to pay`, `${inr(s.owedPaise)} பாக்கி`) : s.owedPaise < 0 ? L(`${inr(-s.owedPaise)} paid ahead`, `${inr(-s.owedPaise)} முன்பணம்`) : L('Before TDS', 'TDS-க்கு முன்')} /><Stat label={L('Total TDS Deducted', 'பிடித்த மொத்த TDS')} value={inr(s.tdsPaise)} /></div>
      <DataTable rows={ledgerRows(d)} columns={cols} totals={{ duePaise: d.sums.duePaise, inPaise: d.sums.inPaise, paidPaise: d.sums.paidPaise, tdsPaise: d.sums.tdsPaise, balancePaise: s.heldPaise }} pageSize={100} empty={L('Nothing on these dates.', 'இந்த தேதிகளில் பதிவு இல்லை.')} />
      {paper && <StatementPrint L={L} d={d} business={business} onClose={() => setPaper(false)} />}</>}
  </>;
}
