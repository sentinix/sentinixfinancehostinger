import React, { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { paiseINR } from './shared.js';
import { dateText } from './chitBook.js';

const KIND = {
  payment: ['Received', 'பெற்றது'], advance: ['Received (advance)', 'பெற்றது (முன்பணம்)'], credit_in: ['Held excess used', 'வைத்திருந்த கூடுதல் பயன்படுத்தப்பட்டது'], credit_out: ['Excess held back', 'கூடுதல் வைக்கப்பட்டது'],
  move_in: ['Moved in (no new money)', 'மாற்றி வந்தது (புதிய பணம் இல்லை)'], move_out: ['Moved out (no new money)', 'மாற்றி அனுப்பியது (புதிய பணம் இல்லை)'], takeover_in: ['Taken over (no new money)', 'எடுத்துக்கொண்டது (புதிய பணம் இல்லை)'], takeover_out: ['Handed over (no new money)', 'ஒப்படைத்தது (புதிய பணம் இல்லை)'],
  deduction: ['Kept back from payout', 'வழங்கலில் கழிக்கப்பட்டது'], payout: ['Payout to winner', 'வெற்றியாளருக்கு வழங்கியது'], refund: ['Refund', 'திருப்பியது']
};
const MODE = { cash: ['Cash', 'ரொக்கம்'], upi: ['UPI', 'UPI'], bank: ['Bank', 'வங்கி'] };
const kindText = (L, k) => (KIND[k] ? L(KIND[k][0], KIND[k][1]) : k);
const modeText = (L, m) => (MODE[m] ? L(MODE[m][0], MODE[m][1]) : '');

// One group's money month by month, under its row on the Company fund page: what came in, what went out, the month's excess or shortage and the running balance. Tap a month to see
// every entry of it with the member it belongs to (GET /chit/groups/:id/fund-history). Figures only.
export default function FundHistory({ groupId, L = en => en }) {
  const [r, setR] = useState(null), [error, setError] = useState(''), [open, setOpen] = useState(null);
  useEffect(() => { api(`/chit/groups/${groupId}/fund-history`).then(setR).catch(e => setError(e.message)); }, [groupId]);
  if (error) return <p className="neg" role="alert">{error}</p>;
  if (!r) return <p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p>;
  const rows = r.refunds ? [...r.months, r.refunds] : r.months, T = r.totals;
  if (!rows.length) return <p className="note">{L('Nothing has come in or gone out yet.', 'இன்னும் வரவு செலவு இல்லை.')}</p>;
  return (
    <div className="scroll"><table>
      <thead><tr><th className="l">{L('Month', 'மாதம்')}</th><th>{L('In', 'வரவு')}</th><th>{L('Out', 'செலவு')}</th><th>{L('Excess / shortage (in − out)', 'கூடுதல் / பற்றாக்குறை (வரவு − செலவு)')}</th><th>{L('Balance', 'இருப்பு')}</th></tr></thead>
      <tbody>{rows.map(m => <React.Fragment key={m.month}>
        <tr onClick={() => setOpen(o => (o === m.month ? null : m.month))} style={{ cursor: 'pointer' }} aria-expanded={open === m.month}>
          <td className="l">{open === m.month ? '▾' : '▸'} {m.month ? L(`Month ${m.month}`, `மாதம் ${m.month}`) : L('Refunds', 'திருப்பியவை')} {m.date && <span className="sub">· {dateText(m.date)}</span>} <span className="sub">· {L(`${m.entries.length} entries`, `${m.entries.length} பதிவுகள்`)}</span>{m.collection && <div className="sub">{L(`Collection screen: ${paiseINR(m.collection.paidPaise)} paid of ${paiseINR(m.collection.owedPaise)} owed${m.collection.unpaidMembers ? ` · ${m.collection.unpaidMembers} member${m.collection.unpaidMembers === 1 ? '' : 's'} unpaid` : ' · everyone paid'}`, `வசூல் திரை: ${paiseINR(m.collection.owedPaise)}-இல் ${paiseINR(m.collection.paidPaise)} செலுத்தியது${m.collection.unpaidMembers ? ` · ${m.collection.unpaidMembers} பேர் நிலுவை` : ' · அனைவரும் செலுத்தினர்'}`)}</div>}</td>
          <td>{m.inPaise ? paiseINR(m.inPaise) : '—'}</td><td>{m.outPaise ? paiseINR(m.outPaise) : '—'}</td>
          <td className={m.netPaise < 0 ? 'neg' : m.netPaise > 0 ? 'pos' : ''}>{m.netPaise === 0 ? '—' : `${m.netPaise > 0 ? L('Excess', 'கூடுதல்') : L('Shortage', 'பற்றாக்குறை')} ${paiseINR(Math.abs(m.netPaise))}`}</td>
          <td className={m.balancePaise < 0 ? 'neg' : ''}><b>{paiseINR(m.balancePaise)}</b></td></tr>
        {open === m.month && <tr><td colSpan="5" style={{ background: 'var(--sunk)' }}>
          {!m.entries.length ? <span className="sub">{L('Nothing in this month.', 'இந்த மாதத்தில் எதுவும் இல்லை.')}</span> : <table>
            <thead><tr><th className="l">{L('Date', 'தேதி')}</th><th className="l">{L('Member', 'உறுப்பினர்')}</th><th className="l">{L('What', 'என்ன')}</th><th>{L('Amount', 'தொகை')}</th></tr></thead>
            <tbody>{m.entries.map(e => <tr key={e.id}>
              <td className="l" style={{ whiteSpace: 'nowrap' }}>{dateText(e.date)}</td><td className="l">{e.memberName || '—'}</td>
              <td className="l">{kindText(L, e.kind)}{modeText(L, e.mode) && <span className="sub"> · {modeText(L, e.mode)}</span>}{e.deductionPaise > 0 && <span className="sub"> · {L(`${paiseINR(e.deductionPaise)} kept back for dues`, `நிலுவைக்கு ${paiseINR(e.deductionPaise)} கழிக்கப்பட்டது`)}</span>}{e.note ? <span className="sub"> · {e.note}</span> : null}</td>
              <td className={e.dir === 'out' ? 'neg' : e.dir === 'move' ? 'sub' : 'pos'}>{e.dir === 'out' ? '−' : ''}{paiseINR(e.amountPaise)}</td></tr>)}</tbody>
          </table>}
        </td></tr>}
      </React.Fragment>)}</tbody>
      <tfoot><tr><th className="l">{L('Total', 'மொத்தம்')}</th><th>{paiseINR(T.inPaise)}</th><th>{paiseINR(T.outPaise)}</th><th className={T.netPaise < 0 ? 'neg' : 'pos'}>{T.netPaise === 0 ? '—' : `${T.netPaise > 0 ? L('Excess', 'கூடுதல்') : L('Shortage', 'பற்றாக்குறை')} ${paiseINR(Math.abs(T.netPaise))}`}</th><th>{paiseINR(T.balancePaise)}</th></tr></tfoot>
    </table></div>
  );
}
