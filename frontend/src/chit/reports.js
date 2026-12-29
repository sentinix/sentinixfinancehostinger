// Reports & Cash Tally (/chit/reports): the one page of the Chit reports. The tab (and the part of it) is in the address, so every part can be linked and bookmarked, and the
// addresses of the old separate reports lead to their part. d / to: the day, or the first and last day; g / m: the group or member of a Payments report, or the group of an Auction report; g / c: the group and auction cycle of the Individual Group Report.
export const REPORTS_PATH = '/chit/reports';
export const TABS = ['day', 'groups', 'profit', 'approvals', 'internal'];
export const PARTS = { day: ['summary', 'sheet', 'position', 'collections', 'payments'], groups: ['advance', 'auctions', 'members'], internal: ['interest'] };

// The internal late interest reference, for managers only (pages/ChitInterestRef.jsx).
export const interestRefPath = () => reportsPath('internal');

// The tab and part an address asks for; anything unknown opens the first.
export function readPlace(params) {
  const tab = TABS.includes(params.get('tab')) ? params.get('tab') : 'day', parts = PARTS[tab] || [], part = params.get('part');
  return { tab, part: parts.includes(part) ? part : parts[0] || '' };
}
// The first part of a tab is left out of the address, and so is a last day that is the same as the first.
export function reportsPath(tab = 'day', part = '', { d = '', to = '', ...rest } = {}) {
  const q = new URLSearchParams({ tab });
  if (part && part !== (PARTS[tab] || [])[0]) q.set('part', part);
  if (d) q.set('d', d);
  if (d && to && to !== d) q.set('to', to);
  for (const [k, v] of Object.entries(rest)) if (v) q.set(k, v);
  return `${REPORTS_PATH}?${q}`;
}

// The old addresses → [tab, part]. The Full, Final and Check reports were taken off at the owner's request: their addresses open the Advance Report beside which they stood. (/approvals/chit and /chit/past-dates lead to the approvals tab too: App.jsx.)
export const OLD_REPORTS = {
  '/chit/day': ['day', 'summary'], '/chit/day-report': ['day', 'summary'], '/chit/summary': ['day', 'position'], '/chit/collection-report': ['day', 'collections'], '/chit/report': ['day', 'payments'], '/chit/cashbook': ['day', 'summary'],
  '/chit/full-report': ['groups', 'advance'], '/chit/final-report': ['groups', 'advance'], '/chit/advance-report': ['groups', 'advance'], '/chit/check-report': ['groups', 'advance'],
  '/chit/profit': ['profit', ''], '/chit/fund': ['profit', ''], '/chit/corrections': ['approvals', '']
};
// Where an old address goes, with the day, group or member it carried. The collection sheet was a view (v=sheet) of the Day report.
export function oldReportTo(pathname, search = '') {
  const [tab, part] = OLD_REPORTS[pathname], q = new URLSearchParams(search);
  return reportsPath(tab, (pathname === '/chit/day' || pathname === '/chit/day-report') && q.get('v') === 'sheet' ? 'sheet' : part, Object.fromEntries(['d', 'to', 'g', 'm', 'pl'].map(k => [k, q.get(k) || ''])));
}
