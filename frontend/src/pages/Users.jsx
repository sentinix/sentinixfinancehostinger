import React, { useCallback, useEffect, useState } from 'react';
import SearchSelect from '../components/SearchSelect.jsx';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { Head } from '../components/parts.jsx';
import { PasswordInput } from './Login.jsx';
import { FIELD_COLLECTOR, collectForText, givableFor } from '../utils/collector.js';

// The address people open to sign in (this app's own address), copied with their username and password.
const signInLink = () => window.location.origin + '/';

const when = d => d ? new Date(d).toLocaleString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: 'numeric', minute: '2-digit' }).replace(/\//g, '-') : 'Never';
// A readable temporary password, e.g. "Mango-4821-Kite", for the admin to pass on by phone.
const WORDS = ['Mango', 'Guava', 'Lemon', 'Banana', 'Papaya', 'Grape', 'Melon', 'Kite', 'River', 'Tiger', 'Lotus', 'Peacock'];
const tempPassword = () => { const r = n => crypto.getRandomValues(new Uint32Array(1))[0] % n; return `${WORDS[r(12)]}-${1000 + r(9000)}-${WORDS[r(12)]}`; };

function UserSheet({ ctx, user, roles, onDone, roleId }) {
  const { data, L, toast, closeSheet } = ctx, isNew = !user;
  const [f, setF] = useState(() => user ? { name: user.name, roleId: user.roleId, collector: user.collector || '', collectFor: user.collectFor || [] }
    : { name: '', username: '', password: tempPassword(), roleId: roleId || (roles.find(r => r.id === 'admin') || roles[0] || {}).id, collector: '', collectFor: [] });
  const givable = givableFor(ctx.user);
  const field = f.roleId === FIELD_COLLECTOR;
  const [error, setError] = useState(''), [busy, setBusy] = useState(false), [added, setAdded] = useState(false);   // added: the new user is saved; their sign-in details are shown to copy
  const set = k => e => setF({ ...f, [k]: e.target.value });
  const self = user && user.id === ctx.user.id;
  const submit = async e => {
    e.preventDefault(); setBusy(true); setError('');
    try {
      const body = { ...f, collectFor: field ? f.collectFor : [] };
      if (!field && !(user && user.roleId === FIELD_COLLECTOR)) delete body.collectFor;
      await (isNew ? api('/users', 'POST', body) : api('/users/' + user.id, 'PUT', { ...body, name: f.name.trim() || user.username }));
      toast(isNew ? `User ${f.username} added` : 'User updated'); onDone();
      if (isNew) setAdded(true); else closeSheet();
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  const copy = () => navigator.clipboard.writeText(`${data.settings.business}\nLink: ${signInLink()}\nUsername: ${f.username}\nTemporary password: ${f.password}\nYou will choose your own password when you first sign in.`)
    .then(() => toast('Sign-in details copied'), () => toast('Could not copy'));
  const roleName = (roles.find(r => r.id === f.roleId) || {}).name || '';
  // Saved: the sign-in details to send to the staff member (the password cannot be seen again later; Reset password makes a new one).
  if (added) return (
    <>
      <div><h2>{L('User added', 'பயனர் சேர்க்கப்பட்டார்')}</h2><p className="sub">{(f.name || f.username)}{roleName ? ' · ' + roleName : ''}</p></div>
      <div className="slip" style={{ display: 'grid', gap: 6 }}>
        <div><span className="sub">{L('Sign-in link', 'உள்நுழைவு இணைப்பு')}</span><div className="num" style={{ wordBreak: 'break-all' }}>{signInLink()}</div></div>
        <div><span className="sub">{L('Username', 'பயனர் பெயர்')}</span><h3 className="num" style={{ margin: '2px 0 0', fontSize: 20 }}>{f.username}</h3></div>
        <div><span className="sub">{L('Temporary password', 'தற்காலிக கடவுச்சொல்')}</span><h3 className="num" style={{ margin: '2px 0 0', fontSize: 20 }}>{f.password}</h3></div>
      </div>
      <p className="sub">{L('Send these to them now: the password cannot be seen again. They choose their own password the first time they sign in. If it is lost, use Reset password.', 'இவற்றை இப்போதே அனுப்பவும்: கடவுச்சொல்லை மீண்டும் பார்க்க முடியாது. மறந்தால் கடவுச்சொல் மீட்டமை.')}</p>
      <div className="acts"><button type="button" className="btn pri" style={{ flex: 1 }} onClick={copy}>{L('Copy sign-in details', 'உள்நுழைவு விவரங்களை நகலெடு')}</button><button type="button" className="btn" onClick={closeSheet}>{L('Done', 'முடிந்தது')}</button></div>
    </>
  );
  return (
    <>
      <h2>{isNew ? (field ? L('Add collector', 'வசூலிப்பவரைச் சேர்') : L('Add user', 'பயனரைச் சேர்')) : L('Edit user', 'பயனரைத் திருத்து')}</h2>
      {error && <div className="alert" role="alert">{error}</div>}
      <form className="grid" style={{ gap: 12 }} onSubmit={submit}>
        <label className="field">{L('Full name (optional)', 'முழுப் பெயர்')}<input type="text" value={f.name} onChange={set('name')} maxLength="80" placeholder={f.username || ''} /></label>
        {isNew && <label className="field">{L('Username', 'பயனர் பெயர்')}<input type="text" value={f.username} onChange={e => setF({ ...f, username: e.target.value.toLowerCase().replace(/[^a-z0-9._-]/g, '') })} required minLength="3" maxLength="32" autoCapitalize="none" spellCheck="false" placeholder="selvam" /><small>Letters, numbers, dot, dash or underscore. Cannot be changed later.</small></label>}
        {isNew && <PasswordInput label={L('Temporary password', 'தற்காலிக கடவுச்சொல்')} value={f.password} onChange={set('password')} required minLength="8" maxLength="72" autoComplete="new-password" />}
        <label className="field">{L('Role', 'பங்கு')}
          <select value={f.roleId} onChange={set('roleId')} disabled={self}>{roles.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
          {self && <small>You cannot change your own role.</small>}
        </label>
        {field && <div className="field"><span>{L('Collects for', 'வசூலிக்கும் தொழில்')}</span>
          <div className="filters" role="group" aria-label={L('Collects for', 'வசூலிக்கும் தொழில்')}>{givable.map(([k, en, ta]) => <button type="button" key={k} aria-pressed={f.collectFor.includes(k)}
            onClick={() => setF({ ...f, collectFor: f.collectFor.includes(k) ? f.collectFor.filter(x => x !== k) : [...f.collectFor, k] })}>{f.collectFor.includes(k) ? '✓ ' : ''}{L(en, ta)}</button>)}</div>
          <small>{L('Their own login shows only Collect and Dues for these businesses: no reports, no editing, no reversing.', 'இவர்களின் உள்நுழைவில் இந்த தொழில்களுக்கான வசூல் மற்றும் நிலுவை மட்டுமே தெரியும்.')}</small></div>}
        {(f.roleId === 'collector' || f.collector) && <label className="field">{L('Linked collector (optional)', 'இணைந்த வசூலிப்பவர்')}
          <SearchSelect value={f.collector} onChange={v => set('collector')({ target: { value: v } })} emptyLabel="Not a collector" options={[...(f.collector && !data.collectors.includes(f.collector) ? [{ value: f.collector, label: `${f.collector} (archived)` }] : []), ...data.collectors.map(c => ({ value: c, label: c }))]} />
          <small>Their Collect screen opens on this collector's blocks. Without See all shops in their role, these are the only shops they see.</small>
        </label>}
        {isNew && <div className="note">They will be asked to choose their own password the first time they sign in. <button type="button" className="btn sm" style={{ marginTop: 8 }} onClick={copy} disabled={!f.username}>Copy sign-in details</button></div>}
        <div className="acts"><button className="btn pri" style={{ flex: 1 }} disabled={busy || (field && !f.collectFor.length)}>{isNew ? (field ? L('Add collector', 'வசூலிப்பவரைச் சேர்') : L('Add user', 'பயனரைச் சேர்')) : L('Save changes', 'சேமி')}</button><button type="button" className="btn" onClick={closeSheet}>{L('Cancel', 'ரத்து')}</button></div>
      </form>
    </>
  );
}

function ResetSheet({ ctx, user, onDone }) {
  const { data, L, toast, closeSheet } = ctx;
  const [pw, setPw] = useState(tempPassword), [done, setDone] = useState(false), [error, setError] = useState('');
  const submit = async e => {
    e.preventDefault(); setError('');
    try { await api(`/users/${user.id}/password`, 'POST', { password: pw }); setDone(true); onDone(); } catch (err) { setError(err.message); }
  };
  const copy = () => navigator.clipboard.writeText(`${data.settings.business}\nLink: ${signInLink()}\nUsername: ${user.username}\nTemporary password: ${pw}\nYou will choose your own password when you sign in.`)
    .then(() => toast('Copied'), () => toast('Could not copy'));
  return (
    <>
      <div><h2>{L('Reset password', 'கடவுச்சொல் மீட்டமை')}</h2><p className="sub">{user.name} · {user.username}</p></div>
      {error && <div className="alert" role="alert">{error}</div>}
      {done ? <>
        <div className="slip"><span className="sub">Temporary password</span><h3 className="num" style={{ marginTop: 4, fontSize: 22 }}>{pw}</h3></div>
        <p className="sub">{user.name} is signed out everywhere, unlocked, and will choose a new password at next sign-in.</p>
        <div className="acts"><button className="btn pri" style={{ flex: 1 }} onClick={copy}>Copy for WhatsApp</button><button className="btn" onClick={closeSheet}>Done</button></div>
      </> : <form className="grid" style={{ gap: 12 }} onSubmit={submit}>
        <PasswordInput label="New temporary password" value={pw} onChange={e => setPw(e.target.value)} required minLength="8" maxLength="72" autoComplete="new-password" />
        <p className="sub">This signs them out on every device and unlocks the account if it was locked.</p>
        <div className="acts"><button className="btn pri" style={{ flex: 1 }}>Reset password</button><button type="button" className="btn" onClick={closeSheet}>Cancel</button></div>
      </form>}
    </>
  );
}

// Employee access control: office hours and home access (the server keeps and checks these: services/officeHours). During office hours the employee
// uses every menu the role allows; outside them only the menus ticked here. Nothing looks at the network or the place: only the time. A temporary
// exception (hours, reason) opens everything the role allows until it runs out. All of it is in the activity log.
const DAYS = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun']];
function AccessSheet({ ctx, user, meta, onDone }) {
  const { L, toast, closeSheet } = ctx, a0 = { ...meta.defaults, ...(user.access || {}) };
  const [f, setF] = useState({ enforce: !!a0.enforce, days: a0.days || [1, 2, 3, 4, 5, 6], start: a0.start || '09:00', end: a0.end || '18:00', tz: a0.tz || 'Asia/Kolkata', homeAreas: a0.homeAreas || [] });
  const [hours, setHours] = useState('2'), [why, setWhy] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false), [now, setNow] = useState(user.accessNow || {});
  const flip = (k, v) => setF(x => ({ ...x, [k]: x[k].includes(v) ? x[k].filter(y => y !== v) : [...x[k], v] }));
  const go = async (path, method, body, msg) => { setBusy(true); setErr(''); try { const r = await api(path, method, body); setNow(r.accessNow || {}); toast(msg); onDone(); return r; } catch (e) { setErr(e.message); return null; } finally { setBusy(false); } };
  const save = async e => { e.preventDefault(); if (await go(`/users/${user.id}/access`, 'PUT', f, L('Office hours saved', 'சேமிக்கப்பட்டது'))) closeSheet(); };
  return <form className="fsheet" onSubmit={save} style={{ maxWidth: 680 }}>
    <h2>{L('Office hours and home access', 'அலுவலக நேரம், வீட்டு அனுமதி')} · {user.name}</h2>
    <p className="sub">{L('During office hours this employee uses every menu their role allows (the role still decides each action). Outside office hours only the menus ticked below are open; every other menu and API call is refused. Any device and any internet connection: only the time is checked.', 'அலுவலக நேரத்தில் பங்கு அனுமதிக்கும் அனைத்தும்; வெளியே கீழே தேர்ந்தவை மட்டும்.')}</p>
    <div role="radiogroup" aria-label={L('Access', 'அனுமதி')} style={{ display: 'grid', gap: 8 }}>
      <label className="row" style={{ gap: 8, alignItems: 'center' }}><input type="radio" name="acc-mode" checked={!f.enforce} onChange={() => setF(x => ({ ...x, enforce: false }))} /> <span><b>{L('Full day access (any time, no restriction)', 'முழு நாள் அனுமதி (எந்த நேரமும்)')}</b><small className="sub" style={{ display: 'block' }}>{L('Every menu the role allows, 24 hours, every day.', 'பங்கு அனுமதிக்கும் அனைத்தும், 24 மணி நேரம்.')}</small></span></label>
      <label className="row" style={{ gap: 8, alignItems: 'center' }}><input type="radio" name="acc-mode" checked={f.enforce} onChange={() => setF(x => ({ ...x, enforce: true }))} /> <span><b>{L('Office hours only', 'அலுவலக நேரம் மட்டும்')}</b><small className="sub" style={{ display: 'block' }}>{L('Outside the hours below only the home menus ticked are open.', 'நேரத்திற்கு வெளியே தேர்ந்த பகுதிகள் மட்டும்.')}</small></span></label>
    </div>
    <fieldset disabled={!f.enforce} style={{ border: 0, padding: 0, margin: '8px 0', opacity: f.enforce ? 1 : 0.55 }}>
      <div className="field">{L('Working days', 'வேலை நாட்கள்')}<div className="filters">{DAYS.map(([d, n]) => <label key={d} className="row" style={{ gap: 4 }}><input type="checkbox" checked={f.days.includes(d)} onChange={() => flip('days', d)} />{n}</label>)}</div></div>
      <div className="grid g3"><label className="field">{L('Opens', 'திறப்பு')}<input type="time" value={f.start} onChange={e => setF(x => ({ ...x, start: e.target.value }))} /></label>
        <label className="field">{L('Closes', 'மூடல்')}<input type="time" value={f.end} onChange={e => setF(x => ({ ...x, end: e.target.value }))} /></label>
        <label className="field">{L('Time zone', 'நேர மண்டலம்')}<input value={f.tz} onChange={e => setF(x => ({ ...x, tz: e.target.value }))} placeholder="Asia/Kolkata" /></label></div>
      <p className="note">{L('The opening minute is in, the closing minute is out. A closing time before the opening time is a night shift, counted on the day it starts.', 'திறப்பு நேரம் உள்ளே, மூடல் நேரம் வெளியே. இரவு பணி தொடங்கும் நாளில் கணக்கு.')}</p>
      <div className="field">{L('Open outside office hours (home access)', 'அலுவலக நேரத்திற்கு வெளியே திறந்தவை')}
        <p className="note">{L('Tick a whole menu, or open it and tick only the sub-menus wanted.', 'முழு பகுதி, அல்லது தேவையான துணை பகுதிகள் மட்டும்.')}</p>
        {meta.areas.map(a => { const whole = f.homeAreas.includes(a.key), subs = a.subs || [], some = subs.filter(x => f.homeAreas.includes(x.key)).length;
          return <div key={a.key} style={{ borderBottom: '1px solid rgba(0,0,0,.06)', padding: '4px 0' }}>
            <label className="row" style={{ gap: 6, alignItems: 'center' }}><input type="checkbox" checked={whole} onChange={() => setF(x => ({ ...x, homeAreas: whole ? x.homeAreas.filter(k => k !== a.key) : [...x.homeAreas.filter(k => !subs.some(y => y.key === k)), a.key] }))} />
              <b>{a.label}</b>{!whole && some ? <span className="chip gold" style={{ marginLeft: 6 }}>{some} {L('sub-menu(s)', 'துணை')}</span> : null}</label>
            {subs.length > 0 && !whole && <details style={{ marginLeft: 24 }}><summary className="sub">{L('Only some sub-menus', 'சில துணை பகுதிகள் மட்டும்')}</summary>
              <div className="grid g2">{subs.map(x => <label key={x.key} className="row" style={{ gap: 6, alignItems: 'center', fontWeight: 400 }}><input type="checkbox" checked={f.homeAreas.includes(x.key)} onChange={() => flip('homeAreas', x.key)} />{x.label}</label>)}</div></details>}
          </div>; })}</div>
    </fieldset>
    {err && <div className="alert" role="alert">{err}</div>}
    <div className="acts"><button className="btn pri" disabled={busy}>{L('Save', 'சேமி')}</button><button type="button" className="btn" onClick={closeSheet}>{L('Close', 'மூடு')}</button></div>
    {f.enforce && <div className="panel" style={{ marginTop: 12 }}><h3 style={{ marginTop: 0 }}>{L('Temporary exception', 'தற்காலிக விதிவிலக்கு')}</h3>
      {now.exception ? <p>{L('Running until', 'வரை')} <b>{when(now.exceptionUntil)}</b>. <button type="button" className="btn sm" disabled={busy} onClick={() => go(`/users/${user.id}/access/exception`, 'POST', { end: true }, L('Exception ended', 'முடிந்தது'))}>{L('End it now', 'இப்போது முடி')}</button></p>
        : <><p className="sub">{L('Everything the role allows, outside office hours too, for the hours given. Kept in the activity log with the reason.', 'குறிப்பிட்ட மணி நேரம் அனைத்தும் திறந்திருக்கும்.')}</p>
          <div className="grid g3"><label className="field">{L('Hours (1–72)', 'மணி நேரம்')}<input inputMode="numeric" value={hours} onChange={e => setHours(e.target.value)} /></label>
            <label className="field" style={{ gridColumn: 'span 2' }}>{L('Reason (at least 5 letters)', 'காரணம் (குறைந்தது 5 எழுத்து)')}<input value={why} onChange={e => setWhy(e.target.value)} maxLength="200" placeholder={L('e.g. month-end work from home', 'எ.கா. மாத இறுதி வேலை')} /></label></div>
          {/* The reason and hours are checked on the tap, with the message here beside the button (it was greyed out with no word why). */}
          <button type="button" className="btn pri" disabled={busy} onClick={() => { const h = Number(hours);
            if (!(h >= 1 && h <= 72)) return setErr(L('Give the exception for 1 to 72 hours', '1 முதல் 72 மணி நேரம் கொடுக்கவும்'));
            if (why.trim().length < 5) return setErr(L('Type the reason for the exception (at least 5 letters)', 'விதிவிலக்கின் காரணத்தை உள்ளிடவும் (குறைந்தது 5 எழுத்து)'));
            go(`/users/${user.id}/access/exception`, 'POST', { hours, reason: why.trim() }, L('Exception given', 'வழங்கப்பட்டது')).then(r => r && setWhy('')); }}>{busy ? L('Saving…', 'சேமிக்கிறது…') : L('Give exception', 'விதிவிலக்கு வழங்கு')}</button>
          {err && <div className="alert" role="alert" style={{ marginTop: 8 }}>{err}</div>}</>}
    </div>}
  </form>;
}

export default function Users({ ctx }) {
  const { L, toast, openSheet, user: me, can } = ctx;
  const [list, setList] = useState(null), [roles, setRoles] = useState([]), [q, setQ] = useState(''), [confirm, setConfirm] = useState('');
  const [meta, setMeta] = useState({ areas: [], defaults: {} });
  const load = useCallback(() => Promise.all([api('/users'), api('/roles')])
    .then(([u, r]) => { setList(u.users); setRoles(r.roles); setMeta({ areas: u.areas || [], defaults: u.accessDefaults || {} }); }).catch(e => toast(e.message)), [toast]);
  useEffect(() => { load(); }, [load]);
  const run = async (fn, msg) => { try { await fn(); toast(msg); load(); } catch (e) { toast(e.message); } finally { setConfirm(''); } };
  if (!list) return <p className="sub">Loading…</p>;
  const needle = q.trim().toLowerCase();
  const shown = list.filter(u => !needle || (u.name + ' ' + u.username + ' ' + u.roleName + ' ' + u.collector).toLowerCase().includes(needle));
  const active = list.filter(u => u.active).length;
  return (
    <>
      <Head title={L('Users', 'பயனர்கள்')} sub={`${active} active of ${list.length}. Each person signs in with their own username, so every receipt shows who entered it.`}>
        {roles.some(r => r.id === FIELD_COLLECTOR) && <button className="btn" onClick={() => openSheet(<UserSheet ctx={ctx} roles={roles} roleId={FIELD_COLLECTOR} onDone={load} />)}>{L('Add collector', 'வசூலிப்பவரைச் சேர்')}</button>}
        <button className="btn pri" onClick={() => openSheet(<UserSheet ctx={ctx} roles={roles} onDone={load} />)}>{L('Add user', 'பயனரைச் சேர்')}</button>
      </Head>
      <div className="filters"><div style={{ flex: '1 1 240px' }}><input type="search" placeholder="Search name, username or role" value={q} onChange={e => setQ(e.target.value)} aria-label="Search users" /></div>
        {can('roles') && <Link className="btn sm" to="/roles">Manage roles</Link>}</div>
      <div className="panel scroll"><table className="stack">
        <thead><tr><th>User</th><th>Role</th><th>Status</th><th>Last sign-in</th><th className="r">Actions</th></tr></thead>
        <tbody>{shown.map(u => { const self = u.id === me.id;
          return (
            <tr key={u.id}>
              <td><b>{u.name}</b>{self && <span className="chip gold" style={{ marginLeft: 6 }}>You</span>}<br /><span className="sub">{u.username}{u.collector ? ' · collects for ' + u.collector : ''}{u.roleId === FIELD_COLLECTOR ? ' · collects: ' + (collectForText(u.collectFor) || 'nothing chosen') : ''}</span></td>
              <td><span className={'chip' + (u.roleId === 'admin' ? ' gold' : '')}>{u.roleName}</span></td>
              <td>{!u.active ? <span className="chip bad">Disabled</span> : u.locked ? <span className="chip bad">Locked</span> : u.mustChangePassword ? <span className="chip gold">New password pending</span> : <span className="chip good">Active</span>}
                {u.roleId !== 'admin' && u.accessNow && !u.accessNow.restricted && <><br /><span className="chip good">{L('Full day access', 'முழு நாள் அனுமதி')}</span></>}{u.accessNow && u.accessNow.restricted && <><br /><span className={'chip' + (u.accessNow.open ? ' good' : ' gold')} title={`${u.accessNow.start}–${u.accessNow.end} ${u.accessNow.tz}`}>{u.accessNow.exception ? L('Exception running', 'விதிவிலக்கு') : u.accessNow.inHours ? L('Office hours: in', 'அலுவலக நேரம்') : L('Home menus only now', 'வீட்டு அனுமதி மட்டும்')}</span></>}</td>
              <td className="num">{when(u.lastLoginAt)}</td>
              <td className="r"><div className="acts" style={{ justifyContent: 'flex-end' }}>
                {confirm === u.id ? <><span className="sub">Delete {u.username}?</span>
                  <button className="btn sm pri" onClick={() => run(() => api('/users/' + u.id, 'DELETE'), 'User deleted')}>Delete</button>
                  <button className="btn sm" onClick={() => setConfirm('')}>Cancel</button></> : <>
                  <button className="btn sm" onClick={() => openSheet(<UserSheet ctx={ctx} user={u} roles={roles} onDone={load} />)}>Edit</button>
                  {u.roleId !== 'admin' && <button className="btn sm" onClick={() => openSheet(<AccessSheet ctx={ctx} user={u} meta={meta} onDone={load} />)}>{L('Office hours', 'அலுவலக நேரம்')}</button>}
                  {!self && <button className="btn sm" onClick={() => openSheet(<ResetSheet ctx={ctx} user={u} onDone={load} />)}>Reset password</button>}
                  {!self && <button className="btn sm" onClick={() => run(() => api('/users/' + u.id, 'PUT', { active: !u.active }), u.active ? `${u.username} disabled and signed out` : `${u.username} enabled`)}>{u.active ? 'Disable' : 'Enable'}</button>}
                  {!self && <button className="btn sm ghost" onClick={() => setConfirm(u.id)}>Delete</button>}
                </>}
              </div></td>
            </tr>
          ); })}
          {!shown.length && <tr><td colSpan="5" className="sub">No users match.</td></tr>}
        </tbody>
      </table></div>
      <p className="sub">Wrong passwords never lock an account. Forgot the password? Reset it here.</p>
    </>
  );
}
