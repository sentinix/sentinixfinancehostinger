import React, { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../api/client.js';
import { inr, dateText, exportTable, reportCsv, MODES, STATUS, amountText } from './fin.js';
import { useLoad, Loading, ErrorBox, FinHead, DataTable, ClientPicker, Empty, may, confirm } from './ui.jsx';
import ExportBar from '../chit/ExportBar.jsx';
import { download } from '../utils/format.js';
import { presets } from '../reports/common.jsx';
import { T, noteText } from './i18n.js';
import SharedLinks from '../ledger/SharedLinks.jsx';
import { nextDay } from '../utils/dates.js';

// Report columns whose values the server writes in English (entries, items, statuses, payment methods): shown through the dictionary.
const SERVER_TEXT = ['what', 'item', 'status', 'mode', 'method', 'note', 'name'];

// Which filters each report uses. 'asof' reports show balances on the "To" date.
const F = { date: ['client-history', 'register', 'disbursements', 'closures', 'maturity', 'interest-accrual', 'interest-collection', 'interest-income', 'daily-collection', 'monthly-collection', 'principal-recovery', 'client-ledger', 'payment-methods', 'staff-collection', 'reversals', 'cashbook', 'expenses', 'profit-loss'],
  asof: ['principal-outstanding', 'pending-interest', 'overdue-loans', 'overdue-interest', 'overdue-principal', 'client-pending', 'client-status'],
  client: ['client-master', 'client-history', 'register', 'disbursements', 'principal-outstanding', 'closures', 'maturity', 'interest-accrual', 'interest-collection', 'pending-interest', 'interest-income', 'daily-collection', 'monthly-collection', 'principal-recovery', 'client-ledger', 'payment-methods', 'staff-collection', 'reversals', 'overdue-loans', 'overdue-interest', 'overdue-principal', 'client-pending', 'profit-loss'],
  loan: ['register', 'interest-accrual', 'interest-collection', 'principal-recovery', 'client-ledger', 'reversals', 'daily-collection', 'monthly-collection'],
  status: { 'client-master': ['active', 'inactive'], 'client-status': ['active', 'inactive'], register: ['draft', 'pending', 'active', 'overdue', 'closed', 'cancelled'] },
  mode: ['interest-collection', 'daily-collection', 'monthly-collection', 'staff-collection'], staff: ['daily-collection', 'monthly-collection', 'payment-methods'] };

export default function FinReports({ ctx }) {
  const t = ctx.data.today, [sp, setSp] = useSearchParams(), key = sp.get('r') || '';
  const month = presets(t)[0][2];
  const f = { from: sp.get('from') ?? month[0], to: sp.get('to') || t, clientId: sp.get('client') || '', loanId: sp.get('loan') || '', status: sp.get('status') || '', mode: sp.get('mode') || '', staff: sp.get('staff') || '' };
  const set = (k, v) => { const n = new URLSearchParams(sp); if (v === '' && k !== 'from') n.delete(k); else n.set(k, v); if (k === 'client') n.delete('loan'); setSp(n, { replace: true }); };
  const list = useLoad(() => api('/finance/reports'), []), clients = useLoad(() => api('/finance/clients'), []), loans = useLoad(() => api('/finance/loans'), []);
  const qs = `from=${F.asof.includes(key) ? '' : f.from}&to=${f.to}&clientId=${f.clientId}&loanId=${f.loanId}&status=${f.status}&mode=${f.mode}&staff=${encodeURIComponent(f.staff)}`;
  const rep = useLoad(() => (key ? api(`/finance/reports/${key}?${qs}`) : Promise.resolve(null)), [key, qs]);
  const cats = list.data ? list.data.categories : [];
  const title = cats.flatMap(c => c.reports).find(r => r.key === key);
  const subtitle = F.asof.includes(key) ? T('As of {0}', [dateText(f.to)]) : F.date.includes(key) ? T('{0} to {1}', [f.from ? dateText(f.from) : T('Start'), dateText(f.to)]) : '';
  const loanOpts = (loans.data ? loans.data.loans : []).filter(l => !f.clientId || l.clientId === f.clientId);
  if (!key) return (
    <>
      <FinHead title={T('Reports')} sub={T('Choose a report. Each one has its own filters, totals, and Print, PDF and Excel.')} />
      <SharedLinks L={ctx.L} can={ctx.can} />
      <ErrorBox error={list.error} retry={list.reload} />
      {!list.data ? <Loading /> : <div className="frepcats">{cats.map(c => <div key={c.name} className="panel"><h2>{T(c.name)}</h2><ul>{c.reports.map(r => <li key={r.key}><button type="button" className="flink" onClick={() => set('r', r.key)}>{T(r.title)}</button></li>)}</ul></div>)}</div>}
    </>
  );
  const r = rep.data && { ...rep.data, title: T(rep.data.title), note: rep.data.note && noteText(rep.data.note), columns: rep.data.columns.map(c => ({ ...c, label: T(c.label) })) };   // report names, columns and notes come from the server in English
  const blank = c => c.type === 'money' && ['cashbook', 'client-ledger', 'daily-collection', 'monthly-collection'].includes(key) && !/Bal|Out|totalPending/.test(c.key);   // movements: an empty cell reads easier than ₹0
  const columns = r ? r.columns.map(c => ({ ...c, render: c.type === 'date' ? undefined : SERVER_TEXT.includes(c.key) ? (row => noteText(row[c.key])) : c.type === 'money' ? (row => (row[c.key] == null || (row[c.key] === 0 && blank(c)) ? '' : <span className={row[c.key] < 0 ? 'neg' : ''}>{inr(row[c.key])}</span>)) : undefined })) : [];
  return (
    <>
      <FinHead title={title ? T(title.title) : T('Report')} sub={subtitle}>
        <button type="button" className="btn" onClick={() => setSp({}, { replace: true })}>{T('‹ All reports')}</button>
      </FinHead>
      <div className="fbar ffilters">
        {(F.date.includes(key) || F.asof.includes(key)) && <>
          {F.date.includes(key) && <div className="filters" role="group" aria-label={T('Range')}>{[...presets(t), ['all', 'All time', ['', t]]].map(([k, txt, [a, b]]) => <button key={k} type="button" aria-pressed={f.from === a && f.to === b} onClick={() => { const n = new URLSearchParams(sp); n.set('from', a); n.set('to', b); setSp(n, { replace: true }); }}>{T(txt)}</button>)}</div>}
          {F.date.includes(key) && <label className="field">{T('From')}<input type="date" value={f.from} max={f.to} onChange={e => set('from', e.target.value)} /></label>}
          <label className="field">{F.asof.includes(key) ? T('As of') : T('To')}<input type="date" value={f.to} max={nextDay(t)} onChange={e => set('to', e.target.value || t)} /></label>
        </>}
        {F.client.includes(key) && <label className="field fwide">{T('Borrower')}<ClientPicker clients={clients.data ? [{ id: '', name: T('All borrowers'), shopNo: '–', phone: '', status: 'active' }, ...clients.data.clients] : []} value={f.clientId} includeInactive onChange={v => set('client', v)} /></label>}
        {F.loan.includes(key) && <label className="field">{T('Loan')}<select value={f.loanId} onChange={e => set('loan', e.target.value)}><option value="">{T('All')}</option>{loanOpts.map(l => <option key={l.id} value={l.id}>{l.loanNo} · {l.client ? l.client.name : ''}</option>)}</select></label>}
        {F.status[key] && <label className="field">{T('Status')}<select value={f.status} onChange={e => set('status', e.target.value)}><option value="">{T('All')}</option>{F.status[key].map(s => <option key={s} value={s}>{T(STATUS[s][0])}</option>)}</select></label>}
        {F.mode.includes(key) && <label className="field">{T('Payment method')}<select value={f.mode} onChange={e => set('mode', e.target.value)}><option value="">{T('All')}</option>{MODES.map(([k, txt]) => <option key={k} value={k}>{T(txt)}</option>)}</select></label>}
        {F.staff.includes(key) && <label className="field">{T('Collection person')}<input type="text" value={f.staff} onChange={e => set('staff', e.target.value.toLowerCase())} placeholder={T('Name or username')} /></label>}
      </div>
      {key === 'expenses' && <ExpenseBar ctx={ctx} onDone={rep.reload} />}
      <ErrorBox error={rep.error} retry={rep.reload} />
      {!r ? <Loading /> : <>
        {r.rows.length > 0 && <div className="acts no-print"><ExportBar L={ctx.L} make={() => exportTable(r, subtitle)} /><button type="button" className="btn sm" onClick={() => download(`${r.key}-${t}.csv`, reportCsv(r))}>{T('CSV')}</button>{rep.loading && <span className="sub">{T('Updating…')}</span>}</div>}
        {r.columns.length === 1 ? <Empty title={r.note} /> : <DataTable rows={r.rows.map((x, i) => ({ ...x, _i: i }))} rowKey={x => x._i} columns={columns} totals={Object.keys(r.totals).length ? r.totals : null} pageSize={50} empty={T('No records for these filters.')} />}
        {r.note && r.columns.length > 1 && <p className="sub">{r.note}</p>}
        {key === 'expenses' && <ExpenseList ctx={ctx} from={f.from} to={f.to} onDone={rep.reload} />}
      </>}
    </>
  );
}

// Finance expenses are entered here, next to their report; a wrong one is reversed with a reason.
function ExpenseBar({ ctx, onDone }) {
  const [x, setX] = useState({ date: ctx.data.today, category: '', amount: '', mode: 'cash', payee: '' }), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  if (!may(ctx, 'finance', 'expenses')) return null;
  const go = async e => { e.preventDefault(); setErr(''); if (!amountText(x.amount) || x.category.trim().length < 2) { setErr(T('Enter what it was for and the amount.')); return; } setBusy(true);
    try { await api('/finance/expenses', 'POST', { ...x, amount: amountText(x.amount) }); ctx.toast(T('Expense recorded')); setX({ ...x, category: '', amount: '', payee: '' }); onDone(); } catch (y) { setErr(y.message); } setBusy(false); };
  const s = k => e => setX({ ...x, [k]: e.target.value });
  return <form className="panel frow" onSubmit={go}><label className="field">{T('Date')}<input type="date" value={x.date} max={nextDay(ctx.data.today)} onChange={s('date')} /></label><label className="field">{T('For')}<input type="text" value={x.category} onChange={s('category')} placeholder={T('Rent, salary…')} /></label>
    <label className="field">{T('Amount (₹)')}<input type="text" inputMode="decimal" value={x.amount} onChange={s('amount')} /></label><label className="field">{T('Paid from')}<select value={x.mode} onChange={s('mode')}><option value="cash">{T('Cash')}</option><option value="bank">{T('Bank')}</option></select></label>
    <label className="field">{T('Paid to')}<input type="text" value={x.payee} onChange={s('payee')} /></label><button className="btn pri" disabled={busy}>{T('Add expense')}</button>{err && <div className="alert">{err}</div>}</form>;
}
function ExpenseList({ ctx, from, to, onDone }) {
  const { data, reload } = useLoad(() => api(`/finance/expenses?from=${from}&to=${to}`), [from, to]);
  const rows = useMemo(() => (data ? data.expenses : []), [data]);
  if (!may(ctx, 'financereverse', 'expenses') || !rows.length) return null;
  return <details className="panel"><summary>{T('Correct an expense ({0})', [rows.length])}</summary><ul className="flist">{rows.map(x => <li key={x.id}>{dateText(x.date)} · {x.category} · {inr(x.amountPaise)} {x.status === 'reversed' ? <span className="sub">{T('reversed:')}{' '}{x.reverseReason}</span>
    : <button type="button" className="btn sm" onClick={() => confirm(ctx, { title: T('Reverse this expense?'), reason: true, danger: true, confirmLabel: T('Reverse'), onConfirm: async reason => { await api(`/finance/expenses/${x.id}/reverse`, 'POST', { reason }); ctx.toast(T('Expense reversed')); reload(); onDone(); } })}>{T('Reverse')}</button>}</li>)}</ul></details>;
}
