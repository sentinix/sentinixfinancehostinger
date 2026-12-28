import React, { useEffect, useMemo, useState } from 'react';
import { API_BASE } from '../api/client.js';

// The owner's Patti rate page, opened from the link sent by WhatsApp (Patti rate fixing → Generate Owner Link). No sign-in and no menus: the link's secret
// opens one sale date's rows only. The owner types each row's Patti weight (blank: the kg sold) and rate, saves a draft and submits; the office then makes
// the Pattis from them on the Patti rate fixing sheet. Server: controllers/vegRateLinkController (backend).
const inr = p => '₹' + (Math.round(p) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const kg = m => (m / 1000).toLocaleString('en-IN', { maximumFractionDigits: 3 }) + ' kg';
const dateText = d => { const [y, m, x] = String(d || '').split('-'); return x ? `${x}-${m}-${y}` : d; };
const when = t => (t ? new Date(t).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');

async function call(token, method, body) {
  let res;
  try { res = await fetch(`${API_BASE}/public/owner-rates/${encodeURIComponent(token)}`, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined }); }
  catch (e) { throw Object.assign(new Error('Cannot reach the server. Check the internet connection and try again.'), { status: 0 }); }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(json.error || `Something went wrong (${res.status})`), { status: res.status, body: json });
  return json;
}

// Under a row: every arrival and sale of that farmer and vegetable on the sale date (kg, price, amount, buyer, bill), as the office sees it on Patti rate fixing.
function OwnerDetail({ token, r, onClose }) {
  const [d, setD] = useState(null), [e, setE] = useState('');
  useEffect(() => {
    let live = true; setD(null); setE('');
    fetch(`${API_BASE}/public/owner-rates/${encodeURIComponent(token)}/detail?vendorId=${encodeURIComponent(r.vendorId)}&itemId=${encodeURIComponent(r.itemId)}${r.mudakku ? '&mud=1' : ''}`)
      .then(async res => { const j = await res.json().catch(() => ({})); if (!res.ok) throw new Error(j.error || `Something went wrong (${res.status})`); return j; })
      .then(j => live && setD(j)).catch(x => live && setE(x.message));
    return () => { live = false; };
  }, [token, r.vendorId, r.itemId, r.mudakku]);
  const KIND = { arrival: 'Arrival', sale: 'Sales entry', 'retail-box': 'Retail (by box)' };
  return (
    <div style={{ background: 'var(--gold-soft)', borderRadius: 8, padding: '8px 10px', marginTop: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}><b style={{ fontSize: 14 }}>Every arrival and sale of the day</b><button type="button" className="btn sm" onClick={onClose}>Close</button></div>
      {e && <div className="alert" role="alert">{e}</div>}
      {!d && !e && <p className="sub" style={{ margin: '6px 0' }}>Loading…</p>}
      {d && !d.rows.length && <p className="sub" style={{ margin: '6px 0' }}>No arrival or sale of it was entered on this date (it may be from a load).</p>}
      {d && d.rows.map((x, i) => <div key={i} style={{ borderTop: i ? '1px solid var(--line)' : 0, padding: '6px 0', fontSize: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><span>{KIND[x.kind] || x.kind} {x.ref}{x.time ? ' · ' + x.time : ''}</span><b>{inr(x.amountPaise)}</b></div>
        <div className="sub" style={{ fontSize: 13 }}>{x.byBox ? `${x.boxes} box` : kg(x.kgMilli)}{x.rejectedMilli ? ` (rejected ${kg(x.rejectedMilli)})` : ''} × {inr(x.ratePaise)}{x.byBox ? '/box' : '/kg'}{x.buyer ? ` · ${x.buyer}${x.shopNo ? ' (' + x.shopNo + ')' : ''}` : ''}{x.invoiceNo ? ` · ${x.invoiceNo}` : ''}</div>
      </div>)}
      {d && d.rows.length > 0 && <div style={{ borderTop: '2px solid var(--line)', paddingTop: 6, display: 'flex', justifyContent: 'space-between', fontSize: 14 }}>
        <span>{d.rows.length} entries · <b>{kg(d.totals.kgMilli)}</b> · avg <b>{inr(d.totals.avgRatePaise)}</b>/kg</span><b>{inr(d.totals.amountPaise)}</b></div>}
    </div>
  );
}

export default function OwnerRates({ token }) {
  const [peek, setPeek] = useState('');   // the row whose arrivals and sales are listed under it
  const [data, setData] = useState(null), [err, setErr] = useState(''), [dead, setDead] = useState(''), [ed, setEd] = useState({}), [busy, setBusy] = useState(false), [msg, setMsg] = useState('');
  const load = () => call(token, 'GET').then(d => {
    setData(d); setErr(''); setDead('');
    setEd(Object.fromEntries((d.rates || []).map(r => [r.kind + '|' + r.key, { weight: r.weight, rate: r.rate }])));
  }).catch(e => { if ([404, 410].includes(e.status)) setDead(e.message); else setErr(e.message); });
  useEffect(() => { document.title = 'Patti rates'; load(); }, [token]);   // eslint-disable-line react-hooks/exhaustive-deps

  const all = useMemo(() => (data ? [...(data.rows || []), ...(data.left || [])] : []), [data]);
  const farmers = useMemo(() => { const m = new Map(); for (const r of all) { if (!m.has(r.vendorId)) m.set(r.vendorId, { name: r.farmer, code: r.farmerCode, rows: [] }); m.get(r.vendorId).rows.push(r); } return [...m.values()]; }, [all]);
  // The stock left of a sold row's farmer and vegetable, shown beside its sale as on the office sheet (the unsold line keeps its own Patti weight and rate).
  const leftOf = r => (data && data.left || []).find(x => x.vendorId === r.vendorId && x.itemId === r.itemId && !!x.mudakku === !!r.mudakku);
  const leftText = x => (x ? [x.boxes ? `${x.boxes} box` : '', x.bags ? `${x.bags} bag` : '', x.kgMilli ? kg(x.kgMilli) : '', x.weighedMilli ? `(${kg(x.weighedMilli)} weighed)` : ''].filter(Boolean).join(' · ') : '');
  // The day's overall sales, each vegetable with all farmers together (rows waiting and rows already in a Patti): kg sold, sale value, average ₹/kg, boxes and stock left.
  const byVeg = useMemo(() => {
    if (!data) return [];
    const m = new Map(), nm = r => r.itemName + (r.mudakku ? ' (Mudakku)' : ''), get = r => { const n = nm(r); if (!m.has(n)) m.set(n, { name: n, qtyMilli: 0, valuePaise: 0, boxes: 0, farmers: new Set(), left: null }); return m.get(n); };
    for (const r of [...(data.rows || []), ...(data.fixed || [])]) { const x = get(r); x.qtyMilli += r.byBox ? 0 : r.qtyMilli || 0; x.valuePaise += r.valuePaise || 0; x.kgValue = (x.kgValue || 0) + (r.byBox ? 0 : r.valuePaise || 0); x.boxes += r.boxes || 0; x.farmers.add(r.vendorId); }
    for (const lt of data.left || []) { const x = get(lt); x.left = x.left || { boxes: 0, bags: 0, kgMilli: 0, weighedMilli: 0 }; for (const f of ['boxes', 'bags', 'kgMilli', 'weighedMilli']) x.left[f] += lt[f] || 0; }
    return [...m.values()].map(x => ({ ...x, avgPaise: x.qtyMilli ? Math.round((x.kgValue || 0) * 1000 / x.qtyMilli) : 0 })).sort((a, b) => a.name.localeCompare(b.name));
  }, [data]);
  const day = data && (data.day || byVeg.reduce((t, v) => ({ qtyMilli: t.qtyMilli + v.qtyMilli, valuePaise: t.valuePaise + v.valuePaise, boxes: t.boxes + v.boxes }), { qtyMilli: 0, valuePaise: 0, boxes: 0 }));
  const k = r => r.kind + '|' + r.key, val = (r, f) => ((ed[k(r)] || {})[f] || '');
  const set = (r, f, v) => setEd(x => ({ ...x, [k(r)]: { ...(x[k(r)] || {}), [f]: v.replace(/[^\d.]/g, '') } }));
  const amount = r => { const w = Number(val(r, 'weight') || (r.kind === 'row' ? r.qtyMilli / 1000 : 0)), t = Number(val(r, 'rate')); return w > 0 && t > 0 ? Math.round(w * t * 100) : 0; };
  const typed = all.filter(r => val(r, 'weight') || val(r, 'rate'));
  const total = typed.reduce((s, r) => s + amount(r), 0);
  const locked = !data || data.status !== 'active' || data.expired;

  const save = async submit => {
    if (submit && !window.confirm(`Submit the figures of ${typed.length} row(s)${total ? `, ${inr(total)} in all` : ''}? After submitting, the office must reopen the link to change them.`)) return;
    setBusy(true); setErr(''); setMsg('');
    try {
      const r = await call(token, 'PUT', { submit, rates: typed.map(x => ({ kind: x.kind, key: x.key, weight: val(x, 'weight'), rate: val(x, 'rate') })) });
      setData(d => ({ ...d, status: r.status, savedAt: r.savedAt, submittedAt: r.submittedAt, rates: r.rates }));
      setMsg(submit ? '' : `Draft saved at ${when(r.savedAt)}.`);
    } catch (e) { if ([404, 410].includes(e.status)) setDead(e.message); else setErr(e.message); }
    finally { setBusy(false); }
  };

  const wrap = c => <div style={{ minHeight: '100vh', background: 'var(--bg)', padding: '16px 12px 90px', fontSize: 16, color: 'var(--ink)' }}><div style={{ maxWidth: 640, margin: '0 auto' }}>{c}</div></div>;
  if (dead) return wrap(<div className="panel" role="alert"><h2 style={{ marginTop: 0 }}>Link not available</h2><p>{dead}</p></div>);
  if (!data) return wrap(err ? <div className="panel" role="alert"><p>{err}</p><button className="btn pri" onClick={load}>Try again</button></div> : <p className="sub">Loading…</p>);

  if (data.status === 'submitted') {
    const rs = data.rates || [];
    return wrap(<>
      <div className="panel" role="status" style={{ borderColor: 'var(--good)' }}>
        <h2 style={{ marginTop: 0, color: 'var(--good)' }}>✓ Rates submitted</h2>
        <p>Thank you. The Patti rates of <b>{dateText(data.saleDate)}</b> were sent to the office at {when(data.submittedAt)}. The office makes the Pattis from them.</p>
        <p className="sub">To change them, ask the office to reopen this link.</p>
      </div>
      <div className="panel">{rs.map(r => <div key={r.kind + r.key} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '6px 0', borderBottom: '1px solid var(--line)' }}>
        {(() => { const x = all.find(y => y.kind === r.kind && y.key === r.key) || {}; return <span>{r.itemName || x.itemName}{r.mudakku ? ' (Mudakku)' : ''}{r.kind === 'left' ? ' · unsold' : ''}<small className="sub" style={{ display: 'block' }}>{x.farmer || ''}</small></span>; })()}
        <span className="num">{r.weight ? r.weight + ' kg' : r.kind === 'left' ? 'weight: office' : 'kg sold'} × {r.rate ? '₹' + r.rate : 'rate: office'}</span></div>)}</div>
    </>);
  }

  return wrap(<>
    <div style={{ marginBottom: 12 }}>
      <div className="sub">{data.shop ? data.shop.name : ''}</div>
      <h1 style={{ margin: '2px 0', fontSize: 24 }}>Patti rates · {dateText(data.saleDate)}</h1>
      <div className="sub">{data.expired ? <b style={{ color: 'var(--bad)' }}>This link has run out. Ask the office for a new one.</b> : <>Link open until {when(data.expiresAt)}{data.savedAt ? ` · draft saved ${when(data.savedAt)}` : ''}</>}</div>
    </div>
    <p className="note" style={{ fontSize: 14 }}>Fill the Patti weight, the rate (₹ a kg) or both: nothing is required. Press Submit when done: the figures go to the office's Patti rate fixing sheet, where the office fills the rest and can change them. Rows left blank are not sent.</p>
    {byVeg.length > 0 && <div className="panel" style={{ padding: 12, marginBottom: 12 }}>
      <h2 style={{ margin: '0 0 4px', fontSize: 18 }}>Today's sales · all farmers</h2>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, margin: '8px 0 10px', textAlign: 'center' }}>
        <div><div className="sub" style={{ fontSize: 12 }}>Total kg sold</div><b>{kg(day.qtyMilli)}</b></div>
        <div><div className="sub" style={{ fontSize: 12 }}>Sale value</div><b>{inr(day.valuePaise)}</b></div>
        <div><div className="sub" style={{ fontSize: 12 }}>Average / kg</div><b>{day.qtyMilli ? inr(day.valuePaise * 1000 / day.qtyMilli) : '—'}</b></div>
      </div>
      {byVeg.map(v => <div key={v.name} style={{ borderTop: '1px solid var(--line)', padding: '8px 0' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
          <b>{v.name}</b>
          <span className="sub" style={{ fontSize: 14 }}>{v.qtyMilli ? <>{kg(v.qtyMilli)} sold{v.boxes ? ` · ${v.boxes} box/bag` : ''}</> : 'not sold'}</span>
        </div>
        {v.qtyMilli > 0 && <div style={{ display: 'flex', flexWrap: 'wrap', gap: '2px 14px', fontSize: 14, marginTop: 2 }}>
          <span>Avg <b>{inr(v.avgPaise)}/kg</b></span>
          <span>Sale value <b>{inr(v.valuePaise)}</b></span>
          {v.farmers.size > 1 ? <span className="sub">{v.farmers.size} farmers</span> : null}
        </div>}
        {v.left && <div style={{ fontSize: 14, marginTop: 2, color: 'var(--bad)' }}>Stock left <b>{leftText(v.left) || '0 kg'}</b></div>}
      </div>)}
      <div style={{ borderTop: '1px solid var(--line)', paddingTop: 8, display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
        <b>Total</b><span>{kg(day.qtyMilli)}{day.boxes ? ` · ${day.boxes} box/bag` : ''} · <b>{inr(day.valuePaise)}</b></span>
      </div>
      {(data.fixed || []).length > 0 && <p className="sub" style={{ fontSize: 12, margin: '6px 0 0' }}>Includes {data.fixed.length} row(s) already in a Patti (not shown below).</p>}
    </div>}
    {!all.length && <div className="panel"><p>Nothing of this day is waiting for a Patti{data.fixedRows ? ' (the Pattis are made already)' : ''}.</p></div>}
    {farmers.map(f => <div key={f.name + f.code} className="panel" style={{ padding: 12, marginBottom: 12 }}>
      <h2 style={{ margin: '0 0 8px', fontSize: 18 }}>{f.name}{f.code ? <small className="sub"> · {f.code}</small> : null}</h2>
      {f.rows.map(r => <div key={k(r)} style={{ borderTop: '1px solid var(--line)', padding: '10px 0' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
          <b>{r.itemName}{r.mudakku ? <span className="chip gold" style={{ marginLeft: 6 }}>Mudakku</span> : null}{r.kind === 'left' ? <span className="chip" style={{ marginLeft: 6 }}>Unsold stock</span> : null}</b>
          <span className="sub">{r.kind === 'row' ? (r.byBox ? <>{r.boxes} box sold · by the box</> : <>{kg(r.qtyMilli)} sold{r.boxes ? ` · ${r.boxes} box/bag` : ''}</>) : <>{leftText(r) || '0 kg'} left</>}</span>
        </div>
        {r.kind === 'row' && <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 14px', fontSize: 14, marginTop: 4 }}>
          <span>Sale value <b>{inr(r.valuePaise || 0)}</b></span>
          <span>Avg <b>{inr(r.avgRatePaise)}/{r.byBox ? 'box' : 'kg'}</b></span>
          {leftOf(r) ? <span style={{ color: 'var(--bad)' }}>Stock left <b>{leftText(leftOf(r))}</b></span> : null}
        </div>}
        {r.kind === 'left' && r.avgRatePaise ? <div style={{ fontSize: 14, marginTop: 4 }}>Avg sold today <b>{inr(r.avgRatePaise)}/kg</b></div> : null}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 6 }}>
          <label className="field" style={{ margin: 0 }}>{r.byBox ? 'Patti boxes' : 'Patti weight (kg)'}
            <input onFocus={() => r.kind === 'row' && setPeek(k(r))} inputMode="decimal" value={val(r, 'weight')} disabled={locked} placeholder={r.kind === 'row' ? `${r.qtyMilli / 1000} (sold)` : 'optional'} onChange={e => set(r, 'weight', e.target.value)} /></label>
          <label className="field" style={{ margin: 0 }}>{r.byBox ? 'Rate (₹/box)' : 'Rate (₹/kg)'}
            <input onFocus={() => r.kind === 'row' && setPeek(k(r))} inputMode="decimal" value={val(r, 'rate')} disabled={locked} placeholder={r.avgRatePaise ? `avg ${(r.avgRatePaise / 100).toFixed(2)}` : ''} onChange={e => set(r, 'rate', e.target.value)} /></label>
        </div>
        {amount(r) > 0 && <div className="sub" style={{ textAlign: 'right', marginTop: 4 }}>Patti amount {inr(amount(r))}</div>}
        {r.kind === 'row' && peek !== k(r) && <button type="button" className="btn sm" style={{ marginTop: 6 }} onClick={() => setPeek(k(r))}>See every arrival &amp; sale</button>}
        {r.kind === 'row' && peek === k(r) && <OwnerDetail token={token} r={r} onClose={() => setPeek('')} />}
      </div>)}
    </div>)}
    {err && <div className="alert" role="alert">{err}</div>}
    {msg && <div className="note" role="status">{msg}</div>}
    {!locked && all.length > 0 && <div style={{ position: 'fixed', left: 0, right: 0, bottom: 0, background: 'var(--surface)', borderTop: '1px solid var(--line)', padding: '10px 12px', boxShadow: 'var(--shadow-lift)' }}>
      <div style={{ maxWidth: 640, margin: '0 auto', display: 'flex', gap: 8, alignItems: 'center' }}>
        <span style={{ flex: 1, fontSize: 14 }}>{typed.length} row(s) · <b>{inr(total)}</b></span>
        <button className="btn pri" disabled={busy || !typed.length} onClick={() => save(true)}>Submit</button>
      </div>
    </div>}
  </>);
}
