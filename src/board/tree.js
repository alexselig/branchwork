// Board tree: the demo board, undo/redo snapshots, parent/child helpers and suggestion placement.

import { drawDocs } from '../ai/agent.js';
import { save } from './boards.js';
import { kwLocal } from './keywords.js';
import { VIS, multi, selSec, setSelSec, S, setS, sel, setSel, undo, redo, setRedo } from './state.js';
import { render } from '../canvas/render.js';
import { $, uid } from '../core/dom.js';
import { drawPages } from '../pages/pages.js';
import { syncInputs } from '../ui/topbar.js';

export function demo() {
  const root = {
    id: 'root',
    x: 0,
    y: 0,
    text: 'Cat scratching post',
    parent: null,
    status: 'ok',
    root: true,
    att: [],
    kw: [],
    revealed: true,
  };
  setS({
    topic: 'Cat scratching post',
    brief: 'Products and ideas for indoor cats that scratch furniture.',
    delay: 0,
    auto: true,
    model: 'claude-haiku-5-5',
    notes: { root },
    rejected: {},
    kwColor: {},
    sections: [],
  });
  addTents(
    root,
    [
      ['Dog scratching board', ['other pets']],
      ['Cat tower', ['furniture', 'climbing']],
      ['Cat play area', ['play', 'furniture']],
      ['Rope-wrapped scratching post', ['material', 'rope']],
      ['Rug scratching pad', ['material', 'floor']],
      ['Cat house', ['furniture', 'shelter']],
    ].map(([text, kw]) => ({ text, kw })),
  );
}
export const snapStr = () =>
  JSON.stringify({
    notes: S.notes,
    rejected: S.rejected,
    topic: S.topic,
    brief: S.brief,
    sections: S.sections,
    pages: S.pages || [],
    docs: S.docs || [],
  });
export function snapshot(s) {
  undo.push(s || snapStr());
  if (undo.length > 60) undo.shift();
  setRedo([]);
  updUndo();
}
export function restore(from, to) {
  if (!from.length) return;
  to.push(snapStr());
  Object.assign(S, JSON.parse(from.pop()));
  if (S.page && S.page !== 'main' && !(S.pages || []).some(p => p.id === S.page)) S.page = 'main';
  setTimeout(() => {
    drawPages();
    drawDocs();
  }, 0);
  if (sel && !S.notes[sel]) setSel(null);
  setSelSec(null);
  multi.clear();
  syncInputs();
  save();
  render();
  updUndo();
}
export function updUndo() {
  $('#undoB').disabled = !undo.length;
  $('#redoB').disabled = !redo.length;
}
export const kids = id => Object.values(S.notes).filter(n => n.parent === id);
export const tents = id => kids(id).filter(n => n.status === 'tent');
export const visTents = id => tents(id).filter(n => !n.hidden);
export function path(n) {
  const p = [];
  let c = n;
  while (c) {
    p.unshift(c);
    c = c.parent && S.notes[c.parent];
  }
  return p;
}
export function addTents(parent, texts) {
  const room = Math.max(0, VIS - visTents(parent.id).length),
    fresh = [];
  texts.forEach((t, i) => {
    const k = {
      id: uid(),
      x: parent.x,
      y: parent.y,
      text: t.text,
      kw: t.kw || kwLocal(t.text),
      kwAuto: true,
      parent: parent.id,
      status: 'tent',
      att: [],
      hidden: i >= room,
    };
    S.notes[k.id] = k;
    if (!k.hidden) fresh.push(k);
  });
  layout(parent, fresh, 0);
}
export function layout(parent, list, ring) {
  if (!list.length) return;
  const pend = new Set(list),
    gp = parent.parent && S.notes[parent.parent];
  const nw = (S.nfs || 15) * 12.27,
    cw = nw + 22;
  const obst = Object.values(S.notes)
    .filter(o => !o.hidden && !pend.has(o) && o !== parent && (o.status === 'ok' || o.parent === parent.id))
    .map(o => ({ x: o.x, y: o.y, h: o.att && o.att.length ? 190 : 135 }));
  const secs = (S.sections || []).filter(s => !(s.ids || []).includes(parent.id));
  const n = list.length,
    r0 = (parent.root ? 250 : 225) + ring * 185;
  const hit = (x, y, placed) =>
    obst.some(o => Math.abs(o.x - x) < cw && Math.abs(o.y - y) < o.h) ||
    placed.some(o => Math.abs(o.x - x) < cw && Math.abs(o.y - y) < 135) ||
    secs.some(s => x > s.x - nw / 2 && x < s.x + s.w + nw / 2 && y > s.y - 70 && y < s.y + s.h + 70);
  const tryArc = (base, arc, full) => {
    const pos = [];
    let cost = 0;
    for (let i = 0; i < n; i++) {
      const a = full
        ? base + ((i + (ring ? 0.5 : 0)) / n) * arc
        : base + (n === 1 ? 0 : (i / (n - 1) - 0.5) * arc);
      let r = r0,
        x,
        y,
        t = 0;
      for (; t < 14; t++) {
        x = parent.x + Math.cos(a) * r * 1.3;
        y = parent.y + Math.sin(a) * r * 0.82;
        if (!hit(x, y, pos)) break;
        r += 55;
      }
      cost += r - r0 + (t >= 14 ? 5000 : 0);
      pos.push({ x, y });
    }
    return { pos, cost };
  };
  let best;
  if (!gp && parent.root) {
    best = tryArc(-Math.PI / 2, Math.PI * 2, true);
    const alt = tryArc(-Math.PI / 2 + Math.PI / n, Math.PI * 2, true);
    if (alt.cost < best.cost) best = alt;
  } else {
    const pref = gp ? Math.atan2(parent.y - gp.y, parent.x - gp.x) : 0;
    for (let d = 0; d < 8; d++) {
      const base = pref + (d * Math.PI) / 4,
        c = tryArc(base, Math.PI * 0.95, false);
      c.cost += Math.min(d, 8 - d) * 25;
      if (!best || c.cost < best.cost) best = c;
    }
  }
  list.forEach((k, i) => {
    k.x = best.pos[i].x;
    k.y = best.pos[i].y;
  });
}
