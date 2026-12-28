import React, { useEffect, useState } from 'react';
import { THEMES, setTheme, themeNow } from '../utils/theme.js';

function useTheme() {
  const [t, setT] = useState(themeNow);
  useEffect(() => {
    const on = () => setT(prev => { const n = themeNow(); return n.choice === prev.choice && n.dark === prev.dark ? prev : n; });
    on(); window.addEventListener('theme-changed', on);
    return () => window.removeEventListener('theme-changed', on);
  }, []);
  return t;
}

// The round button at the top of the menu: one tap to dark, one tap back to light.
export function ThemeButton({ L }) {
  const { dark } = useTheme(), label = dark ? L('Change to light', 'வெளிர் நிறத்துக்கு மாற்று') : L('Change to dark', 'இருள் நிறத்துக்கு மாற்று');
  return (
    <button type="button" className="theme-btn" title={label} aria-label={label} onClick={() => setTheme(dark ? 'light' : 'dark')}>
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {dark ? <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></> : <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />}
      </svg>
    </button>
  );
}

// Auto / Light / Dark: on the sign-in page and in My account.
export function ThemeChoice({ L, note }) {
  const { choice } = useTheme();
  return (
    <div>
      {note && <div className="sub" style={{ marginBottom: 6 }}>{L('Colours', 'நிறம்')}</div>}
      <div className="filters seg" role="group" aria-label={L('Colours', 'நிறம்')}>
        {THEMES.map(([k, en, ta]) => <button key={k} type="button" aria-pressed={choice === k} onClick={() => setTheme(k)}>{L(en, ta)}</button>)}
      </div>
      {note && <p className="sub">{L('Auto keeps a phone light from 6 am to 6 pm, for bright sun. At other times it follows your device.', 'தானாக: போனில் காலை 6 முதல் மாலை 6 வரை வெளிர் நிறம். மற்ற நேரங்களில் உங்கள் சாதனத்தின் அமைப்பைப் பின்பற்றும்.')}</p>}
    </div>
  );
}
