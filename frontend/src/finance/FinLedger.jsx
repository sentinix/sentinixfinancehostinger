import React, { useState } from 'react';
import { useSticky } from '../utils/sticky.js';
import { useSearchParams } from 'react-router-dom';
import { api } from '../api/client.js';
import { inr, dateText, ledgerTable, statusText } from './fin.js';
import { useLoad, Loading, ErrorBox, FinHead, DataTable, Figures, ClientPicker, Empty } from './ui.jsx';
import ExportBar from '../chit/ExportBar.jsx';
import { T, ledgerText } from './i18n.js';

// One client's ledger: every entry in date order with the running balances, filtered by finance transaction and dates.
export function LedgerView({ ctx, clientId, loanId: loan0 = '' }) {
  const [loanId, setLoanId] = useState(loan0), [from, setFrom] = useSticky('led-from', ''), [to, setTo] = useSticky('led-to', '');
  const { data, error, loading, reload } = useLoad(() => api(`/finance/clients/${clientId}/ledger?loanId=${loanId}&from=${from}&to=${to}`), [clientId, loanId, from, to]);
  if (error && !data) return <ErrorBox error={error} retry={reload} />;
  if (!data) return <Loading />;
  const s = data.summary, c = data.client;
  const rows = [...(from ? [{ id: 'open', date: from, loanNo: '', description: T('Opening balance'), principalOutPaise: data.opening.principal, interestOutPaise: data.opening.interest, advanceBalPaise: data.opening.advance, totalPendingPaise: Math.max(0, data.opening.principal + data.opening.interest + data.opening.charges - data.opening.advance) }] : []),
    ...data.rows.map((r, i) => ({ ...r, id: i, _className: r.reversal ? 'freverse' : '' }))];
  const title = T('Statement: {0} ({1})', [c.clientName, c.clientNo]), sub = T('Shop {0}', [c.shopNo]) + ` · ${c.phone}${loanId ? ' · ' + (data.loans.find(l => l.id === loanId) || {}).loanNo : ''}${from || to ? ` · ${T('{0} to {1}', [from ? dateText(from) : T('start'), to ? dateText(to) : T('today')])}` : ''}`;
  return (
    <>
      <div className="fbar">
        <label className="field">{T('Finance transaction')}<select value={loanId} onChange={e => setLoanId(e.target.value)}><option value="">{T('All')}</option>{data.loans.map(l => <option key={l.id} value={l.id}>{l.loanNo} · {inr(l.principalPaise)} · {statusText(l.status)}</option>)}</select></label>
        <label className="field">{T('From')}<input type="date" value={from} onChange={e => setFrom(e.target.value)} max={to || undefined} /></label>
        <label className="field">{T('To')}<input type="date" value={to} onChange={e => setTo(e.target.value)} min={from || undefined} /></label>
        {(from || to || loanId) && <button type="button" className="btn sm ghost" onClick={() => { setFrom(''); setTo(''); setLoanId(''); }}>{T('Clear filters')}</button>}
        <ExportBar L={ctx.L} make={() => ledgerTable(rows.map(r => ({ ...r, description: ledgerText(r.description) })), title, sub)} />
      </div>
      <div className="panel"><Figures items={[[T('Total finance given'), inr(s.givenPaise)], [T('Principal repaid'), inr(s.principalRepaidPaise)], [T('Principal outstanding'), inr(s.principalOutPaise)], [T('Interest accrued'), inr(s.interestAccruedPaise)],
        [T('Interest collected'), inr(s.interestCollectedPaise)], [T('Interest pending'), inr(s.interestPendingPaise)], s.advancePaise > 0 && [T('Advance held'), inr(s.advancePaise), 'pos'], [T('Total pending'), inr(s.totalPendingPaise)],
        [T('Last payment'), dateText(s.lastPaymentDate)], [T('Next due'), dateText(s.nextDueDate)], [T('Status'), statusText(s.status) || '–']]} /></div>
      {loading && <Loading text="Updating…" />}
      {rows.length === 0 ? <Empty title={T('No entries for these filters.')} /> : <DataTable rows={rows} pageSize={50} totals={null} columns={[
        { key: 'date', label: T('Date'), type: 'date', nosort: true }, { key: 'description', label: T('Description'), nosort: true, render: r => <>{ledgerText(r.description)}{r.loanNo && !loanId && <div className="sub">{r.loanNo}{r.ref && r.ref !== r.loanNo ? ' · ' + r.ref : ''}</div>}</> },
        { blankZero: true, key: 'givenPaise', label: T('Amount Given'), type: 'money', nosort: true }, { blankZero: true, key: 'interestChargedPaise', label: T('Interest Charged'), type: 'money', nosort: true },
        { blankZero: true, key: 'principalRepaidPaise', label: T('Principal Repaid'), type: 'money', nosort: true }, { blankZero: true, key: 'interestPaidPaise', label: T('Interest Paid'), type: 'money', nosort: true },
        { key: 'chargesPaise', label: T('Charges / Adj.'), type: 'money', nosort: true, render: r => (r.chargesPaise || r.chargesPaidPaise ? inr(r.chargesPaise - (r.chargesPaidPaise || 0)) : '') },
        { key: 'principalOutPaise', label: T('Principal Outstanding'), type: 'money', nosort: true }, { key: 'interestOutPaise', label: T('Interest Outstanding'), type: 'money', nosort: true },
        { key: 'advanceBalPaise', label: T('Advance Balance'), type: 'money', nosort: true }, { key: 'totalPendingPaise', label: T('Total Pending'), type: 'money', nosort: true, render: r => <b>{inr(r.totalPendingPaise)}</b> }]} />}
      <p className="sub">{T('Reversals are shown as their own lines on the day they were made; the original entry stays.')}</p>
    </>
  );
}

export default function FinLedger({ ctx }) {
  const [sp, setSp] = useSearchParams(), clientId = sp.get('client') || '', loanId = sp.get('loan') || '';
  const clients = useLoad(() => api('/finance/clients'), []);
  return (
    <>
      <FinHead title={T('Client Ledger')} sub={T('Every entry for a client in date order, with the running balances.')} />
      <div className="fbar"><label className="field" style={{ flex: 1, minWidth: 260 }}>{T('Client')}<ClientPicker clients={clients.data ? clients.data.clients : []} value={clientId} includeInactive onChange={v => setSp(v ? { client: v } : {}, { replace: true })} /></label></div>
      <ErrorBox error={clients.error} retry={clients.reload} />
      {clientId ? <LedgerView key={clientId + loanId} ctx={ctx} clientId={clientId} loanId={loanId} /> : <Empty title={T('Choose a client to see their ledger.')} />}
    </>
  );
}
