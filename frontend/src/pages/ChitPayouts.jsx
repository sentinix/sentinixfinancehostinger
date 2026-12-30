import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { localToday } from '../chit/chitBook.js';
import { TaskRow } from '../chit/TaskLists.jsx';
import { Tile, Tiles } from '../chit/Tiles.jsx';
import { short } from '../chit/paymentPlan.js';
import { Payout } from './ChitAuctions.jsx';

// Pay winners: every payout still to make, over all groups. Pay opens the same payout form as the auction screen, here in the list.
export default function ChitPayouts({ L, canEdit, toast, auctionId, onOpen }) {
  const [list, setList] = useState(null), [error, setError] = useState(''), [detail, setDetail] = useState(null);
  const load = useCallback(() => api(`/chit/to-pay?date=${localToday()}`).then(r => { setList(r.toPay); setError(''); return r.toPay; }).catch(e => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);
  const row = list && list.find(p => p.auctionId === auctionId), groupId = row ? row.groupId : '';
  const loadDetail = useCallback(async () => {
    if (!groupId) { setDetail(null); return; }
    try { const d = await api(`/chit/groups/${groupId}/auctions`); setDetail({ a: d.months.flatMap(m => m.auctions).find(x => x.id === auctionId), held: d.held || [] }); setError(''); } catch (e) { setError(e.message); }
  }, [groupId, auctionId]);
  useEffect(() => { setDetail(null); loadDetail(); }, [loadDetail]);
  const changed = async () => {
    const left = await load();
    if (left && left.some(p => p.auctionId === auctionId)) { toast?.(L('Payout saved', 'வழங்கல் சேமிக்கப்பட்டது')); await loadDetail(); }
    else if (left) { toast?.(L('Paid in full', 'முழுதும் செலுத்தப்பட்டது')); onOpen(''); }
  };
  if (!list) return <div className="panel">{error ? <p className="neg" role="alert">{error}</p> : <p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p>}</div>;
  const rows = [...list].sort((a, b) => b.toPayPaise - a.toPayPaise);
  return (
    <div className="grid" style={{ gap: 14 }}>
    <Tiles><Tile label={L('Still to pay', 'இன்னும் வழங்க வேண்டியது')} value={short(rows.reduce((t, p) => t + p.toPayPaise, 0))} className={rows.length ? 'gold' : ''} /><Tile label={L('Winners waiting', 'காத்திருக்கும் வெற்றியாளர்கள்')} value={rows.length} /></Tiles>
    <div className="panel">
      {error && <p className="neg" role="alert">{error}</p>}
      {!rows.length ? <p className="note">{L('No pending payouts. Every winner has been paid.', 'வழங்க வேண்டியது எதுவும் இல்லை. எல்லா வெற்றியாளர்களுக்கும் வழங்கப்பட்டது.')}</p> : <>
        <ul className="task-list">{rows.map(p => { const open = p.auctionId === auctionId;
          return <React.Fragment key={p.auctionId}>
            <TaskRow title={p.winnerName} sub={<>{p.groupName} · {L(`Month ${p.month}`, `மாதம் ${p.month}`)}</>} status={short(p.toPayPaise)} tone="gold">
              <button type="button" className={'btn sm ' + (open ? '' : 'pri pay')} aria-expanded={open} onClick={() => onOpen(open ? '' : p.auctionId)}>{open ? L('Close', 'மூடு') : canEdit ? L('Pay Winner', 'வழங்கு') : L('View', 'பார்')}</button></TaskRow>
            {open && <li className="task-open">{detail && detail.a
              ? <Payout L={L} key={detail.a.id + detail.a.payouts.length} a={detail.a} held={detail.held.filter(h => h.auctionId !== detail.a.id && h.leftPaise > 0)} canEdit={canEdit} onClose={() => onOpen('')} onChanged={changed} onVerified={loadDetail} onError={setError} />
              : <p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p>}</li>}
          </React.Fragment>; })}</ul></>}
    </div>
    </div>
  );
}
