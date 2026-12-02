import React, { useEffect, useState } from 'react';
import { Tile, Tiles } from '../chit/Tiles.jsx';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { paiseINR } from '../chit/shared.js';
import { dateText, reportPath, phoneText } from '../chit/chitBook.js';
import { memberCollectPath, matchMember } from '../chit/memberPay.js';
import { PROFIT_COLS, profitRows, profitTable, excessRows, excessMonths, excessTable, pendingRows, pendingTable, isRed, RED_MONTHS, shownGroups, byAuction } from '../chit/analysis.js';
import ExportBar from '../chit/ExportBar.jsx';
import { standingRows, standingTable, SORTS, auctionText, moneyOrDash } from '../chit/standing.js';

const PROFIT_TA = { 'Profit': 'லாபம்', 'Excess collected': 'கூடுதல் உறுப்பினர் வசூல்', 'Commission': 'கமிஷன்', 'Interest': 'வட்டி', 'Undivided': 'பிரிக்கப்படாதது', 'Extra winners': 'கூடுதல் வெற்றியாளர்கள்', 'Paid above due': 'நிலுவைக்கு மேல் செலுத்தியது' };
function useLoad(path) {
  const [r, setR] = useState(null), [error, setError] = useState('');
  useEffect(() => { api(path).then(setR).catch(e => setError(e.message)); }, [path]);
  return [r, error];
}

// Profit by chit: for every group, the excess members' money collected, the commission, the last-month interest and undivided amounts, and the profit; what members paid
// above the due is shown apart (it is money for later months, not profit).
export function ChitProfit({ L = (en) => en }) {
  const [r, error] = useLoad('/chit/pl');
  if (error) return <div className="alert" role="alert">{error}</div>;
  if (!r) return <div className="panel"><p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p></div>;
  const T = r.totals, rows = profitRows(r);
  return (
    <div className="panel">
      <div className="toolbar-end"><ExportBar make={() => profitTable(r)} L={L} /></div>
      <p className="note">{L(`As of ${dateText(r.today)} · ${rows.length} group${rows.length === 1 ? '' : 's'}. Profit = excess members' money collected + commission + interest + undivided amounts + extra winners' discount (winners after the first in a month).`, `${dateText(r.today)} நிலவரப்படி · ${rows.length} குழு. லாபம் = கூடுதல் உறுப்பினர் வசூல் + கமிஷன் + வட்டி + பிரிக்கப்படாத தொகை + கூடுதல் வெற்றியாளர்களின் தள்ளுபடி (ஒரு மாதத்தில் முதல்வருக்குப் பின் வென்றவர்கள்).`)}</p>
      <Tiles>
        <Tile label={L('Profit, all chits', 'லாபம், எல்லா சீட்டுகளும்')} value={paiseINR(T.profitPaise)} className="pos" />
        <Tile label={L(`Excess members (${T.excessMembers}): due so far`, `கூடுதல் உறுப்பினர்கள் (${T.excessMembers}): இதுவரை நிலுவை`)} value={paiseINR(T.excessMembersPaise)} />
        <Tile label={L('Excess members: collected', 'கூடுதல் உறுப்பினர்: வசூல்')} value={paiseINR(T.excessCollectedPaise || 0)} className="pos" />
        <Tile label={L('Commission', 'கமிஷன்')} value={paiseINR(T.commissionPaise)} />
        <Tile label={L('Interest (last month)', 'வட்டி (கடைசி மாதம்)')} value={paiseINR(T.interestPaise)} />
        <Tile label={L('Paid above due (not profit)', 'நிலுவைக்கு மேல் செலுத்தியது (லாபம் அல்ல)')} value={paiseINR(T.paidAbovePaise)} />
      </Tiles>
      {!rows.length ? <p className="note">{L('No group yet.', 'இன்னும் குழு இல்லை.')}</p> : <div className="scroll"><table>
        <thead><tr><th className="l">{L('Group', 'குழு')}</th><th>{L('Members / months', 'உறுப்பினர்கள் / மாதங்கள்')}</th><th>{L('Excess', 'கூடுதல்')}</th>{PROFIT_COLS.map(([l]) => <th key={l}>{L(l, PROFIT_TA[l])}</th>)}</tr></thead>
        <tbody>{rows.map(x => <tr key={x.group.id}><td className="l"><Link to={reportPath('group', x.group.id)}>{x.group.name}</Link> <span className="sub">· {x.group.number}</span></td>
          <td>{x.group.memberCount} / {x.group.months}</td><td>{x.excessMembers || '—'}</td>
          {PROFIT_COLS.map(([l, k]) => <td key={l} className={k === 'profitPaise' ? 'pos' : k === 'paidAbovePaise' ? 'sub' : ''}>{k === 'profitPaise' ? <b>{paiseINR(x[k] || 0)}</b> : paiseINR(x[k] || 0)}</td>)}</tr>)}</tbody>
        <tfoot><tr><th className="l">{L('Total', 'மொத்தம்')}</th><th /><th>{T.excessMembers}</th>{PROFIT_COLS.map(([l, k]) => <th key={l}>{paiseINR(T[k] || 0)}</th>)}</tr></tfoot>
      </table></div>}
      <ExcessByMonth r={r} L={L} />
      <p className="note">{L("Excess members: members beyond the number of months (13 members in a 10-month chit = 3); their share is 3 × what one member owes so far. Interest: the interest kept on the last month. Paid above due: members' advance payments for later months, so it is not counted as profit.", 'கூடுதல் உறுப்பினர்கள்: மாதங்களின் எண்ணிக்கைக்கு மேல் உள்ள உறுப்பினர்கள் (10 மாத சீட்டில் 13 உறுப்பினர்கள் = 3); அவர்களின் பங்கு = ஒரு உறுப்பினர் இதுவரை செலுத்த வேண்டியதைப் போல 3 மடங்கு. வட்டி: கடைசி மாதத்தில் வைத்துக்கொண்ட வட்டி. நிலுவைக்கு மேல் செலுத்தியது: உறுப்பினர்கள் பின்வரும் மாதங்களுக்கு முன்கூட்டியே செலுத்தியது, அதனால் லாபத்தில் சேராது.')}</p>
    </div>
  );
}

// The excess members' money month by month: one row per chit with members beyond its months, one column per month. Green when the month's excess is in
// full, red when short (with what was due), a dash when the month is not due yet.
function ExcessByMonth({ r, L }) {
  const rows = excessRows(r), n = excessMonths(rows);
  if (!rows.length) return null;
  return (
    <div style={{ marginTop: 18 }}>
      <div className="head"><h3>{L('Excess members’ money, month by month', 'கூடுதல் உறுப்பினர் தொகை, மாதம் வாரியாக')}</h3><ExportBar make={() => excessTable(r)} L={L} /></div>
      <p className="note">{L('What the extra members brought in each month: 12 members in a 10-month chit pay 2 shares more than the month needs.', 'ஒவ்வொரு மாதமும் கூடுதல் உறுப்பினர்கள் கொண்டு வந்தது: 10 மாத சீட்டில் 12 உறுப்பினர்கள் மாதத் தேவைக்கு மேல் 2 பங்கு செலுத்துவர்.')}</p>
      <div className="scroll"><table>
        <thead><tr><th className="l">{L('Group', 'குழு')}</th><th>{L('Extra', 'கூடுதல்')}</th>{Array.from({ length: n }, (_, i) => <th key={i}>M{i + 1}</th>)}<th>{L('Collected', 'வசூல்')}</th><th>{L('Due so far', 'இதுவரை நிலுவை')}</th></tr></thead>
        <tbody>{rows.map(x => <tr key={x.group.id}><td className="l"><Link to={reportPath('group', x.group.id)}>{x.group.name}</Link> <span className="sub">· {x.group.number}</span></td><td>{x.excessMembers}</td>
          {Array.from({ length: n }, (_, i) => { const m = x.excessByMonth[i];
            return <td key={i}>{!m ? '' : !m.isDue ? <span className="sub">{m.status === 'auction_pending' ? 'Auction Pending' : m.status === 'not_due' ? 'Not Due Yet' : '—'}</span> : <><b className={m.shortPaise ? 'neg' : 'pos'}>{paiseINR(m.collectedPaise)}</b>{m.shortPaise > 0 && <div className="sub">{L(`of ${paiseINR(m.duePaise)}`, `${paiseINR(m.duePaise)} இல்`)}</div>}</>}</td>; })}
          <td><b className="pos">{paiseINR(x.excessCollectedPaise)}</b></td><td>{paiseINR(x.excessMembersPaise)}</td></tr>)}</tbody>
        <tfoot><tr><th className="l">{L('Total', 'மொத்தம்')}</th><th>{rows.reduce((t, x) => t + x.excessMembers, 0)}</th>{Array.from({ length: n }, (_, i) => <th key={i}>{paiseINR(rows.reduce((t, x) => t + ((x.excessByMonth[i] || {}).collectedPaise || 0), 0))}</th>)}
          <th>{paiseINR(rows.reduce((t, x) => t + x.excessCollectedPaise, 0))}</th><th>{paiseINR(rows.reduce((t, x) => t + x.excessMembersPaise, 0))}</th></tr></tfoot>
      </table></div>
    </div>
  );
}

// Pending members: everyone who owes for months already due, red when 2 or more months are pending, red ones first. Tap a name to collect.
export function ChitPending({ L = (en) => en }) {
  const [r, error] = useLoad('/chit/dues'), [q, setQ] = useState(''), [onlyRed, setOnlyRed] = useState(false), [showAll, setShowAll] = useState(false), [auction, setAuction] = useState('all');   // auction: all / taken / not
  if (error) return <div className="alert" role="alert">{error}</div>;
  if (!r) return <div className="panel"><p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p></div>;
  const all = byAuction(pendingRows(r.rows), auction), red = all.filter(isRed), rows = byAuction(pendingRows(r.rows, showAll), auction, showAll).filter(x => (!onlyRed || isRed(x)) && matchMember(x, q));
  const paidOf = x => x.groups.reduce((t, g) => t + (g.paidPaise || 0), 0);
  const sum = xs => xs.reduce((t, x) => t + x.shortPaise, 0);
  return (
    <div className="panel">
      <div className="toolbar-end"><ExportBar make={() => pendingTable(r, rows, showAll, auction)} L={L} /></div>
      <p className="note">{L(`As of ${dateText(r.today)}.`, `${dateText(r.today)} நிலவரப்படி.`)} <b className="neg">{L('Red', 'சிவப்பு')}</b>: {L(`${RED_MONTHS} or more months pending across their chits.`, `அவர்களின் சீட்டுகளில் ${RED_MONTHS} அல்லது அதற்கு மேற்பட்ட மாதங்கள் நிலுவை.`)}</p>
      <Tiles>
        <Tile label={L('Members pending', 'நிலுவை உள்ள உறுப்பினர்கள்')} value={all.length} />
        <Tile label={L('Red (follow up now)', 'சிவப்பு (உடனே தொடர்பு கொள்ளவும்)')} value={red.length} className="neg" />
        <Tile label={L('Pending, all members', 'நிலுவை, எல்லா உறுப்பினர்களும்')} value={paiseINR(sum(all))} className="neg" />
        <Tile label={L('Pending, red members', 'நிலுவை, சிவப்பு உறுப்பினர்கள்')} value={paiseINR(sum(red))} className="neg" />
      </Tiles>
      <div className="row" style={{ gap: 12, alignItems: 'center', flexWrap: 'wrap', marginBottom: 8 }}>
        <span className="row" role="group" aria-label={L('Show', 'காட்டு')} style={{ gap: 4 }}>
          <button type="button" className={'btn sm' + (!showAll ? ' pri' : '')} style={showAll ? { background: '#fff', color: '#13211a', border: '1px solid #9fb3a5' } : undefined} aria-pressed={!showAll} onClick={() => setShowAll(false)}>{L('Pending only', 'நிலுவை மட்டும்')}</button>
          <button type="button" className={'btn sm' + (showAll ? ' pri' : '')} style={!showAll ? { background: '#fff', color: '#13211a', border: '1px solid #9fb3a5' } : undefined} aria-pressed={showAll} onClick={() => setShowAll(true)}>{L('All members', 'அனைத்து உறுப்பினர்கள்')}</button></span>
        <span className="row" role="group" aria-label={L('Auction', 'ஏலம்')} style={{ gap: 4 }}>
          {[['all', L('All', 'அனைத்தும்')], ['taken', L('Auction taken', 'ஏலம் எடுத்தவர்')], ['not', L('Not taken', 'எடுக்காதவர்')]].map(([k, label]) =>
            <button key={k} type="button" className={'btn sm' + (auction === k ? ' pri' : '')} style={auction !== k ? { background: '#fff', color: '#13211a', border: '1px solid #9fb3a5' } : undefined} aria-pressed={auction === k} onClick={() => setAuction(k)}>{label}</button>)}</span>
        <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder={L('Search name or phone', 'பெயர் அல்லது போன் தேடு')} style={{ maxWidth: 320 }} />
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, flexDirection: 'row', textTransform: 'none', letterSpacing: 0, fontSize: 14, color: 'var(--ink)' }}><input type="checkbox" checked={onlyRed} onChange={e => setOnlyRed(e.target.checked)} style={{ width: 'auto' }} /> {L('Only red', 'சிவப்பு மட்டும்')}</label>
      </div>
      {!rows.length ? <p className="note">{all.length ? L('Nobody matches.', 'யாரும் பொருந்தவில்லை.') : showAll ? L('No members yet.', 'உறுப்பினர்கள் இல்லை.') : L('Nobody owes for a due month.', 'தவணை வந்த மாதத்திற்கு யாருக்கும் நிலுவை இல்லை.')}</p> : <div className="scroll"><table className="asprint">
        <thead><tr><th className="num">{L('No.', 'எண்')}</th><th className="l">{L('Member', 'உறுப்பினர்')}</th><th className="l">{L('Phone', 'போன்')}</th><th className="l">{L('Group', 'குழு')}</th>
          <th className="l">{L('Pending months (date · amount)', 'நிலுவை மாதங்கள் (தேதி · தொகை)')}</th><th className="num">{L('Months', 'மாதம்')}</th><th className="num">{L('Paid', 'செலுத்தியது')}</th><th className="num">{L('Group pending', 'குழு நிலுவை')}</th>
          <th className="l">{L('Auction taken', 'ஏலம் எடுத்தது')}</th><th className="num">{L('Auction amount', 'ஏலத் தொகை')}</th><th className="num">{L('Payout paid', 'வழங்கியது')}</th>
          <th className="num">{L('Total paid', 'மொத்தம் செலுத்தியது')}</th><th className="num">{L('Total pending', 'மொத்த நிலுவை')}</th><th className="l">{L('Follow up', 'தொடர்பு')}</th></tr></thead>
        <tbody>{rows.flatMap((x, i) => { const hot = isRed(x), gs = shownGroups(x, showAll), n = gs.length;
          return gs.map((g, j) => { const won = Array.isArray(g.won) ? g.won : [], sumW = k => won.reduce((t, w) => t + (w[k] || 0), 0);
            return <tr key={x.memberId + (g.id || g.name)} style={{ ...(hot ? { background: 'rgba(214, 69, 69, .08)' } : {}), ...(j === 0 ? { borderTop: '2px solid #6b7a70' } : {}) }}>
              {j === 0 && <td className="num" rowSpan={n}>{i + 1}</td>}
              {j === 0 && <td className="l" rowSpan={n}><Link to={memberCollectPath(x.memberId)} className={hot ? 'neg' : ''}><b>{x.name}</b></Link></td>}
              {j === 0 && <td className="l" rowSpan={n} style={{ whiteSpace: 'nowrap' }}>{phoneText(x.phone)}</td>}
              <td className="l" style={{ whiteSpace: 'nowrap' }}>{g.name}</td>
              <td className="l" style={{ whiteSpace: 'nowrap' }}>{(g.pending || []).map((m, k) => <div key={k}>{m.date ? dateText(m.date) : L('M', 'மா') + m.month} {paiseINR(m.pendingPaise)}{m.paidPaise > 0 && <span className="sub"> ({L('paid', 'செலுத்தியது')} {paiseINR(m.paidPaise)})</span>}</div>)}</td>
              <td className="num">{g.overdueMonths || ''}</td>
              <td className="num pos" style={{ whiteSpace: 'nowrap' }}>{paiseINR(g.paidPaise || 0)}</td>
              <td className={'num' + (g.shortPaise ? ' neg' : '')} style={{ whiteSpace: 'nowrap' }}>{g.shortPaise ? paiseINR(g.shortPaise) : '—'}</td>
              <td className="l" style={{ whiteSpace: 'nowrap' }}>{won.length ? won.map((w, k) => <div key={k} className="pos" style={{ fontWeight: 700 }}>{dateText(w.date)}{w.toPayPaise > 0 && <span className="sub"> ({paiseINR(w.toPayPaise)} {L('to pay', 'வழங்க வேண்டியது')})</span>}</div>) : <span className="sub">{L('Not taken', 'எடுக்கவில்லை')}</span>}</td>
              <td className="num" style={{ whiteSpace: 'nowrap' }}>{won.length ? paiseINR(sumW('auctionPaise')) : ''}</td>
              <td className="num" style={{ whiteSpace: 'nowrap' }}>{won.length ? paiseINR(sumW('paidOutPaise')) : ''}</td>
              {j === 0 && <td className="num pos" rowSpan={n} style={{ whiteSpace: 'nowrap', fontWeight: 800 }}>{paiseINR(paidOf(x))}</td>}
              {j === 0 && <td className={'num' + (x.shortPaise ? ' neg' : '')} rowSpan={n} style={{ whiteSpace: 'nowrap', fontWeight: 800 }}>{x.shortPaise ? paiseINR(x.shortPaise) : '—'}</td>}
              {j === 0 && <td className="l" rowSpan={n}>{hot && <b className="neg">{L('RED · follow up now', 'சிவப்பு · உடனே தொடர்பு')}</b>}</td>}
            </tr>; }); })}</tbody>
        <tfoot><tr><th /><th className="l">{L(`Total · ${rows.length} member${rows.length === 1 ? '' : 's'}`, `மொத்தம் · ${rows.length} உறுப்பினர்`)}</th><th /><th /><th /><th className="num">{rows.reduce((t, x) => t + x.overdueMonths, 0)}</th>
          <th className="num" style={{ whiteSpace: 'nowrap' }}>{paiseINR(rows.reduce((t, x) => t + paidOf(x), 0))}</th><th className="num" style={{ whiteSpace: 'nowrap' }}>{paiseINR(sum(rows))}</th><th /><th /><th />
          <th className="num" style={{ whiteSpace: 'nowrap' }}>{paiseINR(rows.reduce((t, x) => t + paidOf(x), 0))}</th><th className="num" style={{ whiteSpace: 'nowrap' }}>{paiseINR(sum(rows))}</th><th className="l">{L(`${rows.filter(isRed).length} red`, `${rows.filter(isRed).length} சிவப்பு`)}</th></tr></tfoot>
      </table></div>}
    </div>
  );
}

// Member standing: each member's groups, the auctions they have taken (group, month, amount), the groups not taken yet, the shortage in each group and in all,
// and a score from their shortage (helpers in chit/standing.js). Lowest score first, so the members to follow up are at the top.
const TONE_STYLE = { good: { background: '#d3f9d8', color: '#0b5a28' }, mid: { background: '#fff3bf', color: '#5a4600' }, bad: { background: '#ffe3e3', color: '#a10f0f' } };
export function ChitStanding({ L = (en) => en }) {
  const [r, error] = useLoad('/chit/dues'), [q, setQ] = useState(''), [sort, setSort] = useState('score');
  if (error) return <div className="alert" role="alert">{error}</div>;
  if (!r) return <div className="panel"><p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p></div>;
  const all = standingRows(r.rows.filter(x => !x.isCompany && x.kind !== 'seat')), list = all.filter(m => matchMember(m, q)).sort(SORTS[sort]);
  const short = all.reduce((t, m) => t + m.shortPaise, 0), clear = all.filter(m => !m.shortPaise).length;
  return (
    <div className="panel">
      <div className="toolbar-end"><ExportBar make={() => standingTable(list, r.today)} L={L} /></div>
      <p className="note">{L(`As of ${dateText(r.today)}. Score = how much of the dues so far is paid: 100 when nothing is short. Excellent 100 · Good 90+ · Average 75+ · Poor 50+ · Very poor below 50.`,
        `${dateText(r.today)} நிலவரப்படி. மதிப்பெண் = இதுவரை வந்த தவணைகளில் செலுத்திய பங்கு: பற்றாக்குறை இல்லையெனில் 100.`)}</p>
      <Tiles>
        <Tile label={L('Members', 'உறுப்பினர்கள்')} value={all.length} />
        <Tile label={L('No shortage', 'பற்றாக்குறை இல்லை')} value={clear} className="pos" />
        <Tile label={L('With shortage', 'பற்றாக்குறை உள்ளவர்')} value={all.length - clear} className={all.length - clear ? 'neg' : ''} />
        <Tile label={L('Total shortage', 'மொத்த பற்றாக்குறை')} value={paiseINR(short)} className={short ? 'neg' : ''} />
      </Tiles>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap', margin: '10px 0' }}>
        <input aria-label={L('Search', 'தேடு')} placeholder={L('Name or phone', 'பெயர் அல்லது தொலைபேசி')} value={q} onChange={e => setQ(e.target.value)} style={{ maxWidth: '18em' }} />
        <label className="row" style={{ gap: 6 }}>{L('Sort', 'வரிசை')}<select value={sort} onChange={e => setSort(e.target.value)}>
          <option value="score">{L('Lowest score first', 'குறைந்த மதிப்பெண் முதலில்')}</option><option value="short">{L('Highest shortage first', 'அதிக பற்றாக்குறை முதலில்')}</option><option value="name">{L('Name', 'பெயர்')}</option></select></label>
      </div>
      {!list.length ? <p className="note">{L('No member matches.', 'எந்த உறுப்பினரும் பொருந்தவில்லை.')}</p> : <div className="scroll"><table className="asprint">
        <thead><tr><th className="num">{L('No.', 'எண்')}</th><th className="l">{L('Member', 'உறுப்பினர்')}</th><th className="l">{L('Group', 'குழு')}</th><th className="l">{L('Auction taken', 'ஏலம் எடுத்தது')}</th>
          <th className="num">{L('Auction amount', 'ஏலத் தொகை')}</th><th className="num">{L('Shortage', 'பற்றாக்குறை')}</th><th className="num">{L('Total shortage', 'மொத்த பற்றாக்குறை')}</th><th>{L('Score', 'மதிப்பெண்')}</th></tr></thead>
        <tbody>{list.flatMap((m, i) => m.groups.map((g, j) => <tr key={m.memberId + g.id + j} style={j === 0 ? { borderTop: '2px solid #6b7a70' } : undefined}>
          {j === 0 && <td className="num" rowSpan={m.groups.length}>{i + 1}</td>}
          {j === 0 && <td className="l" rowSpan={m.groups.length}><Link to={memberCollectPath(m.memberId)}><b>{m.name}</b></Link>{m.phone && <><br /><span className="sub" style={{ whiteSpace: 'nowrap' }}>{phoneText(m.phone)}</span></>}
            <br /><span className="sub">{L(`${m.groups.length} group${m.groups.length === 1 ? '' : 's'} · taken ${m.taken} · not taken ${m.notTaken}`, `${m.groups.length} குழு · எடுத்தது ${m.taken} · எடுக்காதது ${m.notTaken}`)}</span></td>}
          <td className="l">{g.name}</td>
          <td className="l">{g.taken ? <b className="pos">{auctionText(g.won)}</b> : <span className="sub">{L('Not taken', 'எடுக்கவில்லை')}</span>}</td>
          <td className="num" style={{ whiteSpace: 'nowrap' }}>{g.taken ? paiseINR(g.auctionPaise) : ''}</td>
          <td className={'num' + (g.shortPaise ? ' neg' : '')} style={{ whiteSpace: 'nowrap' }}>{moneyOrDash(g.shortPaise)}</td>
          {j === 0 && <td className={'num' + (m.shortPaise ? ' neg' : '')} rowSpan={m.groups.length} style={{ whiteSpace: 'nowrap', fontWeight: 800 }}>{moneyOrDash(m.shortPaise)}</td>}
          {j === 0 && <td rowSpan={m.groups.length} style={{ textAlign: 'center' }}><span style={{ ...TONE_STYLE[m.grade.tone], display: 'inline-block', padding: '4px 10px', borderRadius: 12, fontWeight: 800, whiteSpace: 'nowrap' }}>{m.score} · {L(m.grade.en, m.grade.ta)}</span></td>}
        </tr>))}</tbody>
        <tfoot><tr><th /><th className="l">{L('TOTAL', 'மொத்தம்')}</th><th /><th /><th className="num" style={{ whiteSpace: 'nowrap' }}>{paiseINR(list.reduce((t, m) => t + m.groups.reduce((s, g) => s + (g.taken ? g.auctionPaise : 0), 0), 0))}</th>
          <th className="num" style={{ whiteSpace: 'nowrap' }}>{paiseINR(list.reduce((t, m) => t + m.shortPaise, 0))}</th><th className="num" style={{ whiteSpace: 'nowrap' }}>{paiseINR(list.reduce((t, m) => t + m.shortPaise, 0))}</th><th /></tr></tfoot>
      </table></div>}
    </div>
  );
}
