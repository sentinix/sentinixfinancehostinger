// Light and dark. The choice is kept on this device: 'light', 'dark', or 'auto' (nothing chosen yet). Dark is the class "dark" on <html>; styles.css has the colours.
// Auto: a phone is light in the daytime (6 am to 6 pm), so collection agents can read it in bright sun; at other times, and on a computer, it follows the device's own setting.
const KEY = 'nf-theme', DAY_FROM = 6, DAY_TO = 18;
export const THEMES = [['auto', 'Auto', 'தானாக'], ['light', 'Light', 'வெளிர்'], ['dark', 'Dark', 'இருள்']];

export const isDark = (choice, { phone, hour, deviceDark }) =>
  (choice === 'dark' ? true : choice === 'light' ? false : phone && hour >= DAY_FROM && hour < DAY_TO ? false : !!deviceDark);

export const readTheme = () => { try { const v = localStorage.getItem(KEY); return v === 'light' || v === 'dark' ? v : 'auto'; } catch (e) { return 'auto'; } };
const media = q => (window.matchMedia ? window.matchMedia(q) : { matches: false, addEventListener() {} });
const phoneQ = () => media('(max-width:760px)'), darkQ = () => media('(prefers-color-scheme: dark)');
let chosen = null;   // kept here too, so the switch works where the browser does not allow storage

export const themeNow = () => { const choice = chosen || readTheme(); return { choice, dark: isDark(choice, { phone: phoneQ().matches, hour: new Date().getHours(), deviceDark: darkQ().matches }) }; };

export function applyTheme() {
  const { dark } = themeNow(), root = document.documentElement;
  if (root.classList.contains('dark') !== dark || !root.dataset.themed) {
    root.classList.toggle('dark', dark); root.dataset.themed = '1';
    const bar = document.querySelector('meta[name="theme-color"]'); if (bar) bar.setAttribute('content', dark ? '#111827' : '#0F5132');   // the phone browser's own bar
  }
  window.dispatchEvent(new Event('theme-changed'));
}
export function setTheme(choice) {
  chosen = choice;
  try { if (choice === 'auto') localStorage.removeItem(KEY); else localStorage.setItem(KEY, choice); } catch (e) { /* ignore */ }
  applyTheme();
}
export function installTheme() {
  applyTheme();
  [phoneQ(), darkQ()].forEach(m => m.addEventListener('change', applyTheme));
  setInterval(applyTheme, 60000);   // auto turns over at 6 am and 6 pm without a reload
  window.addEventListener('storage', e => { if (e.key === KEY || e.key === null) { chosen = null; applyTheme(); } });   // changed in another tab
}
