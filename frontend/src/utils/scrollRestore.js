// Back goes back to exactly where you were: the page opens at the scroll position it was left at (Back / Forward), and at the top for a new page.
// The pages load their lists after they open, so the position is tried again for a couple of seconds until the page is long enough.
import { useEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

const KEY = 'gk:scroll';
const load = () => { try { return JSON.parse(sessionStorage.getItem(KEY)) || {}; } catch (e) { return {}; } };
const save = m => { try { sessionStorage.setItem(KEY, JSON.stringify(m)); } catch (e) { /* storage blocked */ } };

export function useScrollRestore() {
  const loc = useLocation(), type = useNavigationType(), last = useRef({ key: loc.key, y: 0 });
  // Remember where this page is scrolled to, under its history entry.
  useEffect(() => {
    const onScroll = () => { last.current = { key: loc.key, y: window.scrollY }; };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { window.removeEventListener('scroll', onScroll); const m = load(); m[last.current.key] = last.current.y; const ks = Object.keys(m); if (ks.length > 80) delete m[ks[0]]; save(m); };
  }, [loc.key]);
  // On arrival: back/forward return to the saved place; anything else starts at the top.
  useEffect(() => {
    const y = type === 'POP' ? load()[loc.key] : 0;
    if (!y) { window.scrollTo(0, 0); return undefined; }
    let tries = 0, stop = false;
    const go = () => { if (stop) return; window.scrollTo(0, y); if (Math.abs(window.scrollY - y) > 4 && tries++ < 25) setTimeout(go, 100); };
    go();
    return () => { stop = true; };
  }, [loc.key]); // eslint-disable-line react-hooks/exhaustive-deps
}
