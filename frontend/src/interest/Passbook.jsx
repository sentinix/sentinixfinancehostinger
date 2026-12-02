import React, { useState } from 'react';
import Modal from './Modal.jsx';
import { perDayView, inr, nice, MON } from './calc.js';

const pad = n => String(n).padStart(2, '0');
const CLS = { paid: 'p', missed: 'm', due: 'u' };

// Daily passbook for a per-day loan, like Thandal's: a calendar of every day since the loan, green when the day's
// interest came in, red when it was missed. Tap a red day (or today) to collect it; tap a green day to undo it.
export default function Passbook({ loan, days, today, readOnly, onCollect, onUndo, onPdf, onShare, onClose }) {
  const v = perDayView(loan, days, today);
  const [pick, setPick] = useState(null); // { date, amount, received } being collected, or null
  const byDate = Object.fromEntries(v.list.map(x => [x.date, x]));
  const months = [];
  const last = v.closedOn || (v.list.length ? v.list[v.list.length - 1].date : today);
  for (let [y, m] = loan.start.split('-').map(Number); `${y}-${pad(m)}` <= last.slice(0, 7); m === 12 ? (y++, m = 1) : m++) months.push([y, m]);
  const missed = v.list.filter(x => x.status === 'missed' || x.status === 'due');
  const missedTotal = missed.reduce((t, x) => t + x.amount, 0);
  const lowered = v.rateNow < loan.perDay; // a part repayment has brought the day's amount down

  const tap = x => {
    if (readOnly || !x) return;
    if (x.status === 'paid') { if (window.confirm(`Undo the interest received for ${nice(x.date)}?`)) onUndo(x.date); }
    else setPick({ date: x.date, amount: x.amount, received: today });
  };
  const collectAll = async () => {
    if (!window.confirm(`Collect ${missed.length} day${missed.length === 1 ? '' : 's'} (${inr(missedTotal)}) received today?`)) return;
    for (const x of missed) if (!(await onCollect(x.date, { amount: x.amount, received: today }))) break;
  };

  return (
    <Modal title={'Daily passbook: ' + loan.name} onClose={onClose}>
      <div className="pb">
        <p className="dim" style={{ margin: 0 }}>{inr(loan.principal)} lent on {nice(loan.start)} · {inr(loan.perDay)} a day on the full loan{lowered && !v.closed ? `, now ${inr(v.rateNow)} a day after part repayment` : ''}, every day until repaid{loan.phone ? ' · ' + loan.phone : ''}</p>
        <div className="pb-kv">
          <div><span>Days paid</span><b>{v.paidDays} · {inr(v.paidAmount)}</b></div>
          <div><span>Missed days</span><b className={v.missedDays ? 'bad' : ''}>{v.missedDays ? `${v.missedDays} · ${inr(v.missedAmount)}` : 'None'}</b></div>
          <div><span>Today</span><b>{v.closed ? 'Loan repaid' : v.dueToday ? `Due ${inr(v.rateNow)}` : 'Paid'}</b></div>
          <div><span>Owed now</span><b className={v.owed ? 'bad' : ''}>{inr(v.owed)}</b></div>
        </div>
        {v.closed && <p className="dim" style={{ margin: 0 }}>The loan was repaid on {nice(v.closedOn)}, so no interest is charged after that day.</p>}
        <div className="cals">
          {months.map(([y, m]) => {
            const n = new Date(y, m, 0).getDate(), first = new Date(y, m - 1, 1).getDay();
            return (
              <div key={y + '-' + m}>
                <div className="calh">{MON[m - 1]} {y}</div>
                <div className="cal">
                  {'SMTWTFS'.split('').map((x, i) => <b key={i}>{x}</b>)}
                  {Array.from({ length: first }, (_, i) => <i key={'x' + i} className="x" />)}
                  {Array.from({ length: n }, (_, i) => {
                    const k = `${y}-${pad(m)}-${pad(i + 1)}`, x = byDate[k];
                    const label = x ? `${nice(k)}: ${x.status === 'paid' ? 'paid ' + inr(x.paid.amount) + (x.paid.received !== k ? ', received ' + nice(x.paid.received) : '') : x.status === 'missed' ? 'missed' : 'due today'}` : nice(k);
                    const can = !readOnly && x;
                    return <i key={k} className={(x ? CLS[x.status] : 'x') + (k === today ? ' t' : '') + (can ? ' pick' : '')} title={label} aria-label={label}
                      role={can ? 'button' : undefined} tabIndex={can ? 0 : undefined}
                      onClick={() => tap(x)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tap(x); } }}>{i + 1}</i>;
                  })}
                </div>
              </div>
            );
          })}
        </div>
        <div className="pb-legend"><span className="pill ok">Paid</span><span className="pill late">Missed</span><span className="pill due">Due today</span><span className="dim">Today is outlined</span></div>
        {!readOnly && <p className="dim" style={{ margin: 0 }}>Tap a red day or today to collect it. Tap a green day to undo it.</p>}

        {pick && (
          <form className="pb-pick" onSubmit={async e => { e.preventDefault(); if (await onCollect(pick.date, { amount: Number(pick.amount), received: pick.received })) setPick(null); }}>
            <b>Collect interest for {nice(pick.date)}</b>
            <label>Amount (₹)<input type="number" min="0" step="1" value={pick.amount} onChange={e => setPick({ ...pick, amount: e.target.value })} required /></label>
            <label>Received on<input type="date" value={pick.received} max={today} onChange={e => setPick({ ...pick, received: e.target.value })} required /></label>
            <span><button className="primary" type="submit">Save</button> <button type="button" onClick={() => setPick(null)}>Cancel</button></span>
          </form>
        )}
        <div className="acts">
          {onPdf && <button onClick={onPdf}>Download passbook (PDF)</button>}
          {onShare && <button className="wa" onClick={onShare} title={loan.phone ? 'Send the passbook PDF to ' + loan.phone : 'Add the client\'s phone number to send it straight to them'}>Share on WhatsApp</button>}
          {!readOnly && missed.length > 1 && <button onClick={collectAll}>Collect all {missed.length} unpaid days ({inr(missedTotal)})</button>}
          <button className="primary" onClick={onClose}>Close</button>
        </div>
      </div>
    </Modal>
  );
}
