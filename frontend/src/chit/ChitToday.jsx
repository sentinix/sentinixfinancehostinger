import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { reportsPath } from './reports.js';
import { money } from '../utils/format.js';
import { auctionsInMonth, auctionPath, calMonthText, dateText } from './chitBook.js';
import { memberCollectPath } from './memberPay.js';

// The Chit menu's part of Today (taken from the finance app's Today page): today's collection, cash held, what members still owe,
// what is still to pay to winners and this month's auctions.
const rupees = p => money((p || 0) / 100);

export default function ChitToday({ today, L }) {
  const [d, setD] = useState(null), [error, setError] = useState('');
  useEffect(() => {
    Promise.all([api(`/chit/day?date=${today}`), api(`/chit/summary?date=${today}`), api('/chit/groups')])
      .then(([day, summary, g]) => setD({ day, summary, groups: g.groups })).catch(e => setError(e.message));
  }, [today]);
  if (error) return <div className="alert" role="alert">{error}</div>;
  if (!d) return <p className="sub">{L('Loading…', 'ஏற்றுகிறது…')}</p>;
  const t = d.day.totals, s = d.summary.totals, ym = today.slice(0, 7);
  const auctions = auctionsInMonth(d.groups, ym), todo = auctions.filter(a => !a.held);
  const paid = [...d.day.rows].sort((a, b) => b.totalPaise - a.totalPaise).slice(0, 6);
  return (
    <>
      <section className="hero">
        <div><span className="of">{L('Collected today', 'இன்று வசூல்')}</span><div className="big num">{rupees(t.totalPaise)}</div><span className="of num">{L(`from ${t.members} member${t.members === 1 ? '' : 's'}`, `${t.members} உறுப்பினரிடமிருந்து`)}</span></div>
        <div className="split">
          <span>{L('Cash', 'ரொக்கம்')}<br /><b className="num">{rupees(t.cashPaise)}</b></span><span>{L('Account (UPI / bank)', 'கணக்கு (UPI / வங்கி)')}<br /><b className="num">{rupees(t.accountPaise)}</b></span>
          <span>{L('Auctions left this month', 'இந்த மாதம் மீதமுள்ள ஏலங்கள்')}<br /><b className="num">{L(`${todo.length} of ${auctions.length}`, `${auctions.length}-இல் ${todo.length}`)}</b></span>
        </div>
      </section>
      <div className="grid g4">
        <div className="panel stat"><small>{L('Cash held, all groups', 'கையிருப்பு ரொக்கம், அனைத்து குழுக்கள்')}</small><b className="num">{rupees(s.cashHeldPaise)}</b></div>
        <div className="panel stat"><small>{L('Balance to collect', 'வசூலிக்க வேண்டிய நிலுவை')}</small><b className="num neg">{rupees(s.shortPaise)}</b></div>
        <div className="panel stat"><small>{L('Payouts still to make', 'இன்னும் வழங்க வேண்டிய தொகை')}</small><b className="num">{rupees(s.toPayPaise)}</b></div>
        <div className="panel stat"><small>{L('Groups running', 'நடைபெறும் குழுக்கள்')}</small><b className="num">{d.summary.groups.filter(g => !g.ended).length}</b></div>
      </div>
      <div className="grid g2">
        <div className="panel"><h2>{L('Auctions in', 'ஏலங்கள் –')} {calMonthText(ym)}</h2>
          {!auctions.length ? <p className="note">{L('No auction this month.', 'இந்த மாதம் ஏலம் இல்லை.')}</p> : <table style={{ minWidth: 0 }}><tbody>
            {auctions.map(a => <tr key={a.group.id + a.month}><td className="l" style={{ whiteSpace: 'normal' }}><Link to={auctionPath(a.group.id, a.held ? 0 : a.month)}><b>{a.group.name}</b></Link>
              <div className="sub">{L('Month', 'மாதம்')} {a.month} · {dateText(a.date)}</div></td>
              <td className={a.held ? 'pos' : a.date < today ? 'neg' : ''}>{a.held ? L('Done', 'முடிந்தது') : a.date < today ? L('Date passed', 'தேதி கடந்தது') : a.date === today ? L('Today', 'இன்று') : L('To do', 'செய்ய வேண்டும்')}</td></tr>)}
          </tbody></table>}
        </div>
        <div className="panel"><h2>{L('Paid today', 'இன்று செலுத்தியவர்கள்')}</h2>
          {!paid.length ? <p className="note">{L('No collections yet today.', 'இன்று இதுவரை வசூல் இல்லை.')}</p> : <table style={{ minWidth: 0 }}><tbody>
            {paid.map(r => <tr key={r.memberId}><td className="l" style={{ whiteSpace: 'normal' }}><Link to={memberCollectPath(r.memberId)}>{r.name}</Link>
              <div className="sub">{r.groups.join(', ') || L('Kept with the member', 'உறுப்பினரிடமே உள்ளது')}</div></td><td>{rupees(r.totalPaise)}</td></tr>)}
          </tbody></table>}
          <p className="note" style={{ marginTop: 8 }}><Link to={reportsPath('day')}>{L('Day report', 'நாள் அறிக்கை')}</Link> · <Link to={reportsPath('day', 'position')}>{L('Daily summary', 'தினசரி சுருக்கம்')}</Link></p>
        </div>
      </div>
    </>
  );
}
