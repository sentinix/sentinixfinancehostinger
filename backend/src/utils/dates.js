// All dates are 'YYYY-MM-DD' strings in India time, so they sort and compare as text.
const { TZ_NAME: TZ } = require('../config/env');
const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const today = () => fmt.format(new Date());
const toUTC = s => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
const addDays = (s, n) => new Date(toUTC(s) + n * 864e5).toISOString().slice(0, 10);
const diffDays = (a, b) => Math.round((toUTC(b) - toUTC(a)) / 864e5); // b - a
const nowTime = () => new Date().toLocaleTimeString('en-IN', { timeZone: TZ, hour: 'numeric', minute: '2-digit' });
const hmFmt = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const nowHM = () => hmFmt.format(new Date());                 // 'HH:MM', 24-hour, for comparing
const dayOf = d => fmt.format(d);                             // the India date and time ('9:45 am') of a stored moment
const timeOf = d => d.toLocaleTimeString('en-IN', { timeZone: TZ, hour: 'numeric', minute: '2-digit' });
const isHM = s => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(s || ''));
const clock = hm => { const [h, m] = hm.split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`; }; // as nowTime() writes it
const isDate = s => /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(String(s || '')) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;
module.exports = { today, dayOf, timeOf, addDays, diffDays, nowTime, nowHM, isHM, clock, isDate };
