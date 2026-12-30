import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useSticky } from '../utils/sticky.js';
import { Link } from 'react-router-dom';
import SearchSelect from '../components/SearchSelect.jsx';
import { STATUS, inr, dateText, sortRows, pageOf, sameListRows } from './fin.js';
import { T } from './i18n.js';

// The pieces every Finance screen is built from, so they all look and behave the same.

// Loads data and reloads on demand: { data, error, loading, reload }. A failed load shows its message; the old data stays on screen meanwhile.
export function useLoad(fn, deps) {
  const [state, setState] = useState({ data: null, error: '', loading: true });
  const live = useRef(true), seq = useRef(0);
  const reload = useCallback(async () => {
    const n = ++seq.current;
    setState(s => ({ ...s, loading: true }));
    try { const data = await fn(); if (live.current && n === seq.current) setState({ data, error: '', loading: false }); }
    catch (e) { if (live.current && n === seq.current) setState(s => ({ ...s, error: e.message, loading: false })); }
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { live.current = true; reload(); return () => { live.current = false; }; }, [reload]);
  return { ...state, reload };
}

export const Badge = ({ status, label }) => { const [text, tone] = STATUS[status] || [label || status, 'mute']; return <span className={'fbadge ' + tone}>{label || T(text)}</span>; };
export const Loading = ({ text = 'Loading…' }) => <p className="sub" role="status">{text}</p>;
export function ErrorBox({ error, retry }) {
  if (!error) return null;
  return <div className="alert" role="alert">{error}{retry && <> <button type="button" className="btn sm" onClick={retry}>{T('Try again')}</button></>}</div>;
}
export const Empty = ({ title, children }) => <div className="fempty"><b>{title}</b>{children && <div className="sub">{children}</div>}</div>;

export function FinHead({ title, sub, children }) {
  return <div className="head fhead"><div><h1>{title}</h1>{sub && <p className="sub">{sub}</p>}</div>{children && <div className="acts">{children}</div>}</div>;
}

// A figure at the top of a screen. With `to`, it opens the matching detailed records.
export function Stat({ label, value, to, tone = '', hint }) {
  const body = <><span>{label}</span><b className={'num ' + tone}>{value}</b>{hint && <small>{hint}</small>}</>;
  return to ? <Link className="fstat link" to={to} data-more={T('View ›')}>{body}</Link> : <div className="fstat">{body}</div>;
}

export function Tabs({ tabs, value, onChange, label }) {
  return (
    <div className="ftabs" role="tablist" aria-label={label}>
      {tabs.map(([k, text, count]) => <button key={k} type="button" role="tab" aria-selected={value === k} onClick={() => onChange(k)}>{text}{count != null && <em>{count}</em>}</button>)}
    </div>
  );
}

const NOWRAP = ['ref', 'receiptNo', 'loanNo', 'clientNo', 'period', 'phone', 'shopNo', 'lastBillNo', 'invoiceNo', 'billNo'];
const WIDE = ['why', 'vegetables'];   // a long text column (a reason): given room so the other cells are not stretched tall
const cellText = (c, v, row) => (c.render ? c.render(row) : v == null || v === '' ? (c.type === 'money' ? '' : '–') : c.type === 'money' ? (v === 0 && c.blankZero ? '' : inr(v)) : c.type === 'date' ? dateText(v) : v);
// A table that sorts by any column, pages long lists and adds up money columns. On a phone each row becomes a card (the labels come
// from data-label). columns: [{ key, label, type: money | num | date | text, render?(row), total?: false, nosort? }]
export function DataTable({ columns, rows, rowKey = r => r.id, onRow, pageSize = 25, empty = 'Nothing to show.', totals, initialSort, footer = true, caption }) {
  const sig = 'table:' + columns.map(c => c.key).join(',');   // the sort and the page are kept with the page you leave, so Back finds the table as it was
  const [sort, setSort] = useSticky(sig + ':sort', initialSort || { key: '', dir: 'asc' }), [page, setPage] = useSticky(sig + ':page', 1);
  // Back to the first page only when the rows themselves change (a search, a filter, other dates), not when the same rows come back after a save,
  // in whatever order (editing one row on page 4 stays on page 4, even when the server lists it first now), or a few rows are added or deleted.
  // The page kept from before (Back) stays too; pageOf keeps it within the pages there are.
  const idList = rows.map((r, i) => { const k = rowKey(r, i); return k == null ? i : k; }), ids = idList.join('\u0001'), seen = useRef(idList);
  useEffect(() => { if (!sameListRows(seen.current, idList)) setPage(1); seen.current = idList; }, [ids]); // eslint-disable-line react-hooks/exhaustive-deps
  const sorted = sortRows(rows, sort.key, sort.dir), p = pageOf(sorted, page, pageSize);
  const sum = totals !== undefined ? totals : footer ? Object.fromEntries(columns.filter(c => c.type === 'money' && c.total !== false).map(c => [c.key, rows.reduce((s, r) => s + (Number(r[c.key]) || 0), 0)])) : null;
  const by = k => setSort(s => ({ key: k, dir: s.key === k && s.dir === 'asc' ? 'desc' : 'asc' }));
  if (!rows.length) return <Empty title={empty} />;
  const right = c => (c.type === 'money' || c.type === 'num' ? 'r' : '');
  return (
    <div className="ftable">
      <div className="scroll">
        <table>
          {caption && <caption className="sub">{caption}</caption>}
          <thead><tr>{columns.map(c => <th key={c.key} className={right(c)} aria-sort={sort.key === c.key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}>
            {c.nosort ? c.label : <button type="button" className="fsort" onClick={() => by(c.key)}>{c.label}{sort.key === c.key ? (sort.dir === 'asc' ? ' ▲' : ' ▼') : ''}</button>}</th>)}</tr></thead>
          <tbody>{p.rows.map((r, i) => (
            <tr key={rowKey(r, i)} className={(onRow ? 'click ' : '') + (r._className || '')} onClick={onRow ? () => onRow(r) : undefined}>
              {columns.map(c => <td key={c.key} className={right(c) + (c.type === 'date' || NOWRAP.includes(c.key) ? ' fdate' : '') + (c.wide || WIDE.includes(c.key) ? ' fwide-cell' : '')} data-label={c.label}><span className="fcell">{cellText(c, r[c.key], r)}</span></td>)}
            </tr>))}
          </tbody>
          {sum && Object.keys(sum).length > 0 && <tfoot><tr>{columns.map((c, i) => <td key={c.key} className={right(c)} data-label={c.label}>{i === 0 ? T('Total ({0})', [rows.length]) : sum[c.key] != null ? (c.type === 'money' ? inr(sum[c.key]) : sum[c.key]) : ''}</td>)}</tr></tfoot>}
        </table>
      </div>
      {p.pages > 1 && <div className="fpager" role="navigation" aria-label={T('Pages')}>
        <button type="button" className="btn sm" disabled={p.page <= 1} onClick={() => setPage(p.page - 1)}>{T('‹ Previous')}</button>
        <span className="sub">{T('Page {0} of {1} · {2} rows', [p.page, p.pages, rows.length])}</span>
        <button type="button" className="btn sm" disabled={p.page >= p.pages} onClick={() => setPage(p.page + 1)}>{T('Next ›')}</button>
      </div>}
    </div>
  );
}

// Choose a client by typing their name, shop number or phone.
export function ClientPicker({ clients, value, onChange, placeholder = 'Search name, shop number or phone…', disabled, includeInactive = false }) {
  const options = clients.filter(c => includeInactive || c.status === 'active' || c.id === value).map(c => ({ value: c.id, label: T('{0} · Shop {1} · {2}{3}', [c.name, c.shopNo, c.phone, c.status === 'inactive' ? ' (inactive)' : '']) }));
  return <SearchSelect value={value} options={options} onChange={onChange} placeholder={placeholder} ariaLabel={T('Borrower')} disabled={disabled} className="fpick" />;
}

// The figures of a client or a loan side by side: label over amount.
export const Figures = ({ items }) => <div className="ffigs">{items.filter(Boolean).map(([k, v, tone]) => <div key={k}><span>{k}</span><b className={'num ' + (tone || '')}>{v}</b></div>)}</div>;

// Ask before an important action. With `reason`, a reason (at least 5 letters) must be typed. onConfirm(reason) runs the action;
// it should throw on failure, and its message is shown here. The sheet closes only when it succeeded.
export function ConfirmSheet({ ctx, title, children, confirmLabel = 'Confirm', reason = false, danger = false, onConfirm }) {
  const [why, setWhy] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const go = async e => {
    e.preventDefault();
    if (reason && why.trim().length < 5) { setErr(T('Give a reason (at least 5 letters).')); return; }
    setBusy(true); setErr('');
    try { await onConfirm(why.trim()); ctx.closeSheet(); } catch (x) { setErr(x.message); setBusy(false); }
  };
  return (
    <form className="fsheet" onSubmit={go}>
      <h2>{title}</h2>
      {children}
      {reason && <label className="field">{T('Reason')}<input type="text" value={why} onChange={e => setWhy(e.target.value)} maxLength={300} autoFocus required placeholder={T('Why is this being done?')} /></label>}
      {err && <div className="alert" role="alert">{err}</div>}
      <div className="acts"><button className={'btn pri' + (danger ? ' fdanger' : '')} disabled={busy}>{busy ? T('Saving…') : confirmLabel}</button><button type="button" className="btn" onClick={ctx.closeSheet} disabled={busy}>{T('Cancel')}</button></div>
    </form>
  );
}
export const confirm = (ctx, props) => ctx.openSheet(<ConfirmSheet ctx={ctx} {...props} />);

// Is this user allowed to do this (any one of the permissions)?
export const may = (ctx, ...keys) => keys.some(k => ctx.user.permissions.includes(k));
