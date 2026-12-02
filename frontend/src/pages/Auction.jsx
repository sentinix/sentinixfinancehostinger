import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { api } from '../api/client.js';
import { Head } from '../components/parts.jsx';
import AuctionTab from '../auction/AuctionTab.jsx';
import { ConfirmButton } from '../auction/ui.jsx';
import { calcMonth, monthCount } from '../auction/calc.js';
import GroupTab from '../auction/GroupTab.jsx';
import ClientsTab from '../auction/ClientsTab.jsx';
import RoiTab from '../auction/RoiTab.jsx';
import PaymentsTab, { MonthPayments } from '../auction/PaymentsTab.jsx';
import LedgerTab from '../auction/LedgerTab.jsx';
import CollectionTab from '../auction/CollectionTab.jsx';

// Each tab has its own address, listed in the side menu under Auction chit (see App.jsx).
const TAB_PATH = { auction: '/auction', collection: '/auction/collection', ledger: '/auction/ledger', payments: '/auction/payments', group: '/auction/group', clients: '/auction/clients', roi: '/auction/roi' };
const TAB_OF = Object.fromEntries(Object.entries(TAB_PATH).map(([k, v]) => [v, k]));
const TITLE = { auction: ['Monthly auction', 'மாதாந்திர ஏலம்'], collection: ['Collection', 'வசூல்'], ledger: ['Ledger & history', 'கணக்கு & வரலாறு'], payments: ['Payments', 'கட்டணங்கள்'], group: ['Group & members', 'குழு & உறுப்பினர்கள்'], clients: ['Clients', 'வாடிக்கையாளர்கள்'], roi: ['Client ROI', 'லாப விகிதம்'] };

// Auction chit tracker. Talks to /api/auction, which needs the 'auction' permission.
export default function Auction({ ctx }) {
  const { L, navigate } = ctx;
  const tab = TAB_OF[useLocation().pathname] || 'auction';
  const setTab = k => navigate(TAB_PATH[k]);
  const [clients, setClients] = useState([]);
  const [groups, setGroups] = useState([]);
  const [current, setCurrent] = useState(null);
  const [status, setStatus] = useState({ text: 'Loading…', bad: false });
  const [payments, setPayments] = useState(null); // payments of the chosen group, loaded on the Monthly auction and Payments tabs
  const [payMonth, setPayMonth] = useState(null); // the month whose payments are open under the auction sheet
  const payRef = useRef(null);

  const reload = useCallback(async () => {
    const s = await api('/auction/state');
    setClients(s.clients); setGroups(s.groups);
  }, []);

  // Run a backend call; on failure show the reason and reload the true state.
  const run = useCallback(async fn => {
    setStatus({ text: 'Saving…', bad: false });
    try { const out = await fn(); setStatus({ text: 'All changes saved.', bad: false }); return out ?? true; }
    catch (e) { setStatus({ text: 'Not saved: ' + e.message, bad: true }); reload().catch(() => {}); return null; }
  }, [reload]);

  useEffect(() => {
    reload().then(() => setStatus({ text: 'All changes saved.', bad: false }))
      .catch(e => setStatus({ text: 'Cannot reach the backend: ' + e.message, bad: true }));
  }, [reload]);

  // The chosen group, else the first one still running. Archived groups are read-only until restored.
  const group = groups.find(g => g.id === current) || groups.find(g => !g.archived) || groups[0] || null;
  const clientName = id => clients.find(c => c.id === id)?.name || '(removed)';

  useEffect(() => {
    setPayments(null); setPayMonth(null);
    if ((tab !== 'payments' && tab !== 'auction' && tab !== 'collection' && tab !== 'ledger') || !group) return undefined;
    let live = true;
    api(`/auction/groups/${group.id}/payments`).then(p => live && setPayments(p))
      .catch(e => live && setStatus({ text: 'Cannot load payments: ' + e.message, bad: true }));
    return () => { live = false; };
  }, [tab, group?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // Bring the opened month's payments into view, since the auction sheet can be long.
  useEffect(() => { if (payMonth) payRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, [payMonth]);
  const addPayment = async body => {
    const p = await run(() => api(`/auction/groups/${group.id}/payments`, 'POST', body));
    if (p && p !== true) setPayments(ps => (ps || []).some(x => x.id === p.id) ? ps : [...(ps || []), p]); // a repeated submit answers with the same payment
    if (p && p.receiptNo) ctx.toast(`Receipt ${p.receiptNo}: ₹${p.amount.toLocaleString("en-IN")} saved`);
    return p && p !== true ? p : null; // the saved payment, for its receipt
  };
  // A wrong payment is reversed, never deleted: it stays on the list, marked reversed, and stops counting.
  const reversePayment = async (id, reason) => {
    const p = await run(() => api(`/auction/payments/${id}/reverse`, 'POST', { reason }));
    if (p && p !== true) setPayments(ps => (ps || []).map(x => (x.id === id ? p : x)));
    return !!p;
  };
  // An approver can also delete a receipt for good (asks for the delete password when one is set); its month is given back.
  const deletePayment = async id => {
    const r = await run(() => api(`/auction/payments/${id}`, 'DELETE'));
    if (r) { setPayments(ps => (ps || []).filter(x => x.id !== id)); ctx.toast('Receipt deleted'); }
    return !!r;
  };
  const payProps = { canApprove: ctx.can('auctionapprove'), user: ctx.user.username };

  const saveGroup = g => { setGroups(gs => gs.map(x => (x.id === g.id ? g : x))); return run(() => api('/auction/groups/' + g.id, 'PUT', g)); };
  const newGroup = async () => {
    const g = await run(() => api('/auction/groups', 'POST', { name: 'New Chit Group', value: 100000, divisor: 10, defComm: 5, members: [], months: {} }));
    if (g) { setGroups(gs => [...gs, g]); setCurrent(g.id); setTab('group'); }
  };
  const deleteGroup = async () => {
    if (await run(() => api('/auction/groups/' + group.id, 'DELETE'))) { setGroups(gs => gs.filter(x => x.id !== group.id)); setCurrent(null); }
  };
  const addClient = async c => {
    const made = await run(() => api('/auction/clients', 'POST', c));
    if (made) { setClients(cs => [...cs, made]); }
    return made;
  };
  const updateClient = c => { setClients(cs => cs.map(x => (x.id === c.id ? c : x))); return run(() => api('/auction/clients/' + c.id, 'PUT', c)); };
  const archiveClient = async (id, archived) => {
    const s = await run(() => api(`/auction/clients/${id}/archived`, 'PUT', { archived }));
    if (s) { setClients(s.clients); setGroups(s.groups); }
  };
  const deleteClient = async id => {
    const s = await run(() => api('/auction/clients/' + id, 'DELETE'));
    if (s) { setClients(s.clients); setGroups(s.groups); }
  };
  const joinGroup = (cid, gid) => {
    const g = groups.find(x => x.id === gid);
    if (g) saveGroup({ ...g, members: [...g.members, { cid, from: 1, to: g.divisor }] });
  };

  const setArchived = async archived => {
    const g = await run(() => api(`/auction/groups/${group.id}/archived`, 'PUT', { archived }));
    if (g) { setGroups(gs => gs.map(x => (x.id === g.id ? g : x))); setCurrent(g.id); }
  };
  const left = group ? Array.from({ length: monthCount(group) }, (_, i) => calcMonth(group, i + 1)).filter(c => !c.entered).length : 0;
  const active = groups.filter(g => !g.archived), archived = groups.filter(g => g.archived);

  const needsGroup = tab !== 'clients' && !group;

  return (
    <div className="ac">
      <Head title={L(...TITLE[tab])} sub={status.text}>
        <select aria-label="Chit group" style={{ width: 'auto' }} value={group?.id || ''} onChange={e => setCurrent(e.target.value)}>
          {!groups.length && <option value="">No group yet</option>}
          {active.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
          {archived.length > 0 && <optgroup label="Archived">{archived.map(g => <option key={g.id} value={g.id}>{g.name} (archived)</option>)}</optgroup>}
        </select>
        {group && tab !== 'clients' && (group.archived
          ? <button className="btn" onClick={() => setArchived(false)}>Restore group</button>
          : <ConfirmButton label="Archive group" confirmLabel={left ? `Archive with ${left} month${left === 1 ? '' : 's'} not auctioned?` : 'Confirm archive'} onConfirm={() => setArchived(true)} />)}
        <button className="btn pri" onClick={newGroup}>+ New group</button>
      </Head>
      {status.bad && <div className="alert" role="alert">{status.text}</div>}
      {group?.archived && tab !== 'clients' && <div className="alert-note">{group.name} is archived: its auction sheet and ROI are kept, read-only. Restore the group to make changes.</div>}

      {needsGroup ? (
        <div className="panel">
          <h2>No chit group yet</h2>
          <p className="sub">Add your clients under Clients, then create a chit group and add the clients to it as members.</p>
          <div className="row"><button className="btn pri" onClick={newGroup}>Create chit group</button></div>
        </div>
      ) : tab === 'auction' ? (
        <>
          <fieldset className="ro" disabled={group.archived}>
            <AuctionTab key={group.id} group={group} clientName={clientName} onChange={saveGroup} payments={payments} payMonth={payMonth} onPay={setPayMonth} />
          </fieldset>
          {payMonth && (
            <div ref={payRef} className="ac-pay">
              <MonthPayments key={group.id} group={group} month={payMonth} clientName={clientName} payments={payments} today={ctx.data.today} readOnly={!!group.archived} onAdd={addPayment} onReverse={reversePayment} onDelete={deletePayment} {...payProps}>
                <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                  <h2>Record payments · month {payMonth}</h2>
                  <button type="button" className="btn ghost" onClick={() => setPayMonth(null)}>Close</button>
                </div>
              </MonthPayments>
            </div>
          )}
        </>
      ) : tab === 'collection' ? (
        <CollectionTab key={group.id} group={group} clients={clients} clientName={clientName} payments={payments} today={ctx.data.today} readOnly={!!group.archived}
          business={ctx.data.settings.business} canApprove={payProps.canApprove} onAdd={addPayment} onDelete={deletePayment} />
      ) : tab === 'ledger' ? (
        <LedgerTab key={group.id} group={group} clients={clients} clientName={clientName} payments={payments} today={ctx.data.today} />
      ) : tab === 'payments' ? (
        <PaymentsTab key={group.id} group={group} clientName={clientName} payments={payments} today={ctx.data.today} readOnly={!!group.archived} onAdd={addPayment} onReverse={reversePayment} onDelete={deletePayment} {...payProps} />
      ) : tab === 'group' ? (
        <fieldset className="ro" disabled={group.archived}><GroupTab key={group.id} group={group} clients={clients} clientName={clientName} onChange={saveGroup} onDelete={deleteGroup} onAddClient={addClient} /></fieldset>
      ) : tab === 'clients' ? (
        <ClientsTab clients={clients} groups={groups} onAdd={addClient} onUpdate={updateClient} onDelete={deleteClient} onJoin={joinGroup} onArchive={archiveClient} />
      ) : (
        <RoiTab group={group} clientName={clientName} />
      )}
    </div>
  );
}
