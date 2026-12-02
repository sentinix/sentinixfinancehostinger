import React, { useState } from 'react';
import Modal from './Modal.jsx';

export default function LoanModal({ loan, today, onSave, onClose }) {
  const [f, setF] = useState(() => loan
    ? { name: loan.name, phone: loan.phone, principal: loan.principal, rate: loan.rate, method: loan.method, start: loan.start, dueDay: loan.dueDay, perDay: loan.perDay || '' }
    : { name: '', phone: '', principal: '', rate: '', method: 'monthly', start: today, dueDay: '', perDay: '' });
  const perday = f.method === 'perday'; // a fixed amount every day: no rate or due day
  const set = k => e => setF({ ...f, [k]: e.target.value });
  const submit = e => {
    e.preventDefault();
    onSave(perday ? { ...f, name: f.name.trim(), principal: Number(f.principal), perDay: Number(f.perDay), rate: 0, dueDay: 1 }
      : { ...f, name: f.name.trim(), principal: Number(f.principal), rate: Number(f.rate), dueDay: Number(f.dueDay) });
  };
  return (
    <Modal title={loan ? 'Edit loan: ' + loan.name : 'Add client loan'} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <label className="full">Client name<input value={f.name} onChange={set('name')} required autoFocus /></label>
        <label>Phone<input value={f.phone} onChange={set('phone')} inputMode="tel" /></label>
        <label>Loan amount (₹)<input type="number" min="1" step="1" value={f.principal} onChange={set('principal')} required /></label>
        <label>Interest type
          <select value={f.method} onChange={set('method')}>
            <option value="monthly">Monthly on balance</option>
            <option value="daily">Daily basis</option>
            <option value="perday">Fixed amount per day (collected daily)</option>
          </select>
        </label>
        {perday
          ? <label>Interest per day (₹)<input type="number" min="1" step="1" value={f.perDay} onChange={set('perDay')} required placeholder="200" /></label>
          : <label>Rate per month (%)<input type="number" min="0" step="0.01" value={f.rate} onChange={set('rate')} required /></label>}
        <label>Loan date<input type="date" value={f.start} onChange={set('start')} required /></label>
        {perday
          ? <p className="dim full" style={{ margin: 0 }}>Charged every day from the day after the loan date, holidays included, until the loan is repaid. A part repayment lowers the day's amount in proportion from the next day.</p>
          : <label>Due day of month<input type="number" min="1" max="31" value={f.dueDay} onChange={set('dueDay')} required /></label>}
        <div className="acts">
          <button type="button" onClick={onClose}>Cancel</button>
          <button className="primary">Save loan</button>
        </div>
      </form>
    </Modal>
  );
}
