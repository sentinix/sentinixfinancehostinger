import React, { useState } from 'react';
import { api } from '../api/client.js';
import TwoFactor from '../components/TwoFactor.jsx';
import { Head, KV } from '../components/parts.jsx';
import { ThemeChoice } from '../components/ThemeSwitch.jsx';
import { PasswordInput } from './Login.jsx';

// Change your own password. On success the server signs out other devices and gives this one a fresh session.
export function ChangePasswordForm({ L, onChanged, forced }) {
  const [f, setF] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const set = k => e => setF({ ...f, [k]: e.target.value });
  const submit = async e => {
    e.preventDefault(); setError('');
    if (f.newPassword !== f.confirm) return setError(L('The two new passwords do not match', 'புதிய கடவுச்சொற்கள் பொருந்தவில்லை'));
    setBusy(true);
    try {
      const res = await api('/auth/password', 'POST', { currentPassword: f.currentPassword, newPassword: f.newPassword });
      setF({ currentPassword: '', newPassword: '', confirm: '' });
      onChanged(res.user);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  };
  const long = f.newPassword.length >= 8, match = f.confirm && f.newPassword === f.confirm;
  return (
    <form className="grid" style={{ gap: 14 }} onSubmit={submit}>
      {error && <div className="alert" role="alert">{error}</div>}
      <PasswordInput label={forced ? L('Temporary password', 'தற்காலிக கடவுச்சொல்') : L('Current password', 'தற்போதைய கடவுச்சொல்')} value={f.currentPassword} onChange={set('currentPassword')} autoComplete="current-password" required />
      <PasswordInput label={L('New password', 'புதிய கடவுச்சொல்')} value={f.newPassword} onChange={set('newPassword')} autoComplete="new-password" minLength="8" maxLength="72" required />
      <PasswordInput label={L('Type the new password again', 'மீண்டும் தட்டச்சு செய்யவும்')} value={f.confirm} onChange={set('confirm')} autoComplete="new-password" required />
      <div className="acts">
        <span className={'chip' + (long ? ' good' : '')}>{long ? '✓ ' : ''}{L('8 characters or more', '8 எழுத்துகள் அல்லது அதற்கு மேல்')}</span>
        <span className={'chip' + (match ? ' good' : '')}>{match ? '✓ ' : ''}{L('Both match', 'இரண்டும் பொருந்துகிறது')}</span>
      </div>
      <button className="btn pri big" disabled={busy}>{busy ? L('Saving…', 'சேமிக்கிறது…') : L('Save new password', 'புதிய கடவுச்சொல்லைச் சேமி')}</button>
    </form>
  );
}

export default function Account({ ctx }) {
  const { user, setUser, L, lang, setLang, toast, signOut } = ctx;
  const [confirmAll, setConfirmAll] = useState(false);
  const everywhere = async () => {
    try { await api('/auth/logout-all', 'POST', {}); } catch (e) { /* the 401 handler signs us out anyway */ }
    signOut(L('You have been signed out on every device.', 'எல்லா சாதனங்களிலும் வெளியேறிவிட்டீர்கள்.'));
  };
  return (
    <>
      <Head title={L('My account', 'என் கணக்கு')} sub={L('Your sign-in details and password.', 'உங்கள் உள்நுழைவு விவரங்கள்.')}>
        <button className="btn" onClick={() => signOut()}>{L('Sign out', 'வெளியேறு')}</button>
      </Head>
      <div className="grid g2">
        <div className="panel"><h2>{user.name}</h2>
          <div style={{ marginTop: 10 }}>
            <KV k={L('Sign-in ID', 'உள்நுழைவு ஐடி')}>{user.identifier || user.username}</KV>
            <KV k={L('Role', 'பங்கு')}>{user.roleName}</KV>
            {user.collector && <KV k={L('Collector', 'வசூலிப்பவர்')}>{user.collector}</KV>}
          </div>
          <div className="form" style={{ marginTop: 14 }}>
            <label className="field">{L('Menu language', 'மொழி')}<select value={lang} onChange={e => setLang(e.target.value)}><option value="en">English</option><option value="ta">தமிழ்</option></select></label>
          </div>
          <div style={{ marginTop: 14 }}><ThemeChoice L={L} note /></div>
          <div style={{ marginTop: 16, borderTop: '1px solid var(--line)', paddingTop: 14 }}>
            <h2>{L('Lost a phone?', 'போன் தொலைந்ததா?')}</h2>
            <p className="sub">{L('Sign out on every phone and computer where you are signed in, including this one.', 'நீங்கள் உள்நுழைந்த எல்லா சாதனங்களிலும் வெளியேறவும்.')}</p>
            <div className="acts" style={{ marginTop: 10 }}>
              {confirmAll ? <><button className="btn pri" onClick={everywhere}>{L('Yes, sign out everywhere', 'ஆம், எல்லா இடத்திலும்')}</button><button className="btn" onClick={() => setConfirmAll(false)}>{L('Cancel', 'ரத்து')}</button></>
                : <button className="btn" onClick={() => setConfirmAll(true)}>{L('Sign out everywhere', 'எல்லா இடத்திலும் வெளியேறு')}</button>}
            </div>
          </div>
        </div>
        {(user.isAdmin || user.twoFactorEnabled) && <TwoFactor ctx={ctx} />}
        <div className="panel"><h2>{L('Change password', 'கடவுச்சொல்லை மாற்று')}</h2><p className="sub">{L('Other devices are signed out when you change it.', 'மாற்றியதும் மற்ற சாதனங்கள் வெளியேறும்.')}</p>
          <div style={{ marginTop: 12 }}><ChangePasswordForm L={L} onChanged={u => { setUser(u); toast(L('Password changed', 'கடவுச்சொல் மாற்றப்பட்டது')); }} /></div>
        </div>
      </div>
    </>
  );
}
