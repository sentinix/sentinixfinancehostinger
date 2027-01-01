import React, { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { ThemeChoice } from '../components/ThemeSwitch.jsx';
import LoginArt from '../components/LoginArt.jsx';

// Password box with a show/hide button. Used on sign-in, change password and the Users screen.
export function PasswordInput({ label, hideLabel = 'Hide', showLabel = 'Show', ...props }) {
  const [show, setShow] = useState(false);
  return (
    <label className="field">{label}
      <span className="pw">
        <input type={show ? 'text' : 'password'} {...props} />
        <button type="button" onClick={() => setShow(!show)} aria-pressed={show} aria-label={show ? 'Hide password' : 'Show password'}>{show ? hideLabel : showLabel}</button>
      </span>
    </label>
  );
}

// The two-panel frame shared by the sign-in and first-password screens.
export function AuthFrame({ business, shop, L, lang, setLang, children }) {
  return (
    <div className="auth">
      <section className="auth-side">
        <LoginArt />
        <h1 className="auth-name">Sentinix Finance</h1>
        <p className="auth-owner"><b>Sentinix Tech Solutions Private Limited</b>a brand of Thill AI Academy (OPC) Private Limited</p>
      </section>
      <section className="auth-main">
        <div className="auth-lang filters">
          <button aria-pressed={lang === 'en'} onClick={() => setLang('en')}>English</button>
          <button aria-pressed={lang === 'ta'} onClick={() => setLang('ta')}>தமிழ்</button>
          <ThemeChoice L={L} />
        </div>
        <div className="auth-card">{children}</div>
      </section>
    </div>
  );
}

// The second step of an Owner with an authenticator app: the 6-digit code, or one of the recovery codes when the phone is not at hand.
function CodeStep({ L, tempToken, onSignedIn, onBack }) {
  const [code, setCode] = useState(''), [backup, setBackup] = useState(false), [error, setError] = useState(''), [busy, setBusy] = useState(false), [low, setLow] = useState(null);
  const send = async value => {
    setBusy(true); setError('');
    try {
      const res = await api('/auth/2fa/verify-login', 'POST', { tempToken, code: value });
      if (res.backupCodesLeft != null) setLow(res); else onSignedIn(res.user);
    } catch (err) { if (err.data && err.data.code === 'start_again') return onBack(err.message); setError(err.message); setCode(''); }
    setBusy(false);
  };
  const type = e => { if (backup) return setCode(e.target.value); const v = e.target.value.replace(/\D/g, '').slice(0, 6); setCode(v); if (v.length === 6 && !busy) send(v); };
  if (low) return <>
    <div><h2 className="auth-title">{L('Recovery code used', 'மீட்புக் குறியீடு பயன்படுத்தப்பட்டது')}</h2>
      <p className="sub">{L(`That code will not work again. You have ${low.backupCodesLeft} left. New phone? Open My account, turn the authenticator app off and set it up again.`, `அந்தக் குறியீடு மீண்டும் வேலை செய்யாது. மீதம் ${low.backupCodesLeft}. புதிய போனா? என் கணக்கில் அங்கீகாரச் செயலியை நிறுத்தி மீண்டும் அமைக்கவும்.`)}</p></div>
    <button type="button" className="btn pri big" autoFocus onClick={() => onSignedIn(low.user)}>{L('Continue', 'தொடர்')}</button></>;
  return <>
    <div><h2 className="auth-title">{backup ? L('Enter a recovery code', 'மீட்புக் குறியீட்டை உள்ளிடவும்') : L('Enter the 6-digit code', '6 இலக்கக் குறியீட்டை உள்ளிடவும்')}</h2>
      <p className="sub">{backup ? L('One of the 8 codes you saved when you turned the authenticator app on. Each works once.', 'அங்கீகாரச் செயலியை இயக்கியபோது சேமித்த 8 குறியீடுகளில் ஒன்று. ஒவ்வொன்றும் ஒரு முறை மட்டும்.') : L('Open Google Authenticator on your phone and type the code for Nellai Fruits Finance.', 'போனில் Google Authenticator-ஐத் திறந்து Nellai Fruits Finance குறியீட்டை உள்ளிடவும்.')}</p></div>
    {error && <div className="alert" role="alert">{error}</div>}
    <form className="grid" style={{ gap: 14 }} onSubmit={e => { e.preventDefault(); if (!busy) send(code); }}>
      <label className="field">{backup ? L('Recovery code', 'மீட்புக் குறியீடு') : L('Code', 'குறியீடு')}
        <input key={backup ? 'b' : 'c'} type="text" className="otp" inputMode={backup ? 'text' : 'numeric'} autoComplete="one-time-code" autoCapitalize="characters" spellCheck="false" autoFocus required maxLength={backup ? 14 : 6} placeholder={backup ? 'XXXXX-XXXXX' : '000000'} value={code} onChange={type} /></label>
      <button className="btn pri big" disabled={busy || (backup ? code.replace(/[^a-z0-9]/gi, '').length < 10 : code.length < 6)}>{busy ? L('Checking…', 'சரிபார்க்கிறது…') : L('Sign in', 'உள்நுழைக')}</button>
    </form>
    <div className="acts"><button type="button" className="btn ghost" onClick={() => { setBackup(!backup); setCode(''); setError(''); }}>{backup ? L('Use the app instead', 'செயலியைப் பயன்படுத்து') : L('Use a recovery code', 'மீட்புக் குறியீட்டைப் பயன்படுத்து')}</button>
      <button type="button" className="btn ghost" onClick={() => onBack()}>{L('Back', 'பின்செல்')}</button></div></>;
}

export default function Login({ onSignedIn, notice, L, lang, setLang }) {
  const [business, setBusiness] = useState('Gate Krishnan and Son'), [shop, setShop] = useState(null);
  const [username, setUsername] = useState(() => { try { return localStorage.getItem('nf-last-user') || ''; } catch (e) { return ''; } });
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false), [pending, setPending] = useState(null);   // pending: the password was right; the authenticator code is still asked for
  useEffect(() => { api('/brand').then(b => { setBusiness(b.business); setShop(b.shop || null); }).catch(() => {}); }, []);

  const submit = async e => {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      const res = await api('/auth/login', 'POST', { identifier: username, password });
      try { localStorage.setItem('nf-last-user', username.trim().toLowerCase()); } catch (x) { /* ignore */ }
      if (res.requires2FA) { setPassword(''); setPending(res.tempToken); } else onSignedIn(res.user);
    } catch (err) { setError(err.message); setPassword(''); }
    finally { setBusy(false); }
  };

  if (pending) return <AuthFrame business={business} shop={shop} L={L} lang={lang} setLang={setLang}><CodeStep L={L} tempToken={pending} onSignedIn={onSignedIn} onBack={msg => { setPending(null); setError(msg || ''); }} /></AuthFrame>;
  return (
    <AuthFrame business={business} shop={shop} L={L} lang={lang} setLang={setLang}>
      <div><h2 className="auth-title">{L('Sign in', 'உள்நுழைக')}</h2><p className="sub">{L('Use the sign-in ID and password the Owner gave you.', 'உரிமையாளர் கொடுத்த உள்நுழைவு ஐடி, கடவுச்சொல்லைப் பயன்படுத்தவும்.')}</p></div>
      {notice && !error && <div className="note" role="status">{notice}</div>}
      {error && <div className="alert" role="alert">{error}</div>}
      <form className="grid" style={{ gap: 14 }} onSubmit={submit}>
        <label className="field">{L('Username, email or phone', 'பயனர் பெயர், மின்னஞ்சல் அல்லது போன்')}
          <input type="text" value={username} onChange={e => setUsername(e.target.value)} autoComplete="username" autoCapitalize="none" spellCheck="false" required autoFocus={!username} />
        </label>
        <PasswordInput label={L('Password', 'கடவுச்சொல்')} value={password} onChange={e => setPassword(e.target.value)} autoComplete="current-password" required autoFocus={!!username}
          showLabel={L('Show', 'காட்டு')} hideLabel={L('Hide', 'மறை')} />
        <button className="btn pri big" disabled={busy}>{busy ? L('Signing in…', 'உள்நுழைகிறது…') : L('Sign in', 'உள்நுழைக')}</button>
      </form>
      <p className="sub">{L('Forgot your password? Ask the Owner to reset it in Users & Roles.', 'கடவுச்சொல் மறந்துவிட்டதா? உரிமையாளரிடம் மாற்றச் சொல்லுங்கள்.')}</p>
    </AuthFrame>
  );
}
