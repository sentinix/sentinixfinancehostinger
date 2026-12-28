import React, { useEffect, useState } from 'react';
import { api, setToken } from '../api/client.js';
import { ThemeChoice } from '../components/ThemeSwitch.jsx';
import kkLogo from '../assets/kk-logo.webp';   // the shop's KK logo (as on the Farmer Patti)
import murugan from '../assets/murugan.jpg';   // Lord Murugan: the picture behind the sign-in page's left side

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
      <section className="auth-side" style={{ backgroundImage: `linear-gradient(180deg, rgba(0,0,0,.35) 0%, rgba(0,0,0,0) 22%, rgba(0,0,0,0) 50%, rgba(0,0,0,.8) 100%), url(${murugan})`, backgroundSize: 'cover', backgroundPosition: 'center top', textShadow: '0 1px 4px rgba(0,0,0,.7)' }}>
        <div className="brand" style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          {/* <img src={kkLogo} alt="" style={{ width: 96, height: 96, objectFit: 'contain', borderRadius: 12, background: '#fff' }} /> */}
          <b style={{ fontSize: 16 }}>SENTINIX FINANCE</b></div>
        {/* The shop's Tamil name only, as the owner asked. */}
        <div className="auth-pitch" style={{ maxWidth: 460, background: 'rgba(0,0,0,.6)', padding: '14px 18px', borderRadius: 14 }}>
          <h1 style={{ margin: 0, fontSize: 'clamp(26px,2.8vw,36px)' }}>SENTINIX FINANCE</h1>
        </div>
        {/* The tech partner: a badge that stands out over the picture (gold edge, large name). */}
        <div className="foot auth-partner" style={{ display: 'block', position: 'relative', zIndex: 1, maxWidth: 460, padding: '12px 16px', borderRadius: 14, color: '#fff', textShadow: 'none',
          background: 'rgba(15,23,42,.92)', border: '2px solid #F59E0B', boxShadow: '0 6px 24px rgba(0,0,0,.45)' }}>
          <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: '.18em', textTransform: 'uppercase', color: '#F59E0B' }}>★ {L('Technology partner', 'தொழில்நுட்ப கூட்டாளர்')}</div>
          <div style={{ fontSize: 'clamp(17px,1.7vw,21px)', fontWeight: 800, lineHeight: 1.25, marginTop: 4, background: 'linear-gradient(90deg,#F8FAFC,#FBBF24)', WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent' }}>Sentinix Tech Solutions Private Limited</div>
          <div style={{ fontSize: 13, marginTop: 3, color: 'rgba(255,255,255,.85)' }}>a brand of <b style={{ color: '#fff' }}>Thill AI Academy (OPC) Private Limited</b></div>
        </div>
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

export default function Login({ onSignedIn, notice, L, lang, setLang }) {
  const [business, setBusiness] = useState('Gate Krishnan and Son'), [shop, setShop] = useState(null);
  const [username, setUsername] = useState(() => { try { return localStorage.getItem('nf-last-user') || ''; } catch (e) { return ''; } });
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { api('/brand').then(b => { setBusiness(b.business); setShop(b.shop || null); }).catch(() => {}); }, []);

  const submit = async e => {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      const res = await api('/auth/login', 'POST', { username, password });
      setToken(res.token);
      try { localStorage.setItem('nf-last-user', username.trim().toLowerCase()); } catch (x) { /* ignore */ }
      onSignedIn(res.user);
    } catch (err) { setError(err.message); setPassword(''); }
    finally { setBusy(false); }
  };

  return (
    <AuthFrame business={business} shop={shop} L={L} lang={lang} setLang={setLang}>
      <div><h2 className="auth-title">{L('Sign in', 'உள்நுழைக')}</h2><p className="sub">{L('Use the username and password your administrator gave you.', 'நிர்வாகி கொடுத்த பயனர் பெயர், கடவுச்சொல்லைப் பயன்படுத்தவும்.')}</p></div>
      {notice && !error && <div className="note" role="status">{notice}</div>}
      {error && <div className="alert" role="alert">{error}</div>}
      <form className="grid" style={{ gap: 14 }} onSubmit={submit}>
        <label className="field">{L('Username', 'பயனர் பெயர்')}
          <input type="text" value={username} onChange={e => setUsername(e.target.value)} autoComplete="username" autoCapitalize="none" spellCheck="false" required autoFocus={!username} />
        </label>
        <PasswordInput label={L('Password', 'கடவுச்சொல்')} value={password} onChange={e => setPassword(e.target.value)} autoComplete="current-password" required autoFocus={!!username}
          showLabel={L('Show', 'காட்டு')} hideLabel={L('Hide', 'மறை')} />
        <button className="btn pri big" disabled={busy}>{busy ? L('Signing in…', 'உள்நுழைகிறது…') : L('Sign in', 'உள்நுழைக')}</button>
      </form>
      <p className="sub">{L('Forgot your password? Ask your administrator to reset it from the Users screen.', 'கடவுச்சொல் மறந்துவிட்டதா? நிர்வாகியிடம் மாற்றச் சொல்லுங்கள்.')}</p>
    </AuthFrame>
  );
}
