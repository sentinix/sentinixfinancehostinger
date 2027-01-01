import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api/client.js';
import { canCorrect, isSuperAdmin } from '../utils/superAdmin.js';
import ExportBar from '../chit/ExportBar.jsx';
import SearchSelect from '../components/SearchSelect.jsx';
import { Tile, Tiles } from '../chit/Tiles.jsx';
import { paiseINR } from '../chit/shared.js';
import { dateText, localToday, sortedGroups, MODE_TEXT } from '../chit/chitBook.js';
import { METHOD_TEXT, STATUS_TEXT, KIND_TEXT, REPORTS, reportRows, reportTable, cellText, termsForm, termsProblem, termsBody, termsText, blankEntry, blankLine, entryCash, entryProblem, entryBody,
  linesFromSplit, newKey, blankFilters, companyQuery, filtersText, signed } from '../chit/company.js';

// Chit → Company auctions: auctions won by the company's own member ("Is company"), the money it gives out and gets back, and the reports. Everything is worked out
// on the server (services/chitCompany.js); this page shows it, collects entries (reviewed before they are saved) and reverses them with a reason.
const TABS = [['register', 'Register', 'பதிவேடு'], ['entry', 'Settlement entry', 'தீர்வு பதிவு'], ['ledger', 'Ledger', 'கணக்கேடு'], ['outstanding', 'Outstanding', 'நிலுவை'],
  ['interest', 'Interest', 'வட்டி'], ['result', 'Loss / gain', 'நஷ்டம் / லாபம்'], ['cashflow', 'Cash flow by month', 'மாத வாரி பணப்புழக்கம்'], ['groups', 'By chit group', 'குழு வாரியாக']];
const STATUS_TA = { pending: 'நிலுவையில்', partial: 'பகுதி தீர்வு', settled: 'தீர்ந்தது' };
const TITLE_TA = { register: 'நிறுவன ஏலப் பதிவேடு', outstanding: 'நிறுவன நிலுவை இருப்பு', interest: 'நிறுவன வட்டி', result: 'நிறுவன உணர்ந்த நஷ்டம் / லாபம்', cashflow: 'நிறுவன மாத வாரி பணப்புழக்கம்',
  groups: 'சீட்டு குழு வாரியாக நிறுவன ஏலங்கள்', ledger: 'நிறுவன கணக்கேடு' };
const COL_TA = { 'Ref': 'குறிப்பு', 'Group': 'குழு', 'Auction date': 'ஏல தேதி', 'Auction amount': 'ஏலத் தொகை', 'Net payable': 'நிகர வழங்கல்', 'Lent': 'கொடுத்தது', 'Recovered': 'திரும்பப் பெற்றது',
  'Outstanding': 'நிலுவை', 'Interest due': 'வர வேண்டிய வட்டி', 'Status': 'நிலை', 'Written off': 'கழித்தது', 'Outstanding principal': 'நிலுவை அசல்', 'Expected recovery': 'எதிர்பார்க்கும் வரவு',
  'Recover by': 'திரும்பப் பெறும் தேதி', 'Overdue': 'தாமதம்', 'Terms': 'விதிகள்', 'Charged by the terms': 'விதிப்படி வட்டி', 'Kept upfront': 'முன்கூட்டியே பிடித்தது', 'Received': 'பெற்றது',
  'Waived': 'தள்ளுபடி', 'Due': 'வர வேண்டியது', 'Paid ahead': 'முன்கூட்டியே செலுத்தியது', 'Cash out': 'வெளியே சென்ற பணம்', 'Cash in': 'வந்த பணம்', 'Interest income': 'வட்டி வருமானம்',
  'Realized gain / loss': 'உணர்ந்த லாபம் / நஷ்டம்', 'Interest still due': 'இன்னும் வர வேண்டிய வட்டி', 'Expected gain / loss': 'எதிர்பார்க்கும் லாபம் / நஷ்டம்', 'Principal at risk': 'அபாய அசல்',
  'Month': 'மாதம்', 'Cash out (given)': 'கொடுத்த பணம்', 'Principal in': 'வந்த அசல்', 'Interest in': 'வந்த வட்டி', 'Net cash': 'நிகர பணம்', 'Interest kept (no cash)': 'பிடித்த வட்டி (பணமில்லை)',
  'Waived (no cash)': 'தள்ளுபடி (பணமில்லை)', 'Written off (no cash)': 'கழித்தது (பணமில்லை)', 'Company auctions': 'நிறுவன ஏலங்கள்', 'Auction amounts': 'ஏலத் தொகைகள்', 'Realized': 'உணர்ந்தது',
  'Expected': 'எதிர்பார்ப்பது', 'Date': 'தேதி', 'Entry': 'பதிவு', 'What': 'என்ன', 'Auction': 'ஏலம்', 'Principal': 'அசல்', 'Interest': 'வட்டி', 'Interest kept / waived': 'பிடித்தது / தள்ளுபடி',
  'Principal balance': 'அசல் இருப்பு', 'Paid by · ref': 'முறை · குறிப்பு' };

export default function ChitCompany({ L = en => en, groups = [], canEdit, toast, tab = 'register', auctionId = '', onNav }) {
  const [filters, setFilters] = useState(blankFilters()), [r, setR] = useState(null), [all, setAll] = useState(null), [error, setError] = useState('');
  const load = useCallback(async () => {
    try { const [a, b] = await Promise.all([api('/chit/company' + companyQuery(filters)), api('/chit/company')]); setR(a); setAll(b); setError(''); } catch (e) { setError(e.message); }
  }, [filters]);
  useEffect(() => { load(); }, [load]);
  const go = (t, id = '') => onNav(t, id);
  const sub = filtersText(filters, groups);
  const T = r ? r.totals : null;
  return (
    <div className="panel company">
      <div className="row tabs-row" role="tablist">{TABS.map(([k, en, ta]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={'btn sm' + (tab === k ? ' pri' : '')} onClick={() => go(k)}>{L(en, ta)}</button>)}</div>
      {error && <div className="alert" role="alert">{error}</div>}
      {tab === 'entry'
        ? (all ? <EntryForm L={L} auctions={all.auctions} canEdit={canEdit} toast={toast} preset={auctionId} onSaved={async id => { await load(); go('register', id); }} /> : <p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p>)
        : <>
          <Filters L={L} groups={groups} f={filters} set={setFilters} />
          {T && <Tiles>
            <Tile label={L('Company auctions', 'நிறுவன ஏலங்கள்')} value={String(T.auctions)} />
            <Tile label={L('Lent (principal)', 'கொடுத்தது (அசல்)')} value={paiseINR(T.lentPaise)} />
            <Tile label={L('Recovered', 'திரும்பப் பெற்றது')} value={paiseINR(T.recoveredPaise)} />
            <Tile label={L('Outstanding principal', 'நிலுவை அசல்')} value={paiseINR(T.outstandingPaise)} className={T.outstandingPaise ? 'neg' : ''} />
            <Tile label={L('Interest income', 'வட்டி வருமானம்')} value={paiseINR(T.interestKeptPaise + T.interestReceivedPaise)} className="pos" />
            <Tile label={L('Realized gain / loss', 'உணர்ந்த லாபம் / நஷ்டம்')} value={signed(T.realizedPaise)} className={T.realizedPaise < 0 ? 'neg' : 'pos'} />
            <Tile label={L('Expected gain / loss', 'எதிர்பார்க்கும் லாபம் / நஷ்டம்')} value={signed(T.expectedPaise)} />
            <Tile label={L('Principal at risk (overdue)', 'அபாய அசல் (தாமதம்)')} value={paiseINR(T.atRiskPaise)} className={T.atRiskPaise ? 'neg' : ''} />
          </Tiles>}
          {!r ? <p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p> : <Report L={L} k={tab} r={r} sub={sub} onOpen={id => go('register', id)} />}
          {tab === 'register' && auctionId && <AuctionDetail key={auctionId} L={L} id={auctionId} canEdit={canEdit} toast={toast} onChanged={load} onClose={() => go('register')} onRecord={() => go('entry', auctionId)} />}
          <p className="note">{L('Realized gain / loss = interest kept upfront + interest received − amounts written off. Principal given out or recovered is never counted as profit or loss. Expected adds the interest still due; principal at risk is what is outstanding after the recovery date. Ordinary chit profit (commission and dividends) is in Profit by chit, apart from this.',
            'உணர்ந்த லாபம் / நஷ்டம் = முன்கூட்டியே பிடித்த வட்டி + பெற்ற வட்டி − தள்ளுபடி செய்தவை. கொடுத்த அல்லது திரும்பப் பெற்ற அசல் லாபமோ நஷ்டமோ அல்ல. எதிர்பார்ப்பதில் இன்னும் வர வேண்டிய வட்டியும் சேரும்; அபாய அசல் என்பது திரும்பப் பெற வேண்டிய தேதிக்குப் பின்னும் நிலுவையில் உள்ளது. சாதாரண சீட்டு லாபம் (கமிஷன், ஈவு) சீட்டு வாரி லாபத்தில், தனியாக.')}</p>
        </>}
    </div>
  );
}

function Filters({ L, groups, f, set }) {
  const ch = k => e => { const v = e.target.value; set(x => ({ ...x, [k]: v, ...(k === 'month' && v ? { from: '', to: '' } : {}), ...((k === 'from' || k === 'to') && v ? { month: '' } : {}) })); };
  return (
    <div className="row filters-row">
      <label>{L('From', 'முதல்')}<input type="date" value={f.from} onChange={ch('from')} /></label>
      <label>{L('To', 'வரை')}<input type="date" value={f.to} onChange={ch('to')} /></label>
      <label>{L('Month', 'மாதம்')}<input type="month" value={f.month} onChange={ch('month')} /></label>
      <label>{L('Group', 'குழு')}<SearchSelect L={L} value={f.groupId} onChange={v => set(x => ({ ...x, groupId: v }))} emptyLabel={L('All groups', 'அனைத்து குழுக்கள்')} options={sortedGroups(groups).map(g => ({ value: g.id, label: `${g.name} · ${g.number}` }))} /></label>
      <label>{L('Auction reference', 'ஏல குறிப்பு')}<input value={f.ref} onChange={ch('ref')} placeholder="CA-0001" style={{ width: '9em' }} /></label>
      <label>{L('Status', 'நிலை')}<select value={f.status} onChange={ch('status')}><option value="">{L('Any', 'எதுவும்')}</option>{Object.entries(STATUS_TEXT).map(([k, v]) => <option key={k} value={k}>{L(v, STATUS_TA[k])}</option>)}</select></label>
      <button type="button" className="btn sm" onClick={() => set(blankFilters())}>{L('Clear', 'அழி')}</button>
    </div>
  );
}

// One report: the table on screen with its TOTAL line, and the same table for Print / PDF / Excel.
function Report({ L, k, r, sub, onOpen }) {
  const def = REPORTS[k], rows = reportRows(k, r), t = reportTable(k, r, sub);
  return (
    <>
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}><h3 style={{ margin: 0 }}>{L(def.title, TITLE_TA[k])}</h3><ExportBar L={L} make={() => reportTable(k, r, sub)} /></div>
      {!rows.length ? <p className="note">{L('Nothing to show for these filters.', 'இந்த வடிகட்டிகளுக்கு எதுவும் இல்லை.')}</p> : <div className="scroll"><table>
        <thead><tr>{def.cols.map(c => <th key={c[0]} className={c[2] ? '' : 'l'}>{L(c[0], COL_TA[c[0]] || c[0])}</th>)}</tr></thead>
        <tbody>{rows.map((row, j) => <tr key={row.id || row.entryId + row.auctionId || row.month || row.groupId || j} className={row.status === 'reversed' ? 'freverse' : ''}>
          {def.cols.map((c, i) => <td key={c[0]} className={(c[2] ? '' : 'l') + (c[2] && cellText(c, row).startsWith('−') ? ' neg' : '')}>
            {(c[0] === 'Ref' || c[0] === 'Auction') && (row.id || row.auctionId) ? <button type="button" className="btn sm" onClick={() => onOpen(row.id || row.auctionId)}>{cellText(c, row)}</button> : cellText(c, row)}
            {k === 'ledger' && i === 2 && row.status === 'reversed' && <span className="sub"><br />{row.reverseReason}</span>}
          </td>)}</tr>)}</tbody>
        <tfoot><tr>{t.foot.map((v, i) => <th key={i} className={def.cols[i][2] ? '' : 'l'}>{def.cols[i][2] && v !== '' ? signed(v) : i === 0 ? L('TOTAL', 'மொத்தம்') : v}</th>)}</tr></tfoot>
      </table></div>}
    </>
  );
}

// One company auction: Auction details, Financial summary, the terms (changed with a reason once entries exist), the transaction history with Reverse, and the history of its terms.
function AuctionDetail({ L, id, canEdit, toast, onChanged, onClose, onRecord }) {
  const [d, setD] = useState(null), [error, setError] = useState(''), [edit, setEdit] = useState(null), [reason, setReason] = useState(''), [rev, setRev] = useState(''), [busy, setBusy] = useState(false);
  const load = useCallback(() => api(`/chit/company/auctions/${id}`).then(setD, e => setError(e.message)), [id]);
  useEffect(() => { load(); }, [load]);
  const run = async (path, method, body, done) => {
    setBusy(true); setError('');
    try { await api(path, method, body); toast?.(done); setEdit(null); setRev(''); setReason(''); await load(); await onChanged(); } catch (e) { setError(e.message); }
    setBusy(false);
  };
  if (!d) return <div className="panel">{error ? <p className="neg">{error}</p> : <p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p>}</div>;
  const a = d.auction, s = d.state, held = d.entries.some(e => e.status === 'held'), closed = a.closed && a.closed.at;
  const tp = edit ? termsProblem(edit) : '';
  return (
    <div className="panel" style={{ background: 'var(--sunk)' }}>
      <div className="head"><h3>{a.ref} · {a.groupName} · {L(`month ${a.month}`, `மாதம் ${a.month}`)} <span className="tag">{L(STATUS_TEXT[s.status], STATUS_TA[s.status])}</span></h3>
        <span className="row">{canEdit && !closed && a.status === 'held' && <button type="button" className="btn sm pri" onClick={onRecord}>{L('Record money for this auction', 'இந்த ஏலத்துக்கு பணம் பதிவு')}</button>}<button type="button" className="btn sm" onClick={onClose}>{L('Close', 'மூடு')}</button></span></div>
      {error && <p className="neg" role="alert">{error}</p>}
      <h4 className="fsec">{L('Auction details', 'ஏல விவரங்கள்')}</h4>
      <p className="note">{L(`Won by ${a.winnerName} on ${dateText(a.date)} · chit value ${paiseINR(a.valuePaise)} · auction ${paiseINR(a.auctionPaise)} · commission ${paiseINR(a.commissionPaise)} · dividend ${paiseINR(a.dividendPaise)} · net payable ${paiseINR(a.netPayablePaise)}${a.terms.reference ? ` · agreement ${a.terms.reference}` : ''}`,
        `${a.winnerName} ${dateText(a.date)} அன்று வென்றது · சீட்டு மதிப்பு ${paiseINR(a.valuePaise)} · ஏலம் ${paiseINR(a.auctionPaise)} · கமிஷன் ${paiseINR(a.commissionPaise)} · ஈவு ${paiseINR(a.dividendPaise)} · நிகர வழங்கல் ${paiseINR(a.netPayablePaise)}${a.terms.reference ? ` · ஒப்பந்தம் ${a.terms.reference}` : ''}`)}</p>
      <h4 className="fsec">{L('Financial summary', 'நிதிச் சுருக்கம்')}</h4>
      <Tiles>
        <Tile label={L('Lent (principal)', 'கொடுத்தது (அசல்)')} value={paiseINR(s.lentPaise)} /><Tile label={L('Cash given out', 'கொடுத்த பணம்')} value={paiseINR(s.cashOutPaise)} />
        <Tile label={L('Principal recovered', 'திரும்பப் பெற்ற அசல்')} value={paiseINR(s.recoveredPaise)} /><Tile label={L('Outstanding principal', 'நிலுவை அசல்')} value={paiseINR(s.outstandingPaise)} className={s.outstandingPaise ? 'neg' : ''} />
        <Tile label={L('Interest charged (terms)', 'வட்டி (விதிப்படி)')} value={paiseINR(s.interestChargedPaise)} /><Tile label={L('Interest due', 'வர வேண்டிய வட்டி')} value={paiseINR(s.interestDuePaise)} className={s.interestDuePaise ? 'neg' : ''} />
        <Tile label={L('Realized gain / loss', 'உணர்ந்த லாபம் / நஷ்டம்')} value={signed(s.realizedPaise)} className={s.realizedPaise < 0 ? 'neg' : 'pos'} /><Tile label={L('Expected gain / loss', 'எதிர்பார்க்கும் லாபம் / நஷ்டம்')} value={signed(s.expectedPaise)} />
      </Tiles>
      <p className="note">{L(`Interest kept upfront ${paiseINR(s.interestKeptPaise)} · received ${paiseINR(s.interestReceivedPaise)} · waived ${paiseINR(s.interestWaivedPaise)} · written off ${paiseINR(s.writtenOffPaise)}${s.overdue ? ` · past the recovery date: ${paiseINR(s.atRiskPaise)} at risk` : ''}`,
        `முன்கூட்டியே பிடித்த வட்டி ${paiseINR(s.interestKeptPaise)} · பெற்றது ${paiseINR(s.interestReceivedPaise)} · தள்ளுபடி ${paiseINR(s.interestWaivedPaise)} · கழித்தது ${paiseINR(s.writtenOffPaise)}${s.overdue ? ` · திரும்பப் பெறும் தேதி கடந்தது: ${paiseINR(s.atRiskPaise)} அபாயத்தில்` : ''}`)}</p>
      {s.interestPeriods.length > 0 && <details><summary>{L('How the interest is worked out', 'வட்டி எப்படி கணக்கிடப்பட்டது')}</summary><ul className="note">{s.interestPeriods.map(p => <li key={p.from}>{dateText(p.from)} – {dateText(p.to)}: {p.formula}</li>)}</ul></details>}

      <h4 className="fsec">{L('Interest and recovery terms', 'வட்டி மற்றும் திரும்பப் பெறும் விதிகள்')}</h4>
      {edit ? <div>
        <TermsFields L={L} t={edit} set={setEdit} />
        {held && <label>{L('Reason for the change (entries exist)', 'மாற்றத்தின் காரணம் (பதிவுகள் உள்ளன)')}<input value={reason} onChange={e => setReason(e.target.value)} placeholder={L('At least 5 letters', 'குறைந்தது 5 எழுத்துகள்')} /></label>}
        {tp && <p className="note">{tp}</p>}
        <div className="row"><button type="button" className="btn pri" disabled={busy || !!tp || (held && reason.trim().length < 5)} onClick={() => window.confirm(L('Save the new terms? Interest due and the reports will be worked out again from them.', 'புதிய விதிகளைச் சேமிக்கவா? வர வேண்டிய வட்டியும் அறிக்கைகளும் மீண்டும் கணக்கிடப்படும்.')) && run(`/chit/company/auctions/${id}/terms`, 'PUT', { ...termsBody(edit), reason }, L('Terms saved', 'விதிகள் சேமிக்கப்பட்டன'))}>{L('Save terms', 'விதிகளைச் சேமி')}</button><button type="button" className="btn" onClick={() => setEdit(null)}>{L('Cancel', 'ரத்து')}</button></div>
      </div> : <p className="note">{termsText(a.terms)}{a.terms.dueDate ? L(` · recover by ${dateText(a.terms.dueDate)}`, ` · ${dateText(a.terms.dueDate)}-க்குள் திரும்பப் பெற வேண்டும்`) : ''}{a.terms.notes ? ` · ${a.terms.notes}` : ''}
        {canEdit && isSuperAdmin() && a.status === 'held' && <> <button type="button" className="btn sm" onClick={() => { setEdit(termsForm(a.terms)); setReason(''); }}>{L('Change terms', 'விதிகளை மாற்று')}</button></>}</p>}

      <h4 className="fsec">{L('Transaction history', 'பரிவர்த்தனை வரலாறு')}</h4>
      {!d.entries.length ? <p className="note">{L('No money given out or received yet.', 'இன்னும் பணம் கொடுக்கவோ பெறவோ இல்லை.')}</p> : <div className="scroll"><table><thead><tr><th className="l">{L('Date', 'தேதி')}</th><th className="l">{L('Entry', 'பதிவு')}</th><th>{L('Principal', 'அசல்')}</th><th>{L('Interest', 'வட்டி')}</th><th>{L('Kept / waived', 'பிடித்தது / தள்ளுபடி')}</th><th>{L('Written off', 'கழித்தது')}</th><th>{L('Balance after', 'பின் இருப்பு')}</th><th className="l">{L('Paid by · ref · by', 'முறை · குறிப்பு · யார்')}</th><th /></tr></thead>
        <tbody>{d.entries.map(e => { const x = e.allocation; return <tr key={e.id} className={e.status === 'reversed' ? 'freverse' : ''}>
          <td className="l">{dateText(e.date)}</td><td className="l">{e.ref} · {L(KIND_TEXT[e.kind], e.kind === 'disbursement' ? 'கொடுத்தது' : 'பெற்றது')}{e.allocations.length > 1 && <span className="sub"> · {L(`part of a payment over ${e.allocations.length} auctions`, `${e.allocations.length} ஏலங்களுக்கான ஒரு செலுத்தலின் பகுதி`)}</span>}{e.chitMonth ? <span className="sub"> · {L(`chit month ${e.chitMonth}`, `சீட்டு மாதம் ${e.chitMonth}`)}</span> : null}</td>
          <td>{paiseINR(x.principalPaise)}</td><td>{paiseINR(x.interestPaise)}</td><td>{paiseINR(x.interestDeductionPaise)}</td><td>{x.otherDeductionPaise ? <>{paiseINR(x.otherDeductionPaise)}<br /><span className="sub">{x.otherReason}</span></> : paiseINR(0)}</td><td>{paiseINR(x.balancePaise)}</td>
          <td className="l">{[e.mode ? MODE_TEXT[e.mode] : '', e.reference, e.supportingRef, e.createdBy].filter(Boolean).join(' · ')}{e.note ? <span className="sub"><br />{e.note}</span> : null}{e.status === 'reversed' && <span className="sub"><br />{L(`Reversed by ${e.reversedBy}: ${e.reverseReason}`, `${e.reversedBy} திரும்பப் பெற்றார்: ${e.reverseReason}`)}</span>}</td>
          <td>{canEdit && canCorrect() && e.status === 'held' && (rev === e.id
            ? <span className="row" style={{ flexWrap: 'nowrap' }}><input aria-label={L('Reason', 'காரணம்')} value={reason} placeholder={L('Why? (5+ letters)', 'ஏன்? (5+ எழுத்துகள்)')} onChange={ev => setReason(ev.target.value)} style={{ width: '10em' }} /><button type="button" className="btn sm" disabled={busy || reason.trim().length < 5} onClick={() => window.confirm(L(`Reverse ${e.ref} (${paiseINR(e.cashPaise)})? It stays on record, marked reversed.`, `${e.ref} (${paiseINR(e.cashPaise)}) திரும்பப் பெறவா? பதிவு அப்படியே இருக்கும், திரும்பப் பெற்றதாகக் குறிக்கப்படும்.`)) && run(`/chit/company/entries/${e.id}/reverse`, 'POST', { reason: reason.trim() }, L('Reversed', 'திரும்பப் பெறப்பட்டது'))}>{L('Reverse', 'திரும்பப் பெறு')}</button><button type="button" className="btn sm" onClick={() => setRev('')}>{L('No', 'வேண்டாம்')}</button></span>
            : <button type="button" className="btn sm" onClick={() => { setRev(e.id); setReason(''); }}>{L('Reverse', 'திரும்பப் பெறு')}</button>)}</td></tr>; })}</tbody></table></div>}

      {canEdit && a.status === 'held' && s.lentPaise === 0 && !(closed && !isSuperAdmin()) && (closed
        ? <p className="note">{L(`Closed by ${a.closed.by} on ${dateText(a.closed.at)}: ${a.closed.reason}`, `${a.closed.by} ${dateText(a.closed.at)} அன்று மூடினார்: ${a.closed.reason}`)} <span className="row"><input value={reason} onChange={e => setReason(e.target.value)} placeholder={L('Reason to reopen', 'மீண்டும் திறக்க காரணம்')} /><button type="button" className="btn sm" disabled={busy || reason.trim().length < 5} onClick={() => run(`/chit/company/auctions/${id}/reopen`, 'POST', { reason: reason.trim() }, L('Reopened', 'மீண்டும் திறக்கப்பட்டது'))}>{L('Reopen', 'மீண்டும் திற')}</button></span></p>
        : !held && <p className="note">{L('Nothing has been given out for this auction. If the company kept the prize and there is nothing to recover, close it:', 'இந்த ஏலத்துக்கு எதுவும் கொடுக்கப்படவில்லை. நிறுவனமே பரிசை வைத்துக்கொண்டு திரும்பப் பெற எதுவும் இல்லையெனில், மூடுங்கள்:')} <span className="row"><input value={reason} onChange={e => setReason(e.target.value)} placeholder={L('Reason (5+ letters)', 'காரணம் (5+ எழுத்துகள்)')} /><button type="button" className="btn sm" disabled={busy || reason.trim().length < 5} onClick={() => window.confirm(L('Close this auction as settled with nothing to recover?', 'திரும்பப் பெற எதுவும் இல்லாமல் தீர்ந்ததாக இந்த ஏலத்தை மூடவா?')) && run(`/chit/company/auctions/${id}/close`, 'POST', { reason: reason.trim() }, L('Closed', 'மூடப்பட்டது'))}>{L('Close as settled', 'தீர்ந்ததாக மூடு')}</button></span></p>)}

      {a.history.length > 0 && <details><summary>{L('Changes to this auction', 'இந்த ஏலத்தின் மாற்றங்கள்')}</summary><ul className="note">{a.history.map((h, i) => <li key={i}>{new Date(h.at).toLocaleString('en-IN')} · {h.by} · {h.what}{h.reason ? ` · ${h.reason}` : ''}{h.before && h.what === 'terms changed' ? ` · ${L('was', 'முன்பு')}: ${termsText(h.before)}` : ''}</li>)}</ul></details>}
    </div>
  );
}

// The terms fields, used here and in the auction form when the winner is the company.
export function TermsFields({ L, t, set }) {
  const ch = k => e => { const v = e.target.value; set(x => ({ ...x, [k]: v })); };
  return (
    <div className="bid-grid">
      <label>{L('Agreement / reference no. (optional)', 'ஒப்பந்தம் / குறிப்பு எண் (விருப்பம்)')}<input value={t.reference} maxLength="60" onChange={ch('reference')} /></label>
      <label>{L('Interest', 'வட்டி')}<select value={t.interestMethod} onChange={ch('interestMethod')}>{Object.entries(METHOD_TEXT).map(([k, v]) => <option key={k} value={k}>{L(v, v)}</option>)}</select></label>
      {t.interestMethod !== 'none' && <>
        <label>{L('Rate %', 'விகிதம் %')}<input inputMode="decimal" value={t.ratePct} onChange={ch('ratePct')} placeholder={L('For example 1.5', 'எ.கா. 1.5')} /></label>
        <label>{L('Per', 'ஒரு')}<select value={t.ratePeriod} onChange={ch('ratePeriod')}><option value="month">{L('Month', 'மாதம்')}</option><option value="year">{L('Year', 'வருடம்')}</option></select></label>
        <label>{L('Interest from (blank: first disbursement)', 'வட்டி தொடக்கம் (காலி: முதல் கொடுப்பு)')}<input type="date" value={t.interestFrom} onChange={ch('interestFrom')} /></label>
        <label>{L('Interest until (blank: until recovered)', 'வட்டி முடிவு (காலி: திரும்பப் பெறும் வரை)')}<input type="date" value={t.interestTo} onChange={ch('interestTo')} /></label>
      </>}
      <label>{L('Recover by (optional)', 'திரும்பப் பெற வேண்டிய தேதி (விருப்பம்)')}<input type="date" value={t.dueDate} onChange={ch('dueDate')} /></label>
      <label>{L('Notes (optional)', 'குறிப்புகள் (விருப்பம்)')}<input value={t.notes} maxLength="300" onChange={ch('notes')} /></label>
    </div>
  );
}

// Settlement entry: Settlement details (what, when, how), the auctions it is for (one line each; or split one amount over several), and a Financial summary.
// Review asks the server what it would do (balances before and after); only then can it be saved. Each form has its own key, so a double click saves once.
function EntryForm({ L, auctions, canEdit, toast, preset, onSaved }) {
  const today = localToday(), open = auctions.filter(a => a.auctionStatus === 'held' && !(a.closed && a.closed.at));
  const [f, setF] = useState(() => ({ ...blankEntry('recovery', today), lines: [blankLine(open.some(a => a.id === preset) ? preset : '')] })), [key, setKey] = useState(newKey);
  const [review, setReview] = useState(null), [error, setError] = useState(''), [busy, setBusy] = useState(false), [split, setSplit] = useState({ amount: '', ids: [] });
  const set = k => e => { const v = e.target.value; setF(x => ({ ...x, [k]: v })); setReview(null); };
  const setLine = (i, k) => v => { setF(x => ({ ...x, lines: x.lines.map((l, j) => (j === i ? { ...l, [k]: v } : l)) })); setReview(null); };
  const cash = entryCash(f), problem = entryProblem(f), byId = useMemo(() => Object.fromEntries(auctions.map(a => [a.id, a])), [auctions]);
  const options = open.map(a => ({ value: a.id, label: `${a.ref} · ${a.groupName} · month ${a.month} · outstanding ${paiseINR(a.outstandingPaise)}${a.interestDuePaise ? ` + interest ${paiseINR(a.interestDuePaise)}` : ''}` }));
  const doSplit = async () => {
    setError('');
    try { const s = await api('/chit/company/entries/preview', 'POST', { amount: split.amount.replace(/,/g, ''), auctionIds: split.ids, date: f.date });
      if (!s.lines.length) { setError(L('Nothing is due on the auctions chosen.', 'தேர்ந்த ஏலங்களில் எதுவும் வர வேண்டியதில்லை.')); return; }
      setF(x => ({ ...x, lines: linesFromSplit(s) })); setReview(null);
      if (s.unallocatedPaise > 0) setError(L(`${paiseINR(s.unallocatedPaise)} is more than everything due on these auctions and is not allocated.`, `${paiseINR(s.unallocatedPaise)} இந்த ஏலங்களில் வர வேண்டியதை விட அதிகம், ஒதுக்கப்படவில்லை.`));
    } catch (e) { setError(e.message); }
  };
  const doReview = async () => { setError(''); setBusy(true); try { setReview(await api('/chit/company/entries/preview', 'POST', entryBody(f, key))); } catch (e) { setError(e.message); } setBusy(false); };
  const save = async () => {
    setBusy(true); setError('');
    try { const e = await api('/chit/company/entries', 'POST', entryBody(f, key)); toast?.(L(`${e.ref} saved`, `${e.ref} சேமிக்கப்பட்டது`)); setKey(newKey()); setReview(null); await onSaved(f.lines[0].auctionId); }
    catch (e) { setError(e.message); }
    setBusy(false);
  };
  if (!canEdit) return <p className="note">{L('You can read the company reports; recording money needs the auction permission.', 'நிறுவன அறிக்கைகளைப் பார்க்கலாம்; பணம் பதிவு செய்ய ஏல அனுமதி தேவை.')}</p>;
  if (!open.length) return <p className="note">{L('There is no open company auction. Mark the company\'s member as "Is company?" (Members), then record its auction in Monthly auction.', 'திறந்த நிறுவன ஏலம் இல்லை. நிறுவன உறுப்பினரை "நிறுவனமா?" எனக் குறியுங்கள் (உறுப்பினர்கள்), பின் மாத ஏலத்தில் அதன் ஏலத்தைப் பதிவு செய்யுங்கள்.')}</p>;
  const rec = f.kind === 'recovery';
  return (
    <div className="entry-card">
      <h4 className="fsec">{L('Settlement details', 'தீர்வு விவரங்கள்')}</h4>
      <div className="bid-grid">
        <label>{L('What happened', 'என்ன நடந்தது')}<select value={f.kind} onChange={e => { const v = e.target.value; setF(x => ({ ...x, kind: v, lines: x.lines.map(l => ({ ...blankLine(l.auctionId), principal: l.principal })) })); setReview(null); }}>
          <option value="recovery">{L('Money received (recovery)', 'பணம் பெறப்பட்டது (திரும்பப் பெறுதல்)')}</option><option value="disbursement">{L('Money given out (disbursement)', 'பணம் கொடுக்கப்பட்டது (வழங்கல்)')}</option></select></label>
        <label>{L('Date', 'தேதி')}<input type="date" value={f.date} max={today} onChange={set('date')} /></label>
        <label>{L('Chit month it settles (optional)', 'தீர்க்கும் சீட்டு மாதம் (விருப்பம்)')}<input inputMode="numeric" value={f.chitMonth} onChange={set('chitMonth')} placeholder={L('e.g. 10 (final month)', 'எ.கா. 10 (கடைசி மாதம்)')} /></label>
        <label>{L('Paid by', 'செலுத்தும் முறை')}<select value={f.mode} onChange={set('mode')}>{['cash', 'upi', 'bank'].map(m => <option key={m} value={m}>{m === 'upi' ? 'UPI / GPay' : MODE_TEXT[m]}</option>)}</select></label>
        <label>{L('Reference (UTR, cheque no.)', 'குறிப்பு (UTR, காசோலை எண்)')}<input value={f.reference} maxLength="80" onChange={set('reference')} /></label>
        <label>{L('Supporting document (optional)', 'ஆதார ஆவணம் (விருப்பம்)')}<input value={f.supportingRef} maxLength="120" onChange={set('supportingRef')} placeholder={L('Voucher / letter no.', 'வவுச்சர் / கடித எண்')} /></label>
        <label>{L('Note (optional)', 'குறிப்பு (விருப்பம்)')}<input value={f.note} maxLength="300" onChange={set('note')} /></label>
      </div>
      {rec && open.length > 1 && <details style={{ margin: '10px 0' }}><summary>{L('One payment for several auctions (for example at the final month)', 'பல ஏலங்களுக்கு ஒரே செலுத்தல் (எ.கா. கடைசி மாதம்)')}</summary>
        <p className="note">{L('Tick the auctions and enter the amount received: it is split oldest auction first, its interest due first, then its principal. You can change the lines after.', 'ஏலங்களைத் தேர்ந்து பெற்ற தொகையை உள்ளிடுங்கள்: பழைய ஏலம் முதலில், அதன் வட்டி முதலில், பின் அசல் எனப் பிரிக்கப்படும். பின்னர் வரிகளை மாற்றலாம்.')}</p>
        {open.map(a => <label key={a.id} className="check"><input type="checkbox" checked={split.ids.includes(a.id)} onChange={e => { const on = e.target.checked; setSplit(s => ({ ...s, ids: on ? [...s.ids, a.id] : s.ids.filter(x => x !== a.id) })); }} /> {a.ref} · {a.groupName} · {L(`month ${a.month}`, `மாதம் ${a.month}`)} · {paiseINR(a.outstandingPaise)}{a.interestDuePaise ? ` + ${paiseINR(a.interestDuePaise)}` : ''}</label>)}
        <div className="row"><label>{L('Amount received (₹)', 'பெற்ற தொகை (₹)')}<input inputMode="decimal" value={split.amount} onChange={e => setSplit(s => ({ ...s, amount: e.target.value }))} /></label><button type="button" className="btn" disabled={!split.ids.length || !split.amount} onClick={doSplit}>{L('Split it', 'பிரி')}</button></div>
      </details>}
      <h4 className="fsec">{L('Company auctions this is for', 'இது எந்த நிறுவன ஏலங்களுக்கு')}</h4>
      {f.lines.map((l, i) => { const a = byId[l.auctionId]; return <div key={i} className="bid-grid" style={{ marginTop: 8, paddingTop: 8, borderTop: '1px solid var(--line)' }}>
        <label>{L('Company auction', 'நிறுவன ஏலம்')}<SearchSelect L={L} value={l.auctionId} onChange={setLine(i, 'auctionId')} emptyLabel={L('Choose…', 'தேர்ந்தெடுங்கள்…')} options={options} /></label>
        <label>{rec ? L('Principal received (₹)', 'பெற்ற அசல் (₹)') : L('Principal given out (₹)', 'கொடுத்த அசல் (₹)')}<input inputMode="decimal" value={l.principal} onChange={e => setLine(i, 'principal')(e.target.value)} /></label>
        {rec && <label>{L('Interest received (₹)', 'பெற்ற வட்டி (₹)')}<input inputMode="decimal" value={l.interest} onChange={e => setLine(i, 'interest')(e.target.value)} placeholder={a && a.interestDuePaise ? L(`due ${paiseINR(a.interestDuePaise)}`, `வர வேண்டியது ${paiseINR(a.interestDuePaise)}`) : ''} /></label>}
        <label>{rec ? L('Interest waived (₹)', 'தள்ளுபடி வட்டி (₹)') : L('Interest kept back upfront (₹)', 'முன்கூட்டியே பிடித்த வட்டி (₹)')}<input inputMode="decimal" value={l.interestDeduction} onChange={e => setLine(i, 'interestDeduction')(e.target.value)} /></label>
        {rec && <label>{L('Other approved deduction / write-off (₹)', 'பிற அனுமதித்த கழிவு / தள்ளுபடி (₹)')}<input inputMode="decimal" value={l.otherDeduction} onChange={e => setLine(i, 'otherDeduction')(e.target.value)} /></label>}
        {rec && l.otherDeduction && <label>{L('Reason for the deduction', 'கழிவின் காரணம்')}<input value={l.otherReason} maxLength="200" onChange={e => setLine(i, 'otherReason')(e.target.value)} /></label>}
        {f.lines.length > 1 && <div style={{ display: 'flex', alignItems: 'flex-end' }}><button type="button" className="btn sm" onClick={() => { setF(x => ({ ...x, lines: x.lines.filter((_, j) => j !== i) })); setReview(null); }}>{L('Remove line', 'வரியை நீக்கு')}</button></div>}
      </div>; })}
      <div className="row" style={{ marginTop: 8 }}><button type="button" className="btn sm" onClick={() => setF(x => ({ ...x, lines: [...x.lines, blankLine()] }))}>{L('+ Another auction', '+ மற்றொரு ஏலம்')}</button></div>
      <h4 className="fsec">{L('Financial summary', 'நிதிச் சுருக்கம்')}</h4>
      <p className="note">{cash === null ? L('Enter the amounts as money.', 'தொகைகளைப் பணமாக உள்ளிடுங்கள்.') : rec ? L(`Cash received: ${paiseINR(cash)}`, `பெற்ற பணம்: ${paiseINR(cash)}`) : L(`Cash given out: ${paiseINR(cash)} (principal less interest kept back)`, `கொடுத்த பணம்: ${paiseINR(cash)} (அசல் கழித்து பிடித்த வட்டி)`)}</p>
      {problem && <p className="note">{problem}</p>}
      {error && <p className="neg" role="alert">{error}</p>}
      {review && <div className="panel" style={{ background: 'var(--sunk)' }}>
        <p><b>{L('Check before saving', 'சேமிக்கும் முன் சரிபாருங்கள்')}</b>: {L(KIND_TEXT[review.kind], review.kind === 'disbursement' ? 'பணம் கொடுக்கப்பட்டது' : 'பணம் பெறப்பட்டது')} {paiseINR(review.cashPaise)} · {dateText(review.date)}{review.mode ? ` · ${review.mode === 'upi' ? 'UPI' : MODE_TEXT[review.mode]}` : ''}</p>
        <div className="scroll"><table><thead><tr><th className="l">{L('Auction', 'ஏலம்')}</th><th>{L('Outstanding before', 'முன் நிலுவை')}</th><th>{L('Interest due before', 'முன் வர வேண்டிய வட்டி')}</th><th>{L('Principal', 'அசல்')}</th><th>{L('Interest', 'வட்டி')}</th><th>{L('Kept / waived', 'பிடித்தது / தள்ளுபடி')}</th><th>{L('Written off', 'கழித்தது')}</th><th>{L('Outstanding after', 'பின் நிலுவை')}</th></tr></thead>
          <tbody>{review.allocations.map(x => <tr key={x.auctionId}><td className="l">{x.auctionRef} · {x.groupName}</td><td>{paiseINR(x.outstandingBeforePaise)}</td><td>{paiseINR(x.interestDueBeforePaise)}</td><td>{paiseINR(x.principalPaise)}</td><td>{paiseINR(x.interestPaise)}</td><td>{paiseINR(x.interestDeductionPaise)}</td><td>{paiseINR(x.otherDeductionPaise)}</td><td><b>{paiseINR(x.outstandingAfterPaise)}</b></td></tr>)}</tbody></table></div>
        <div className="row"><button type="button" className="btn pri" disabled={busy} onClick={save}>{busy ? L('Saving…', 'சேமிக்கிறது…') : L(`Confirm and save ${paiseINR(review.cashPaise)}`, `உறுதிசெய்து சேமி ${paiseINR(review.cashPaise)}`)}</button><button type="button" className="btn" onClick={() => setReview(null)}>{L('Change', 'மாற்று')}</button></div>
      </div>}
      {!review && <div className="row"><button type="button" className="btn pri" disabled={!!problem || cash === null || busy} onClick={doReview}>{L('Review', 'சரிபார்')}</button></div>}
    </div>
  );
}
