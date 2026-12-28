import React from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { useLoad, FinHead, ErrorBox, Loading } from '../finance/ui.jsx';
import { inr, dateText } from '../finance/fin.js';
import { useSticky } from '../utils/sticky.js';
import { Range } from './parts.jsx';

// Daily summary: the owner's profit and loss of the dates, as a statement. What was sold, what the farmers are owed on their Pattis (and what is paid), the shop's
// margin on the sales in Pattis (rate difference, commission, charges recovered), the expenses, the profit (final once every sale of those days is in a Patti),
// and the money that came in and went out.
export function DailyStatement({ ctx }) {
  const { L } = ctx, t = ctx.data.today, [range, setRange] = useSticky('daily-statement-range', { from: t, to: t });
  const { data, error, reload } = useLoad(() => api(`/veg/daily-statement?from=${range.from}&to=${range.to}`), [range.from, range.to]);
  const days = range.from === range.to ? dateText(range.from) : `${dateText(range.from)} – ${dateText(range.to)}`;
  // A tile at the top: one figure the owner or the accounts look for, large; a press jumps to its section.
  const Tile = ({ to, color, label, value, sub, tone }) => <a href={'#' + to} className="vds-tile" style={{ '--vc': color }} onClick={e => { e.preventDefault(); const el = document.getElementById(to); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>
    <span className="vds-tile-l">{label}</span><b className={'vds-tile-v' + (tone ? ' ' + tone : '')}>{value}</b>{sub ? <small className="vds-tile-s">{sub}</small> : null}</a>;
  // The statement's rows. amt: the left column (a line); tot: the right column (the section's result). less: a deduction ("Less:", in brackets, red);
  // memo: an explanation under a total (small, not added); signed: a minus figure shown in brackets.
  const fig = (p, br) => (br || p < 0 ? `(${inr(Math.abs(p))})` : inr(p));
  const Sec = ({ id, color, n, title }) => <tr id={id} className="vds-sec" style={{ '--vc': color, scrollMarginTop: 16 }}><td colSpan="3"><span className="vds-n">{n}</span>{title}</td></tr>;
  const Row = ({ label, sub, amt, tot, less, memo, band, big, warn, signed }) => <tr className={(less ? 'vds-less' : '') + (memo ? ' vds-memo' : '') + (band ? ' vds-band' : '') + (big ? ' vds-big' : '')}>
    <td className="l">{less ? <b className="vds-lesslbl">{L('Less:', 'கழி:')} </b> : null}{label}{sub ? <small className="sub" style={{ display: 'block' }}>{sub}</small> : null}</td>
    <td className="num">{amt === undefined ? '' : less ? (amt ? fig(amt, true) : inr(0)) : signed ? fig(amt) : inr(amt)}</td>
    <td className={'num' + (tot !== undefined && (tot < 0 || warn) ? ' neg' : tot > 0 && band ? ' pos' : '')}>{tot === undefined ? '' : fig(tot)}</td></tr>;
  const C = { sales: 'var(--live)', patti: 'var(--accent-text)', margin: 'var(--brand)', exp: 'var(--bad)', profit: 'var(--good)', money: 'var(--muted)' };
  if (!data) return <>{error ? <ErrorBox error={error} retry={reload} /> : <Loading />}</>;
  const { sales, patti, margin, expenses, profit, waiting, money } = data;
  return (
    <>
      <FinHead title={L('Daily summary', 'தினசரி சுருக்கம்')} sub={L(`Profit and loss of ${days}: sales, what the farmers are paid on their Pattis, expenses and profit.`, `${days}: விற்பனை, பட்டி, செலவு, லாபம்.`)}>
        <button className="btn" onClick={() => window.print()}>{L('Print / PDF', 'அச்சு / PDF')}</button>
        <Link className="btn" to={`/veg/reports?r=dailysummary&from=${range.from}&to=${range.to}`}>{L('Day by day (table)', 'நாள் வாரியாக')}</Link>
      </FinHead>
      <div className="no-print"><Range ctx={ctx} value={range} onChange={r => setRange({ from: r.from, to: r.to })} max={t} /></div>
      {data.shop && <div className="print-only" style={{ textAlign: 'center', marginBottom: 8 }}><b>{data.shop.nameTa || data.shop.name}</b><div>{L('Daily summary', 'தினசரி சுருக்கம்')} · {days}</div></div>}

      <div className="vds-tiles">
        <Tile to="vds-profit" color={profit.netPaise >= 0 ? C.profit : 'var(--bad)'} label={L('Net profit', 'நிகர லாபம்')} value={inr(profit.netPaise)} tone={profit.netPaise >= 0 ? 'pos' : 'neg'} sub={profit.final ? L('Final', 'இறுதி') : L('Not final yet', 'இறுதி இல்லை')} />
        <Tile to="vds-sales" color={C.sales} label={L('Net sales', 'நிகர விற்பனை')} value={inr(sales.netPaise)} sub={L(`${sales.bills} bills`, `${sales.bills} பில்`)} />
        <Tile to="vds-money" color={C.money} label={L('Collected', 'வசூல்')} value={inr(money.receivedPaise)} sub={money.receivedByMode.map(m => `${m.mode.toUpperCase()} ${inr(m.amountPaise)}`).join(' · ')} />
        <Tile to="vds-patti" color={C.patti} label={L('Still to pay farmers', 'விவசாயிக்கு பாக்கி')} value={inr(patti.duePaise)} tone={patti.duePaise > 0 ? 'neg' : ''} sub={L(`Patti ${inr(patti.payablePaise)} · paid ${inr(patti.paidPaise)}`, `பட்டி ${inr(patti.payablePaise)}`)} />
        <Tile to="vds-margin" color={C.margin} label={L('Margin on Patti sales', 'பட்டி லாபம்')} value={inr(margin.totalPaise)} sub={margin.inPattiPaise ? `${profit.marginPct}%` : ''} />
        <Tile to="vds-exp" color={C.exp} label={L('Expenses', 'செலவுகள்')} value={inr(expenses.totalPaise)} sub={L(`${expenses.heads.length} head(s)`, `${expenses.heads.length}`)} />
        <Tile to="vds-money" color={C.money} label={L('Net money', 'நிகர பணம்')} value={inr(money.netPaise)} tone={money.netPaise >= 0 ? 'pos' : 'neg'} sub={L('in − out', 'வரவு − செலவு')} />
      </div>
      {!profit.final && <div className="vds-alert no-print" role="status">
        <span><b>{L('Profit not final:', 'லாபம் இறுதி இல்லை:')}</b> {L(`${inr(waiting.salesPaise)} of sales from ${waiting.farmers} farmer(s) still wait for a Patti. Their margin comes in when the Pattis are made.`, `${inr(waiting.salesPaise)} பட்டிக்காக காத்திருக்கிறது (${waiting.farmers} விவசாயி).`)}</span>
        <Link className="btn sm" to={`/veg/rate-fixing?date=${range.to}`}>{L('Open Patti rate fixing', 'பட்டி விலை நிர்ணயம்')}</Link>
      </div>}

      {/* The statement, line by line as the accounts write it: each section's lines, every deduction on its own "Less:" line in brackets, and the section's
          result in the right column. The same figures as the tiles above. */}
      <div className="panel vds-st">
        <table>
          <thead><tr><th className="l">{L('Particulars', 'விவரம்')}</th><th>{L('Amount ₹', 'தொகை ₹')}</th><th>{L('Total ₹', 'மொத்தம் ₹')}</th></tr></thead>
          <tbody>
            <Sec id="vds-sales" color={C.sales} n="A" title={L('Sales', 'விற்பனை')} />
            <Row label={L('Billing (arrival bills)', 'பில்லிங்')} amt={sales.billingPaise} />
            <Row label={L('Retail bills', 'சில்லறை பில்')} amt={sales.retailPaise} />
            {sales.orderPaise ? <Row label={L('Order bills', 'ஆர்டர் பில்')} sub={L('no farmer or Patti behind them', 'பட்டி இல்லை')} amt={sales.orderPaise} /> : null}
            <Row label={L(`Total sales (${sales.bills} bills)`, `மொத்த விற்பனை (${sales.bills})`)} tot={sales.totalPaise} />
            <Row less label={L('goods returned', 'திரும்பியது')} amt={sales.returnsPaise} />
            {sales.lessPaise ? <Row less label={L('less given on the bills (vegetable-wise less / deduction)', 'பில் கழிவு')} amt={sales.lessPaise} /> : null}
            <Row label={L('Net sales', 'நிகர விற்பனை')} tot={sales.netPaise} band />

            <Sec id="vds-patti" color={C.patti} n="B" title={L(`Farmers' Pattis (${patti.count} Pattis, ${patti.farmers} farmers)`, `விவசாயி பட்டிகள் (${patti.count})`)} />
            <Row label={L("Farmers' goods", 'விவசாயி சரக்கு')} amt={patti.goodsPaise} />
            <Row less label={L('commission (ours)', 'கமிஷன்')} amt={patti.commissionPaise} />
            <Row less label={L('charges recovered (freight, cooly, …)', 'செலவுகள் கழிவு')} amt={patti.chargesPaise} />
            {patti.roundOffPaise ? <Row less={patti.roundOffPaise > 0} label={L(patti.roundOffPaise > 0 ? 'rounded to the rupee' : 'Add: rounded to the rupee', 'சுற்று')} amt={Math.abs(patti.roundOffPaise)} /> : null}
            <Row label={L('Patti to pay the farmers', 'விவசாயிக்கு செலுத்த வேண்டியது')} tot={patti.payablePaise} />
            {patti.advancePaise ? <Row less label={L('advance taken back', 'முன்பணம் பிடித்தம்')} amt={patti.advancePaise} /> : null}
            <Row less label={L('paid so far', 'செலுத்தியது')} amt={patti.paidPaise} />
            <Row label={L(`Still to pay the farmers (${patti.closed} of ${patti.count} Pattis closed)`, `இன்னும் செலுத்த வேண்டியது`)} tot={patti.duePaise} band warn={patti.duePaise > 0} />

            <Sec id="vds-margin" color={C.margin} n="C" title={L('Our margin on the sales in Pattis', 'பட்டி விற்பனையில் லாபம்')} />
            <Row label={L('Sales of the goods in these Pattis', 'பட்டியில் உள்ள விற்பனை')} amt={margin.inPattiPaise} />
            {margin.lessPaise ? <Row less label={L('less given on the bills', 'பில் கழிவு')} amt={margin.lessPaise} /> : null}
            <Row less label={L('Patti to pay the farmers', 'விவசாயிக்கு')} amt={patti.payablePaise} />
            <Row label={L('Margin', 'லாபம்')} tot={margin.totalPaise} band />
            <Row memo label={L('made of: rate difference (sold above the Patti rate)', 'விலை வித்தியாசம்')} amt={margin.rateDiffPaise} signed />
            <Row memo label={L('made of: commission', 'கமிஷன்')} amt={margin.commissionPaise} signed />
            <Row memo label={L('made of: charges recovered', 'செலவு கழிவு')} amt={margin.chargesPaise} signed />
            {margin.roundOffPaise ? <Row memo label={L('made of: Patti round-off', 'சுற்று')} amt={margin.roundOffPaise} signed /> : null}
            {margin.lessPaise ? <Row memo label={L('made of: less given on the bills', 'பில் கழிவு')} amt={-margin.lessPaise} signed /> : null}

            <Sec id="vds-exp" color={C.exp} n="D" title={L('Expenses', 'செலவுகள்')} />
            {expenses.heads.length ? expenses.heads.map(h => <Row key={h.head} label={h.head} amt={h.amountPaise} />) : <Row label={<span className="sub">{L('No expenses entered.', 'செலவு இல்லை.')}</span>} />}
            <Row label={L('Total expenses', 'மொத்த செலவு')} tot={expenses.totalPaise} band />

            <Sec id="vds-profit" color={profit.netPaise >= 0 ? C.profit : 'var(--bad)'} n="E" title={L('Net profit', 'நிகர லாபம்')} />
            <Row label={L('Margin on the sales in Pattis (C)', 'பட்டி விற்பனை லாபம்')} amt={margin.totalPaise} signed />
            <Row less label={L('expenses (D)', 'செலவுகள்')} amt={expenses.totalPaise} />
            <Row big label={<>{L('Net profit', 'நிகர லாபம்')} <small className="sub">{profit.final ? L('· final', '· இறுதி') : L('· not final yet', '· இறுதி இல்லை')}</small></>} tot={profit.netPaise} band />
            {!profit.final && <Row memo label={L(`Sales still waiting for a Patti (${waiting.farmers} farmers), not in the margin yet`, 'பட்டிக்காக காத்திருக்கும் விற்பனை')} amt={waiting.salesPaise} />}
            {sales.orderPaise ? <Row memo label={L('Order bills are not in the margin (no Patti cost behind them)', 'ஆர்டர் பில் லாபத்தில் இல்லை')} /> : null}

            <Sec id="vds-money" color={C.money} n="F" title={L('Money in and out', 'பணம் வரவு / செலவு')} />
            <Row label={L('Collected from customers', 'வாடிக்கையாளரிடம் வசூல்')} sub={money.receivedByMode.map(m => `${m.mode.toUpperCase()} ${inr(m.amountPaise)}`).join(' · ')} amt={money.receivedPaise} />
            {money.deductionsPaise ? <Row memo label={L('Deductions given (no money)', 'கழிவு')} amt={money.deductionsPaise} /> : null}
            <Row less label={L('paid to farmers (on Pattis)', 'விவசாயிக்கு செலுத்தியது')} amt={money.paidFarmersPaise} />
            {money.paidOtherPaise ? <Row less label={L('other payments (advances, transport, …)', 'மற்ற செலுத்தல்')} amt={money.paidOtherPaise} /> : null}
            <Row less label={L('expenses paid', 'செலவுகள்')} amt={money.expensesPaise} />
            <Row big label={L('Net money of these days', 'நிகர பணம்')} tot={money.netPaise} band />
          </tbody>
        </table>
      </div>
    </>
  );
}
