import React, { useRef, useState } from 'react';
import { api } from '../api/client.js';
import { inr, toPaise } from '../finance/fin.js';
import { confirm } from '../finance/ui.jsx';
import { EXPENSE_HEADS, OUTWARD, headsFor, VARAVU, modeText } from './heads.js';

// + Add Varavu / + Add Outward, and the same window to correct an entry. dir: 'in' | 'out'. The four expense heads are saved in Expenses, the rest in Cash Management, so both count in
// the cash and the bank as before. edit: a line of the report; expense: the Expenses entry behind it.
export default function EntryForm({ ctx, dir, may, edit, expense, onSaved }) {
  const { L, data } = ctx, inward = dir === 'in', list = headsFor(may, inward ? VARAVU : OUTWARD), isExp = c => !!EXPENSE_HEADS[c], cashExpense = !!edit && edit.source === 'cash_txn' && edit.what.startsWith('Cash expense');
  // An entry stays where it is kept: an expense changes only to another expense head.
  const fits = c => (edit ? isExp(c) === (!!expense || cashExpense || (edit.source === 'cash_txn' && isExp(edit.code))) : isExp(c) ? may.expense : may.cash), open = list.filter(h => !h[3] && fits(h[0]));
  const first = edit ? (open.some(h => h[0] === edit.code) ? edit.code : '') : (open.find(h => h[0] === 'EX-OFFICE') || open[0])[0];
  const [f, setF] = useState(() => ({ code: expense ? expense.code || '' : first, amount: edit ? String(edit.amountPaise / 100) : '', date: edit ? edit.date : data.today, party: edit ? edit.party : '', mode: edit && !expense ? edit.mode : 'cash',
    expMode: expense ? expense.mode : data.modes[0] || '', category: expense ? expense.category : EXPENSE_HEADS[first] || '', note: edit ? edit.note : '', reason: '' }));
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false), sending = useRef(false), set = k => e => { setErr(''); setF({ ...f, [k]: e.target.value }); };
  const exp = edit ? !!expense : isExp(f.code), amount = toPaise(f.amount);
  // Another head brings its own category, unless one was typed.
  const pick = e => { const code = e.target.value; setErr(''); setF({ ...f, code, category: !f.category || Object.values(EXPENSE_HEADS).includes(f.category) ? EXPENSE_HEADS[code] || f.category : f.category }); };
  const save = async e => {
    e.preventDefault();
    if (sending.current) return;
    sending.current = true; setBusy(true); setErr('');
    try {
      let r;
      if (exp) r = await api(edit ? `/expenses/${edit.sourceId}` : '/expenses', edit ? 'PUT' : 'POST', { date: f.date, category: f.category, code: f.code, module: expense ? expense.module : 'common', amount: amount / 100, mode: f.expMode, payee: f.party, note: f.note });
      else r = await api(edit ? `/cash/transactions/${edit.sourceId}` : '/cash/transactions', edit ? 'PUT' : 'POST', { ...(edit ? { reason: f.reason } : { kind: inward ? 'received' : 'paid' }), code: f.code, date: f.date, amount: f.amount, mode: f.mode, memberName: f.party, note: f.note });
      ctx.toast(r.status === 'pending' ? L('Saved. It counts once it is approved in Cash Management.', 'சேமிக்கப்பட்டது. பண நிர்வாகத்தில் ஒப்புதலுக்குப் பின் கணக்கில் சேரும்.') : L('Saved', 'சேமிக்கப்பட்டது'));
      onSaved(); ctx.closeSheet();
    } catch (x) { setErr(x.message); setBusy(false); sending.current = false; }
  };
  const remove = () => confirm(ctx, { title: L('Remove this entry?', 'இந்தப் பதிவை நீக்கவா?'), reason: !expense, danger: true, confirmLabel: L('Remove', 'நீக்கு'), children: <p>{edit.party} · {inr(edit.amountPaise)}</p>,
    onConfirm: async reason => { await (expense ? api(`/expenses/${edit.sourceId}`, 'DELETE') : api(`/cash/transactions/${edit.sourceId}/reverse`, 'POST', { reason })); ctx.toast(L('Entry removed', 'பதிவு நீக்கப்பட்டது')); onSaved(); } });
  const modes = [...new Set([...(f.expMode ? [f.expMode] : []), ...data.modes])];
  return (
    <form className="fsheet fquick" onSubmit={save}>
      <div className="fq-head"><div><small>{inward ? L('Money in', 'வரவு') : L('Money out', 'செலவு')}</small><h2>{edit ? L('Change entry', 'பதிவைத் திருத்து') : inward ? L('Add Varavu (Inward)', 'வரவு சேர்') : L('Add Outward / Expense', 'செலவு சேர்')}</h2></div></div>
      <label className="field">{inward ? L('Varavu ledger head', 'வரவு கணக்குத் தலைப்பு') : L('Outward ledger head', 'செலவு கணக்குத் தலைப்பு')}
        <select value={f.code} onChange={pick} required={!edit} autoFocus>
          {edit && <option value="">{expense ? L('By its category', 'வகையின்படி') : L('No ledger head', 'தலைப்பு இல்லை')}</option>}
          {open.map(([c, en, ta]) => <option key={c} value={c}>{c} — {L(en, ta)}</option>)}
          {!edit && <optgroup label={L('Come by themselves, not typed here', 'தானாக வருபவை, இங்கே பதிய வேண்டாம்')}>{list.filter(h => h[3]).map(([c, , , en, ta]) => <option key={c} value={c} disabled>{c} — {L(`from ${en}`, `${ta} பகுதியிலிருந்து`)}</option>)}</optgroup>}
        </select></label>
      <div className="frow"><label className="field">{L('Amount (₹)', 'தொகை (₹)')}<input className="big" type="text" inputMode="decimal" value={f.amount} onChange={set('amount')} required /></label>
        <label className="field">{L('Date', 'தேதி')}<input className="big" type="date" value={f.date} min={may.counter ? data.today : undefined} max={data.today} readOnly={may.counter} onChange={set('date')} required /></label></div>
      <label className="field">{L('Party name', 'பெயர்')}<input type="text" value={f.party} onChange={set('party')} maxLength={80} required={!edit} placeholder={inward ? L('Who gave the money', 'பணம் தந்தவர்') : L('Who was paid', 'பணம் பெற்றவர்')} /></label>
      {exp ? <div className="frow"><label className="field">{L('Category', 'வகை')}<input type="text" list="db-cats" value={f.category} onChange={set('category')} maxLength={40} required /></label>
        <label className="field">{L('Paid by', 'செலுத்திய முறை')}<select value={f.expMode} onChange={set('expMode')}><option value="">{L('Not noted', 'குறிக்கவில்லை')}</option>{modes.map(m => <option key={m}>{m}</option>)}</select></label></div>
        : <fieldset className="fpills"><legend>{inward ? L('Received by', 'பெற்ற முறை') : L('Paid by', 'செலுத்திய முறை')}</legend>{['cash', 'upi', 'bank'].map(m => <label key={m} className={f.mode === m ? 'on' : ''}><input type="radio" name="db-mode" checked={f.mode === m} onChange={() => setF({ ...f, mode: m })} />{modeText(L, m)}</label>)}</fieldset>}
      <datalist id="db-cats">{[...new Set([...Object.values(EXPENSE_HEADS), 'Agent commission', 'Rent', 'Electricity', 'Printing', 'Repairs', 'Tea & food', 'Phone & internet', 'Bank charges'])].map(c => <option key={c} value={c} />)}</datalist>
      {exp && f.code === 'EX-SALARY' && <p className="sub">{L('For an agent’s incentive, choose the category Agent commission, so its TDS is suggested.', 'முகவர் ஊக்கத்தொகைக்கு Agent commission வகையைத் தேர்ந்தெடுக்கவும்; அதன் TDS பரிந்துரைக்கப்படும்.')}</p>}
      <label className="field">{L('Remarks (optional)', 'குறிப்பு (விருப்பம்)')}<input type="text" value={f.note} onChange={set('note')} maxLength={200} /></label>
      {!exp && <p className="sub">{L('Counts in the cash or bank balance. Not in Profit & Loss.', 'ரொக்க / வங்கி இருப்பில் சேரும். லாப நஷ்டத்தில் சேராது.')}</p>}
      {edit && !expense && <label className="field">{L('Why is it changed?', 'ஏன் திருத்தம்?')}<input type="text" value={f.reason} onChange={set('reason')} minLength={5} maxLength={300} required /></label>}
      {err && <div className="alert" role="alert">{err}</div>}
      <div className="acts"><button className="btn pri" disabled={busy || !amount}>{busy ? L('Saving…', 'சேமிக்கிறது…') : edit ? L('Save changes', 'மாற்றத்தைச் சேமி') : inward ? L('Save Varavu', 'வரவைச் சேமி') : L('Save Outward', 'செலவைச் சேமி')}</button>
        <button type="button" className="btn fquiet" disabled={busy} onClick={ctx.closeSheet}>{L('Cancel', 'ரத்து')}</button>{edit && <button type="button" className="btn fquiet" disabled={busy} onClick={remove}>{L('Remove entry', 'பதிவை நீக்கு')}</button>}</div>
    </form>
  );
}
