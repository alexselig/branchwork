// Keywords: cleaning and matching card keywords, and keyword colours for grouping.

import { PAL, S, ctx, setCtx } from './state.js';

const STOP = new Set(
  'the a an and or for with of to in on at by from into your our their its this that these those more less very new best good great make use using based about over under via per not no is are be can will just like than then also any each all some other own same such only out off up down get set way ways thing things idea ideas'.split(
    ' ',
  ),
);
const sing = w => (w.length > 4 && /[^s]s$/.test(w) ? w.slice(0, -1) : w);
const topicWords = () =>
  new Set(
    (S.topic || '')
      .toLowerCase()
      .match(/[a-z][a-z'-]+/g)
      ?.flatMap(w => [w, sing(w)]) || [],
  );
function canon(k) {
  k = String(k || '')
    .toLowerCase()
    .replace(/[^a-z0-9 '&-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 24);
  if (!k) return '';
  const known = new Set(Object.values(S.notes).flatMap(n => n.kw || []));
  if (known.has(k)) return k;
  const s = sing(k);
  if (known.has(s)) return s;
  if (known.has(k + 's')) return k + 's';
  return k;
}
export function cleanKw(list) {
  const tw = topicWords(),
    out = [];
  for (const k of list || []) {
    const c = canon(k);
    if (c && !tw.has(c) && !tw.has(sing(c)) && !out.includes(c)) out.push(c);
  }
  return out.slice(0, 3);
}
export function kwLocal(text) {
  const tw = topicWords(),
    toks = (
      String(text)
        .toLowerCase()
        .match(/[a-z][a-z'-]+/g) || []
    )
      .map(w => w.replace(/'s$/, ''))
      .filter(w => w.length >= 3 && !STOP.has(w) && !tw.has(w) && !tw.has(sing(w)));
  if (!toks.length) return [];
  const known = new Set(Object.values(S.notes).flatMap(n => n.kw || []));
  const pick = [...toks.filter(w => known.has(w) || known.has(sing(w))), toks[toks.length - 1], toks[0]];
  return cleanKw(pick).slice(0, 2);
}
export function stats() {
  const counts = {};
  Object.values(S.notes).forEach(n => {
    if (n.status === 'ok' && !n.root) (n.kw || []).forEach(k => (counts[k] = (counts[k] || 0) + 1));
  });
  S.kwColor = S.kwColor || {};
  const shared = Object.keys(counts)
    .filter(k => counts[k] >= 2)
    .sort((a, b) => counts[b] - counts[a]);
  const used = new Set(shared.map(k => S.kwColor[k]).filter(Boolean));
  shared.forEach(k => {
    if (!S.kwColor[k]) {
      const c =
        PAL.find(p => !used.has(p)) ||
        PAL[[...k].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7) % PAL.length];
      S.kwColor[k] = c;
      used.add(c);
    }
  });
  setCtx({ counts });
}
const colorOf = k =>
  k && ((ctx.counts[k] || 0) >= 2 || (S.sections || []).some(s => s.key === k)) ? S.kwColor[k] || null : null;
function groupOf(n) {
  const s = (S.sections || []).find(x => x.key && (x.ids || []).includes(n.id));
  if (s) return s.key;
  let best = null,
    bc = 1;
  for (const k of n.kw || []) {
    const c = ctx.counts[k] || 0;
    if (c > bc) {
      best = k;
      bc = c;
    }
  }
  return best;
}
