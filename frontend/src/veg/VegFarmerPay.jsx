import React, { useState } from 'react';
import { api } from '../api/client.js';
import { useLoad, ErrorBox, Loading } from '../finance/ui.jsx';
import { inr, dateText } from '../finance/fin.js';
import ExportBar from '../chit/ExportBar.jsx';
import { MODES, toPaise, requestId } from './veg.js';

// Paying farmers in bulk. Each Patti gets its own payment (linked to it), so every Patti shows Paid or Part paid; one save shares the date, mode and reference.
// PayFarmerSheet (one farmer): the farmer's unpaid Pattis, oldest first; one amount spread over them (Fill), or typed per Patti.
// FarmerPayout (many farmers): every farmer with Pattis to pay; an amount per farmer, spread over their Pattis oldest first.
// Both end with the payment slip (Print / PDF / Excel): each farmer, each Patti paid, its balance before and after.

const spread = (pattis, paise) => { let left = paise; const out = {}; for (const x of pattis) { const a = Math.min(left, x.balancePaise); if (a > 0) out[x.id] = String(a / 100); left -= a; } return out; };
const paiseOf = v => (String(v ?? '').trim() === '' ? 0 : toPaise(v));

function PayHow({ ctx, date, setDate, mode, setMode, reference, setReference, note, setNote }) {
  const { L } = ctx;
  return <>
    <div className="filters" role="group" aria-label="Mode">{MODES.map(([k, en, ta]) => <button type="button" key={k} aria-pressed={mode === k} onClick={() => setMode(k)}>{L(en, ta)}</button>)}</div>
    <div className="grid g2"><label className="field">{L('Date', 'தேதி')}<input type="date" value={date} max={ctx.data.today} onChange={e => setDate(e.target.value || ctx.data.today)} required /></label>
      <label className="field">{L('Reference (UPI / cheque)', 'குறிப்பு எண்')}<input value={reference} onChange={e => setReference(e.target.value)} maxLength="80" /></label></div>
    <label className="field">{L('Note', 'குறிப்பு')}<input value={note} onChange={e => setNote(e.target.value)} maxLength="150" placeholder={L('Optional', 'விருப்பம்')} /></label>
  </>;
}

// The payment slip: what was paid to each farmer, Patti by Patti.
export function PayoutSlip({ ctx, r, onClose }) {
  const { L } = ctx, modeText = (MODES.find(([k]) => k === r.mode) || [r.mode, r.mode, r.mode]);
  const make = () => ({ title: L('Farmer payment', 'விவசாயி பணம்'), subtitle: `${dateText(r.date)} · ${L(modeText[1], modeText[2])}${r.reference ? ' · ' + r.reference : ''} · ${L('total', 'மொத்தம்')} ${inr(r.totalPaise)}`,
    columns: [{ label: L('Farmer', 'விவசாயி') }, { label: L('Patti', 'பட்டி') }, { label: L('Patti date', 'பட்டி தேதி') }, { label: L('Balance before', 'முன் நிலுவை'), money: true }, { label: L('Paid now', 'செலுத்தியது'), money: true }, { label: L('Balance after', 'பின் நிலுவை'), money: true }],
    rows: r.farmers.flatMap(f => [...f.pattis.map((x, i) => [i ? '' : `${f.shopNo ? f.shopNo + ' · ' : ''}${f.name}`, x.pattiNo, dateText(x.date), x.balanceBeforePaise, x.amountPaise, x.balanceAfterPaise]), ...(f.openingPaidPaise ? [[f.pattis.length ? '' : `${f.shopNo ? f.shopNo + ' · ' : ''}${f.name}`, L('Opening balance', 'ஆரம்ப நிலுவை'), '', '', f.openingPaidPaise, '']] : [])]),
    foot: [L('Total', 'மொத்தம்'), '', '', '', r.totalPaise, ''] });
  return (
    <div className="fsheet" style={{ maxWidth: 900 }}>
      <h2>{L('Paid', 'செலுத்தப்பட்டது')}: {inr(r.totalPaise)}</h2>
      <p className="sub">{dateText(r.date)} · {L(modeText[1], modeText[2])}{r.reference ? ' · ' + r.reference : ''} · {r.farmers.length} {L('farmer(s)', 'விவசாயிகள்')} · {r.payments.length} {L('payment(s)', 'பணம்')}</p>
      {r.farmers.map(f => <div key={f.partyId} style={{ marginBottom: 12 }}>
        <h3 style={{ margin: '8px 0 4px' }}>{f.shopNo ? f.shopNo + ' · ' : ''}{f.name}{f.place ? ` (${f.place})` : ''}: {inr(f.totalPaise)}</h3>
        <div className="scroll"><table className="vbill"><thead><tr><th className="l">{L('Patti', 'பட்டி')}</th><th>{L('Patti date', 'பட்டி தேதி')}</th><th>{L('Balance before', 'முன் நிலுவை')}</th><th>{L('Paid now', 'செலுத்தியது')}</th><th>{L('Balance after', 'பின் நிலுவை')}</th></tr></thead>
          <tbody>{f.openingPaidPaise > 0 && <tr><td className="l"><b>{L('Opening balance', 'ஆரம்ப நிலுவை')}</b></td><td>–</td><td className="r num">–</td><td className="r num"><b>{inr(f.openingPaidPaise)}</b></td><td className="r num">–</td></tr>}{f.pattis.map(x => <tr key={x.pattiId}><td className="l"><b>{x.pattiNo}</b></td><td>{dateText(x.date)}</td><td className="r num">{inr(x.balanceBeforePaise)}</td><td className="r num"><b>{inr(x.amountPaise)}</b></td>
            <td className="r num">{x.balanceAfterPaise ? inr(x.balanceAfterPaise) : <span className="fbadge good">{L('Paid', 'செலுத்தியது')}</span>}</td></tr>)}</tbody></table></div>
      </div>)}
      <ExportBar L={L} make={make} />
      <div className="acts"><button type="button" className="btn pri" onClick={onClose}>{L('Done', 'முடிந்தது')}</button></div>
    </div>
  );
}

// Option 1: one farmer, many Pattis.
export function PayFarmerSheet({ ctx, vendorId, onDone }) {
  const { L } = ctx, { data, error, reload } = useLoad(() => api('/veg/farmer-payout?vendorId=' + encodeURIComponent(vendorId)), [vendorId]);
  const [vals, setVals] = useState({}), [fill, setFill] = useState(''), [date, setDate] = useState(ctx.data.today), [mode, setMode] = useState('cash'), [reference, setReference] = useState(''), [note, setNote] = useState('');
  const [opening, setOpening] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false), [rid] = useState(requestId), [done, setDone] = useState(null);
  if (done) return <PayoutSlip ctx={ctx} r={done} onClose={() => { ctx.closeSheet(); onDone && onDone(); }} />;
  const f = data && data.farmers[0], pattis = f ? f.pattis : [];
  const openOwed = f ? f.openingPaise || 0 : 0, total = pattis.reduce((t, x) => t + (paiseOf(vals[x.id]) || 0), 0) + (paiseOf(opening) || 0), bad = pattis.filter(x => paiseOf(vals[x.id]) == null || paiseOf(vals[x.id]) > x.balancePaise);
  const save = async (e, all) => {
    e.preventDefault(); setErr('');
    if (all) { const v = spread(pattis, f.maxPaise); setVals(v); setOpening(openOwed ? String(openOwed / 100) : ''); if (!window.confirm(L(`Pay all ${inr(f.maxPaise + openOwed)} to ${f.name}?`, `${f.name} க்கு ${inr(f.maxPaise + openOwed)} முழுவதும் செலுத்தவா?`))) return; return send(v, String(openOwed ? openOwed / 100 : '')); }
    return send(vals, opening);
  };
  const send = async (vv, op) => {
    const opP = paiseOf(op), total = pattis.reduce((t, x) => t + (paiseOf(vv[x.id]) || 0), 0) + (opP || 0), bad = pattis.filter(x => paiseOf(vv[x.id]) == null || paiseOf(vv[x.id]) > x.balancePaise);
    if (opP == null || opP > openOwed) { setErr(L(`Opening balance: not an amount, or more than ${inr(openOwed)}`, `ஆரம்ப நிலுவை: ${inr(openOwed)} க்கு மேல்`)); return; }
    if (bad.length) { setErr(L(`${bad[0].pattiNo}: not an amount, or more than its balance ${inr(bad[0].balancePaise)}`, `${bad[0].pattiNo}: நிலுவைக்கு மேல்`)); return; }
    if (!(total > 0)) { setErr(L('Enter what is paid', 'செலுத்தும் தொகையை உள்ளிடவும்')); return; }
    if (f && total > f.maxPaise + openOwed) { setErr(L(`${f.name} can be paid only ${inr(f.maxPaise + openOwed)} now`, `${inr(f.maxPaise + openOwed)} மட்டுமே`)); return; }
    setBusy(true);
    try { const r = await api('/veg/payments/farmer-payout', 'POST', { date, mode, reference, note, requestId: rid, rows: [{ partyId: vendorId, pattis: pattis.filter(x => paiseOf(vv[x.id]) > 0).map(x => ({ pattiId: x.id, amount: vv[x.id] })), ...(opP > 0 ? { openingAmount: op } : {}) }] });
      ctx.toast(L(`${inr(r.totalPaise)} paid to ${f.name}`, `${inr(r.totalPaise)} செலுத்தப்பட்டது`)); setDone(r); }
    catch (x) { setErr(x.message); reload(); setBusy(false); }
  };
  return (
    <form className="fsheet" onSubmit={save} style={{ maxWidth: 900 }}>
      <h2>{L('Pay farmer', 'விவசாயிக்கு செலுத்து')}{f ? ` · ${f.shopNo ? f.shopNo + ' · ' : ''}${f.name}` : ''}</h2>
      <ErrorBox error={error} retry={reload} />
      {!data ? <Loading /> : !f ? <p className="note">{L('No Patti of this farmer is waiting to be paid.', 'இந்த விவசாயிக்கு செலுத்த பட்டி இல்லை.')}</p> : <>
        <p className="sub">{L('To pay on their Pattis', 'பட்டிகளில் செலுத்த வேண்டியது')}: <b>{inr(f.balancePaise)}</b>{(openOwed > 0 || f.openingBalancePaise > 0) && <> · {L('opening balance', 'ஆரம்ப நிலுவை')} <b>{inr(f.openingBalancePaise || 0)}</b>{f.openingBalancePaise > 0 && openOwed < f.openingBalancePaise && <> ({openOwed > 0 ? L(`${inr(openOwed)} still to pay`, `${inr(openOwed)} மீதம்`) : L('all paid', 'முழுவதும் செலுத்தியது')})</>}</>} · {pattis.length} {L('Patti(s)', 'பட்டிகள்')}{f.maxPaise < f.balancePaise && <> · <b className="neg">{L(`at most ${inr(f.maxPaise)} now (paid outside the Pattis before)`, `இப்போது ${inr(f.maxPaise)} வரை`)}</b></>}</p>
        <div className="grid g2"><label className="field">{L('Amount paid (₹): spread it', 'செலுத்தும் தொகை: பிரிக்க')}<input inputMode="decimal" value={fill} onChange={e => setFill(e.target.value)} autoFocus /></label>
          <div className="field"><span>&nbsp;</span><div className="row" style={{ gap: 8 }}><button type="button" className="btn" disabled={!(toPaise(fill) > 0)} onClick={() => setVals(spread(pattis, Math.min(toPaise(fill), f.balancePaise)))}>{L('Fill: oldest Patti first', 'நிரப்பு: பழைய பட்டி முதலில்')}</button>
            <button type="button" className="btn pri" disabled={busy || !(f.maxPaise + openOwed > 0)} onClick={e => save(e, true)}>{L('Pay all (save now)', 'அனைத்தும் செலுத்து')}</button>
            <button type="button" className="btn ghost" onClick={() => setVals(spread(pattis, f.maxPaise))}>{L('Fill all', 'அனைத்தும் நிரப்பு')}</button></div></div></div>
        {openOwed > 0 && <div className="panel" style={{ margin: '0 0 12px', borderColor: 'var(--gold)' }}>
          <p style={{ margin: '0 0 6px' }}><b>{L('Opening balance (owed before the Pattis)', 'ஆரம்ப நிலுவை (பட்டிக்கு முன்)')}</b>: <b>{inr(openOwed)}</b></p>
          <div className="row" style={{ gap: 8, alignItems: 'center' }}><input aria-label="Pay opening balance" inputMode="decimal" style={{ width: 130, textAlign: 'right', ...(paiseOf(opening) == null || paiseOf(opening) > openOwed ? { outline: '2px solid var(--bad)' } : {}) }} value={opening} onChange={e => setOpening(e.target.value)} placeholder="0" />
            <button type="button" className="btn sm ghost" onClick={() => setOpening(String(openOwed / 100))}>{L('Full', 'முழு')}</button></div></div>}
        <div className="scroll"><table className="vbill"><thead><tr><th className="l">{L('Patti', 'பட்டி')}</th><th>{L('Date', 'தேதி')}</th><th>{L('Net', 'நிகர')}</th><th>{L('Advance', 'முன்பணம்')}</th><th>{L('Paid', 'செலுத்தியது')}</th><th>{L('Balance', 'நிலுவை')}</th><th>{L('Pay now (₹)', 'இப்போது செலுத்த')}</th></tr></thead>
          <tbody>{pattis.map(x => { const v = paiseOf(vals[x.id]), over = v == null || v > x.balancePaise;
            return <tr key={x.id}><td className="l"><b>{x.pattiNo}</b></td><td>{dateText(x.date)}</td><td className="r num">{inr(x.netPaise)}</td><td className="r num">{x.advancePaise ? inr(x.advancePaise) : '–'}</td><td className="r num">{x.paidPaise ? inr(x.paidPaise) : '–'}</td><td className="r num"><b>{inr(x.balancePaise)}</b></td>
              <td><input aria-label={`Pay ${x.pattiNo}`} inputMode="decimal" style={{ width: 110, textAlign: 'right', ...(over ? { outline: '2px solid var(--bad)' } : {}) }} value={vals[x.id] || ''} onChange={e => setVals(m => ({ ...m, [x.id]: e.target.value }))} />
                {' '}<button type="button" className="btn sm ghost" onClick={() => setVals(m => ({ ...m, [x.id]: String(x.balancePaise / 100) }))}>{L('Full', 'முழு')}</button></td></tr>; })}</tbody></table></div>
        <p style={{ fontSize: 17 }}><b>{L('Total paid', 'மொத்தம் செலுத்துவது')}: {inr(total)}</b></p>
        <PayHow ctx={ctx} {...{ date, setDate, mode, setMode, reference, setReference, note, setNote }} /></>}
      {err && <div className="alert" role="alert">{err}</div>}
      <div className="acts"><button className="btn pri big" disabled={busy || !f || !(total > 0)}>{busy ? L('Saving…', 'சேமிக்கிறது…') : L(`Pay ${inr(total)}`, `${inr(total)} செலுத்து`)}</button>
        <button type="button" className="btn" onClick={ctx.closeSheet}>{L('Cancel', 'ரத்து')}</button></div>
    </form>
  );
}
export const payFarmer = (ctx, vendorId, onDone) => ctx.openSheet(<PayFarmerSheet ctx={ctx} vendorId={vendorId} onDone={onDone} />);

// Option 2: many farmers in one save, each amount spread over that farmer's Pattis oldest first.
export function FarmerPayout({ ctx, onDone }) {
  const { L } = ctx, { data, error, reload } = useLoad(() => api('/veg/farmer-payout'), []);
  const [vals, setVals] = useState({}), [q, setQ] = useState(''), [date, setDate] = useState(ctx.data.today), [mode, setMode] = useState('cash'), [reference, setReference] = useState(''), [note, setNote] = useState('');
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false), [rid, setRid] = useState(requestId);
  const farmers = data ? data.farmers : [], t = q.trim().toLowerCase();
  const shown = farmers.filter(f => !t || `${f.shopNo} ${f.name} ${f.place}`.toLowerCase().includes(t));
  const typed = farmers.filter(f => String(vals[f.id] || '').trim() !== ''), total = typed.reduce((s, f) => s + (paiseOf(vals[f.id]) || 0), 0);
  const over = typed.filter(f => paiseOf(vals[f.id]) == null || paiseOf(vals[f.id]) > f.maxPaise);
  const owed = shown.reduce((s, f) => s + f.balancePaise, 0);
  const down = e => { if (e.key === 'Enter' && e.target.dataset.fp) { e.preventDefault(); const list = [...document.querySelectorAll('input[data-fp]')], i = list.indexOf(e.target); if (list[i + 1]) { list[i + 1].focus(); list[i + 1].select(); } } };
  const save = async e => {
    e.preventDefault(); setErr('');
    if (over.length) { setErr(L(`Check ${over.map(f => f.name).join(', ')}: more than can be paid, or not an amount`, `சரிபார்க்கவும்: ${over.map(f => f.name).join(', ')}`)); return; }
    if (!typed.length) { setErr(L('Enter what is paid to at least one farmer', 'குறைந்தது ஒரு விவசாயிக்கு தொகை உள்ளிடவும்')); return; }
    if (!window.confirm(L(`Pay ${inr(total)} to ${typed.length} farmer(s)?`, `${typed.length} விவசாயிகளுக்கு ${inr(total)} செலுத்தவா?`))) return;
    setBusy(true);
    try { const r = await api('/veg/payments/farmer-payout', 'POST', { date, mode, reference, note, requestId: rid, rows: typed.map(f => ({ partyId: f.id, amount: vals[f.id] })) });
      ctx.toast(L(`${inr(r.totalPaise)} paid to ${r.farmers.length} farmer(s)`, `${inr(r.totalPaise)} செலுத்தப்பட்டது`)); setVals({}); setRid(requestId()); reload(); onDone && onDone();
      ctx.openSheet(<PayoutSlip ctx={ctx} r={r} onClose={ctx.closeSheet} />); }
    catch (x) { setErr(x.message); reload(); }
    setBusy(false);
  };
  return (
    <form className="panel" onSubmit={save} onKeyDown={down}>
      <h2 style={{ marginTop: 0 }}>{L('Pay many farmers at once', 'பல விவசாயிகளுக்கு ஒரே நேரத்தில்')}</h2>
      <p className="sub">{L('Each amount is spread over that farmer\'s unpaid Pattis, oldest first. One Save pays them all (all or nothing), then the payment slip can be printed.', 'ஒவ்வொரு தொகையும் அந்த விவசாயியின் பழைய பட்டி முதலில் பிரிக்கப்படும்.')}</p>
      <ErrorBox error={error} retry={reload} />
      <div className="filters"><label className="field">{L('Search', 'தேடு')}<input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder={L('Farmer code, name, place', 'குறியீடு, பெயர், ஊர்')} /></label>
        {data && <p style={{ margin: 0, alignSelf: 'end', fontSize: 16 }}><b>{shown.length}</b> {L('farmers', 'விவசாயிகள்')} · {L('to pay', 'செலுத்த வேண்டியது')} <b>{inr(owed)}</b></p>}
        {shown.length > 0 && <button type="button" className="btn ghost" style={{ alignSelf: 'end' }} onClick={() => setVals(v => ({ ...v, ...Object.fromEntries(shown.map(f => [f.id, String(f.maxPaise / 100)])) }))}>{L('Fill all in full', 'அனைத்தும் முழுதும்')}</button>}</div>
      {!data ? <Loading /> : !shown.length ? <p className="note">{L('No farmer has a Patti waiting to be paid.', 'செலுத்த வேண்டிய பட்டி இல்லை.')}</p>
        : <div className="scroll"><table className="vbill"><thead><tr><th className="l">{L('Farmer', 'விவசாயி')}</th><th className="l">{L('Pattis', 'பட்டிகள்')}</th><th>{L('To pay', 'செலுத்த வேண்டியது')}</th><th>{L('Pay now (₹)', 'இப்போது செலுத்த')}</th><th className="l">{L('Goes to', 'செல்லும் பட்டி')}</th></tr></thead>
          <tbody>{shown.map(f => { const v = paiseOf(vals[f.id]), bad = v == null || v > f.maxPaise, split = v > 0 && !bad ? spread(f.pattis, v) : {};
            return <tr key={f.id} className={vals[f.id] ? '' : 'off'}>
              <td className="l">{f.shopNo ? <b>{f.shopNo} · </b> : null}{f.name}{f.place ? <small className="sub"> · {f.place}</small> : null}</td>
              <td className="l"><small>{f.pattis.map(x => `${x.pattiNo} ${inr(x.balancePaise)}`).join(', ')}</small></td>
              <td className="r num"><b>{inr(f.balancePaise)}</b>{f.openingPaise > 0 && <><br /><small className="sub">{L(`+ opening balance ${inr(f.openingPaise)}`, `+ ஆரம்ப நிலுவை ${inr(f.openingPaise)}`)}</small></>}{f.maxPaise < f.balancePaise && <><br /><small className="neg">{L(`at most ${inr(f.maxPaise)}`, `${inr(f.maxPaise)} வரை`)}</small></>}</td>
              <td><input data-fp="1" aria-label={`Pay ${f.name}`} inputMode="decimal" style={{ width: 110, textAlign: 'right', ...(bad ? { outline: '2px solid var(--bad)' } : {}) }} value={vals[f.id] || ''} onChange={e => setVals(m => ({ ...m, [f.id]: e.target.value }))} />
                {' '}<button type="button" className="btn sm ghost" onClick={() => setVals(m => ({ ...m, [f.id]: String(f.maxPaise / 100) }))}>{L('Full', 'முழு')}</button>
                {' '}<button type="button" className="btn sm ghost" onClick={() => payFarmer(ctx, f.id, () => { reload(); onDone && onDone(); })}>{L('Patti-wise', 'பட்டி வாரியாக')}</button></td>
              <td className="l"><small>{f.pattis.filter(x => split[x.id]).map(x => `${x.pattiNo}: ${inr(toPaise(split[x.id]))}`).join(', ')}</small></td></tr>; })}</tbody></table></div>}
      <p style={{ fontSize: 17 }}><b>{L('Total paid', 'மொத்தம் செலுத்துவது')}: {inr(total)}</b> · {typed.length} {L('farmer(s)', 'விவசாயிகள்')}</p>
      <PayHow ctx={ctx} {...{ date, setDate, mode, setMode, reference, setReference, note, setNote }} />
      {err && <div className="alert" role="alert">{err}</div>}
      <div className="acts"><button className="btn pri big" disabled={busy || !typed.length}>{busy ? L('Saving…', 'சேமிக்கிறது…') : L(`Pay ${inr(total)}`, `${inr(total)} செலுத்து`)}</button></div>
    </form>
  );
}
