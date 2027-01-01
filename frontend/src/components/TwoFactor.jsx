import React, { useState } from 'react';
import { api } from '../api/client.js';
import { download } from '../utils/format.js';
import { PasswordInput } from '../pages/Login.jsx';

const CodeInput = ({ L, value, onChange, any }) => <label className="field">{any ? L('Code from the app, or a recovery code', 'செயலியின் குறியீடு, அல்லது மீட்புக் குறியீடு') : L('6-digit code from the app', 'செயலியின் 6 இலக்கக் குறியீடு')}
  <input type="text" className="otp" inputMode={any ? 'text' : 'numeric'} autoComplete="one-time-code" spellCheck="false" required maxLength={any ? 14 : 6} placeholder="000000" value={value} onChange={e => onChange(any ? e.target.value : e.target.value.replace(/\D/g, '').slice(0, 6))} /></label>;

// My account, for the Owner: the authenticator app (Google Authenticator and others) asked for at every sign-in. Setting it up: scan the QR code, type one code, keep the 8 recovery codes.
export default function TwoFactor({ ctx }) {
  const { user, setUser, L, toast, data } = ctx, on = user.twoFactorEnabled;
  const [setup, setSetup] = useState(null), [codes, setCodes] = useState(null), [code, setCode] = useState(''), [off, setOff] = useState(false), [password, setPassword] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const run = async fn => { setBusy(true); setError(''); try { await fn(); } catch (e) { setError(e.message); setCode(''); } setBusy(false); };
  const start = () => run(async () => { setCode(''); setSetup(await api('/auth/2fa/setup', 'POST', {})); });
  const enable = e => { e.preventDefault(); run(async () => { const r = await api('/auth/2fa/enable', 'POST', { code }); setCodes(r.backupCodes); setSetup(null); setCode(''); setUser(r.user); }); };
  const disable = e => { e.preventDefault(); run(async () => { const r = await api('/auth/2fa/disable', 'POST', { password, code }); setOff(false); setPassword(''); setCode(''); setUser(r.user); toast(L('Authenticator app turned off', 'அங்கீகாரச் செயலி நிறுத்தப்பட்டது')); }); };
  const text = codes && `${data.settings.business}\nRecovery codes for ${user.identifier || user.username}\nEach code works once, when the phone with the authenticator app is not at hand.\n\n${codes.join('\n')}\n`;
  const copy = t => navigator.clipboard.writeText(t).then(() => toast(L('Copied', 'நகலெடுக்கப்பட்டது')), () => toast(L('Could not copy', 'நகலெடுக்க முடியவில்லை')));
  return (
    <div className="panel tfa"><div className="head"><h2>{L('Authenticator app', 'அங்கீகாரச் செயலி')}</h2><span className={'chip' + (on ? ' good' : '')}>{on ? L('Authenticator Active', 'அங்கீகாரம் இயக்கத்தில்') : L('Not Enabled', 'இயக்கப்படவில்லை')}</span></div>
      {error && <div className="alert" role="alert">{error}</div>}
      {codes ? <>
        <p><b>{L('Save these 8 recovery codes now. They are not shown again.', 'இந்த 8 மீட்புக் குறியீடுகளை இப்போதே சேமிக்கவும். மீண்டும் காட்டப்படாது.')}</b></p>
        <p className="sub">{L('If your phone is lost, one of these lets you in. Each works once. Keep them on paper or away from the phone.', 'போன் தொலைந்தால் இவற்றில் ஒன்று போதும். ஒவ்வொன்றும் ஒரு முறை மட்டும். காகிதத்தில் அல்லது போனுக்கு வெளியே வைக்கவும்.')}</p>
        <ol className="tfa-codes">{codes.map(c => <li key={c}>{c}</li>)}</ol>
        <div className="acts"><button type="button" className="btn" onClick={() => copy(text)}>{L('Copy', 'நகலெடு')}</button><button type="button" className="btn" onClick={() => download('recovery-codes.txt', text, 'text/plain;charset=utf-8')}>{L('Download', 'பதிவிறக்கு')}</button>
          <button type="button" className="btn pri" onClick={() => setCodes(null)}>{L('I have saved them', 'சேமித்துவிட்டேன்')}</button></div>
      </> : on ? <>
        <p className="sub">{L('A code from your phone is asked for at every sign-in, after the password.', 'ஒவ்வொரு உள்நுழைவிலும் கடவுச்சொல்லுக்குப் பின் போனின் குறியீடு கேட்கப்படும்.')}</p>
        {!off ? <div className="acts"><button type="button" className="btn" onClick={() => { setOff(true); setError(''); setCode(''); }}>{L('Turn off or change phone', 'நிறுத்து அல்லது போனை மாற்று')}</button></div>
          : <form className="grid" style={{ gap: 12 }} onSubmit={disable}>
            <PasswordInput label={L('Your password', 'உங்கள் கடவுச்சொல்')} value={password} onChange={e => setPassword(e.target.value)} autoComplete="current-password" required showLabel={L('Show', 'காட்டு')} hideLabel={L('Hide', 'மறை')} />
            <CodeInput L={L} any value={code} onChange={setCode} />
            <div className="acts"><button className="btn pri" disabled={busy || !password || code.length < 6}>{L('Turn off', 'நிறுத்து')}</button><button type="button" className="btn" onClick={() => setOff(false)}>{L('Cancel', 'ரத்து')}</button></div></form>}
      </> : !setup ? <>
        <p className="sub">{L('This is for your login only. Another Owner sets up their own phone in their own login.', 'இது உங்கள் உள்நுழைவுக்கு மட்டும். மற்ற உரிமையாளர் தம் உள்நுழைவில் தம் போனை அமைப்பார்.')}</p>
        <p className="sub">{L('Ask for a code from your phone at every sign-in, so a stolen password alone cannot open the app. Works with Google Authenticator.', 'ஒவ்வொரு உள்நுழைவிலும் போனின் குறியீட்டைக் கேட்கும். கடவுச்சொல் மட்டும் தெரிந்தால் திறக்க முடியாது. Google Authenticator போதும்.')}</p>
        <div className="acts"><button type="button" className="btn pri" disabled={busy} onClick={start}>{L('Enable Authenticator 2FA', 'அங்கீகாரக் குறியீட்டை இயக்கு')}</button></div>
      </> : <form className="grid" style={{ gap: 12 }} onSubmit={enable}>
        <p>{L('1. In Google Authenticator tap + and scan this QR code.', '1. Google Authenticator-இல் + அழுத்தி இந்த QR-ஐ ஸ்கேன் செய்யவும்.')}</p>
        <img className="tfa-qr" src={setup.qrImageUrl} width="220" height="220" alt={L('QR code for the authenticator app', 'அங்கீகாரச் செயலிக்கான QR குறியீடு')} />
        <p className="sub">{L('Cannot scan? Choose “Enter a setup key” and type this key:', 'ஸ்கேன் செய்ய முடியவில்லையா? “Enter a setup key” தேர்ந்து இதை உள்ளிடவும்:')}<br /><code className="tfa-key">{setup.manualSecret.match(/.{1,4}/g).join(' ')}</code> <button type="button" className="btn sm quiet" onClick={() => copy(setup.manualSecret)}>{L('Copy key', 'நகலெடு')}</button></p>
        <p className="sub">{L('On your phone it shows as', 'போனில் இப்படித் தெரியும்')}: <b>{setup.issuer} ({setup.accountName})</b></p>
        <p>{L('2. Type the code the app shows.', '2. செயலி காட்டும் குறியீட்டை உள்ளிடவும்.')}</p>
        <CodeInput L={L} value={code} onChange={setCode} />
        <div className="acts"><button className="btn pri" disabled={busy || code.length < 6}>{L('Turn on', 'இயக்கு')}</button><button type="button" className="btn" onClick={() => setSetup(null)}>{L('Cancel', 'ரத்து')}</button></div>
        <p className="sub">{L('Your other phones and computers will be signed out.', 'உங்கள் மற்ற சாதனங்கள் வெளியேற்றப்படும்.')}</p></form>}
    </div>
  );
}
