import React, { useMemo, useRef } from 'react';
import { Link, useLocation, useNavigationType } from 'react-router-dom';
import { TRAIL_KEY, nextTrail, backFrom } from '../utils/backTrail.js';

const read = () => { try { return JSON.parse(sessionStorage.getItem(TRAIL_KEY)) || {}; } catch (e) { return {}; } };
const write = t => { try { sessionStorage.setItem(TRAIL_KEY, JSON.stringify(t)); } catch (e) { /* storage blocked: Back links use their fallback */ } };

// Called once by the app shell, inside the router: records, for every page opened, the page it was opened from (with its ?filters).
// Done while the shell renders (before the page does), so the page's Back link already knows it; nextTrail is pure, so running it twice is harmless.
export function useBackTrail() {
  const loc = useLocation(), type = useNavigationType(), prev = useRef(null);
  useMemo(() => {
    const here = { key: loc.key, path: loc.pathname + loc.search };
    const t = read(), n = nextTrail(t, type, here, prev.current);
    if (n !== t) write(n);
    prev.current = here;
  }, [loc.key]); // eslint-disable-line react-hooks/exhaustive-deps
}

// Where a page's own Back goes: the page it was opened from, or `fallback` when opened directly. For a Back that is a button, not a link.
export function useBackTo(fallback) {
  const loc = useLocation();
  return backFrom(read(), loc.key, loc.pathname + loc.search, fallback);
}

// A page's own Back link: to the page it was opened from (shown as "‹ Back"), or to `to` (with its own label) when opened directly.
export default function BackLink({ to, children, className = 'fback', backLabel = '‹ Back', ...rest }) {
  const loc = useLocation(), target = backFrom(read(), loc.key, loc.pathname + loc.search, to), own = target === to;
  return <Link className={className} to={target} {...rest}>{own ? children : backLabel}</Link>;
}
