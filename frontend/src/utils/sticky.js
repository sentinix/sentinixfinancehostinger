// Filters that stay put: a date range, a day, a status or a tab chosen on a page is kept while the user works elsewhere and comes back (the
// browser tab's session storage, per page). It starts again from its default on a new day or in a new tab, so nobody works on yesterday's range by surprise.
// `forced` (a value from the page's own link, such as ?from=) wins over what was kept. Works like useState: [value, setValue].
import { useState, useCallback } from 'react';
import { useLocation } from 'react-router-dom';

const day = () => new Date().toLocaleDateString('en-CA');
const read = key => { try { const s = JSON.parse(sessionStorage.getItem(key)); return s && s.d === day() ? { v: s.v } : null; } catch (e) { return null; } };
const write = (key, v) => { try { sessionStorage.setItem(key, JSON.stringify({ d: day(), v })); } catch (e) { /* storage blocked: the filter just is not kept */ } };

export function useSticky(name, initial, forced) {
  const key = 'gk:' + useLocation().pathname + ':' + name;
  const [value, setValue] = useState(() => {
    if (forced !== undefined && forced !== null && forced !== '') { write(key, forced); return forced; }
    const s = read(key);
    return s ? s.v : (typeof initial === 'function' ? initial() : initial);
  });
  const set = useCallback(x => setValue(prev => { const n = typeof x === 'function' ? x(prev) : x; write(key, n); return n; }), [key]);
  return [value, set];
}

// For a page that keeps its filters in the address (?from=&to=…) and so cannot use the hook: keep(name, object) after a change, kept(name) to read it back (today's only).
export const kept = name => { const s = read('gk:' + name); return s ? s.v : null; };
export const keep = (name, v) => write('gk:' + name, v);
