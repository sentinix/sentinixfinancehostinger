import React, { useState } from 'react';
import Modal from './Modal.jsx';
import { nice, inr, monthLabel, receivedMarks } from './calc.js';

export default function RepayModal({ loan, paid = {}, today, onSave, onDelete, onUnmark, onClose }) {
  const blank = { amount: '', interest: '', date: today };
  const [f, setF] = useState(blank);
  const [editId, setEditId] = useState(null);
  const [err, setErr] = useState('');
  const set = k => e => { setErr(''); setF({ ...f, [k]: e.target.value }); };

  const submit = async e => {
    e.preventDefault();
    const body = { date: f.date, amount: Number(f.amount) || 0, interest: Number(f.interest) || 0 };
    if (!(body.amount > 0 || body.interest > 0)) return setErr('Enter a principal or an interest amount.');
    await onSave(body, editId);
    setEditId(null); setF(blank);
  };
  const edit = r => { setEditId(r.id); setErr(''); setF({ amount: r.amount || '', interest: r.interest || '', date: r.date }); };
  const remove = async r => { await onDelete(r.id); if (editId === r.id) { setEditId(null); setF(blank); } };
  // Interest marked received from the monthly table is part of the history too (undone there or here), in date order with the repayments.
  const list = [...loan.repayments.map(r => ({ ...r, kind: 'repayment' })), ...receivedMarks(loan, paid).map(m => ({ ...m, kind: 'mark', id: 'mark-' + m.ym }))]
    .sort((a, b) => a.date.localeCompare(b.date));

  return (
    <Modal title={'Repayments: ' + loan.name} onClose={onClose}>
      <div className="rlist">
        {list.length === 0 && <div className="dim">No repayments recorded yet.</div>}
        {list.map(r => r.kind === 'mark' ? (
          <div className="rrow" key={r.id}>
            <span>{nice(r.date)}</span>
            <span className="num">Interest for {monthLabel(r.ym)}<br /><b>{inr(r.amount)}</b> <span className="dim">marked received</span></span>
            <span>{onUnmark && <button type="button" className="link" onClick={() => onUnmark(r.ym)}>Undo</button>}</span>
          </div>
        ) : (
          <div className="rrow" key={r.id}>
            <span>{nice(r.date)}</span>
            <span className="num">Principal <b>{inr(r.amount)}</b><br />Interest <b>{inr(r.interest || 0)}</b></span>
            <span>
              <button type="button" className="link" onClick={() => edit(r)}>{editId === r.id ? 'Editing' : 'Edit'}</button>
              <button type="button" className="link" onClick={() => remove(r)}>Remove</button>
            </span>
          </div>
        ))}
      </div>
      <form className="form" onSubmit={submit}>
        <label>Principal (₹)<input type="number" min="0" step="1" placeholder="0" value={f.amount} onChange={set('amount')} /></label>
        <label>Interest (₹)<input type="number" min="0" step="1" placeholder="0" value={f.interest} onChange={set('interest')} /></label>
        <label className="full">Date<input type="date" value={f.date} onChange={set('date')} required /></label>
        {err && <div className="full err">{err}</div>}
        <div className="acts">
          <button type="button" onClick={onClose}>Close</button>
          <button className="primary">{editId ? 'Save changes' : 'Add repayment'}</button>
        </div>
      </form>
    </Modal>
  );
}
