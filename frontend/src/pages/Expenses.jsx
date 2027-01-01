import React, { useCallback, useEffect, useState } from 'react';
import { useSticky } from '../utils/sticky.js';
import SearchSelect from '../components/SearchSelect.jsx';
import { api } from '../api/client.js';
import { Head } from '../components/parts.jsx';
import { ConfirmButton } from '../chit/ConfirmButton.jsx';
import { RangeBar, ReportTable, Tiles, group, presets, rangeText } from '../reports/common.jsx';
import { money } from '../utils/format.js';
import { EXPENSE_HEADS } from '../daybook/heads.js';
import { CASHIER_ROLE } from '../utils/cashier.js';

// Shown in the category list before any has been used; the owner can type any other.
export const STARTER_CATEGORIES = ['Salary', 'Rent', 'Electricity', 'Transport', 'Tea & food', 'Repairs', 'Phone & internet', 'Stationery', 'Agent commission', 'Bank charges', 'Other'];

// Which business an expense was for: the profit and loss of the Chit + Finance Ledger takes it off that side. Common is shared by both.
const FOR = { common: ['Common (shared)', 'பொது'], chit: ['Chit', 'சீட்டு'], finance: ['Finance', 'நிதி'] };

// What the business spends: add, change and delete expenses, and see them by date, category and search. They also show up in Reports.
export default function Expenses({ ctx }) {
  const { data, L, toast } = ctx, today = data.today;
  const blank = () => ({ date: today, category: '', module: 'common', code: '', amount: '', mode: data.modes[0] || '', payee: '', note: '' });
  const [f, setF] = useState(blank), [editing, setEditing] = useState(null), [busy, setBusy] = useState(false);
  const [range, setRange] = useSticky('exp-range', () => { const [, , [from, to]] = presets(today)[0]; return { from, to }; });
  const [q, setQ] = useState(''), [cat, setCat] = useState('');
  const [list, setList] = useState(null), [err, setErr] = useState('');

  const load = useCallback(() => {
    const qs = `from=${range.from}&to=${range.to}${cat ? '&category=' + encodeURIComponent(cat) : ''}${q.trim() ? '&q=' + encodeURIComponent(q.trim()) : ''}`;
    return api('/expenses?' + qs).then(r => { setList(r); setErr(''); }, e => setErr(e.message));
  }, [range.from, range.to, cat, q]);
  useEffect(() => { const t = setTimeout(load, q ? 300 : 0); return () => clearTimeout(t); }, [load, q]);

  const set = k => e => setF({ ...f, [k]: e.target.value });
  const categories = [...new Set([...(list ? list.categories : []), ...STARTER_CATEGORIES])].sort((a, b) => a.localeCompare(b));
  const save = async e => {
    e.preventDefault(); setBusy(true);
    try {
      await api(editing ? `/expenses/${editing}` : '/expenses', editing ? 'PUT' : 'POST', { ...f, amount: Number(f.amount) });
      toast(editing ? 'Expense updated' : 'Expense saved'); setEditing(null); setF(blank()); await load();
    } catch (x) { toast(x.message); } finally { setBusy(false); }
  };
  const edit = x => { setEditing(x.id); setF({ date: x.date, category: x.category, module: x.module || 'common', code: x.code || '', amount: String(x.amount), mode: x.mode, payee: x.payee, note: x.note }); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  const remove = async x => {
    try { await api('/expenses/' + x.id, 'DELETE'); toast('Expense deleted'); if (editing === x.id) { setEditing(null); setF(blank()); } await load(); } catch (e) { toast(e.message); }
  };

  const rows = list ? list.expenses.map(x => ({ ...x, forWhat: L(...FOR[x.module || 'common']) })) : [];
  const byCategory = group(rows, x => x.category, { amount: x => x.amount }).sort((a, b) => b.amount - a.amount).map(g => ({ category: g.key, count: g.count, amount: g.amount }));
  return (
    <>
      <Head title={L('Expenses', 'செலவுகள்')} sub="What the business spends: rent, salaries, electricity and the rest. They are counted as money out in Reports." />
      <form className="panel" onSubmit={save}>
        <h2>{editing ? 'Change expense' : 'Add an expense'}</h2>
        <div className="form" style={{ marginTop: 8 }}>
            <label className="field">Date<input type="date" value={f.date} max={today} required onChange={e => setF({ ...f, date: e.target.value || today })} /></label>
            <label className="field">Amount (₹)<input type="number" min="0.01" step="0.01" inputMode="decimal" value={f.amount} required onChange={set('amount')} /></label>
            <label className="field">Category<input type="text" list="expense-categories" value={f.category} maxLength="40" required placeholder="Pick or type a new one" onChange={set('category')} />
              <datalist id="expense-categories">{categories.map(c => <option key={c} value={c} />)}</datalist></label>
            <label className="field">{L('For', 'எதற்காக')}<select value={f.module} onChange={set('module')}>{Object.entries(FOR).map(([k, t]) => <option key={k} value={k}>{L(...t)}</option>)}</select></label>
            <label className="field">{L('Ledger head', 'கணக்குத் தலைப்பு')}<select value={f.code} onChange={set('code')}><option value="">{L('By category', 'வகையின்படி')}</option>{Object.keys(EXPENSE_HEADS).map(c => <option key={c}>{c}</option>)}</select></label>
            <label className="field">Paid by<select value={f.mode} onChange={set('mode')}><option value="">Not noted</option>{data.modes.map(m => <option key={m}>{m}</option>)}</select></label>
            <label className="field">Paid to<input type="text" value={f.payee} maxLength="80" placeholder="Person or shop (optional)" onChange={set('payee')} /></label>
            <label className="field">Note<input type="text" value={f.note} maxLength="200" placeholder="Optional" onChange={set('note')} /></label>
          <div className="acts"><button className="btn pri" disabled={busy}>{editing ? 'Save changes' : 'Save expense'}</button>
            {editing && <button type="button" className="btn" onClick={() => { setEditing(null); setF(blank()); }}>Cancel</button>}</div>
        </div>
      </form>

      <div className="panel">
        <RangeBar range={range} setRange={setRange} today={today} />
        <div className="filters" style={{ marginTop: 8 }}>
          <div style={{ flex: '1 1 200px' }}><input type="search" placeholder="Search category, paid to or note" value={q} onChange={e => setQ(e.target.value)} aria-label="Search expenses" /></div>
          <SearchSelect ariaLabel="Category" value={cat} onChange={setCat} emptyLabel="All categories" options={categories.map(c => ({ value: c, label: c }))} />
        </div>
      </div>
      {err && <div className="alert">{err}</div>}
      {!list && !err ? <p className="sub">Loading…</p> : list && (
        <>
          <Tiles items={[['Spent', money(rows.reduce((t, x) => t + x.amount, 0)), rangeText(range)], ['Expenses', String(rows.length), cat || 'all categories']]} />
          {list.truncated && <p className="sub">Showing the newest {rows.length}. Narrow the dates to see the rest.</p>}
          <ReportTable title="By category" id="exp-cat" file="expenses-by-category" range={range} rows={byCategory} empty="No expenses in this range." cols={[
            { k: 'category', h: 'Category' }, { k: 'count', h: 'Entries', r: true, sum: true }, { k: 'amount', h: 'Amount', money: true, sum: true }]} />
          <ReportTable title="Expenses" id="exp-list" file="expenses" range={range} rows={rows} empty="No expenses in this range." cols={[
            { k: 'date', h: 'Date', date: true }, { k: 'category', h: 'Category' }, { k: 'forWhat', h: 'For' }, { k: 'payee', h: 'Paid to' }, { k: 'note', h: 'Note' }, { k: 'mode', h: 'Paid by' },
            { k: 'amount', h: 'Amount', money: true, sum: true }, { k: 'by', h: 'Entered by' },
            { k: 'act', h: '', text: x => (ctx.user.role === CASHIER_ROLE && x.date !== ctx.data.today) ? null : <div className="acts"><button type="button" className="btn sm" onClick={() => edit(x)}>Edit</button>
              <ConfirmButton label="Delete" confirmLabel="Confirm delete" onConfirm={() => remove(x)} /></div> }]} />
        </>
      )}
    </>
  );
}
