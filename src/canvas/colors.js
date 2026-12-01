// Colour families: each branch off the topic card is a hue; each group grown from it is a shade.

import { NEUTRAL, S } from '../board/state.js';
import { secOf } from './notes.js';

const HUES = [212, 145, 28, 268, 330, 178, 48, 0, 95, 240];
const SHADES = [
  [86, 85],
  [78, 80],
  [91, 80],
  [71, 70],
  [82, 62],
  [66, 72],
];
const shade = (h, k) => {
  const [L, Sa] = SHADES[k % SHADES.length];
  return `hsl(${HUES[h % HUES.length]} ${Sa}% ${L}%)`;
};
export const ink = h => `hsl(${HUES[h % HUES.length]} 45% 42%)`;
let famCache = null;
export function famOf(n) {
  if (!n || n.root) return null;
  if (famCache && famCache.has(n.id)) return famCache.get(n.id);
  let c = n,
    seen = new Set();
  while (!c.cat && c.parent && S.notes[c.parent] && !S.notes[c.parent].root && !seen.has(c.id)) {
    seen.add(c.id);
    c = S.notes[c.parent];
  }
  famCache && famCache.set(n.id, c.id);
  return c.id;
}
export function hueOf(fid) {
  S.famHue = S.famHue || {};
  if (S.famHue[fid] == null) {
    const used = new Set(Object.values(S.famHue));
    let h = 0;
    while (used.has(h) && h < HUES.length) h++;
    S.famHue[fid] = h < HUES.length ? h : Object.keys(S.famHue).length % HUES.length;
  }
  return S.famHue[fid];
}
function secFam(s) {
  const c = {};
  (s.ids || []).forEach(id => {
    const f = famOf(S.notes[id]);
    if (f) c[f] = (c[f] || 0) + 1;
  });
  let best = null,
    bc = 0;
  for (const f in c)
    if (c[f] > bc) {
      best = f;
      bc = c[f];
    }
  return best;
}
let secShade = null;
export function computeFamilies() {
  famCache = new Map();
  secShade = new Map();
  const per = {};
  (S.sections || []).forEach(s => {
    const f = secFam(s);
    s._fam = f;
    if (!f) return;
    per[f] = (per[f] || 0) + 1;
    secShade.set(s, per[f]);
  });
}
export function secFrame(s) {
  if (s.color)
    return {
      f: `color-mix(in srgb,${s.color} 60%,#000 40%)`,
      b: `color-mix(in srgb,${s.color} 70%,#000 12%)`,
    };
  if (!s._fam) return { f: 'hsl(40 10% 52%)', b: 'hsl(40 14% 80% / .9)' };
  const k = secShade.get(s) || 1,
    [L, Sa] = SHADES[k % SHADES.length],
    H = HUES[hueOf(s._fam) % HUES.length];
  return {
    f: `hsl(${H} ${Math.min(90, Sa + 5)}% ${Math.max(34, L - 34)}%)`,
    b: `hsl(${H} ${Math.min(90, Sa + 5)}% ${Math.max(48, L - 17)}% / .62)`,
  };
}
export function secColor(s) {
  if (s.color) return s.color;
  if (!s._fam) return '#d9d6cc';
  return shade(hueOf(s._fam), secShade.get(s) || 1);
}
export function noteColor(n) {
  if (n.root) return '#fff';
  if (n.color && n.color[0] === '#') return n.color;
  if (n.cat) return `hsl(${HUES[hueOf(n.id) % HUES.length]} 75% 66%)`;
  const s = n.status === 'ok' && secOf(n.id);
  if (s) return secColor(s);
  const f = famOf(n);
  return f ? shade(hueOf(f), 0) : NEUTRAL;
}
export function edgeColor(p) {
  const f = famOf(p);
  return f ? ink(hueOf(f)) : null;
}
export const chipColor = k => {
  const s = (S.sections || []).find(x => x.key === k);
  return s ? secColor(s) : null;
};
