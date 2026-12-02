import React from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { useLoad, DataTable, FinHead, Tabs, ErrorBox, Loading } from '../finance/ui.jsx';
import { dateText } from '../finance/fin.js';
import { can, askReason } from './parts.jsx';

// Editing or deleting a bill or an arrival that is already made needs the admin's approval: staff ask (with a reason), the admin approves or refuses.
// An approver deletes directly (the reason is kept). An approved edit lets the one who asked change the bill once.
const WORD = { invoice: ['Bill', 'பில்'], arrival: ['Arrival', 'வரவு'] };
const PATH = { invoice: id => '/veg/invoices/' + id, arrival: id => '/veg/arrival-entry?id=' + id };

// Staff: "Request edit" / "Request delete".
export function requestChange(ctx, { kind, id, no, action, onDone }) {
  const { L } = ctx, del = action === 'delete';
  askReason(ctx, { title: del ? L(`Ask to delete ${no}`, `${no} நீக்கக் கேள்`) : L(`Ask to edit ${no}`, `${no} திருத்தக் கேள்`), confirmLabel: L('Send to the admin', 'அட்மினுக்கு அனுப்பு'), safe: true,
    field: del ? L('Why should it be deleted?', 'ஏன் நீக்க வேண்டும்?') : L('What should be changed?', 'என்ன மாற்ற வேண்டும்?'),
    children: <p className="sub">{L('The admin sees this and approves or refuses. Nothing changes until then.', 'அட்மின் ஒப்புதல் தரும் வரை மாற்றம் இல்லை.')}</p>,
    onConfirm: async reason => { const r = await api('/veg/change-requests', 'POST', { kind, targetId: id, action, reason }); ctx.toast(r.status === 'done' ? L(`${no} deleted`, `${no} நீக்கப்பட்டது`) : L('Sent to the admin', 'அனுப்பப்பட்டது')); if (onDone) onDone(); } });
}

// Staff deleting their own bill or arrival of today: deleted at once (the server checks it is theirs and of today; an arrival already billed or in a Patti
// still goes to the admin). Any other: "Request delete".
export const ownToday = (ctx, by, date) => date === ctx.data.today && ((!!by && by === ctx.user.username) || can(ctx, 'vegdayedit'));   // the day's entries: your own, or anyone's with 'edit and delete the day's entries'
export function deleteOwnOrAsk(ctx, { kind, id, no, own, onDone }) {
  const { L } = ctx;
  if (!own) return requestChange(ctx, { kind, id, no, action: 'delete', onDone });
  askReason(ctx, { title: L(`Delete ${no}`, `${no} நீக்கு`), confirmLabel: L('Delete', 'நீக்கு'),
    field: L('Why delete it?', 'ஏன் நீக்க வேண்டும்?'),
    children: <p className="sub">{L('Your own entry of today: it is deleted now and stays in the history. Earlier days need the admin.', 'இன்றைய உங்கள் பதிவு: இப்போதே நீக்கப்படும். முந்தைய நாட்களுக்கு அட்மின் ஒப்புதல் தேவை.')}</p>,
    onConfirm: async reason => { const r = await api('/veg/change-requests', 'POST', { kind, targetId: id, action: 'delete', reason }); ctx.toast(r.status === 'done' ? L(`${no} deleted`, `${no} நீக்கப்பட்டது`) : L('Sent to the admin', 'அனுப்பப்பட்டது')); if (onDone) onDone(); } });
}

// An approver deletes at once: the request and its approval are made together so it is on record with the reason.
export function deleteNow(ctx, { kind, id, no, onDone }) {
  const { L } = ctx;
  askReason(ctx, { title: L(`Delete ${no}`, `${no} நீக்கு`), confirmLabel: L('Delete', 'நீக்கு'),
    children: <p className="sub">{kind === 'invoice' ? L('The bill is cancelled: its stock goes back and money received on it is reversed. It stays in the history.', 'பில் ரத்தாகும்; இருப்பு திரும்பும்; பெற்ற தொகை திருப்பப்படும்.') : L('The arrival is discarded and stays in the history. If it was approved, its approval is undone first.', 'வரவு நீக்கப்படும்; வரலாற்றில் இருக்கும்.')}</p>,
    onConfirm: async reason => { const r = await api('/veg/change-requests', 'POST', { kind, targetId: id, action: 'delete', reason }); await api(`/veg/change-requests/${r.id}/approve`, 'POST', {}); ctx.toast(L(`${no} deleted`, `${no} நீக்கப்பட்டது`)); if (onDone) onDone(); } });
}

// An approver (Super Admin or Vegetables admin) deletes an arrival, a bill or a Patti with what was made from it: first the list of what goes with it (its bills and
// Pattis, money received and paid, which is reversed), then the reason. Everything is kept, marked deleted, and listed in the activity log.
const KIND = { arrival: ['arrival', 'வரவு'], invoice: ['bill', 'பில்'], patti: ['Patti', 'பட்டி'] };
export async function deleteWithLinks(ctx, { kind, id, no, onDone }) {
  const { L } = ctx;
  let plan;
  try { plan = await api(`/veg/delete-plan?kind=${kind}&id=${id}`); } catch (e) { ctx.toast(e.message); return; }
  const inr = p => '₹' + (p / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 });
  const bills = plan.invoices.filter(i => kind !== 'invoice' || i.id !== id), pattis = plan.pattis.filter(p => kind !== 'patti' || p.id !== id);
  const received = plan.invoices.reduce((t, i) => t + i.receivedPaise, 0), paid = plan.pattis.reduce((t, p) => t + p.paidPaise, 0);
  // The Super Admin deleting an arrival may keep its stock in stock (the bills go, the stock it made stays, used or not).
  let keepStock = false;
  const superAdmin = kind === 'arrival' && (!!(ctx.user && ctx.user.isAdmin) || can(ctx, 'vegsuperedit'));
  const KeepBox = () => { const [on, setOn] = React.useState(false); return <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', margin: '8px 0' }}><input type="checkbox" checked={on} onChange={e => { keepStock = e.target.checked; setOn(e.target.checked); }} />
    <span><b>{L('Delete the bills and keep its stock in stock', 'பில்களை நீக்கி இருப்பை அப்படியே வைக்கவும்')}</b><br /><small>{L('Super Admin only: the arrival and its bills are deleted, but the stock it made is not taken back, even if it was used. Use it when the stock cannot be taken back.', 'சூப்பர் அட்மின் மட்டும்: வரவும் பில்களும் நீக்கப்படும்; இருப்பு திரும்பப் பெறப்படாது.')}</small></span></label>; };
  askReason(ctx, { title: L(`Delete ${KIND[kind][0]} ${no}`, `${KIND[kind][1]} ${no} நீக்கு`), confirmLabel: L('Delete', 'நீக்கு'), field: L('Why is it wrong?', 'ஏன் தவறு?'),
    children: <div className="sub">
      {superAdmin && <KeepBox />}
      {pattis.length > 0 && <p style={{ margin: '4px 0' }}><b>{L('Pattis deleted with it', 'சேர்ந்து நீக்கப்படும் பட்டிகள்')}:</b> {pattis.map(p => `${p.pattiNo} (${inr(p.netPayablePaise)})`).join(', ')}</p>}
      {bills.length > 0 && <p style={{ margin: '4px 0' }}><b>{L('Bills deleted with it', 'சேர்ந்து நீக்கப்படும் பில்கள்')}:</b> {bills.map(i => `${i.invoiceNo} (${inr(i.totalPaise)})`).join(', ')}</p>}
      {received > 0 && <p style={{ margin: '4px 0' }}>{L(`Money received on the bills (${inr(received)}) is reversed.`, `பில்களில் பெற்ற ${inr(received)} ரத்தாகும்.`)}</p>}
      {paid > 0 && <p style={{ margin: '4px 0' }}>{L(`Money paid to the farmer on the Patti (${inr(paid)}) is reversed.`, `பட்டியில் செலுத்திய ${inr(paid)} ரத்தாகும்.`)}</p>}
      {plan.invoices.some(i => i.otherArrivals > 0) && <p style={{ margin: '4px 0' }}>{L('A bill also has vegetables of other arrivals: those go back to Billing.', 'பிற வரவுகளின் வரிகள் மீண்டும் பில்லிங்கிற்கு.')}</p>}
      {kind === 'invoice' && <p style={{ margin: '4px 0' }}>{L('Only this bill is deleted. Its arrival is not deleted: its vegetables go back to Billing. A farmer\'s Patti that pays for its sales stays, and the next bill of those vegetables goes into the same Patti.', 'இந்த பில் மட்டும் நீக்கப்படும். வரவு நீக்கப்படாது: மீண்டும் பில்லிங்கிற்கு. விவசாயி பட்டி அப்படியே இருக்கும்; அடுத்த பில் அதே பட்டியில் சேரும்.')}</p>}
      {kind === 'patti' && <p style={{ margin: '4px 0' }}>{L('Only this Patti is deleted. Its bills and arrivals stay as they are.', 'இந்த பட்டி மட்டும் நீக்கப்படும். பில்களும் வரவுகளும் அப்படியே இருக்கும்.')}</p>}
      {kind !== 'arrival' && pattis.length + (kind === 'patti' ? 1 : 0) > 0 && <p style={{ margin: '4px 0' }}>{L('The sales in a deleted Patti wait for a new Patti.', 'நீக்கிய பட்டியின் விற்பனை புதிய பட்டிக்கு காத்திருக்கும்.')}</p>}
      <p style={{ margin: '4px 0' }}>{L('Stock goes back and nothing is owed for what is deleted. It stays in the history, marked deleted, with your reason.', 'இருப்பு திரும்பும்; வரலாற்றில் நீக்கப்பட்டதாக இருக்கும்.')}</p></div>,
    onConfirm: async reason => { const r = await api('/veg/delete', 'POST', { kind, id, reason, ...(keepStock ? { keepStock: true } : {}) }); ctx.toast(L(`Deleted: ${[...r.pattis.map(x => x.pattiNo), ...r.invoices, ...(r.arrival ? [r.arrival] : [])].join(', ')}`, `நீக்கப்பட்டது`)); if (onDone) onDone(r); } });
}

// The requests for one thing (a bill or an arrival), for its own screen: { open: request|null, allowedEdit: request|null }.
export function useRequestsFor(kind, id) {
  const { data, reload } = useLoad(() => (id ? api(`/veg/change-requests?kind=${kind}&targetId=${id}`) : Promise.resolve({ rows: [] })), [kind, id]);
  const rows = (data && data.rows) || [];
  return { open: rows.find(r => r.status === 'open') || null, allowedEdit: rows.find(r => r.action === 'edit' && r.status === 'approved') || null, reload };
}

const STATUS = { open: ['Waiting for the admin', 'அட்மினுக்காக காத்திருக்கிறது'], approved: ['Approved: you may edit once', 'ஒப்புதல்: ஒரு முறை திருத்தலாம்'], rejected: ['Refused', 'மறுக்கப்பட்டது'], done: ['Done', 'முடிந்தது'] };

// The requests screen. An approver answers open requests; anyone else sees their own and what became of them.
export function ChangeRequests({ ctx }) {
  const { L } = ctx, approver = can(ctx, 'vegapprove'), [tab, setTab] = React.useState('open');
  const { data, error, reload } = useLoad(() => api('/veg/change-requests' + (tab === 'open' ? '?status=open' : '')), [tab]);
  const rows = data ? data.rows.filter(r => tab === 'open' || r.status !== 'open') : [];
  const act = (r, yes) => askReason(ctx, { title: (yes ? L('Approve ', 'ஒப்புதல் ') : L('Refuse ', 'மறு ')) + `${L(...(WORD[r.kind] || ['', '']))} ${r.targetNo}`, confirmLabel: yes ? L('Approve', 'ஒப்புதல்') : L('Refuse', 'மறு'), safe: yes, field: yes ? L('Note (optional)', 'குறிப்பு') : L('Answer', 'பதில்'),
    children: <p className="sub">{r.action === 'delete' ? (yes ? L('It is deleted now.', 'இப்போதே நீக்கப்படும்.') : L('It stays as it is.', 'அப்படியே இருக்கும்.')) : (yes ? L('The one who asked can change it once.', 'கேட்டவர் ஒரு முறை திருத்தலாம்.') : L('It stays as it is.', 'அப்படியே இருக்கும்.'))}<br />“{r.reason}” · {r.by}</p>,
    onConfirm: async why => { if (yes) await api(`/veg/change-requests/${r.id}/approve`, 'POST', { answer: why }); else await api(`/veg/change-requests/${r.id}/reject`, 'POST', { answer: why }); ctx.toast(yes ? L('Approved', 'ஒப்புதல்') : L('Refused', 'மறுக்கப்பட்டது')); reload(); } });
  return (
    <>
      <FinHead title={L('Edit & delete requests', 'திருத்த / நீக்க கோரிக்கைகள்')} sub={approver ? L('Staff ask to edit or delete a bill or an arrival; you approve or refuse.', 'ஊழியர்கள் கேட்கிறார்கள்; நீங்கள் ஒப்புதல் அல்லது மறுப்பு.') : L('Your requests to the admin.', 'உங்கள் கோரிக்கைகள்.')} />
      <Tabs label="Requests" value={tab} onChange={setTab} tabs={[['open', L('Open', 'திறந்தவை')], ['all', L('Answered', 'பதிலளித்தவை')]]} />
      <ErrorBox error={error} retry={reload} />
      {!data ? <Loading /> : <div className="panel"><DataTable rows={rows} rowKey={r => r.id} pageSize={50} empty={tab === 'open' ? L('No open requests.', 'திறந்த கோரிக்கைகள் இல்லை.') : L('Nothing answered yet.', 'பதில் இல்லை.')} columns={[
        { key: 'at', label: L('Asked', 'கேட்டது'), render: r => <>{dateText((r.at || '').slice(0, 10))}<br /><small className="sub">{(r.at || '').slice(11)} · {r.by}</small></> },
        { key: 'targetNo', label: L('For', 'எதற்கு'), render: r => <><Link to={PATH[r.kind](r.targetId)}>{r.targetNo}</Link><br /><small className="sub">{L(...(WORD[r.kind] || ['', '']))}</small></> },
        { key: 'action', label: L('Ask', 'கோரிக்கை'), render: r => (r.action === 'delete' ? L('Delete', 'நீக்கு') : L('Edit', 'திருத்து')) },
        { key: 'reason', label: L('Reason', 'காரணம்') },
        { key: 'status', label: L('Status', 'நிலை'), render: r => <>{L(...(STATUS[r.status] || [r.status, r.status]))}{r.answer ? <><br /><small className="sub">{r.answeredBy}: {r.answer}</small></> : null}</> },
        { key: 'act', label: '', nosort: true, render: r => (approver && r.status === 'open' ? <div className="acts" style={{ flexWrap: 'nowrap' }}><button className="btn sm pri" onClick={() => act(r, true)}>{L('Approve', 'ஒப்புதல்')}</button><button className="btn sm ghost" onClick={() => act(r, false)}>{L('Refuse', 'மறு')}</button></div>
          : r.status === 'approved' && r.kind === 'invoice' && r.action === 'edit' && !approver ? <Link className="btn sm pri" to={PATH.invoice(r.targetId) + '?edit=1'}>{L('Edit now', 'திருத்து')}</Link> : null) }]} /></div>}
    </>
  );
}
