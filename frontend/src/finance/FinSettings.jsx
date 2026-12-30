import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { METHODS, inr } from './fin.js';
import { useLoad, Loading, ErrorBox, FinHead, may } from './ui.jsx';
import { T } from './i18n.js';

// Finance settings: defaults for new finance transactions, how payments are shared out, numbering, the cash book's opening balances.
// Changing a default never changes a finance transaction already made: each keeps its own terms.
export default function FinSettings({ ctx }) {
  const { data, error, reload } = useLoad(() => api('/finance/settings'), []);
  const [f, setF] = useState(null), [busy, setBusy] = useState(false), [msg, setMsg] = useState(''), [err, setErr] = useState('');
  useEffect(() => { if (data) { const s = data.settings; setF({ ...s, openingCash: String((s.openingCashPaise || 0) / 100), openingBank: String((s.openingBankPaise || 0) / 100) }); } }, [data]);
  const canEdit = may(ctx, 'settings', 'financesettings'), canPost = may(ctx, 'finance', 'financeapprove');
  if (error) return <ErrorBox error={error} retry={reload} />;
  if (!f) return <Loading />;
  const set = k => e => { setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }); setMsg(''); };
  const save = async e => {
    e.preventDefault(); setBusy(true); setErr(''); setMsg('');
    const { openingCashPaise, openingBankPaise, ...body } = f;
    try { await api('/finance/settings', 'PUT', body); setMsg(T('Settings saved. Existing loans keep their own terms.')); reload(); } catch (x) { setErr(x.message); }
    setBusy(false);
  };
  const post = async () => { try { const r = await api('/finance/accruals/run', 'POST', {}); ctx.toast(r.accruals ? T('Interest posted for {0} period{1}', [r.accruals, r.accruals === 1 ? '' : 's']) : T('All interest is already posted')); } catch (x) { ctx.toast(x.message); } };
  return (
    <>
      <FinHead title={T('Finance settings')} sub={T('Defaults for new loans. Existing ones keep the terms they were made with.')} />
      {!canEdit && <p className="note">{T('You can see the settings; changing them needs the “Business settings” permission.')}</p>}
      <form onSubmit={save}>
        <fieldset disabled={!canEdit} className="fset">
          <div className="panel fform"><h2>{T('Defaults for a new loan')}</h2>
            <div className="frow"><label className="field">{T('Interest rate (%)')}<input type="text" inputMode="decimal" value={f.ratePct} onChange={set('ratePct')} /></label>
              <label className="field">{T('Per')}<select value={f.ratePeriod} onChange={set('ratePeriod')}><option value="month">{T('Month')}</option><option value="year">{T('Year')}</option>{f.method === 'daily' && <option value="day">{T('Day')}</option>}</select></label>
              <label className="field">{T('Method')}<select value={f.method} onChange={set('method')}>{METHODS.map(([k, t]) => <option key={k} value={k}>{T(t)}</option>)}</select></label></div>
            <div className="frow"><label className="field">{T('Monthly due day')}<select value={String(f.dueDay)} onChange={set('dueDay')} disabled={f.method === 'cycle30'}><option value="0">{T('Same day as the start')}</option>{Array.from({ length: 31 }, (_, i) => <option key={i} value={String(i + 1)}>{i + 1}</option>)}</select></label>
              <label className="field">{T('Grace days')}<input type="number" min="0" max="365" value={f.graceDays} onChange={set('graceDays')} /></label>
              <label className="field">{T('Part month')}<select value={f.partialMonth} onChange={set('partialMonth')} disabled={f.method === 'cycle30'}><option value="prorate">{T('Charge by days')}</option><option value="full">{T('Charge a full month')}</option></select></label></div>
            <label className="field">{T('Minimum interest days when a loan is closed early')}<input type="number" min="0" max="30" value={f.minInterestDays} onChange={set('minInterestDays')} /><small className="sub">{T('For the 30-day cycle only. 0 charges the exact days. 15 charges a loan closed on day 3 for 15 days; after day 15 it is the exact days again.')}</small></label>
            {f.method === 'cycle30' && <p className="sub">{T('With the 30-day cycle, interest is due every 30 days and part of a cycle is charged by the day ÷ 30, so the due day and part month are not used.')}</p>}
            <div className="frow"><label className="field">{T('Days in a year (daily method)')}<select value={f.dayCount} onChange={set('dayCount')}><option value="act_365">365</option><option value="act_360">360</option><option value="act_act">{T('Actual (366 in a leap year)')}</option></select></label>
              <label className="field">{T('Rounding')}<select value={f.rounding} onChange={set('rounding')}><option value="half_up">{T('Nearest (half up)')}</option><option value="half_even">{T('Nearest (half to even)')}</option><option value="floor">{T('Always down')}</option><option value="ceil">{T('Always up')}</option></select></label>
              <label className="field">{T('Round to')}<select value={f.precision} onChange={set('precision')}><option value="paise">{T('Paise')}</option><option value="rupee">{T('Whole rupees')}</option></select></label></div>
            <label className="check"><input type="checkbox" checked={f.accrueAfterMaturity} onChange={set('accrueAfterMaturity')} /><span>{T('Interest continues after the maturity date')}<small>{T('Untick if your agreements stop interest at maturity')}</small></span></label>
          </div>
          <div className="panel fform"><h2>{T('Approvals, payments and dues')}</h2>
            <label className="check"><input type="checkbox" checked={f.requireApproval} onChange={set('requireApproval')} /><span>{T('An approver must confirm before money is given')}<small>{T('Without this, Finance staff can confirm the disbursement themselves')}</small></span></label>
            <div className="frow"><label className="field">{T('Payment allocation order')}<select value={f.allocationOrder} onChange={set('allocationOrder')}><option value="charges_interest_principal">{T('Charges → interest → principal')}</option><option value="interest_charges_principal">{T('Interest → charges → principal')}</option><option value="interest_principal_charges">{T('Interest → principal → charges')}</option></select></label>
              <label className="field">{T('Money paid beyond what is due')}<select value={f.advanceTreatment} onChange={set('advanceTreatment')}><option value="hold">{T('Keep as advance for the next interest')}</option><option value="principal">{T('Refuse more than everything pending')}</option></select></label></div>
            <div className="frow"><label className="field">{T('“Upcoming” means due within (days)')}<input type="number" min="1" max="90" value={f.upcomingDays} onChange={set('upcomingDays')} /></label>
              <label className="field">{T('“Nearing maturity” within (days)')}<input type="number" min="1" max="365" value={f.maturingDays} onChange={set('maturingDays')} /></label></div>
            <label className="check"><input type="checkbox" checked={f.chargesEnabled} onChange={set('chargesEnabled')} /><span>{T('Allow charges (late fees) to be added by approvers')}<small>{T('Only if your agreements and the applicable law permit them. Nothing is ever charged automatically.')}</small></span></label>
          </div>
          <div className="panel fform"><h2>{T('Numbering and cash book')}</h2>
            <div className="frow"><label className="field">{T('Borrower ID prefix')}<input type="text" value={f.clientPrefix} onChange={set('clientPrefix')} maxLength={6} /></label><label className="field">{T('Loan number prefix')}<input type="text" value={f.loanPrefix} onChange={set('loanPrefix')} maxLength={6} /></label>
              <label className="field">{T('Receipt prefix')}<input type="text" value={f.receiptPrefix} onChange={set('receiptPrefix')} maxLength={6} /></label></div>
            <p className="sub">{T('Numbers continue from the last one given (e.g. {0}-0001, {1}-0002…). Currency: Indian Rupee (₹).', [f.receiptPrefix, f.receiptPrefix])}</p>
            <div className="frow"><label className="field">{T('Opening balances as of')}<input type="date" value={f.openingDate} onChange={set('openingDate')} /></label><label className="field">{T('Opening cash (₹)')}<input type="text" inputMode="decimal" value={f.openingCash} onChange={set('openingCash')} /></label>
              <label className="field">{T('Opening bank (₹)')}<input type="text" inputMode="decimal" value={f.openingBank} onChange={set('openingBank')} /></label></div>
            <p className="sub">{T('Currently {0} cash and {1} bank.', [inr(data.settings.openingCashPaise), inr(data.settings.openingBankPaise)])}</p>
          </div>
          {err && <div className="alert" role="alert">{err}</div>}{msg && <div className="fok" role="status"><b>{msg}</b></div>}
          {canEdit && <div className="acts"><button className="btn pri" disabled={busy}>{busy ? T('Saving…') : T('Save settings')}</button></div>}
        </fieldset>
      </form>
      <div className="panel"><h2>{T('Interest posting')}</h2><p className="sub">{T('Interest is charged automatically on each due date whenever the Finance screens are opened. Press this to post everything due up to today now (it never charges a period twice).')}</p>
        {canPost && <div className="acts"><button type="button" className="btn" onClick={post}>{T('Post interest due up to today')}</button></div>}</div>
      <div className="panel"><h2>{T('Users, roles and permissions')}</h2>
        <p className="sub">{T('Finance roles: Finance Manager (everything in Finance), Collection Staff (records payments and receipts), Read-only Auditor (sees everything, changes nothing). Accountant and Viewer read Finance and its reports. Super Admin has everything.')}</p>
        <div className="acts">{may(ctx, 'users') && <Link className="btn" to="/users">{T('Users')}</Link>}{may(ctx, 'roles') && <Link className="btn" to="/roles">{T('Roles and permissions')}</Link>}{may(ctx, 'audit') && <Link className="btn" to="/activity">{T('Audit trail')}</Link>}</div>
      </div>
    </>
  );
}
