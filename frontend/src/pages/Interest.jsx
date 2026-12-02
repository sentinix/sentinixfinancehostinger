import React, { useEffect, useState } from 'react';
import { api as http } from '../api/client.js';
import { todayIso, shiftYm, nice, inr, out, pending, interestReceived, lastReceived, monthRows, earlierPending, perDayView, METHOD } from '../interest/calc.js';
import LoanModal from '../interest/LoanModal.jsx';
import RepayModal from '../interest/RepayModal.jsx';
import Passbook from '../interest/Passbook.jsx';

// Calls to /api/interest. Every call answers with the full state { loans, paid }.
const api = {
  getState: () => http('/interest/state'),
  saveLoan: (loan, id) => (id ? http('/interest/loans/' + id, 'PUT', loan) : http('/interest/loans', 'POST', loan)),
  deleteLoan: id => http('/interest/loans/' + id, 'DELETE'),
  saveRepayment: (loanId, r, rid) => (rid ? http(`/interest/loans/${loanId}/repayments/${rid}`, 'PUT', r) : http(`/interest/loans/${loanId}/repayments`, 'POST', r)),
  deleteRepayment: (loanId, rid) => http(`/interest/loans/${loanId}/repayments/${rid}`, 'DELETE'),
  markReceived: (loanId, ym, body) => http(`/interest/loans/${loanId}/interest/${ym}`, 'PUT', body),
  unmarkReceived: (loanId, ym) => http(`/interest/loans/${loanId}/interest/${ym}`, 'DELETE'),
  markDay: (loanId, date, body) => http(`/interest/loans/${loanId}/days/${date}`, 'PUT', body),
  unmarkDay: (loanId, date) => http(`/interest/loans/${loanId}/days/${date}`, 'DELETE'),
  setArchived: (loanId, archived) => http(`/interest/loans/${loanId}/archived`, 'PUT', { archived })
};
// Principal not yet repaid, counting every repayment recorded (as the server does for archiving).
const principalLeft = l => l.principal - l.repayments.reduce((t, r) => t + (r.amount || 0), 0);

// Interest ledger: monthly interest to collect from clients, loans, repayments and statement PDFs.
export default function Interest({ ctx }) {
  const { L } = ctx;
  const today = todayIso();
  const [db, setDb] = useState({ loans: [], paid: {}, days: {} });
  const [bookId, setBookId] = useState(null); // the per-day loan whose daily passbook is open
  const [ym, setYm] = useState(today.slice(0, 7));
  const [loanModal, setLoanModal] = useState(null);   // null, or { loan } (loan undefined = add)
  const [repayId, setRepayId] = useState(null);
  const [marking, setMarking] = useState(null); // { id, date }: the loan whose interest is being marked received, and the date asked
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  // Runs an API call and replaces the state with the server's answer.
  const run = async fn => {
    try { setError(''); setDb(await fn()); return true; }
    catch (e) { setError(e.message); return false; }
  };
  useEffect(() => { run(api.getState).finally(() => setLoading(false)); }, []);
  useEffect(() => setMarking(null), [ym]); // a new month starts with nothing being marked

  const { loans, paid } = db, days = db.days || {};
  const perday = loans.filter(l => l.method === 'perday' && !l.archived);
  const views = Object.fromEntries(perday.map(l => [l.id, perDayView(l, days[l.id], today)]));
  const bookLoan = loans.find(l => l.id === bookId);
  const rows = monthRows(loans, paid, ym);
  const toCollect = rows.reduce((t, o) => t + o.r.amount, 0);
  const collected = rows.reduce((t, o) => t + (o.p || o.c ? o.r.amount : 0), 0);
  const earlier = earlierPending(loans, paid, ym);
  const lent = loans.reduce((t, l) => t + Math.max(0, out(l, today)), 0);
  const repayLoan = loans.find(l => l.id === repayId);

  const active = loans.filter(l => !l.archived), archivedLoans = loans.filter(l => l.archived);
  const archive = (l, on) => run(() => api.setArchived(l.id, on));
  const loanTable = list => (
    <table>
      <thead><tr><th>Client</th><th>Loan date</th><th className="num">Loan amount</th><th className="num">Principal returned</th><th className="num">Interest received</th><th className="num">Balance</th><th className="num">Interest pending</th><th>Terms</th><th></th></tr></thead>
      <tbody>
        {list.map(l => {
          const b = Math.max(0, out(l, today)), left = principalLeft(l);
          const pv = l.method === 'perday' ? perDayView(l, days[l.id], today) : null;
          const q = pv ? { total: pv.owed, months: 0, days: pv.missedDays + (pv.dueToday ? 1 : 0) } : pending(l, paid, today.slice(0, 7));
          return (
            <tr key={l.id}>
              <td>{l.name}<div className="dim">{l.phone}</div></td>
              <td>{nice(l.start)}</td>
              <td className="num">{inr(l.principal)}</td>
              <td className="num">{inr(l.principal - b)}</td>
              <td className="num">{inr(interestReceived(l, paid, days[l.id]))}</td>
              <td className="num"><b>{inr(b)}</b>{b <= 0 && <> <span className="pill ok">{l.archived ? 'Archived' : 'Closed'}</span></>}</td>
              <td className="num">{q.total ? <><b>{inr(q.total)}</b>{q.months > 0 && <div className="dim">{q.months} {q.months > 1 ? 'months' : 'month'}</div>}{q.days > 0 && <div className="dim">{q.days} {q.days > 1 ? 'days' : 'day'}</div>}</> : <span className="dim">Nil</span>}</td>
              <td>{l.method === 'perday' ? <>{inr(pv.rateNow || l.perDay)} per day<div className="dim">{pv.rateNow && pv.rateNow < l.perDay ? `${inr(l.perDay)} on the full loan` : 'Every day'}</div></> : <>{l.rate}% {METHOD[l.method]}<div className="dim">Due day {l.dueDay}</div></>}</td>
              <td className="actions">
                {l.archived ? <>
                  <button className="small" onClick={() => statement(l)}>Statement PDF</button>
                  {l.method === 'perday' && <button className="small" onClick={() => passbookPdf(l)}>Passbook PDF</button>}
                  <button className="small" onClick={() => archive(l, false)}>Restore</button>
                </> : <>
                  <button className="small" onClick={() => setLoanModal({ loan: l })}>Edit</button>
                  {l.method === 'perday' && <button className="small" onClick={() => setBookId(l.id)}>Passbook</button>}
                  {l.method === 'perday' && <button className="small" onClick={() => passbookPdf(l)}>Passbook PDF</button>}
                  {l.method === 'perday' && <button className="small wa" onClick={() => sharePdf(l)}>WhatsApp</button>}
                  <span className="stack">
                    <button className="small" onClick={() => setRepayId(l.id)}>Repayments</button>
                    {(() => { const lr = lastReceived(l, paid); return lr ? <span className="dim">Interest received {nice(lr.date)}</span> : null; })()}
                  </span>
                  <button className="small" onClick={() => statement(l)}>Statement PDF</button>
                  <button className="small" onClick={() => archive(l, true)} disabled={left > 0} title={left > 0 ? `${inr(left)} still to be repaid` : 'Move to Archived loans'}>Archive</button>
                  <button className="link" onClick={() => removeLoan(l)}>Remove</button>
                </>}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );

  const removeLoan = l => {
    if (window.confirm(`Remove the loan for ${l.name}? Its repayments and interest entries are removed too.`)) run(() => api.deleteLoan(l.id));
  };
  const [shareNote, setShareNote] = useState('');
  const sharePdf = l => {
    setShareNote('');
    import('../interest/statement.js').then(m => m.sharePassbook(l, days[l.id], today, ctx.data?.settings?.business))
      .then(r => r.startsWith('opened') && setShareNote(`The passbook PDF for ${l.name} is downloaded and WhatsApp is open${r === 'opened' ? ' on their number' : ': pick the client (their phone number is missing or incomplete)'}. Attach the PDF there and send.`))
      .catch(() => setError('Could not share the passbook PDF.'));
  };
  const passbookPdf = l => {
    import('../interest/statement.js').then(m => m.downloadPassbook(l, days[l.id], today)).catch(() => setError('Could not create the passbook PDF.'));
  };
  const statement = l => {
    import('../interest/statement.js').then(m => m.downloadStatement(l, paid, today, days[l.id])).catch(() => setError('Could not create the statement.'));
  };

  return (
    <div className="il">
      <header>
        <div>
          <h1>{L('Interest ledger', 'வட்டி கணக்கு')}</h1>
          <p className="sub">Monthly interest to collect from clients.</p>
        </div>
        <div className="monthbar">
          <button onClick={() => setYm(shiftYm(ym, -1))} aria-label="Previous month">&larr;</button>
          <input type="month" value={ym} onChange={e => e.target.value && setYm(e.target.value)} aria-label="Month" />
          <button onClick={() => setYm(shiftYm(ym, 1))} aria-label="Next month">&rarr;</button>
        </div>
      </header>

      {error && <div className="note bad">{error}</div>}
      {shareNote && <div className="note" role="status" style={{ background: 'var(--good-soft)', color: 'var(--good)' }}>{shareNote} <button className="link" onClick={() => setShareNote('')}>Dismiss</button></div>}

      <div className="tiles">
        <div className="tile"><div className="k">To collect this month</div><div className="v">{inr(toCollect)}</div><div className="d">{inr(collected)} received, {inr(toCollect - collected)} pending</div></div>
        <div className="tile"><div className="k">Earlier months pending</div><div className="v">{inr(earlier.total)}</div><div className="d">{earlier.count} unpaid dues from clients</div></div>
        <div className="tile"><div className="k">Lent out today</div><div className="v">{inr(lent)}</div><div className="d">Principal outstanding with clients</div></div>
      </div>

      <section>
        <div className="head"><h2>Interest to collect from clients</h2><span className="dim">{rows.length} due</span></div>
        <div className="scroll">
          {rows.length === 0 ? <div className="empty">No client interest falls due in this month.</div> : (
            <table>
              <thead><tr><th>Client</th><th>Type</th><th className="num">Balance</th><th className="num">Rate</th><th className="num">Interest</th><th>Status</th><th></th></tr></thead>
              <tbody>
                {rows.map(({ l, r, p, c }) => {
                  return (
                    <tr key={l.id}>
                      <td>{l.name}<div className="dim">{l.phone}</div></td>
                      <td><span className="tag">{METHOD[l.method]}</span>{l.method === 'daily' && <span className="dim"> {r.days} days</span>}</td>
                      <td className="num">{inr(r.bal)}</td>
                      <td className="num">{l.rate}%</td>
                      <td className="num"><b>{inr(r.amount)}</b></td>
                      <td>{p ? <span className="pill ok">Settled {nice(p.date)}</span>
                        : c ? <span className="pill ok">Paid with repayments</span>
                        : r.due < today ? <span className="pill late">Overdue</span>
                        : <span className="pill due">Due {nice(r.due)}</span>}</td>
                      <td>{p ? (
                        <span className="stack">
                          <button className="link" onClick={() => run(() => api.unmarkReceived(l.id, ym))}>Undo</button>
                          <span className="dim">Received {nice(p.date)}</span>
                        </span>
                      ) : c ? <span className="dim">Interest came in with repayments</span> : marking && marking.id === l.id ? (
                        // Ask when the interest came in; today is suggested.
                        <form className="mark-form" onSubmit={async e => { e.preventDefault(); if (await run(() => api.markReceived(l.id, ym, { date: marking.date, amount: r.amount }))) setMarking(null); }}>
                          <label className="dim">When was it received?
                            <input type="date" value={marking.date} max={today} required autoFocus onChange={e => setMarking({ ...marking, date: e.target.value })} />
                          </label>
                          <span><button className="small primary" type="submit">Save</button> <button className="small" type="button" onClick={() => setMarking(null)}>Cancel</button></span>
                        </form>
                      ) : (
                        <button className="small" onClick={() => setMarking({ id: l.id, date: today })}>Mark received</button>
                      )}</td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot><tr><td colSpan="4">Total</td><td className="num">{inr(toCollect)}</td><td colSpan="2"></td></tr></tfoot>
            </table>
          )}
        </div>
      </section>

      {perday.length > 0 && <section>
        <div className="head"><h2>Daily interest (per-day loans)</h2><span className="dim">{perday.filter(l => views[l.id].dueToday).length} due today</span></div>
        <div className="scroll">
          <table>
            <thead><tr><th>Client</th><th className="num">Balance</th><th className="num">Per day</th><th>Today</th><th className="num">Days paid</th><th className="num">Missed</th><th></th></tr></thead>
            <tbody>
              {perday.map(l => {
                const v = views[l.id];
                return (
                  <tr key={l.id}>
                    <td>{l.name}<div className="dim">{l.phone}</div></td>
                    <td className="num">{inr(Math.max(0, out(l, today)))}</td>
                    <td className="num"><b>{inr(v.rateNow)}</b>{v.rateNow < l.perDay && <div className="dim">was {inr(l.perDay)}</div>}</td>
                    <td>{v.closed ? <span className="pill ok">Repaid</span> : v.dueToday ? <span className="pill due">Due today</span> : <span className="pill ok">Paid</span>}</td>
                    <td className="num">{v.paidDays}<div className="dim">{inr(v.paidAmount)}</div></td>
                    <td className="num">{v.missedDays ? <span className="pill late">{v.missedDays} · {inr(v.missedAmount)}</span> : <span className="dim">None</span>}</td>
                    <td className="actions">
                      {v.dueToday && <button className="small primary" onClick={() => run(() => api.markDay(l.id, today, { amount: v.rateNow, received: today }))}>Collect today</button>}
                      <button className="small" onClick={() => setBookId(l.id)}>Passbook</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>}

      <section>
        <div className="head"><h2>Client loans</h2><button className="primary" onClick={() => setLoanModal({})}>Add loan</button></div>
        <div className="scroll">
          {active.length === 0 ? <div className="empty">{loading ? 'Loading...' : archivedLoans.length ? 'No running loans. Use "Add loan" for a new one.' : 'No loans yet. Use "Add loan" to enter the first one.'}</div> : loanTable(active)}
        </div>
      </section>

      {archivedLoans.length > 0 && <section>
        <div className="head"><h2>Archived loans</h2><span className="dim">Fully repaid. Read-only until restored; interest still owed can still be marked received.</span></div>
        <div className="scroll">{loanTable(archivedLoans)}</div>
      </section>}

      <section>
        <h2>How the interest is worked out</h2>
        <ul className="rules">
          <li><b>Per day:</b> a fixed amount for every day after the loan date, holidays included, until the loan is fully repaid (the day the last of it comes back is still charged). A part repayment lowers it in proportion from the next day: ₹200 a day on ₹1,00,000 becomes ₹100 a day once ₹50,000 is repaid. Record each day from Collect today or the daily passbook.</li>
          <li><b>Monthly:</b> rate on the principal balance still outstanding on the due date. A repayment made before the due date reduces that month's interest. Earlier months do not change.</li>
          <li><b>Daily:</b> rate divided by 30 per day, on each day's balance, counted from the last due date to this one.</li>
          <li>Monthly loans charge a full month on the first due date, even if the loan started mid month. Daily loans charge only the actual days.</li>
        </ul>
      </section>

      {loanModal && (
        <LoanModal loan={loanModal.loan} today={today} onClose={() => setLoanModal(null)}
          onSave={async data => { if (await run(() => api.saveLoan(data, loanModal.loan?.id))) setLoanModal(null); }} />
      )}
      {bookLoan && (
        <Passbook loan={bookLoan} days={days[bookLoan.id] || {}} today={today} onClose={() => setBookId(null)} onPdf={() => passbookPdf(bookLoan)} onShare={() => sharePdf(bookLoan)}
          onCollect={(date, body) => run(() => api.markDay(bookLoan.id, date, body))} onUndo={date => run(() => api.unmarkDay(bookLoan.id, date))} />
      )}
      {repayLoan && (
        <RepayModal loan={repayLoan} paid={paid} today={today} onClose={() => setRepayId(null)}
          onUnmark={ym => run(() => api.unmarkReceived(repayLoan.id, ym))}
          onSave={(body, rid) => run(() => api.saveRepayment(repayLoan.id, body, rid))}
          onDelete={rid => run(() => api.deleteRepayment(repayLoan.id, rid))} />
      )}
    </div>
  );
}
