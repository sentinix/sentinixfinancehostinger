import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { CollectForm, printSaved, savedReceipt } from '../pages/ChitAuctions.jsx';
import { collectionPath, dateText, localToday, phoneText } from './chitBook.js';
import { RemarkLine } from '../components/CollectionPerson.jsx';
import { matchMember } from './memberPay.js';
import { PlanBadge, PlanButtons, PlanLine, PlanTabs } from './PaymentPlan.jsx';
import { PLANS, planTickets, short, spreads } from './paymentPlan.js';

const FIRST = 10, MORE = 40;
// Who to collect from today, over every group: filtered by how they pay, those behind first, each with a receipt that opens in place. dues: GET /chit/groups-dues (null while loading); reload fetches it again.
export default function CollectMembers({ L, dues, reload, plan, onPlan, canCollect, canEdit, toast }) {
  const [q, setQ] = useState(''), [limit, setLimit] = useState(FIRST), [open, setOpen] = useState(null), [busy, setBusy] = useState(false), [error, setError] = useState(''), [saved, setSaved] = useState(null), [mode, setMode] = useState('cash');
  const all = dues ? planTickets(dues.groups) : [], counts = dues && Object.fromEntries([['all', all.length], ...PLANS.map(p => [p, all.filter(t => t.plan.paymentPlan === p).length])]);
  const list = all.filter(t => (plan === 'all' || t.plan.paymentPlan === plan) && matchMember(t.member, q)), shown = list.slice(0, limit), behind = list.filter(t => t.plan.catchUpPaise > 0);
  const path = t => `/chit/groups/${t.group.id}/collection/${t.plan.month}`;
  const start = async (t, paise) => {
    setError(''); setSaved(null);
    if (open && open.key === t.key && open.paise === paise) { setOpen(null); return; }
    setOpen({ key: t.key, paise });
    try { const c = await api(path(t)), row = c.rows.find(r => r.memberId === t.member.memberId); setOpen(o => (o && o.key === t.key && o.paise === paise ? { ...o, row, modes: c.modes } : o)); } catch (e) { setError(e.message); setOpen(null); }
  };
  const save = async (t, b) => {
    setBusy(true); setError('');
    try {
      const v = await api(path(t) + '/payments', 'POST', { memberId: t.member.memberId, ...b });
      setSaved(savedReceipt(v, t.member.memberId)); setMode(b.mode); setOpen(null); toast?.(L('Payment collected', 'வசூல் செய்யப்பட்டது')); await reload();
    } catch (e) { setError(e.message); }
    setBusy(false);
  };
  const notPaid = async (t, b) => {
    setBusy(true); setError('');
    try { await api(`/chit/members/${t.member.memberId}/remarks`, 'POST', { ...b, groupId: t.group.id, month: t.plan.month }); setOpen(null); toast?.(L('Remark saved', 'குறிப்பு சேமிக்கப்பட்டது')); await reload(); } catch (e) { setError(e.message); }
    setBusy(false);
  };
  return (
    <div className="panel">
      <div className="head"><h2>{L('Every member', 'எல்லா உறுப்பினர்களும்')}</h2>{behind.length > 0 && <span className="sub">{L(`${short(behind.reduce((s, t) => s + t.plan.catchUpPaise, 0))} due up to today from ${behind.length}`, `இன்று வரை ${behind.length} பேரிடம் ${short(behind.reduce((s, t) => s + t.plan.catchUpPaise, 0))}`)}</span>}</div>
      <PlanTabs L={L} value={plan} counts={counts} onPick={p => { setLimit(FIRST); setOpen(null); onPlan(p); }} />
      <input type="search" className="pp-find" value={q} onChange={e => { setQ(e.target.value); setLimit(FIRST); }} aria-label={L('Find a member in this list', 'இந்த பட்டியலில் உறுப்பினரைத் தேடு')} placeholder={L('Filter by name or phone', 'பெயர் அல்லது போன் மூலம் வடிகட்டு')} />
      {saved && <div className="row" style={{ background: 'var(--good-soft)', padding: '8px 12px', borderRadius: 8, margin: '6px 0' }}><span>{L('Payment saved for ', 'வசூல் சேமிக்கப்பட்டது: ')}<b>{saved.name}</b> · {L('receipt', 'ரசீது')} <b>{saved.no}</b></span>
        <button type="button" className="btn sm pri" onClick={() => printSaved(saved).catch(e => setError(e.message))}>{L('Print receipt', 'ரசீது அச்சிடு')}</button><button type="button" className="btn sm" onClick={() => setSaved(null)}>{L('Close', 'மூடு')}</button></div>}
      {error && <p className="neg" role="alert">{error}</p>}
      {!dues ? <p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p> : !list.length ? <p className="note">{q ? L(`No member matches “${q}”.`, `“${q}” என்ற உறுப்பினர் இல்லை.`) : L('No member pays this way. Set the plan in the group, under Members & settings.', 'இப்படிச் செலுத்தும் உறுப்பினர் இல்லை. குழுவின் உறுப்பினர்கள் & அமைப்புகளில் மாற்றலாம்.')}</p>
        : <ul className="pp-list">{shown.map(t => { const p = t.plan, isOpen = open && open.key === t.key;
          return <li key={t.key} className={isOpen ? 'on' : ''}>
            <div className="pp-who"><b>{t.member.name}</b> {spreads(p) && <PlanBadge L={L} plan={p.paymentPlan} />}<div className="sub"><Link to={collectionPath(t.group.id, p.month)}>{t.group.name}</Link> · {L(`month ${p.month}`, `மாதம் ${p.month}`)} · {phoneText(t.member.phone)}</div>
              <PlanLine L={L} plan={p} /><RemarkLine L={L} r={t.member.remark} dateText={dateText} />
              {p.previousShortPaise > 0 && <div className="neg pp-early">{L(`Earlier months short ${short(p.previousShortPaise)}`, `முந்தைய மாத குறைவு ${short(p.previousShortPaise)}`)}</div>}</div>
            {canCollect && <div className="pp-do">{spreads(p) ? <PlanButtons L={L} plan={p} open={!!isOpen} onOpen={x => start(t, x)} /> : <button type="button" className={'btn sm' + (p.catchUpPaise > 0 || p.previousShortPaise > 0 ? ' pri collect' : '')} aria-expanded={!!isOpen} onClick={() => start(t, null)}>{L('Collect', 'வசூல் செய்')}</button>}</div>}
            {isOpen && <div className="open-panel pp-form">{!open.row ? <p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p>
              : <CollectForm key={open.key + open.paise} L={L} r={open.row} month={p.month} modes={open.modes} busy={busy} startPaise={open.paise} canPickDate={canEdit} defaults={{ mode, date: localToday() }} onCancel={() => setOpen(null)} onSave={b => save(t, b)} onNotPaid={b => notPaid(t, b)} />}</div>}
          </li>; })}</ul>}
      {list.length > shown.length && <button type="button" className="btn sm" onClick={() => setLimit(n => n + MORE)}>{L(`Show more (${list.length - shown.length} left)`, `மேலும் காட்டு (${list.length - shown.length})`)}</button>}
    </div>
  );
}
