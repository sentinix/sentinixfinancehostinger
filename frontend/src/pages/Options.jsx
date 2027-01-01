import React, { useState } from 'react';
import { api, apiDownload } from '../api/client.js';
import { Link } from 'react-router-dom';
import { Head } from '../components/parts.jsx';
import { formData } from '../utils/format.js';

export default function Options({ ctx }) {
  const { data, L, act, toast, lang, setLang, can } = ctx, s = data.settings;
  const [clearing, setClearing] = useState(false), [typed, setTyped] = useState('');
  const [backup, setBackup] = useState(null), [busy, setBusy] = useState(false); // backup: { at, size } of this visit's download
  const save = e => { e.preventDefault(); act(() => api('/settings', 'PUT', formData(e)), 'Saved'); };
  // The delete password: asked for before anything in the app is deleted, so a stray click cannot remove anything.
  const blankDp = { current: '', next: '', again: '' };
  const [dp, setDp] = useState(blankDp), dpSet = !!s.deletePassword;
  const setDpField = k => e => setDp({ ...dp, [k]: e.target.value });
  const saveDp = async e => {
    e.preventDefault();
    if (dp.next !== dp.again) return toast('The two new passwords do not match');
    if (await act(() => api('/settings/delete-password', 'PUT', { currentPassword: dp.current, newPassword: dp.next }), dpSet ? 'Delete password changed' : 'Delete password set')) setDp(blankDp);
  };
  const removeDp = async () => { if (await act(() => api('/settings/delete-password', 'PUT', { currentPassword: dp.current, newPassword: '' }), 'Delete password removed')) setDp(blankDp); };

  const downloadBackup = async () => {
    setBusy(true);
    try {
      const size = await apiDownload('/backup', `gatekrishnanandson-backup-${data.today}.json`);
      setBackup({ at: Date.now(), size });
      toast('Backup downloaded. Keep it somewhere safe, away from this phone or computer.');
    } catch (e) { toast(e.message); }
    setBusy(false);
  };
  // The server allows Clear all data for 30 minutes after this user's backup; the screen follows the same rule.
  const backupFresh = backup && Date.now() - backup.at < 30 * 60e3;
  const plain = v => v.trim().replace(/\s+/g, ' ').toLowerCase();
  const nameOk = plain(typed) === plain(s.business);
  const cancel = () => { setClearing(false); setTyped(''); };
  const clear = () => act(() => api('/reset', 'POST', { empty: true, confirm: typed }), 'All Thandal data cleared').then(r => r && cancel());
  const when = backup ? new Date(backup.at).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' }) : '';
  const size = n => (n >= 1e6 ? (n / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1e3)) + ' KB');
  return (
    <>
      <Head title={L('Settings', 'அமைப்புகள்')} sub="Business rules and data." />
      {ctx.allows('/users') && <div className="panel"><div className="head"><div><h2>{L('Users & Roles', 'பயனர்கள் & பங்குகள்')}</h2><p className="sub">{L('Logins, the field agents without a login, and what each role opens.', 'உள்நுழைவுகள், உள்நுழைவு இல்லாத வசூல் முகவர்கள், பங்குகளின் அனுமதிகள்.')}</p></div><Link className="btn pri" to="/users">{L('Open', 'திற')}</Link></div></div>}
      <div className="panel"><h2>Rules</h2>
        {can('settings') ? <form className="form" style={{ marginTop: 12 }} onSubmit={save} key={s.business + s.lateFee + s.deductionPct + s.prefix}>
          <label className="field">Business name<input type="text" name="business" required defaultValue={s.business} /></label>
          <label className="field">Late fee per missed day (₹)<input type="number" name="lateFee" min="0" defaultValue={s.lateFee} /></label>
          <label className="field">Deduction on new Thandal loans (%)<input type="number" name="deductionPct" min="0" max="50" step="0.5" defaultValue={s.deductionPct == null ? 10 : s.deductionPct} /></label>
          <label className="field">Receipt prefix<input type="text" name="prefix" maxLength="6" required defaultValue={s.prefix} /></label>
          <button className="btn pri">Save</button>
        </form> : <p className="sub">Your role cannot change business settings.</p>}
        <div className="form" style={{ marginTop: 12 }}>
          <label className="field">Menu language<select value={lang} onChange={e => setLang(e.target.value)}><option value="en">English</option><option value="ta">தமிழ்</option></select></label>
        </div>
      </div>
      {can('settings') && <div className="panel"><h2>Delete password</h2>
        <p className="sub">{dpSet ? 'A delete password is set. Everyone must enter it before anything is deleted anywhere in the app (members, loans, receipts, clients, users, and so on, and Clear all data).' : 'No delete password is set, so anyone can delete. Set one and every delete will ask for it first, so a stray click cannot remove anything.'}</p>
        <form className="form" style={{ marginTop: 12 }} onSubmit={saveDp} autoComplete="off">
          {dpSet && <label className="field">Current delete password<input type="password" value={dp.current} onChange={setDpField('current')} required autoComplete="off" /></label>}
          <label className="field">{dpSet ? 'New delete password' : 'Delete password'}<input type="password" value={dp.next} onChange={setDpField('next')} minLength="4" maxLength="72" required autoComplete="new-password" /><small>At least 4 characters. Tell only the people who may delete.</small></label>
          <label className="field">Type it again<input type="password" value={dp.again} onChange={setDpField('again')} required autoComplete="new-password" /></label>
          <div className="acts"><button className="btn pri">{dpSet ? 'Change delete password' : 'Set delete password'}</button>
            {dpSet && <button type="button" className="btn" onClick={removeDp} disabled={!dp.current}>Remove delete password</button>}</div>
        </form>
      </div>}
      {can('backup') && <div className="panel"><h2>Backup</h2>
        <p className="sub">One file with everything: every business, users, roles, settings and the activity log. Download one regularly and keep copies somewhere other than this device. It holds every amount and phone number, so keep it private. To put a backup back, see "Backups, restore" in the server's AUTH.md.</p>
        <div className="acts" style={{ marginTop: 12 }}>
          <button className="btn pri" onClick={downloadBackup} disabled={busy}>{busy ? 'Preparing backup…' : 'Download full backup'}</button>
          {backup && <span className="sub">Downloaded at {when} ({size(backup.size)})</span>}
        </div>
      </div>}
      {can('data') && <div className="panel"><h2>Clear all data</h2><p className="sub">Deletes every Thandal member, chit and payment, and restarts receipt numbers. Masters, settings, users, the other businesses and the activity log are kept. Only a backup can bring the deleted data back.</p>
        {!clearing ? <div className="acts" style={{ marginTop: 12 }}><button className="btn" onClick={() => setClearing(true)}>Clear all data and start fresh</button></div>
          : <div className="form" style={{ marginTop: 12 }}>
            <div className="field">1. Download a full backup first
              {!can('backup') ? <small>Your role cannot download a full backup, which is needed before clearing. Ask an administrator.</small>
                : backupFresh ? <small>Done: backup downloaded at {when}.</small>
                : <div className="acts"><button type="button" className="btn" onClick={downloadBackup} disabled={busy}>{busy ? 'Preparing backup…' : 'Download full backup'}</button></div>}
            </div>
            <label className="field"><span>2. Type the business name, <b>{s.business}</b>, to confirm</span>
              <input type="text" value={typed} onChange={e => setTyped(e.target.value)} autoComplete="off" disabled={!backupFresh} />
            </label>
            <div className="acts">
              <button type="button" className="btn pri" onClick={clear} disabled={!backupFresh || !nameOk}>Delete every member, chit and payment</button>
              <button type="button" className="btn" onClick={cancel}>Cancel</button>
            </div>
          </div>}
      </div>}
      <div className="note"><b>Before launch:</b> handing over a lump sum after a deduction and collecting it back daily is treated in law as money lending, not as a chit fund. In Tamil Nadu that brings in the money lenders licence and the 2003 law against exorbitant interest, which names daily collection lending. A 10% deduction repaid over 100 days works out to roughly 75 to 80% a year. Have a lawyer confirm the structure and the rate before you launch.</div>
    </>
  );
}
