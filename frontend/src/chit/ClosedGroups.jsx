import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import ExportBar from './ExportBar.jsx';
import { paiseINR } from './shared.js';
import { dateText, groupPath } from './chitBook.js';
import { CLOSED_STATUS, closedGroups, closedTable } from './profitFund.js';

const COLS = [['collectedPaise', 'Collected', 'வசூல்'], ['outPaise', 'Paid out', 'வழங்கியது'], ['heldPaise', 'Left in the group', 'குழுவில் மீதம்'], ['duePaise', 'Members still owe', 'உறுப்பினர் நிலுவை'], ['toPayPaise', 'Still to pay', 'தர வேண்டியது']];

// The groups whose last auction date has passed: everything collected against everything paid out, and what is still open before a group can be settled. As of today.
export default function ClosedGroups({ L = en => en }) {
  const [pl, setPl] = useState(null), [error, setError] = useState('');
  useEffect(() => { let live = true; api('/chit/pl').then(x => live && setPl(x), e => live && setError(e.message)); return () => { live = false; }; }, []);
  const rows = pl ? closedGroups(pl) : [], sum = k => rows.reduce((t, g) => t + g[k], 0);
  return (
    <div className="panel">
      <div className="head"><h3>{L('Matured and closed groups', 'முடிந்த குழுக்கள்')}</h3>{rows.length > 0 && <ExportBar L={L} make={() => closedTable(rows, pl.today)} />}</div>
      <p className="sub">{L('Collected less paid out is what is left in the group. A group is settled from its own page once nothing is open. As of today.', 'வசூல் கழித்தல் வழங்கியது = குழுவில் மீதம். எதுவும் நிலுவை இல்லாதபோது குழுவின் பக்கத்தில் முடிக்கலாம். இன்றைய நிலவரம்.')}</p>
      {error && <div className="alert" role="alert">{error}</div>}
      {!pl && !error ? <p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p> : pl && (!rows.length ? <p className="note">{L('No group has finished its months yet.', 'இன்னும் எந்தக் குழுவும் முடியவில்லை.')}</p> : <div className="scroll db-cardrows"><table>
        <thead><tr><th className="l">{L('Group', 'குழு')}</th>{COLS.map(([k, en, ta]) => <th key={k}>{L(en, ta)}</th>)}<th className="l">{L('Status', 'நிலை')}</th></tr></thead>
        <tbody>{rows.map(g => <tr key={g.id}><td className="l db-name"><Link to={groupPath(g.id)}><b>{g.name}</b></Link><div className="sub">{g.number} · {L(`ended ${dateText(g.endDate)}`, `முடிவு ${dateText(g.endDate)}`)}</div></td>
          {COLS.map(([k, en, ta]) => <td key={k} data-label={L(en, ta)} className={(k === 'duePaise' || k === 'toPayPaise') && g[k] > 0 ? 'neg' : ''}>{g[k] ? paiseINR(g[k]) : '—'}</td>)}
          <td className="l" data-label={L('Status', 'நிலை')}><span className={'chip ' + CLOSED_STATUS[g.status][2]}>{L(CLOSED_STATUS[g.status][0], CLOSED_STATUS[g.status][1])}</span>{(g.settledAt || g.auctionPending > 0) && <div className="sub">{g.settledAt ? dateText(g.settledAt) : L(`${g.auctionPending} auction${g.auctionPending === 1 ? '' : 's'} not recorded`, `${g.auctionPending} ஏலம் பதிவாகவில்லை`)}</div>}</td></tr>)}</tbody>
        <tfoot><tr><td className="l db-name"><b>{L('Total', 'மொத்தம்')}</b></td>{COLS.map(([k, en, ta]) => <td key={k} data-label={L(en, ta)}>{paiseINR(sum(k))}</td>)}<td className="db-skip" /></tr></tfoot></table></div>)}
    </div>
  );
}
