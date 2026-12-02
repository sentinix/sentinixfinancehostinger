import React from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { Head, KV, Shop, LedgerSheet } from '../components/parts.jsx';
import { money, fmtDate, formData } from '../utils/format.js';

// Biggest amount first (then the name), so the larger schemes lead.
export const bySize = (a, b) => b.amount - a.amount || String(a.name).localeCompare(String(b.name));

// The scheme a chit counts under: the one it was started on, or, for a loan given on typed-in terms, the scheme with the same
// amount and days (an active one first). null when no scheme fits, so it stays under "typed-in terms".
export function schemeOfChit(schemes, c) {
  const own = schemes.find(s => s.id === c.schemeId);
  if (own) return own;
  const same = schemes.filter(s => s.amount === c.amount && s.days === c.days);
  return same.find(s => !s.archived) || same[0] || null;
}

// The members whose chits are on a scheme (or on a set of typed-in terms): each row opens that chit's passbook.
export function SchemeMembers({ ctx, chits, label = 'Members' }) {
  const { memberOf, openSheet } = ctx;
  if (!chits.length) return <p className="sub" style={{ marginTop: 10 }}>No members on this yet.</p>;
  return (
    <details style={{ marginTop: 10 }}>
      <summary style={{ cursor: 'pointer', fontWeight: 600 }}>{label} ({chits.length})</summary>
      <div className="rows" style={{ marginTop: 6 }}>
        {chits.map(c => { const m = memberOf(c);
          return (
            <div className="row click" key={c.id} tabIndex={0} onClick={() => openSheet(<LedgerSheet ctx={ctx} chitId={c.id} />)} onKeyDown={e => { if (e.key === 'Enter') openSheet(<LedgerSheet ctx={ctx} chitId={c.id} />); }}>
              <Shop>{m.shopNo}</Shop>
              <div className="who"><b>{m.name}</b><span>{m.owner}{c.startDate ? ` · from ${fmtDate(c.startDate)}` : ''}</span></div>
              {c.status === 'awaiting' ? <span className="chip gold">Awaiting handover</span> : c.status === 'closed' ? <span className="chip">Closed</span>
                : <span className={'chip' + (c.arrearDays ? ' bad' : ' good')}>{c.paidDays} / {c.days} days{c.arrearDays ? ` · missed ${c.arrearDays}` : ''}</span>}
            </div>
          ); })}
      </div>
    </details>
  );
}

export function SchemeSheet({ ctx, scheme: s }) {
  const { act, closeSheet } = ctx;
  const save = async e => { e.preventDefault(); if (await act(() => api('/schemes/' + s.id, 'PUT', formData(e)), 'Scheme updated')) closeSheet(); };
  return (
    <>
      <h2>Edit scheme</h2>
      <form className="grid" style={{ gap: 12 }} onSubmit={save}>
        <label className="field">Name<input type="text" name="name" required defaultValue={s.name} /></label>
        <label className="field">Chit amount (₹)<input type="number" name="amount" min="1" required defaultValue={s.amount} /></label>
        <label className="field">Days<input type="number" name="days" min="1" required defaultValue={s.days} /></label>
        <label className="field">Deduction %<input type="number" name="deductionPct" min="0" max="50" step="0.5" required defaultValue={s.deductionPct} /></label>
        <div className="note">Changes apply to new chits only. Chits already running keep the terms they started with.</div>
        <div className="acts"><button className="btn pri" style={{ flex: 1 }}>Save changes</button><button type="button" className="btn" onClick={closeSheet}>Cancel</button></div>
      </form>
    </>
  );
}

export default function Schemes({ ctx }) {
  const { data, L, act, openSheet } = ctx;
  const add = async e => { e.preventDefault(); const form = e.target; if (await act(() => api('/schemes', 'POST', formData(e)), 'Scheme created')) form.reset(); };
  const archive = (s, archived) => act(() => api(`/schemes/${s.id}/archived`, 'PUT', { archived }), archived ? `${s.name} archived: no new chits on it` : `${s.name} restored`);
  const remove = s => act(() => api('/schemes/' + s.id, 'DELETE'), 'Scheme deleted');
  const usedBy = s => data.chits.filter(c => c.schemeId === s.id).length; // any chit, running or not, keeps its scheme
  const active = data.schemes.filter(s => !s.archived).sort(bySize), archived = data.schemes.filter(s => s.archived).sort(bySize);
  // Loans given on typed-in terms (Give amount) belong to no scheme: grouped by their terms, biggest first.
  const typed = {};
  for (const c of data.chits) if (!schemeOfChit(data.schemes, c)) (typed[c.schemeName] = typed[c.schemeName] || { name: c.schemeName, amount: c.amount, chits: [] }).chits.push(c);
  const typedGroups = Object.values(typed).sort(bySize);
  return (
    <>
      <Head title={L('Schemes', 'திட்டங்கள்')} sub="The shop owner receives the chit amount less the deduction on day one, then repays the full chit amount in equal daily collections." />
      {!active.length && <div className="note">No active schemes. Create one below, or restore an archived one, before adding members.</div>}
      <div className="grid g2">
        {active.map(s => { const mine = data.chits.filter(c => schemeOfChit(data.schemes, c) === s), live = mine.filter(c => c.status !== 'closed' && c.status !== 'awaiting'), used = usedBy(s), awaiting = mine.filter(c => c.status === 'awaiting').length;
          return (
            <div className="panel plan" key={s.id}>
              <span className="chip gold">{live.length} running{awaiting ? ` · ${awaiting} awaiting handover` : ''}</span>
              <b className="v num" style={{ marginTop: 8 }}>{money(s.amount)}<span style={{ fontSize: 14, color: 'var(--muted)' }}> chit</span></b>
              <h2>{s.name}</h2>
              <div style={{ marginTop: 10 }}>
                <KV k={`Deduction ${s.deductionPct}% at handover`}>− {money(s.deduction)}</KV><KV k="Handed to shop owner">{money(s.handover)}</KV>
                <KV k="Daily collection">{money(s.daily)} × {s.days} days</KV><KV k="Your income per chit">{money(s.deduction)}</KV>
                <KV k="Expected per day">{money(live.reduce((x, c) => x + c.daily, 0))}</KV>
              </div>
              <div className="acts" style={{ marginTop: 12 }}>
                <button className="btn sm" onClick={() => openSheet(<SchemeSheet ctx={ctx} scheme={s} />)}>Edit scheme</button>
                <button className="btn sm" onClick={() => archive(s, true)} title="Stop offering this scheme for new chits. Chits already on it carry on.">Archive</button>
                {used ? <span className="chip" title="A scheme cannot be deleted once a chit has been started on it">In use · {used} chit{used === 1 ? '' : 's'}</span>
                  : <button className="btn sm ghost" onClick={() => remove(s)}>Delete</button>}
                {mine.length > 0 && <Link className="btn sm" to={`/members?scheme=${s.id}`}>Open in Members</Link>}
              </div>
              <SchemeMembers ctx={ctx} chits={mine} />
            </div>
          ); })}
      </div>
      {typedGroups.length > 0 && <div className="panel"><div className="head"><div><h2>Loans on typed-in terms</h2><p className="sub">Given from Give amount with an amount and days that match no scheme. Loans that match a scheme are counted under it above. Biggest first.</p></div>
        <Link className="btn sm" to="/members?scheme=custom">Open in Members</Link></div>
        {typedGroups.map(g => <div key={g.name} style={{ marginTop: 10 }}><b className="num">{g.name}</b><SchemeMembers ctx={ctx} chits={g.chits} /></div>)}
      </div>}
      {archived.length > 0 && <div className="panel"><h2>Archived schemes</h2>
        <p className="sub">Not offered for new members or chits. Chits already started on them carry on unchanged.</p>
        <div className="rows" style={{ marginTop: 6 }}>
          {archived.map(s => { const used = usedBy(s), running = data.chits.filter(c => c.schemeId === s.id && c.status !== 'closed').length;
            return (
              <div className="row" key={s.id}>
                <div className="who"><b>{s.name}</b><span className="num">{money(s.amount)} chit · {money(s.daily)} × {s.days} days · {s.deductionPct}% deduction{used ? ` · ${running} of ${used} chit${used === 1 ? '' : 's'} still open` : ''}</span></div>
                <span className="chip">Archived</span>
                <div className="acts">
                  <button className="btn sm" onClick={() => archive(s, false)}>Restore</button>
                  {!used && <button className="btn sm ghost" onClick={() => remove(s)}>Delete</button>}
                </div>
              </div>
            ); })}
        </div>
      </div>}
      <div className="panel"><h2>New scheme</h2>
        <form className="form" style={{ marginTop: 12 }} onSubmit={add}>
          <label className="field">Name<input type="text" name="name" required /></label>
          <label className="field">Chit amount (₹)<input type="number" name="amount" min="100" step="100" required placeholder="100000" /></label>
          <label className="field">Days<input type="number" name="days" min="1" required placeholder="100" /></label>
          <label className="field">Deduction %<input type="number" name="deductionPct" min="0" max="50" step="0.5" defaultValue="10" required /></label>
          <button className="btn pri">Create scheme</button>
        </form>
      </div>
    </>
  );
}
