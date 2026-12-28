import React, { useEffect, useMemo, useState } from 'react';
import { useSticky } from '../utils/sticky.js';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api/client.js';
import { useLoad, FinHead, ErrorBox, may } from '../finance/ui.jsx';
import { inr, dateText } from '../finance/fin.js';
import SearchSelect from '../components/SearchSelect.jsx';
import ExportBar from '../chit/ExportBar.jsx';
import { isSuperAdmin } from '../utils/superAdmin.js';
import { nextDay } from '../utils/dates.js';
import BackLink from '../components/BackLink.jsx';

// Property management: properties (shops, houses…) let to renters on agreements with rent and maintenance due daily or monthly, the deposit, rent collection
// (receipts), move-out (the deposit pays the dues, then damages; the rest refunded), repair expenses and the reports. One page that shows the screen for the path.
const MODES = [['cash', 'Cash', 'ரொக்கம்'], ['upi', 'UPI / GPay', 'UPI'], ['bank', 'Bank', 'வங்கி'], ['other', 'Other', 'மற்றவை']];
const KINDS = [['shop', 'Shop', 'கடை'], ['house', 'House', 'வீடு'], ['other', 'Other', 'மற்றவை']];
const CYCLE = { daily: ['Daily', 'தினசரி'], monthly: ['Monthly', 'மாதாந்திர'] };
const PAY_KIND = { rent: ['Rent', 'வாடகை'], deposit: ['Advance received', 'முன்பணம் பெற்றது'], adjust: ['Advance used for dues', 'முன்பணத்தில் கழித்தது'], damages: ['Damages from advance', 'சேதம் (முன்பணம்)'], refund: ['Advance refunded', 'முன்பணம் திருப்பியது'], rentback: ['Rent paid ahead returned', 'முன்கூட்டிய வாடகை திருப்பியது'] };
const Loading = () => <p className="note">Loading…</p>;
const reqId = () => Math.random().toString(36).slice(2) + Date.now().toString(36);
export const PROP_VIEW = ['property', 'propertyview'];

export default function Property({ ctx }) {
  const p = useLocation().pathname.replace(/\/+$/, '');
  if (!may(ctx, ...PROP_VIEW)) return <p className="note">{ctx.L('Property needs the Property permission.', 'சொத்து அனுமதி தேவை.')}</p>;
  const REPORTS = { '/property/pending': 'pending', '/property/payment-report': 'payments', '/property/deposits': 'deposits', '/property/expense-report': 'expenses', '/property/summary': 'summary', '/property/statement': 'statement' };
  let screen;
  if (p === '/property/collect') screen = <Collect ctx={ctx} />;
  else if (p === '/property/agreements') screen = <Agreements ctx={ctx} />;
  else if (p.startsWith('/property/agreements/')) screen = <AgreementDetail ctx={ctx} id={p.split('/')[3]} />;
  else if (p === '/property/expenses') screen = <Expenses ctx={ctx} />;
  else if (p === '/property/properties') screen = <Properties ctx={ctx} />;
  else if (p === '/property/renters') screen = <Renters ctx={ctx} />;
  else if (REPORTS[p]) screen = <Report key={p} ctx={ctx} report={REPORTS[p]} />;
  else screen = <Dashboard ctx={ctx} />;
  return <div className="fin prop">{screen}</div>;
}
const canEdit = ctx => may(ctx, 'property');

function Dashboard({ ctx }) {
  const { L } = ctx, { data: d, error, reload } = useLoad(() => api('/property/dashboard'), []);
  if (!d) return error ? <ErrorBox error={error} retry={reload} /> : <Loading />;
  const tile = (label, value, to, tone) => <Link className="ftile" to={to} style={{ display: 'block', padding: 14, borderRadius: 12, background: 'var(--card)', textDecoration: 'none', color: 'inherit' }}>
    <small className="sub" style={{ textTransform: 'uppercase', letterSpacing: '.05em' }}>{label}</small><div style={{ fontSize: 22, fontWeight: 800 }} className={tone || ''}>{value}</div></Link>;
  return <>
    <FinHead title={L('Property', 'சொத்து')} sub={L(`${d.properties} properties · ${d.let} let · ${d.vacant} vacant`, `${d.properties} சொத்துகள் · ${d.let} வாடகையில் · ${d.vacant} காலி`)}>
      {canEdit(ctx) && <Link className="btn pri collect" to="/property/collect">{L('Collect rent', 'வாடகை வசூல்')}</Link>}</FinHead>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: 12 }}>
      {tile(L('Collected today (rent + advance)', 'இன்று வசூல் (வாடகை + முன்பணம்)'), inr(d.collectedTodayPaise), '/property/payment-report')}
      {tile(L('Rent collected this month', 'இந்த மாத வாடகை'), inr(d.collectedMonthPaise), '/property/payment-report')}
      {tile(L(`Pending (${d.pendingAgreements})`, `நிலுவை (${d.pendingAgreements})`), inr(d.pendingPaise), '/property/pending', d.pendingPaise ? 'neg' : '')}
      {tile(L('Advance held', 'முன்பணம் உள்ளது'), inr(d.depositHeldPaise), '/property/deposits')}
      {tile(L('Expenses this month', 'இந்த மாத செலவு'), inr(d.expensesMonthPaise), '/property/expense-report')}
      {tile(L('Vacant properties', 'காலி சொத்துகள்'), d.vacant, '/property/properties')}
    </div>
  </>;
}

// The agreements as choices: "S12 · Shop 12 · Ravi Stores · owes ₹15,750".
const useAgreements = (status = 'active', deps = []) => useLoad(() => api('/property/agreements?status=' + status), deps);
const agLabel = a => `${[a.propertyCode, a.property].filter(Boolean).join(' · ')} · ${a.renter}${a.pendingPaise ? ` · owes ${inr(a.pendingPaise)}` : ''}`;

function Collect({ ctx }) {
  const { L } = ctx, [sp, setSp] = useSearchParams(), id = sp.get('a') || '';
  const list = useAgreements('active'), [f, setF] = useState({ kind: 'rent', amount: '', mode: 'cash', date: ctx.data.today, reference: '', note: '' }), [rid, setRid] = useState(reqId());
  const [busy, setBusy] = useState(false), [err, setErr] = useState(''), [saved, setSaved] = useState(null), [q, setQ] = useState('');
  const one = useLoad(() => (id ? api('/property/agreements/' + id) : Promise.resolve(null)), [id, saved && saved.id]);
  // The amount starts as what is pending (or the advance still to collect), so a collection is one tap and Save.
  const fill = (kind, ag) => (kind === 'deposit' ? (ag.deposit.toCollectPaise ? String(ag.deposit.toCollectPaise / 100) : '') : (ag.pendingPaise ? String(ag.pendingPaise / 100) : ''));
  useEffect(() => { if (one.data && one.data.agreement) setF(v => ({ ...v, kind: 'rent', amount: fill('rent', one.data.agreement) })); }, [one.data && one.data.agreement && one.data.agreement.id]);   // eslint-disable-line react-hooks/exhaustive-deps
  if (!list.data) return list.error ? <ErrorBox error={list.error} /> : <Loading />;
  const a = one.data && one.data.agreement;
  const set = k => e => setF(v => ({ ...v, [k]: e.target.value }));
  const save = async e => {
    e.preventDefault(); setErr(''); setBusy(true);
    try { const p = await api(`/property/agreements/${id}/payments`, 'POST', { ...f, requestId: rid }); setSaved(p); setRid(reqId()); setF(v => ({ ...v, amount: '', reference: '', note: '' })); ctx.toast(`${p.receiptNo} · ${inr(p.amountPaise)}`); list.reload(); }
    catch (x) { setErr(x.message); }
    setBusy(false);
  };
  return <>
    <FinHead title={L('Collect rent', 'வாடகை வசூல்')} sub={L('Tap Collect on a renter, check the amount (it starts as what is pending), choose how they paid and Save. Rent pays the oldest dues first.', 'சொத்து அல்லது வாடகைதாரரைத் தேர்வு செய்து தொகையை உள்ளிடவும்.')} />
    {!id && <div className="panel">
      <input type="search" placeholder={L('Search property, renter or phone', 'சொத்து, வாடகைதாரர் அல்லது போன்')} value={q} onChange={e => setQ(e.target.value)} aria-label={L('Search', 'தேடு')} style={{ width: '100%', marginBottom: 8 }} />
      <div className="scroll"><table className="asprint"><thead><tr><th className="l">{L('Property', 'சொத்து')}</th><th className="l">{L('Renter', 'வாடகைதாரர்')}</th><th className="num">{L('Pending', 'நிலுவை')}</th><th /></tr></thead>
        <tbody>{list.data.agreements.filter(x => !q || `${x.property} ${x.propertyCode} ${x.renter} ${x.phone}`.toLowerCase().includes(q.toLowerCase())).sort((x, y) => y.pendingPaise - x.pendingPaise).map(x =>
          <tr key={x.id}><td className="l"><b>{[x.propertyCode, x.property].filter(Boolean).join(' · ')}</b></td><td className="l">{x.renter}{x.phone ? <><br /><span className="sub">{x.phone}</span></> : null}</td>
            <td className={'num' + (x.pendingPaise ? ' neg' : '')}>{x.pendingPaise ? inr(x.pendingPaise) : '—'}</td>
            <td className="r"><button className="btn pri sm collect" onClick={() => { setSaved(null); setSp({ a: x.id }, { replace: true }); }}>{L('Collect', 'வசூல்')}</button></td></tr>)}
          {!list.data.agreements.length && <tr><td className="l" colSpan="4">{L('No active agreements.', 'நடப்பு ஒப்பந்தங்கள் இல்லை.')}</td></tr>}</tbody></table></div>
    </div>}
    {id && <button className="btn sm" style={{ margin: '6px 0' }} onClick={() => { setSaved(null); setSp({}, { replace: true }); }}>‹ {L('All renters', 'அனைத்து வாடகைதாரர்கள்')}</button>}
    {id && !a && (one.error ? <ErrorBox error={one.error} /> : <Loading />)}
    {a && <div className="panel">
      <div className="head"><h3>{a.property} · {a.renter}{a.phone ? <span className="sub"> · {a.phone}</span> : null}</h3><Link to={'/property/agreements/' + a.id}>{L('Agreement', 'ஒப்பந்தம்')} {a.agreementNo}</Link></div>
      <p className="sub">{L(`${CYCLE[a.cycle][0]} rent ${inr(a.rentPaise)}${a.maintenancePaise ? ` + maintenance ${inr(a.maintenancePaise)}` : ''} · from ${dateText(a.startDate)}`, `${CYCLE[a.cycle][1]} வாடகை ${inr(a.rentPaise)}`)}</p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: 10, margin: '8px 0' }}>
        <Fig label={L('Pending', 'நிலுவை')} value={inr(a.pendingPaise)} tone={a.pendingPaise ? 'neg' : 'pos'} sub={a.pendingCount ? L(`${a.pendingCount} ${a.cycle === 'daily' ? 'days' : 'months'} · since ${dateText(a.oldestPendingDate)}`, `${a.pendingCount} · ${dateText(a.oldestPendingDate)} முதல்`) : ''} />
        <Fig label={L('Paid ahead', 'முன்கூட்டியே')} value={inr(a.advancePaise)} />
        <Fig label={L('Advance held', 'முன்பணம்')} value={inr(a.deposit.heldPaise)} sub={a.deposit.toCollectPaise ? L(`${inr(a.deposit.toCollectPaise)} still to collect`, `${inr(a.deposit.toCollectPaise)} வசூலிக்க வேண்டும்`) : ''} />
      </div>
      {canEdit(ctx) ? <form onSubmit={save} className="grid g2" style={{ gap: 10 }}>
        <div className="field" style={{ gridColumn: '1 / -1' }}><span>{L('For', 'எதற்கு')}</span><div className="row" style={{ gap: 8 }}>{[['rent', L('Rent and maintenance', 'வாடகை மற்றும் பராமரிப்பு')], ['deposit', L('Advance (deposit)', 'முன்பணம்')]].map(([k, t]) => <button type="button" key={k} className="btn choice" aria-pressed={f.kind === k} onClick={() => setF(v => ({ ...v, kind: k, amount: fill(k, a) }))}>{t}</button>)}</div></div>
        <label className="field">{L('Amount (₹)', 'தொகை (₹)')}<input inputMode="decimal" value={f.amount} onChange={set('amount')} placeholder={f.kind === 'rent' && a.pendingPaise ? String(a.pendingPaise / 100) : f.kind === 'deposit' && a.deposit.toCollectPaise ? String(a.deposit.toCollectPaise / 100) : ''} /></label>
        <div className="field" style={{ gridColumn: '1 / -1' }}><span>{L('Paid by', 'செலுத்தும் முறை')}</span><div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>{MODES.map(([v, en, ta]) => <button type="button" key={v} className="btn choice" aria-pressed={f.mode === v} onClick={() => setF(x => ({ ...x, mode: v }))}>{L(en, ta)}</button>)}</div></div>
        <label className="field">{L('Date', 'தேதி')}<input type="date" value={f.date} max={ctx.data.today} onChange={set('date')} /></label>
        <details style={{ gridColumn: '1 / -1' }}><summary>{L('Reference and note (optional)', 'குறிப்பு (விருப்பம்)')}</summary><div className="grid g2" style={{ gap: 10, marginTop: 8 }}>
          <label className="field">{L('Reference', 'குறிப்பு எண்')}<input value={f.reference} onChange={set('reference')} maxLength="80" /></label>
          <label className="field">{L('Note', 'குறிப்பு')}<input value={f.note} onChange={set('note')} maxLength="200" /></label></div></details>
        {err && <div className="alert" role="alert" style={{ gridColumn: '1 / -1' }}>{err}</div>}
        <div className="acts" style={{ gridColumn: '1 / -1' }}><button className="btn pri collect big" disabled={busy || !f.amount}>{busy ? L('Saving…', 'சேமிக்கிறது…') : L('Save receipt', 'ரசீது சேமி')}</button></div>
      </form> : <p className="note">{L('View only.', 'பார்வை மட்டும்.')}</p>}
      {saved && <Receipt ctx={ctx} id={saved.id} onClose={() => { setSaved(null); setSp({}, { replace: true }); }} />}
    </div>}
  </>;
}
const Fig = ({ label, value, sub, tone }) => <div style={{ padding: 12, borderRadius: 10, background: 'var(--sunk)' }}><small className="sub" style={{ textTransform: 'uppercase' }}>{label}</small><div style={{ fontSize: 20, fontWeight: 800 }} className={tone || ''}>{value}</div>{sub && <small className="sub">{sub}</small>}</div>;

// A receipt to print.
function Receipt({ ctx, id, onClose }) {
  const { L } = ctx, { data } = useLoad(() => api(`/property/payments/${id}/receipt`), [id]);
  if (!data) return null;
  const p = data.payment, a = data.agreement, biz = ctx.data.settings.business;
  return <div className="panel prop-receipt" style={{ marginTop: 12 }}>
    <div className="no-print acts" style={{ justifyContent: 'flex-end' }}><button className="btn" onClick={() => window.print()}>{L('Print receipt', 'ரசீது அச்சிடு')}</button><button className="btn ghost" onClick={onClose}>{L('Close', 'மூடு')}</button></div>
    <div className="print-area">
      <h2 style={{ textAlign: 'center', margin: '4px 0' }}>{biz}</h2>
      <p style={{ textAlign: 'center', margin: 0 }}><b>{L('RECEIPT', 'ரசீது')} {p.receiptNo}</b> · {dateText(p.date)}</p>
      <table className="asprint" style={{ marginTop: 8 }}><tbody>
        <tr><td className="l">{L('Received from', 'பெற்றது')}</td><td className="l"><b>{a.renter}</b>{a.phone ? ` · ${a.phone}` : ''}</td></tr>
        <tr><td className="l">{L('Property', 'சொத்து')}</td><td className="l">{[a.propertyCode, a.property].filter(Boolean).join(' · ')}</td></tr>
        <tr><td className="l">{L('For', 'எதற்கு')}</td><td className="l">{L(...(PAY_KIND[p.kind] || [p.kind, p.kind]))}{p.note ? ` · ${p.note}` : ''}</td></tr>
        <tr><td className="l">{L('Amount', 'தொகை')}</td><td className="l"><b style={{ fontSize: 18 }}>{inr(p.amountPaise)}</b> · {(p.mode || '').toUpperCase()}{p.reference ? ` · ${p.reference}` : ''}</td></tr>
        <tr><td className="l">{L('Pending after this', 'இதற்குப் பின் நிலுவை')}</td><td className="l">{inr(a.pendingPaise)}</td></tr>
        <tr><td className="l">{L('Advance held', 'முன்பணம்')}</td><td className="l">{inr(a.deposit.heldPaise)}</td></tr>
      </tbody></table>
      <p className="sub" style={{ marginTop: 18 }}>{L('Received by', 'பெற்றவர்')}: {p.by}</p>
    </div>
  </div>;
}

function Agreements({ ctx }) {
  const { L } = ctx, nav = useNavigate(), [status, setStatus] = useState('active'), [adding, setAdding] = useState(false), [q, setQ] = useState('');
  const list = useAgreements(status, [status]);
  const props = useLoad(() => api('/property/properties'), []), renters = useLoad(() => api('/property/renters'), []);
  if (!list.data) return list.error ? <ErrorBox error={list.error} /> : <Loading />;
  const rows = list.data.agreements.filter(a => !q || `${a.property} ${a.propertyCode} ${a.renter} ${a.phone} ${a.agreementNo}`.toLowerCase().includes(q.toLowerCase()));
  return <>
    <FinHead title={L('Agreements', 'ஒப்பந்தங்கள்')} sub={L('Each property let to a renter: daily or monthly rent and maintenance, and the advance.', 'ஒவ்வொரு சொத்தும் வாடகைதாரருக்கு: தினசரி அல்லது மாதாந்திர வாடகை, முன்பணம்.')}>
      {canEdit(ctx) && <button className="btn pri" onClick={() => setAdding(x => !x)}>{L('+ New agreement', '+ புதிய ஒப்பந்தம்')}</button>}</FinHead>
    {adding && props.data && renters.data && <NewAgreement ctx={ctx} props={props.data.properties} renters={renters.data.renters} reload={{ properties: props.reload, renters: renters.reload }} onDone={a => { setAdding(false); nav('/property/agreements/' + a.id); }} />}
    <div className="row" style={{ gap: 8, margin: '8px 0', flexWrap: 'wrap' }}>
      {[['active', L('Active', 'நடப்பில்')], ['closed', L('Closed', 'முடிந்தவை')], ['all', L('All', 'அனைத்தும்')]].map(([k, t]) => <button key={k} className={'btn sm' + (status === k ? ' pri' : '')} onClick={() => setStatus(k)}>{t}</button>)}
      <input placeholder={L('Search property, renter, phone', 'தேடு')} value={q} onChange={e => setQ(e.target.value)} style={{ maxWidth: 300 }} />
    </div>
    <div className="panel"><div className="scroll"><table className="asprint">
      <thead><tr><th className="l">{L('Agreement', 'ஒப்பந்தம்')}</th><th className="l">{L('Property', 'சொத்து')}</th><th className="l">{L('Renter', 'வாடகைதாரர்')}</th><th className="l">{L('Rent', 'வாடகை')}</th><th className="num">{L('Pending', 'நிலுவை')}</th><th className="num">{L('Advance held', 'முன்பணம்')}</th><th className="l">{L('Status', 'நிலை')}</th></tr></thead>
      <tbody>{rows.map(a => <tr key={a.id} onClick={() => nav('/property/agreements/' + a.id)} style={{ cursor: 'pointer' }}>
        <td className="l"><b>{a.agreementNo}</b><br /><span className="sub">{L('from', 'முதல்')} {dateText(a.startDate)}{a.endDate ? ` · ${L('to', 'வரை')} ${dateText(a.endDate)}` : ''}</span></td>
        <td className="l">{[a.propertyCode, a.property].filter(Boolean).join(' · ')}</td><td className="l">{a.renter}{a.phone ? <><br /><span className="sub">{a.phone}</span></> : null}</td>
        <td className="l">{L(...CYCLE[a.cycle])} · {inr(a.rentPaise)}{a.maintenancePaise ? ` + ${inr(a.maintenancePaise)}` : ''}</td>
        <td className={'num' + (a.pendingPaise ? ' neg' : '')}>{a.pendingPaise ? inr(a.pendingPaise) : '—'}</td><td className="num">{inr(a.deposit.heldPaise)}</td>
        <td className="l">{a.status === 'active' ? L('Active', 'நடப்பில்') : L('Closed', 'முடிந்தது')}</td></tr>)}
        {!rows.length && <tr><td className="l" colSpan="7">{L('No agreements.', 'ஒப்பந்தங்கள் இல்லை.')}</td></tr>}</tbody>
    </table></div></div>
  </>;
}

function NewAgreement({ ctx, props, renters, reload, onDone }) {
  const { L } = ctx, [quick, setQuick] = useState(''), [qf, setQf] = useState({}), [qErr, setQErr] = useState(''), [qBusy, setQBusy] = useState(false), [f, setF] = useState({ propertyId: '', renterId: '', cycle: 'monthly', rent: '', maintenance: '', startDate: ctx.data.today, deposit: '', opening: '', openingDate: '', note: '' }), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const set = k => e => setF(v => ({ ...v, [k]: e.target.value }));
  const save = async e => { e.preventDefault(); setErr(''); setBusy(true); try { onDone(await api('/property/agreements', 'POST', f)); ctx.toast(L('Agreement made', 'ஒப்பந்தம் செய்யப்பட்டது')); } catch (x) { setErr(x.message); } setBusy(false); };
  // Add a property or a renter without leaving the agreement: saved in the masters, then picked here.
  const openQuick = k => { setQuick(k); setQErr(''); setQf(k === 'property' ? { code: '', name: '', kind: 'shop', building: '', address: '', note: '' } : { name: '', phone: '', address: '', idProof: '' }); };
  const setQ = k => e => setQf(v => ({ ...v, [k]: e.target.value }));
  const saveQuick = async e => {
    e.preventDefault(); e.stopPropagation(); setQErr(''); setQBusy(true);
    try {
      const made = await api(quick === 'property' ? '/property/properties' : '/property/renters', 'POST', qf);
      await reload[quick === 'property' ? 'properties' : 'renters']();
      setF(x => ({ ...x, [quick === 'property' ? 'propertyId' : 'renterId']: made.id }));
      ctx.toast(quick === 'property' ? L('Property added', 'சொத்து சேர்க்கப்பட்டது') : L('Renter added', 'வாடகைதாரர் சேர்க்கப்பட்டார்'));
      setQuick('');
    } catch (x) { setQErr(x.message); }
    setQBusy(false);
  };
  const add = k => <button type="button" className="btn sm" style={{ marginTop: 4 }} onClick={() => (quick === k ? setQuick('') : openQuick(k))}>{k === 'property' ? L('+ Add new property', '+ புதிய சொத்து') : L('+ Add new renter', '+ புதிய வாடகைதாரர்')}</button>;
  return <form className="panel grid g2" style={{ gap: 10 }} onSubmit={save}>
    <label className="field">{L('Property (vacant)', 'சொத்து (காலி)')}<SearchSelect value={f.propertyId} options={props.filter(p => p.active && !p.let).map(p => ({ value: p.id, label: [p.code, p.name, p.building].filter(Boolean).join(' · ') }))} onChange={v => setF(x => ({ ...x, propertyId: v }))} L={L} ariaLabel={L('Property', 'சொத்து')} />{add('property')}</label>
    <label className="field">{L('Renter', 'வாடகைதாரர்')}<SearchSelect value={f.renterId} options={renters.filter(r => r.active).map(r => ({ value: r.id, label: [r.renterNo, r.name, r.phone].filter(Boolean).join(' · ') }))} onChange={v => setF(x => ({ ...x, renterId: v }))} L={L} ariaLabel={L('Renter', 'வாடகைதாரர்')} />{add('renter')}</label>
    {quick && <div className="panel grid g2" style={{ gridColumn: '1 / -1', gap: 10 }} onKeyDown={e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') saveQuick(e); }}>
      <b style={{ gridColumn: '1 / -1' }}>{quick === 'property' ? L('New property', 'புதிய சொத்து') : L('New renter', 'புதிய வாடகைதாரர்')}</b>
      {quick === 'property' ? <>
        <label className="field">{L('Code (e.g. S12)', 'குறியீடு')}<input value={qf.code} onChange={setQ('code')} maxLength="20" /></label>
        <label className="field">{L('Name', 'பெயர்')}<input value={qf.name} onChange={setQ('name')} maxLength="80" /></label>
        <label className="field">{L('Type', 'வகை')}<select value={qf.kind} onChange={setQ('kind')}>{KINDS.map(([v, en, ta]) => <option key={v} value={v}>{L(en, ta)}</option>)}</select></label>
        <label className="field">{L('Building / area', 'கட்டிடம் / பகுதி')}<input value={qf.building} onChange={setQ('building')} maxLength="80" /></label>
      </> : <>
        <label className="field">{L('Name', 'பெயர்')}<input value={qf.name} onChange={setQ('name')} maxLength="80" /></label>
        <label className="field">{L('Phone', 'போன்')}<input value={qf.phone} onChange={setQ('phone')} maxLength="15" /></label>
        <label className="field">{L('ID proof (Aadhaar no…)', 'அடையாளச் சான்று')}<input value={qf.idProof} onChange={setQ('idProof')} maxLength="80" /></label>
        <label className="field">{L('Address', 'முகவரி')}<input value={qf.address} onChange={setQ('address')} maxLength="200" /></label>
      </>}
      {qErr && <div className="alert" role="alert" style={{ gridColumn: '1 / -1' }}>{qErr}</div>}
      <div className="acts" style={{ gridColumn: '1 / -1' }}><button type="button" className="btn pri" disabled={qBusy} onClick={saveQuick}>{L('Save and use here', 'சேமித்து இங்கே பயன்படுத்து')}</button><button type="button" className="btn ghost" onClick={() => setQuick('')}>{L('Cancel', 'ரத்து')}</button></div>
    </div>}
    <label className="field">{L('Rent is', 'வாடகை')}<select value={f.cycle} onChange={set('cycle')}><option value="monthly">{L('Monthly', 'மாதாந்திர')}</option><option value="daily">{L('Daily', 'தினசரி')}</option></select></label>
    <label className="field">{L('Start date (rent due from)', 'தொடக்க தேதி')}<input type="date" value={f.startDate} onChange={set('startDate')} /></label>
    <label className="field">{L(`Rent per ${f.cycle === 'daily' ? 'day' : 'month'} (₹)`, 'வாடகை (₹)')}<input inputMode="decimal" value={f.rent} onChange={set('rent')} /></label>
    <label className="field">{L(`Maintenance per ${f.cycle === 'daily' ? 'day' : 'month'} (₹)`, 'பராமரிப்பு (₹)')}<input inputMode="decimal" value={f.maintenance} onChange={set('maintenance')} placeholder="0" /></label>
    <label className="field">{L('Advance agreed (₹)', 'முன்பணம் (₹)')}<input inputMode="decimal" value={f.deposit} onChange={set('deposit')} placeholder="0" /></label>
    <label className="field">{L('Opening balance (rent pending before this system, ₹)', 'முந்தைய நிலுவை (₹)')}<input inputMode="decimal" value={f.opening} onChange={set('opening')} placeholder="0" /></label>
    <label className="field">{L('Pending since (optional)', 'முதல் நிலுவை (விருப்பம்)')}<input type="date" value={f.openingDate} max={f.startDate} onChange={set('openingDate')} /></label>
    <label className="field">{L('Note', 'குறிப்பு')}<input value={f.note} onChange={set('note')} maxLength="200" /></label>
    <p className="sub" style={{ gridColumn: '1 / -1' }}>{f.cycle === 'monthly' ? L('Monthly: rent and maintenance fall due on the same day each month as the start date.', 'மாதாந்திர: தொடக்க தேதியின் அதே நாளில் ஒவ்வொரு மாதமும்.') : L('Daily: rent and maintenance fall due every day from the start date.', 'தினசரி: தொடக்க தேதி முதல் ஒவ்வொரு நாளும்.')}
      {' '}{L('Add properties and renters in Masters.', 'சொத்துகள், வாடகைதாரர்களை முதன்மைப் பட்டியலில் சேர்க்கவும்.')}</p>
    {err && <div className="alert" role="alert" style={{ gridColumn: '1 / -1' }}>{err}</div>}
    <div className="acts" style={{ gridColumn: '1 / -1' }}><button className="btn pri" disabled={busy}>{L('Save agreement', 'ஒப்பந்தம் சேமி')}</button></div>
  </form>;
}

function AgreementDetail({ ctx, id }) {
  const { L } = ctx, { data, error, reload } = useLoad(() => api('/property/agreements/' + id), [id]);
  const [rev, setRev] = useState(null), [reason, setReason] = useState(''), [err, setErr] = useState(''), [rc, setRc] = useState(null), [ef, setEf] = useState(null), [eBusy, setEBusy] = useState(false), [pe, setPe] = useState(null);
  if (!data) return error ? <ErrorBox error={error} retry={reload} /> : <Loading />;
  const a = data.agreement, edit = canEdit(ctx) && a.status === 'active';
  // Edit the agreement: the advance agreed (collect it afterwards in Collect rent) and the note. Rent and maintenance stay as agreed.
  // The Super Admin can also correct terms typed wrongly (rent, maintenance, start date, daily/monthly), with a reason; only what changed is sent.
  const sa = isSuperAdmin(), terms0 = { rent: String(a.rentPaise / 100), maintenance: a.maintenancePaise ? String(a.maintenancePaise / 100) : '', startDate: a.startDate, cycle: a.cycle };
  const openEdit = () => { setErr(''); setEf({ deposit: a.deposit.agreedPaise ? String(a.deposit.agreedPaise / 100) : '', opening: a.openingPaise ? String(a.openingPaise / 100) : '', openingDate: a.openingDate || '', note: a.note || '', ...terms0, reason: '' }); };
  const termsChanged = ef ? Object.keys(terms0).filter(k => String(ef[k] || '') !== String(terms0[k] || '')) : [];
  const saveEdit = async e => { e.preventDefault(); setErr(''); setEBusy(true); const { rent, maintenance, startDate, cycle, reason: why, ...body } = ef; const t = { rent, maintenance: maintenance || '0', startDate, cycle };
    for (const k of termsChanged) body[k] = t[k]; if (termsChanged.length) body.reason = why;
    try { await api('/property/agreements/' + a.id, 'PUT', body); setEf(null); ctx.toast(L('Agreement saved', 'ஒப்பந்தம் சேமிக்கப்பட்டது')); reload(); } catch (x) { setErr(x.message); } setEBusy(false); };
  const reverse = async pid => { setErr(''); try { await api(`/property/payments/${pid}/reverse`, 'POST', { reason }); setRev(null); setReason(''); reload(); } catch (x) { setErr(x.message); } };
  // Correct a receipt (rent saved as advance, wrong amount, date or mode): the receipt number stays and the change is recorded.
  const editPay = p => { setErr(''); setRev(null); setPe({ id: p.id, receiptNo: p.receiptNo, kind: p.kind, amount: String(p.amountPaise / 100), mode: p.mode || 'cash', date: p.date, reference: p.reference || '', note: p.note || '', reason: '' }); };
  const savePay = async e => { e.preventDefault(); setErr(''); setEBusy(true); const { id: pid, receiptNo, ...body } = pe; try { await api('/property/payments/' + pid, 'PUT', body); setPe(null); ctx.toast(L(`${receiptNo} corrected`, `${receiptNo} திருத்தப்பட்டது`)); reload(); } catch (x) { setErr(x.message); } setEBusy(false); };
  const setP = k => e => setPe(v => ({ ...v, [k]: e.target.value }));
  const reopen = async () => { const r = window.prompt(L('Reason for undoing the move-out (min 5 letters)', 'காரணம்')); if (!r) return; try { await api(`/property/agreements/${a.id}/reopen`, 'POST', { reason: r }); reload(); } catch (x) { setErr(x.message); } };
  return <>
    <BackLink backLabel={L('‹ Back', '‹ பின்செல்')} className="fback" to="/property/agreements">‹ {L('Agreements', 'ஒப்பந்தங்கள்')}</BackLink>
    <FinHead title={`${a.agreementNo} · ${a.property}`} sub={`${a.renter}${a.phone ? ' · ' + a.phone : ''} · ${L(...CYCLE[a.cycle])} ${inr(a.rentPaise)}${a.maintenancePaise ? ` + ${L('maintenance', 'பராமரிப்பு')} ${inr(a.maintenancePaise)}` : ''} · ${L('from', 'முதல்')} ${dateText(a.startDate)}${a.endDate ? ` ${L('to', 'வரை')} ${dateText(a.endDate)}` : ''}`}>
      {edit && <Link className="btn pri collect" to={'/property/collect?a=' + a.id}>{L('Collect', 'வசூல்')}</Link>}
      {edit && <button className="btn" onClick={() => (ef ? setEf(null) : openEdit())}>{L('Edit agreement', 'ஒப்பந்தத்தைத் திருத்து')}</button>}
      <Link className="btn" to={`/property/statement?agreement=${a.id}&from=${a.startDate}`}>{L('Statement', 'கணக்கு அறிக்கை')}</Link>
      {a.status === 'closed' && isSuperAdmin() && <button className="btn ghost" onClick={reopen}>{L('Undo move-out', 'வெளியேற்றத்தை ரத்து செய்')}</button>}</FinHead>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: 10 }}>
      <Fig label={L('Due so far', 'இதுவரை வர வேண்டியது')} value={inr(a.duePaise)} /><Fig label={L('Paid', 'செலுத்தியது')} value={inr(a.paidPaise)} tone="pos" />
      <Fig label={L('Pending', 'நிலுவை')} value={inr(a.pendingPaise)} tone={a.pendingPaise ? 'neg' : ''} sub={a.pendingCount ? `${a.pendingCount} ${a.cycle === 'daily' ? L('days', 'நாள்') : L('months', 'மாதம்')}` : ''} />
      <Fig label={L('Advance agreed / received', 'முன்பணம்')} value={`${inr(a.deposit.agreedPaise)} / ${inr(a.deposit.receivedPaise)}`} /><Fig label={L('Advance held', 'முன்பணம் உள்ளது')} value={inr(a.deposit.heldPaise)} />
    </div>
    {ef && <form className="panel grid g2" style={{ gap: 10 }} onSubmit={saveEdit}>
      {sa && <>
        <h4 style={{ gridColumn: '1 / -1', margin: 0 }}>{L('Correct the terms (Super Admin, if typed wrongly)', 'தவறாக உள்ளிட்டதைத் திருத்து (சூப்பர் அட்மின்)')}</h4>
        <label className="field">{L('Rent (₹)', 'வாடகை (₹)')}<input inputMode="decimal" value={ef.rent} onChange={e => setEf(v => ({ ...v, rent: e.target.value }))} /></label>
        <label className="field">{L('Maintenance (₹)', 'பராமரிப்பு (₹)')}<input inputMode="decimal" value={ef.maintenance} onChange={e => setEf(v => ({ ...v, maintenance: e.target.value }))} placeholder="0" /></label>
        <label className="field">{L('Start date', 'தொடக்க தேதி')}<input type="date" value={ef.startDate} onChange={e => setEf(v => ({ ...v, startDate: e.target.value }))} /></label>
        <div className="field"><span>{L('Rent is', 'வாடகை')}</span><div className="row" style={{ gap: 8 }}>{[['monthly', L('Monthly', 'மாதம்')], ['daily', L('Daily', 'தினசரி')]].map(([k, t]) => <button type="button" key={k} className="btn choice" aria-pressed={ef.cycle === k} onClick={() => setEf(v => ({ ...v, cycle: k }))}>{t}</button>)}</div></div>
        {termsChanged.length > 0 && <label className="field" style={{ gridColumn: '1 / -1' }}>{L('Reason for the correction (5+ letters)', 'திருத்தத்தின் காரணம்')}<input value={ef.reason} onChange={e => setEf(v => ({ ...v, reason: e.target.value }))} maxLength="200" placeholder={L('e.g. Rent typed wrongly', 'எ.கா. வாடகை தவறாக உள்ளிடப்பட்டது')} /></label>}
        {termsChanged.length > 0 && <p className="sub" style={{ gridColumn: '1 / -1' }}>{L('Every due is worked out again from the corrected terms. Receipts stay as they are. For a real rent increase from a later date, make a new agreement.', 'திருத்திய விவரத்தில் அனைத்து நிலுவையும் மீண்டும் கணக்கிடப்படும்.')}</p>}
      </>}
      <label className="field">{L('Advance agreed (₹)', 'முன்பணம் (₹)')}<input inputMode="decimal" value={ef.deposit} onChange={e => setEf(v => ({ ...v, deposit: e.target.value }))} placeholder="0" /></label>
      <label className="field">{L('Opening balance (rent pending before this system, ₹)', 'முந்தைய நிலுவை (₹)')}<input inputMode="decimal" value={ef.opening} onChange={e => setEf(v => ({ ...v, opening: e.target.value }))} placeholder="0" /></label>
      <label className="field">{L('Pending since (optional)', 'முதல் நிலுவை (விருப்பம்)')}<input type="date" value={ef.openingDate} max={a.startDate} onChange={e => setEf(v => ({ ...v, openingDate: e.target.value }))} /></label>
      <label className="field">{L('Note', 'குறிப்பு')}<input value={ef.note} onChange={e => setEf(v => ({ ...v, note: e.target.value }))} maxLength="200" /></label>
      <p className="sub" style={{ gridColumn: '1 / -1' }}>{L(`Received so far ${inr(a.deposit.receivedPaise)}. Collect the advance in Collect rent → Advance (deposit). The opening balance is rent already pending before this system was used: it is added to the pending and rent collected does not reduce it (change the amount here when it is settled). ${sa ? '' : 'Rent and maintenance stay as agreed (only the Super Admin can correct them).'}`, `இதுவரை பெற்றது ${inr(a.deposit.receivedPaise)}.`)}</p>
      <div className="acts" style={{ gridColumn: '1 / -1' }}><button className="btn pri" disabled={eBusy || (termsChanged.length > 0 && ef.reason.trim().length < 5)}>{L('Save', 'சேமி')}</button><button type="button" className="btn ghost" onClick={() => setEf(null)}>{L('Cancel', 'ரத்து')}</button></div>
    </form>}
    {err && <div className="alert" role="alert">{err}</div>}
    {a.settlement && <div className="panel"><h3>{L('Move-out settlement', 'வெளியேற்ற தீர்வு')} · {dateText(a.settlement.date)}</h3>
      <table className="asprint"><tbody>{[[L('Advance held', 'முன்பணம்'), a.settlement.heldPaise], [L('Pending dues', 'நிலுவை'), a.settlement.pendingPaise], [L('Damages', 'சேதம்'), a.settlement.damagesPaise], [L('Used for dues', 'நிலுவைக்கு கழித்தது'), a.settlement.adjustedPaise],
        [L('Used for damages', 'சேதத்துக்கு கழித்தது'), a.settlement.damagesFromDepositPaise], [L('Refunded', 'திருப்பியது'), a.settlement.refundPaise], [L('Rent paid ahead returned', 'முன்கூட்டிய வாடகை'), a.settlement.advancePaise], [L('Still owes', 'இன்னும் தர வேண்டியது'), a.settlement.owesPaise]]
        .map(([k, v]) => <tr key={k}><td className="l">{k}</td><td className="num">{inr(v || 0)}</td></tr>)}</tbody></table>{a.settlement.note && <p className="sub">{a.settlement.note}</p>}</div>}
    {edit && <MoveOut ctx={ctx} a={a} onDone={reload} />}
    <div className="panel"><h3>{L('Payments', 'பணம்')}</h3>{!data.payments.length ? <p className="note">{L('No payments yet.', 'இன்னும் இல்லை.')}</p> : <div className="scroll"><table className="asprint">
      <thead><tr><th className="l">{L('Receipt', 'ரசீது')}</th><th className="l">{L('Date', 'தேதி')}</th><th className="l">{L('For', 'எதற்கு')}</th><th className="l">{L('Mode', 'முறை')}</th><th className="num">{L('Amount', 'தொகை')}</th><th /></tr></thead>
      <tbody>{data.payments.map(p => <tr key={p.id} style={p.status === 'reversed' ? { opacity: 0.5, textDecoration: 'line-through' } : undefined}>
        <td className="l">{p.receiptNo || '—'}</td><td className="l">{dateText(p.date)}</td><td className="l">{L(...(PAY_KIND[p.kind] || [p.kind, p.kind]))}{p.note ? <span className="sub"> · {p.note}</span> : null}{p.status === 'reversed' ? <span className="sub"> · {p.reverseReason}</span> : null}{p.edits && p.edits.length ? <span className="sub" title={p.edits.map(x => `${x.at.slice(0, 10)} ${x.by}: ${x.reason}`).join('\n')}> · {L('corrected', 'திருத்தப்பட்டது')}</span> : null}</td>
        <td className="l">{(p.mode || '').toUpperCase()}</td><td className="num">{inr(p.amountPaise)}</td>
        <td className="r">{p.status === 'posted' && p.receiptNo && <button className="btn sm" onClick={() => setRc(p.id)}>{L('Receipt', 'ரசீது')}</button>}
          {edit && p.status === 'posted' && ['rent', 'deposit'].includes(p.kind) && (rev === p.id ? <span className="row" style={{ gap: 4 }}><input value={reason} onChange={e => setReason(e.target.value)} placeholder={L('Reason (5+ letters)', 'காரணம்')} style={{ width: '10em' }} /><button className="btn sm" disabled={reason.trim().length < 5} onClick={() => reverse(p.id)}>{L('Reverse', 'ரத்து')}</button></span>
            : <><button className="btn sm" onClick={() => editPay(p)}>{L('Edit', 'திருத்து')}</button><button className="btn sm ghost" onClick={() => { setPe(null); setRev(p.id); setReason(''); }}>{L('Reverse', 'ரத்து')}</button></>)}</td></tr>)}</tbody></table></div>}
      {pe && <form className="grid g2" style={{ gap: 10, marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--line)' }} onSubmit={savePay}>
        <h4 style={{ gridColumn: '1 / -1', margin: 0 }}>{L(`Correct receipt ${pe.receiptNo}`, `ரசீது ${pe.receiptNo} திருத்தம்`)}</h4>
        <div className="field" style={{ gridColumn: '1 / -1' }}><span>{L('For', 'எதற்கு')}</span><div className="row" style={{ gap: 8 }}>{[['rent', L('Rent and maintenance', 'வாடகை மற்றும் பராமரிப்பு')], ['deposit', L('Advance (deposit)', 'முன்பணம்')]].map(([k, t]) => <button type="button" key={k} className="btn choice" aria-pressed={pe.kind === k} onClick={() => setPe(v => ({ ...v, kind: k }))}>{t}</button>)}</div></div>
        <label className="field">{L('Amount (₹)', 'தொகை (₹)')}<input inputMode="decimal" value={pe.amount} onChange={setP('amount')} /></label>
        <label className="field">{L('Date', 'தேதி')}<input type="date" value={pe.date} min={a.startDate} max={ctx.data.today} onChange={setP('date')} /></label>
        <div className="field" style={{ gridColumn: '1 / -1' }}><span>{L('Paid by', 'செலுத்தும் முறை')}</span><div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>{MODES.map(([v, en, ta]) => <button type="button" key={v} className="btn choice" aria-pressed={pe.mode === v} onClick={() => setPe(x => ({ ...x, mode: v }))}>{L(en, ta)}</button>)}</div></div>
        <label className="field">{L('Reference', 'குறிப்பு எண்')}<input value={pe.reference} onChange={setP('reference')} maxLength="80" /></label>
        <label className="field">{L('Note', 'குறிப்பு')}<input value={pe.note} onChange={setP('note')} maxLength="200" /></label>
        <label className="field" style={{ gridColumn: '1 / -1' }}>{L('Reason for the correction (5+ letters)', 'திருத்தத்தின் காரணம்')}<input value={pe.reason} onChange={setP('reason')} maxLength="200" placeholder={L('e.g. It was rent, not advance', 'எ.கா. இது வாடகை, முன்பணம் அல்ல')} /></label>
        <p className="sub" style={{ gridColumn: '1 / -1' }}>{L('The receipt number stays the same. Rent pays the oldest dues first; Advance adds to the advance held. What it was before is kept in the audit log.', 'ரசீது எண் மாறாது. பழைய விவரம் தணிக்கைப் பதிவில் இருக்கும்.')}</p>
        <div className="acts" style={{ gridColumn: '1 / -1' }}><button className="btn pri" disabled={eBusy || pe.reason.trim().length < 5 || !pe.amount}>{L('Save correction', 'திருத்தத்தைச் சேமி')}</button><button type="button" className="btn ghost" onClick={() => setPe(null)}>{L('Cancel', 'ரத்து')}</button></div>
      </form>}
      {rc && <Receipt ctx={ctx} id={rc} onClose={() => setRc(null)} />}</div>
    <div className="panel"><h3>{L('Dues', 'வர வேண்டியவை')}</h3><div className="scroll"><table className="asprint">
      <thead><tr><th className="l">{a.cycle === 'daily' ? L('Day', 'நாள்') : L('Month', 'மாதம்')}</th><th className="l">{L('Due on', 'தேதி')}</th><th className="num">{L('Rent', 'வாடகை')}</th><th className="num">{L('Maintenance', 'பராமரிப்பு')}</th><th className="num">{L('Paid', 'செலுத்தியது')}</th><th className="num">{L('Pending', 'நிலுவை')}</th></tr></thead>
      <tbody>{data.periods.slice(0, 120).map(r => <tr key={r.key}><td className="l">{r.label}</td><td className="l">{dateText(r.dueDate)}</td><td className="num">{inr(r.rentPaise)}</td><td className="num">{r.maintenancePaise ? inr(r.maintenancePaise) : ''}</td>
        <td className="num pos">{r.paidPaise ? inr(r.paidPaise) : ''}</td><td className={'num' + (r.pendingPaise ? ' neg' : '')}>{r.pendingPaise ? inr(r.pendingPaise) : '—'}</td></tr>)}</tbody></table></div></div>
  </>;
}

function MoveOut({ ctx, a, onDone }) {
  const { L } = ctx, [open, setOpen] = useState(false), [f, setF] = useState({ date: ctx.data.today, damages: '', mode: 'cash', note: '' }), [prev, setPrev] = useState(null), [err, setErr] = useState('');
  useEffect(() => { if (!open) return; const t = setTimeout(() => api(`/property/agreements/${a.id}/settlement?date=${f.date}&damages=${encodeURIComponent(f.damages || '0')}`).then(setPrev).catch(e => setErr(e.message)), 250); return () => clearTimeout(t); }, [open, f.date, f.damages, a.id]);
  const set = k => e => setF(v => ({ ...v, [k]: e.target.value }));
  const close = async () => { setErr(''); if (!window.confirm(L('Close this agreement and settle the advance?', 'ஒப்பந்தத்தை முடித்து முன்பணத்தைத் தீர்க்கவா?'))) return; try { await api(`/property/agreements/${a.id}/close`, 'POST', f); onDone(); } catch (x) { setErr(x.message); } };
  if (!open) return <div className="panel"><button className="btn" onClick={() => setOpen(true)}>{L('Renter moving out: settle the advance', 'வெளியேற்றம்: முன்பணம் தீர்வு')}</button></div>;
  return <div className="panel"><h3>{L('Move-out', 'வெளியேற்றம்')}</h3>
    <div className="grid g2" style={{ gap: 10 }}>
      <label className="field">{L('Last day let', 'கடைசி நாள்')}<input type="date" value={f.date} max={ctx.data.today} onChange={set('date')} /></label>
      <label className="field">{L('Damages (₹)', 'சேதம் (₹)')}<input inputMode="decimal" value={f.damages} onChange={set('damages')} placeholder="0" /></label>
      <label className="field">{L('Refund paid by', 'திருப்பும் முறை')}<select value={f.mode} onChange={set('mode')}>{MODES.map(([v, en, ta]) => <option key={v} value={v}>{L(en, ta)}</option>)}</select></label>
      <label className="field">{L('Note (damages…)', 'குறிப்பு')}<input value={f.note} onChange={set('note')} maxLength="200" /></label>
    </div>
    {prev && <table className="asprint" style={{ marginTop: 8 }}><tbody>{[[L('Advance held', 'முன்பணம்'), prev.heldPaise], [L('Pending dues to the last day', 'நிலுவை'), prev.pendingPaise], [L('Damages', 'சேதம்'), prev.damagesPaise],
      [L('Taken from the advance', 'முன்பணத்தில் கழிப்பு'), prev.adjustedPaise + prev.damagesFromDepositPaise], [L('Refund to the renter', 'திருப்பித் தர வேண்டியது'), prev.refundPaise + prev.advancePaise], [L('Renter still owes', 'இன்னும் தர வேண்டியது'), prev.owesPaise]]
      .map(([k, v]) => <tr key={k}><td className="l">{k}</td><td className="num"><b>{inr(v)}</b></td></tr>)}</tbody></table>}
    {err && <div className="alert" role="alert">{err}</div>}
    <div className="acts"><button className="btn pri" onClick={close}>{L('Close agreement and settle', 'முடித்து தீர்')}</button><button className="btn ghost" onClick={() => setOpen(false)}>{L('Cancel', 'ரத்து')}</button></div>
  </div>;
}

function Expenses({ ctx }) {
  const { L } = ctx, t = ctx.data.today, [range, setRange] = useSticky('prop-range', { from: t.slice(0, 8) + '01', to: t });
  const list = useLoad(() => api(`/property/expenses?from=${range.from}&to=${range.to}`), [range.from, range.to]), props = useLoad(() => api('/property/properties'), []);
  const [f, setF] = useState({ propertyId: '', category: 'Repair', amount: '', mode: 'cash', date: t, paidTo: '', note: '' }), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  if (!list.data || !props.data) return list.error ? <ErrorBox error={list.error} /> : <Loading />;
  const set = k => e => setF(v => ({ ...v, [k]: e.target.value }));
  const save = async e => { e.preventDefault(); setErr(''); setBusy(true); try { await api('/property/expenses', 'POST', f); setF(v => ({ ...v, amount: '', paidTo: '', note: '' })); list.reload(); ctx.toast(L('Saved', 'சேமிக்கப்பட்டது')); } catch (x) { setErr(x.message); } setBusy(false); };
  const reverse = async x => { const r = window.prompt(L('Reason (min 5 letters)', 'காரணம்')); if (!r) return; try { await api(`/property/expenses/${x.id}/reverse`, 'POST', { reason: r }); list.reload(); } catch (e2) { setErr(e2.message); } };
  return <>
    <FinHead title={L('Repairs & maintenance', 'பழுது & பராமரிப்பு')} sub={L('Money spent on the properties: repairs, painting, plumbing, electrical, tax…', 'சொத்துகளுக்கான செலவு: பழுது, வர்ணம், குழாய், மின்சாரம், வரி…')} />
    {canEdit(ctx) && <form className="panel grid g2" style={{ gap: 10 }} onSubmit={save}>
      <label className="field">{L('Property', 'சொத்து')}<SearchSelect value={f.propertyId} options={props.data.properties.map(p => ({ value: p.id, label: [p.code, p.name].filter(Boolean).join(' · ') }))} onChange={v => setF(x => ({ ...x, propertyId: v }))} L={L} ariaLabel={L('Property', 'சொத்து')} /></label>
      <label className="field">{L('For', 'எதற்கு')}<input list="prop-cats" value={f.category} onChange={set('category')} maxLength="40" /><datalist id="prop-cats">{['Repair', 'Painting', 'Plumbing', 'Electrical', 'Cleaning', 'Property tax', 'Water', 'Other'].map(c => <option key={c} value={c} />)}</datalist></label>
      <label className="field">{L('Amount (₹)', 'தொகை (₹)')}<input inputMode="decimal" value={f.amount} onChange={set('amount')} /></label>
      <label className="field">{L('Paid by', 'முறை')}<select value={f.mode} onChange={set('mode')}>{MODES.map(([v, en, ta]) => <option key={v} value={v}>{L(en, ta)}</option>)}</select></label>
      <label className="field">{L('Date', 'தேதி')}<input type="date" value={f.date} max={t} onChange={set('date')} /></label>
      <label className="field">{L('Paid to', 'யாருக்கு')}<input value={f.paidTo} onChange={set('paidTo')} maxLength="80" /></label>
      <label className="field" style={{ gridColumn: '1 / -1' }}>{L('Note', 'குறிப்பு')}<input value={f.note} onChange={set('note')} maxLength="200" /></label>
      {err && <div className="alert" role="alert" style={{ gridColumn: '1 / -1' }}>{err}</div>}
      <div className="acts" style={{ gridColumn: '1 / -1' }}><button className="btn pri" disabled={busy || !f.propertyId || !f.amount}>{L('Save expense', 'செலவு சேமி')}</button></div></form>}
    <div className="panel"><div className="row" style={{ gap: 8, marginBottom: 8 }}><label className="field">{L('From', 'முதல்')}<input type="date" value={range.from} onChange={e => setRange(r => ({ ...r, from: e.target.value }))} /></label><label className="field">{L('To', 'வரை')}<input type="date" value={range.to} onChange={e => setRange(r => ({ ...r, to: e.target.value }))} /></label></div>
      <div className="scroll"><table className="asprint"><thead><tr><th className="l">{L('No.', 'எண்')}</th><th className="l">{L('Date', 'தேதி')}</th><th className="l">{L('Property', 'சொத்து')}</th><th className="l">{L('For', 'எதற்கு')}</th><th className="l">{L('Paid to', 'யாருக்கு')}</th><th className="num">{L('Amount', 'தொகை')}</th><th /></tr></thead>
        <tbody>{list.data.expenses.map(x => <tr key={x.id} style={x.status === 'reversed' ? { opacity: 0.5, textDecoration: 'line-through' } : undefined}><td className="l">{x.no}</td><td className="l">{dateText(x.date)}</td><td className="l">{x.property}</td><td className="l">{x.category}{x.note ? <span className="sub"> · {x.note}</span> : null}</td><td className="l">{x.paidTo}</td><td className="num">{inr(x.amountPaise)}</td>
          <td className="r">{canEdit(ctx) && x.status === 'posted' && <button className="btn sm ghost" onClick={() => reverse(x)}>{L('Reverse', 'ரத்து')}</button>}</td></tr>)}
          {!list.data.expenses.length && <tr><td className="l" colSpan="7">{L('No expenses in these dates.', 'செலவுகள் இல்லை.')}</td></tr>}</tbody>
        <tfoot><tr><th className="l" colSpan="5">{L('TOTAL', 'மொத்தம்')}</th><th className="num">{inr(list.data.totals.amountPaise)}</th><th /></tr></tfoot></table></div></div>
  </>;
}

function Properties({ ctx }) {
  const { L } = ctx, list = useLoad(() => api('/property/properties'), []), [f, setF] = useState(null), [err, setErr] = useState(''), [show, setShow] = useState('active'), [msg, setMsg] = useState('');
  if (!list.data) return list.error ? <ErrorBox error={list.error} /> : <Loading />;
  const save = async e => { e.preventDefault(); setErr(''); try { if (f.id) await api('/property/properties/' + f.id, 'PUT', f); else await api('/property/properties', 'POST', f); setF(null); list.reload(); } catch (x) { setErr(x.message); } };
  const set = k => e => setF(v => ({ ...v, [k]: e.target.value }));
  const toggle = async p => { setMsg(''); try { await api('/property/properties/' + p.id, 'PUT', { ...p, active: !p.active }); list.reload(); } catch (x) { setMsg(x.message); } };
  const rows = list.data.properties.filter(p => show === 'all' || (show === 'active') === p.active);
  return <>
    <FinHead title={L('Properties', 'சொத்துகள்')} sub={L('Shops, houses and other places we let.', 'கடைகள், வீடுகள் மற்றும் பிற.')}>{canEdit(ctx) && <button className="btn pri" onClick={() => setF({ code: '', name: '', kind: 'shop', building: '', address: '', note: '' })}>{L('+ Add property', '+ சொத்து சேர்')}</button>}</FinHead>
    {f && <form className="panel grid g2" style={{ gap: 10 }} onSubmit={save}>
      <label className="field">{L('Code (e.g. S12)', 'குறியீடு')}<input value={f.code} onChange={set('code')} maxLength="20" /></label>
      <label className="field">{L('Name', 'பெயர்')}<input value={f.name} onChange={set('name')} maxLength="80" /></label>
      <label className="field">{L('Type', 'வகை')}<select value={f.kind} onChange={set('kind')}>{KINDS.map(([v, en, ta]) => <option key={v} value={v}>{L(en, ta)}</option>)}</select></label>
      <label className="field">{L('Building / area', 'கட்டிடம் / பகுதி')}<input value={f.building} onChange={set('building')} maxLength="80" /></label>
      <label className="field" style={{ gridColumn: '1 / -1' }}>{L('Address', 'முகவரி')}<input value={f.address} onChange={set('address')} maxLength="200" /></label>
      {err && <div className="alert" role="alert" style={{ gridColumn: '1 / -1' }}>{err}</div>}
      <div className="acts" style={{ gridColumn: '1 / -1' }}><button className="btn pri">{L('Save', 'சேமி')}</button><button type="button" className="btn ghost" onClick={() => setF(null)}>{L('Cancel', 'ரத்து')}</button></div></form>}
    <div className="row" style={{ gap: 8, margin: '8px 0', flexWrap: 'wrap' }}>{[['active', L('Active', 'நடப்பில்')], ['inactive', L('Inactive', 'நிறுத்தியவை')], ['all', L('All', 'அனைத்தும்')]].map(([k, t]) => <button key={k} className={'btn sm' + (show === k ? ' pri' : '')} onClick={() => setShow(k)}>{t}</button>)}</div>
    {msg && <div className="alert" role="alert">{msg}</div>}
    <div className="panel"><div className="scroll"><table className="asprint"><thead><tr><th className="l">{L('Code', 'குறியீடு')}</th><th className="l">{L('Property', 'சொத்து')}</th><th className="l">{L('Type', 'வகை')}</th><th className="l">{L('Building', 'கட்டிடம்')}</th><th className="l">{L('Let to', 'வாடகைதாரர்')}</th><th className="num">{L('Rent', 'வாடகை')}</th><th className="num">{L('Advance held', 'முன்பணம்')}</th><th /></tr></thead>
      <tbody>{rows.map(p => <tr key={p.id} style={p.active ? undefined : { opacity: 0.6 }}><td className="l"><b>{p.code}</b>{!p.active && <> <span className="sub">({L('inactive', 'நிறுத்தப்பட்டது')})</span></>}</td><td className="l">{p.name}</td><td className="l">{L(...(KINDS.find(k => k[0] === p.kind) || ['', p.kind, p.kind]).slice(1))}</td><td className="l">{p.building}</td>
        <td className="l">{p.let ? <Link to={'/property/agreements/' + p.agreementId}>{p.renter}</Link> : <span className="sub">{L('Vacant', 'காலி')}</span>}</td><td className="num">{p.let ? `${inr(p.rentPaise)} / ${p.cycle === 'daily' ? L('day', 'நாள்') : L('month', 'மாதம்')}` : ''}</td><td className="num">{p.let ? inr(p.advanceHeldPaise || 0) : ''}</td>
        <td className="r">{canEdit(ctx) && <><button className="btn sm" onClick={() => setF({ ...p })}>{L('Edit', 'திருத்து')}</button>{' '}<button className="btn sm" onClick={() => toggle(p)}>{p.active ? L('Make inactive', 'நிறுத்து') : L('Make active', 'செயல்படுத்து')}</button></>}</td></tr>)}
        {!rows.length && <tr><td className="l" colSpan="8">{list.data.properties.length ? L('None in this list.', 'இந்தப் பட்டியலில் இல்லை.') : L('No properties yet.', 'சொத்துகள் இல்லை.')}</td></tr>}</tbody></table></div></div>
  </>;
}

function Renters({ ctx }) {
  const { L } = ctx, list = useLoad(() => api('/property/renters'), []), [f, setF] = useState(null), [err, setErr] = useState(''), [q, setQ] = useState(''), [show, setShow] = useState('active'), [msg, setMsg] = useState('');
  if (!list.data) return list.error ? <ErrorBox error={list.error} /> : <Loading />;
  const save = async e => { e.preventDefault(); setErr(''); try { if (f.id) await api('/property/renters/' + f.id, 'PUT', f); else await api('/property/renters', 'POST', f); setF(null); list.reload(); } catch (x) { setErr(x.message); } };
  const set = k => e => setF(v => ({ ...v, [k]: e.target.value }));
  const toggle = async r => { setMsg(''); try { await api('/property/renters/' + r.id, 'PUT', { ...r, active: !(r.active !== false) }); list.reload(); } catch (x) { setMsg(x.message); } };
  const rows = list.data.renters.filter(r => (show === 'all' || (show === 'active') === (r.active !== false)) && (!q || `${r.name} ${r.phone} ${r.renterNo}`.toLowerCase().includes(q.toLowerCase())));
  return <>
    <FinHead title={L('Renters', 'வாடகைதாரர்கள்')} sub={L('The people and businesses renting our properties.', 'நமது சொத்துகளை வாடகைக்கு எடுத்தவர்கள்.')}>{canEdit(ctx) && <button className="btn pri" onClick={() => setF({ name: '', phone: '', address: '', idProof: '', note: '' })}>{L('+ Add renter', '+ வாடகைதாரர் சேர்')}</button>}</FinHead>
    {f && <form className="panel grid g2" style={{ gap: 10 }} onSubmit={save}>
      <label className="field">{L('Name', 'பெயர்')}<input value={f.name} onChange={set('name')} maxLength="80" /></label>
      <label className="field">{L('Phone', 'போன்')}<input value={f.phone} onChange={set('phone')} maxLength="15" /></label>
      <label className="field">{L('ID proof (Aadhaar no…)', 'அடையாளச் சான்று')}<input value={f.idProof} onChange={set('idProof')} maxLength="80" /></label>
      <label className="field">{L('Address', 'முகவரி')}<input value={f.address} onChange={set('address')} maxLength="200" /></label>
      {err && <div className="alert" role="alert" style={{ gridColumn: '1 / -1' }}>{err}</div>}
      <div className="acts" style={{ gridColumn: '1 / -1' }}><button className="btn pri">{L('Save', 'சேமி')}</button><button type="button" className="btn ghost" onClick={() => setF(null)}>{L('Cancel', 'ரத்து')}</button></div></form>}
    <div className="row" style={{ gap: 8, margin: '8px 0', flexWrap: 'wrap' }}>{[['active', L('Active', 'நடப்பில்')], ['inactive', L('Inactive', 'நிறுத்தியவை')], ['all', L('All', 'அனைத்தும்')]].map(([k, t]) => <button key={k} className={'btn sm' + (show === k ? ' pri' : '')} onClick={() => setShow(k)}>{t}</button>)}</div>
    {msg && <div className="alert" role="alert">{msg}</div>}
    <input placeholder={L('Search name or phone', 'தேடு')} value={q} onChange={e => setQ(e.target.value)} style={{ maxWidth: 300, margin: '8px 0' }} />
    <div className="panel"><div className="scroll"><table className="asprint"><thead><tr><th className="l">{L('No.', 'எண்')}</th><th className="l">{L('Name', 'பெயர்')}</th><th className="l">{L('Phone', 'போன்')}</th><th className="l">{L('ID proof', 'அடையாளம்')}</th><th className="num">{L('Active agreements', 'நடப்பு ஒப்பந்தங்கள்')}</th><th /></tr></thead>
      <tbody>{rows.map(r => <tr key={r.id}><td className="l" style={r.active === false ? { opacity: 0.6 } : undefined}>{r.renterNo}{r.active === false && <> <span className="sub">({L('inactive', 'நிறுத்தப்பட்டது')})</span></>}</td><td className="l"><b>{r.name}</b>{r.address ? <><br /><span className="sub">{r.address}</span></> : null}</td><td className="l">{r.phone}</td><td className="l">{r.idProof}</td><td className="num">{r.agreements || ''}</td>
        <td className="r">{canEdit(ctx) && <><button className="btn sm" onClick={() => setF({ ...r })}>{L('Edit', 'திருத்து')}</button>{' '}<button className="btn sm" onClick={() => toggle(r)}>{r.active !== false ? L('Make inactive', 'நிறுத்து') : L('Make active', 'செயல்படுத்து')}</button></>}</td></tr>)}
        {!rows.length && <tr><td className="l" colSpan="6">{L('No renters yet.', 'வாடகைதாரர்கள் இல்லை.')}</td></tr>}</tbody></table></div></div>
  </>;
}

// Any report: the server gives { title, columns: [{ key, label, type }], rows, totals }; dates, filters, Print / PDF / Excel.
function Report({ ctx, report }) {
  const { L } = ctx, t = ctx.data.today, [sp, setSp] = useSearchParams();
  const f = { from: sp.get('from') || t.slice(0, 8) + '01', to: sp.get('to') || t, date: sp.get('date') || t, agreementId: sp.get('agreement') || '', status: sp.get('status') || '', cycle: sp.get('cycle') || '' };
  const set = (k, v) => { const n = new URLSearchParams(sp); if (v) n.set(k, v); else n.delete(k); setSp(n, { replace: true }); };
  const ags = useAgreements('all', []);
  const qs = `from=${f.from}&to=${f.to}&date=${f.date}&agreementId=${f.agreementId}&status=${f.status}&cycle=${f.cycle}`;
  const { data: r, error } = useLoad(() => api(`/property/reports/${report}?${qs}`), [report, qs]);
  const dated = !['pending', 'deposits'].includes(report);
  const table = useMemo(() => r && ({ title: r.title, subtitle: dated ? `${dateText(r.from)} to ${dateText(r.to)}` : '', columns: r.columns.map(c => ({ label: c.label, money: c.type === 'money', num: c.type === 'num' })),
    rows: r.rows.map(x => r.columns.map(c => (c.type === 'date' ? dateText(x[c.key]) : x[c.key] ?? ''))), foot: r.columns.map((c, i) => (i === 0 ? 'TOTAL' : r.totals[c.key] ?? '')) }), [r, dated]);
  return <>
    <FinHead title={r ? r.title : L('Report', 'அறிக்கை')} sub={r && dated ? `${dateText(r.from)} – ${dateText(r.to)}` : ''} />
    <div className="panel" style={{ display: 'flex', flexDirection: 'row', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'flex-start' }}>
      {dated && <><label className="field">{L('From', 'முதல்')}<input type="date" value={f.from} onChange={e => set('from', e.target.value)} /></label><label className="field">{L('To', 'வரை')}<input type="date" value={f.to} max={t} onChange={e => set('to', e.target.value)} /></label></>}
      {report === 'pending' && <><label className="field">{L('As of', 'தேதி')}<input type="date" value={f.date} max={nextDay(t)} onChange={e => set('date', e.target.value)} /></label>
        <label className="field">{L('Rent', 'வாடகை')}<select value={f.cycle} onChange={e => set('cycle', e.target.value)}><option value="">{L('Daily and monthly', 'அனைத்தும்')}</option><option value="daily">{L('Daily', 'தினசரி')}</option><option value="monthly">{L('Monthly', 'மாதாந்திர')}</option></select></label></>}
      {report === 'deposits' && <label className="field">{L('Agreements', 'ஒப்பந்தங்கள்')}<select value={f.status} onChange={e => set('status', e.target.value)}><option value="">{L('Active', 'நடப்பில்')}</option><option value="closed">{L('Closed', 'முடிந்தவை')}</option><option value="all">{L('All', 'அனைத்தும்')}</option></select></label>}
      {report === 'statement' && ags.data && <label className="field" style={{ minWidth: '22em' }}>{L('Agreement', 'ஒப்பந்தம்')}<SearchSelect value={f.agreementId} options={ags.data.agreements.map(x => ({ value: x.id, label: `${x.agreementNo} · ${agLabel(x)}` }))} onChange={v => set('agreement', v)} L={L} ariaLabel={L('Agreement', 'ஒப்பந்தம்')} /></label>}
      {table && <ExportBar make={() => table} L={L} />}
    </div>
    {error && <ErrorBox error={error} />}
    {!r ? !error && <Loading /> : r.note && !r.rows.length ? <p className="note">{r.note}</p> : <div className="panel"><div className="scroll"><table className="asprint">
      <thead><tr>{r.columns.map(c => <th key={c.key} className={['money', 'num'].includes(c.type) ? 'num' : 'l'}>{c.label}</th>)}</tr></thead>
      <tbody>{r.rows.map((x, i) => <tr key={i}>{r.columns.map(c => <td key={c.key} className={['money', 'num'].includes(c.type) ? 'num' : 'l'} style={c.type === 'money' ? { whiteSpace: 'nowrap' } : undefined}>
        {c.type === 'money' ? inr(x[c.key] || 0) : c.type === 'date' ? dateText(x[c.key]) : c.key === 'property' && x.agreementId ? <Link to={'/property/agreements/' + x.agreementId}>{x[c.key]}</Link> : String(x[c.key] ?? '')}</td>)}</tr>)}
        {!r.rows.length && <tr><td className="l" colSpan={r.columns.length}>{L('Nothing to show.', 'காட்ட எதுவும் இல்லை.')}</td></tr>}</tbody>
      {r.rows.length > 0 && <tfoot><tr>{r.columns.map((c, i) => <th key={c.key} className={['money', 'num'].includes(c.type) ? 'num' : 'l'} style={{ whiteSpace: 'nowrap' }}>{i === 0 ? L(`TOTAL (${r.rows.length})`, `மொத்தம் (${r.rows.length})`) : c.type === 'money' && r.totals[c.key] != null ? inr(r.totals[c.key]) : r.totals[c.key] ?? ''}</th>)}</tr></tfoot>}
    </table></div></div>}
  </>;
}
