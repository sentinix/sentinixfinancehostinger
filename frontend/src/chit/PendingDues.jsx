import React from 'react';
import { Link } from 'react-router-dom';
import { pendingMonths } from './duesView.js';
import { paiseINR } from './shared.js';
import { dateText, reportPath } from './chitBook.js';

// Where Gross overdue comes from: every finalized month the member is still short for, with its group, so it can be checked against what they paid.
export default function PendingDues({ groups, L = en => en }) {
  const rows = pendingMonths(groups), total = rows.reduce((t, x) => t + x.pendingPaise, 0);
  if (!rows.length) return null;
  return (
    <div style={{ margin: '8px 0' }}>
      <h3 style={{ margin: '0 0 4px' }}>{L('Pending by group', 'குழுவாரியான நிலுவை')}</h3>
      <div className="scroll"><table>
        <thead><tr><th className="l">{L('Group', 'குழு')}</th><th>{L('Month', 'மாதம்')}</th><th className="l">{L('Date', 'தேதி')}</th><th>{L('Due', 'நிலுவை')}</th><th>{L('Paid', 'செலுத்தியது')}</th><th>{L('Pending', 'நிலுவை தொகை')}</th></tr></thead>
        <tbody>{rows.map(x => <tr key={x.groupId + x.month}><td className="l"><Link to={reportPath('group', x.groupId)}>{x.groupName}</Link></td><td>{x.month}</td><td className="l">{dateText(x.date)}</td><td>{paiseINR(x.duePaise)}</td><td>{paiseINR(x.paidPaise)}</td><td className="neg"><b>{paiseINR(x.pendingPaise)}</b></td></tr>)}</tbody>
        <tfoot><tr><td className="l" colSpan="5"><b>{L('Total pending', 'மொத்த நிலுவை')}</b></td><td className="neg"><b>{paiseINR(total)}</b></td></tr></tfoot>
      </table></div>
    </div>
  );
}
