import React, { memo, useEffect, useLayoutEffect, useRef } from 'react';
import empty from '../assets/login/empty.webp';   // the bare floor
import shadows from '../assets/login/shadows.webp';   // the columns' shadows on it
import c0 from '../assets/login/c0.webp';
import c1 from '../assets/login/c1.webp';
import c2 from '../assets/login/c2.webp';
import c3 from '../assets/login/c3.webp';
import c4 from '../assets/login/c4.webp';
import body from '../assets/login/body.webp';
import head from '../assets/login/head.webp';

// The moving picture on the sign-in page: five columns grow out of the floor, then a gold arrow sweeps up over them from the bottom left.
// Every layer is a cut-out of one 1200 x 1440 picture. box = [x, y, width, height] in it; clip hides the part of a column still under the floor.
// <layers>
const COLUMNS = [
  { src: c0, box: [77, 976, 220, 162], rise: 85, clip: 'M46 0V1100L82 1101L87 1112L98 1122L117 1130L140 1135L167 1138L196 1137L224 1133L250 1127L271 1118L286 1108L294 1097L296 1089L332 1088V0Z' },
  { src: c1, box: [294, 850, 211, 231], rise: 162, clip: 'M264 0V1043L300 1044L303 1054L314 1064L331 1072L353 1077L378 1081L406 1081L433 1079L458 1074L478 1066L494 1057L502 1047L504 1040L540 1039V0Z' },
  { src: c2, box: [498, 707, 204, 322], rise: 261, clip: 'M465 0V990L501 991L504 1001L514 1010L529 1018L550 1024L574 1028L600 1029L626 1028L651 1024L671 1018L687 1010L696 1000L699 991L699 991L735 990V0Z' },
  { src: c3, box: [688, 551, 203, 430], rise: 376, clip: 'M653 0V944L689 945L693 954L704 962L720 970L740 976L764 979L790 981L815 979L838 976L857 970L871 962L878 954L880 948L916 947V0Z' },
  { src: c4, box: [863, 390, 208, 545], rise: 499, clip: 'M828 0V898L864 899L867 908L876 916L891 923L911 929L934 933L958 935L983 935L1005 932L1024 927L1039 921L1047 913L1050 908L1086 906V0Z' }
];
const ARROW = { path: 'M54 943C504 842 864 634 1014 180', body: [52, 173, 979, 775], head: [-55, -129, 112, 150], drawnAt: 72 };
// </layers>

const clamp = v => Math.min(1, Math.max(0, v));
const easeOut = v => 1 - (1 - clamp(v)) ** 3;
const easeInOut = v => { const t = clamp(v); return t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2; };
const ARROW_FROM = 0.9, ARROW_FOR = 1.7, GLINT_EVERY = 4.5, GLINT_FOR = 1.3, GLINT_LENGTH = 130;

// Draws the picture as it is t seconds in; still = true draws the finished picture, with nothing moving.
function draw(svg, t, still) {
  const $ = name => svg.querySelector(`[data-part="${name}"]`);
  COLUMNS.forEach((c, i) => {
    const p = still ? 1 : easeOut((t - 0.1 - i * 0.14) / 1.1), el = $(`c${i}`);
    el.setAttribute('transform', `translate(0 ${(1 - p) * c.rise})`);
    el.setAttribute('opacity', clamp(p * 5));
  });
  $('shadows').setAttribute('opacity', still ? 1 : easeInOut((t - 0.3) / 1.5));

  const path = $('path'), length = path.getTotalLength(), p = still ? 1 : easeInOut((t - ARROW_FROM) / ARROW_FOR), at = length * p;
  $('reveal').setAttribute('stroke-dasharray', `${at} ${length + 10}`);
  const from = Math.min(at, length - 2), a = path.getPointAtLength(from), b = path.getPointAtLength(from + 2), tip = path.getPointAtLength(at);
  const turn = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI + ARROW.drawnAt;
  $('head').setAttribute('transform', `translate(${tip.x} ${tip.y}) rotate(${turn}) scale(${0.35 + 0.65 * clamp(p / 0.7)})`);
  $('arrow').setAttribute('opacity', still ? 1 : clamp((t - ARROW_FROM) / 0.25));

  // Afterwards a glint of light keeps running up the arrow.
  const since = t - ARROW_FROM - ARROW_FOR - 0.6, g = still || since < 0 ? 0 : (since % GLINT_EVERY) / GLINT_FOR, on = g > 0 && g < 1;
  $('glint').setAttribute('opacity', on ? Math.sin(g * Math.PI) * 0.9 : 0);
  if (on) $('glint').setAttribute('stroke-dashoffset', -easeInOut(g) * (length - GLINT_LENGTH));
}

const Layer = ({ src, box: [x, y, width, height], ...rest }) => <image href={src} x={x} y={y} width={width} height={height} {...rest} />;

function LoginArt() {
  const ref = useRef(null);
  useLayoutEffect(() => { draw(ref.current, 0, false); }, []);
  useEffect(() => {
    const svg = ref.current, calm = window.matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0, start = 0, gone = false;
    const step = now => { start = start || now; draw(svg, (now - start) / 1000, false); frame = requestAnimationFrame(step); };
    const begin = () => { cancelAnimationFrame(frame); start = 0; if (calm.matches) draw(svg, 0, true); else frame = requestAnimationFrame(step); };
    // Wait for every layer, so that nothing pops in halfway. A layer that fails to load does not hold up the rest.
    Promise.all([empty, shadows, c0, c1, c2, c3, c4, body, head].map(src => { const i = new Image(); i.src = src; return i.decode().catch(() => {}); }))
      .then(() => { if (!gone) { svg.style.opacity = 1; begin(); calm.addEventListener('change', begin); } });
    return () => { gone = true; cancelAnimationFrame(frame); calm.removeEventListener('change', begin); };
  }, []);

  // The bare floor is stretched over the whole panel; the picture itself always shows in full on top of it, whatever the panel's shape.
  return (
    <div className="auth-art" aria-hidden="true"><img src={empty} alt="" /><svg ref={ref} viewBox="0 0 1200 1440">
      <defs>
        {COLUMNS.map((c, i) => <clipPath key={i} id={`login-c${i}`}><path d={c.clip} /></clipPath>)}
        <mask id="login-reveal" maskUnits="userSpaceOnUse" x="0" y="0" width="1200" height="1440"><path data-part="reveal" d={ARROW.path} fill="none" stroke="#fff" strokeWidth="70" /></mask>
        <filter id="login-soft" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="3" /></filter>
      </defs>
      <Layer src={shadows} box={[0, 0, 1200, 1440]} data-part="shadows" />
      {/* The tallest column stands at the back. */}
      {COLUMNS.map((c, i) => <g key={i} clipPath={`url(#login-c${i})`}><Layer src={c.src} box={c.box} data-part={`c${i}`} /></g>).reverse()}
      <g data-part="arrow">
        <g mask="url(#login-reveal)"><Layer src={body} box={ARROW.body} /></g>
        <path data-part="path" d={ARROW.path} fill="none" />
        <path data-part="glint" d={ARROW.path} fill="none" stroke="#fff" strokeWidth="9" strokeLinecap="round" strokeDasharray={`${GLINT_LENGTH} 9999`} filter="url(#login-soft)" opacity="0" />
        <g data-part="head"><Layer src={head} box={ARROW.head} /></g>
      </g>
    </svg></div>
  );
}
export default memo(LoginArt);
