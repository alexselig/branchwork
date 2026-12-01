// Layout: measures cards, runs the layout engine off the main thread, and applies the result.

import { S, sel } from '../board/state.js';
import { packBlock, layoutCost, optimize, restoreL, setMetrics } from './engine.js';
import LayoutWorker from './optimizer.worker.js?worker&inline';
import { visTents, layout } from '../board/tree.js';
import { noteEl, SPAD, SHEADf } from '../canvas/notes.js';

const sizeOf = n => {
  const el = noteEl(n.id);
  return { w: el ? el.offsetWidth : n.root ? 244 : 184, h: el ? el.offsetHeight : 110 };
};
function buildLayout(blockDefs) {
  const blocks = blockDefs.map(d => {
    const b = { ...d, sz: {} };
    b.ids.forEach(id => (b.sz[id] = sizeOf(S.notes[id])));
    packBlock(b);
    return b;
  });
  const of = {};
  blocks.forEach(b => b.ids.forEach(id => (of[id] = b)));
  const edges = Object.values(S.notes)
    .filter(n => n.status === 'ok' && n.parent && of[n.id] && of[n.parent])
    .map(n => [n.parent, n.id]);
  const lw = new Map();
  edges.forEach(([p, c]) => {
    const i = blocks.indexOf(of[p]),
      j = blocks.indexOf(of[c]);
    if (i === j) return;
    const k = Math.min(i, j) + ',' + Math.max(i, j);
    lw.set(k, (lw.get(k) || 0) + 1);
  });
  const links = [...lw].map(([k, w]) => {
    const [i, j] = k.split(',').map(Number);
    return [i, j, w];
  });
  return { blocks, of, edges, links };
}
function applyLayout(L) {
  for (const b of L.blocks) {
    b.rel.forEach(r => {
      const n = S.notes[r.id];
      n.x = b.cx + r.x;
      n.y = b.cy + r.y;
    });
    if (b.sec)
      Object.assign(b.sec, {
        ids: [...b.ids],
        x: b.cx - b.w / 2,
        y: b.cy - b.h / 2,
        w: b.w,
        h: b.h,
        n: b.ids.length,
      });
  }
  Object.values(S.notes).forEach(t => {
    if (t.status === 'tent' && S.notes[t.parent]) {
      t.x = S.notes[t.parent].x;
      t.y = S.notes[t.parent].y;
    }
  });
  if (sel && S.notes[sel]) {
    const v = visTents(sel);
    if (v.length) layout(S.notes[sel], v, 0);
  }
}
const cen = (ids, k) => {
  const v = ids.map(i => S.notes[i]).filter(Boolean);
  return v.length ? v.reduce((a, n) => a + n[k], 0) / v.length : 0;
};
const metrics = () => ({ spad: SPAD, shead: SHEADf() });

// A copy of the layout that can cross into a worker: section objects become flags.
const portable = L => ({
  blocks: L.blocks.map(b => ({ ...b, sec: !!b.sec, rel: b.rel.map(r => ({ ...r })) })),
  edges: L.edges,
  links: L.links,
});

let worker = null,
  workerBroken = false,
  seq = 0;
const pending = new Map();
function getWorker() {
  if (workerBroken) return null;
  if (worker) return worker;
  try {
    worker = new LayoutWorker();
    worker.onmessage = e => {
      const p = pending.get(e.data.id);
      if (p) {
        pending.delete(e.data.id);
        p.resolve(e.data);
      }
    };
    worker.onerror = () => {
      workerBroken = true;
      worker = null;
      for (const p of pending.values()) p.reject(new Error('layout worker failed'));
      pending.clear();
    };
  } catch (e) {
    workerBroken = true;
    worker = null;
  }
  return worker;
}

// Searches for the best arrangement in the worker; falls back to the main thread if workers aren't allowed.
async function search(L, keepCurrent) {
  const w = getWorker();
  if (w) {
    try {
      const id = ++seq;
      const res = await new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        w.postMessage({ id, L: portable(L), keepCurrent, metrics: metrics() });
        setTimeout(() => {
          if (pending.has(id)) {
            pending.delete(id);
            reject(new Error('layout worker timed out'));
          }
        }, 8000);
      });
      restoreL(L, res.best);
      return;
    } catch (e) {
      workerBroken = true;
    }
  }
  optimize(L, keepCurrent);
}

let busy = null;
// Arranges groups and loose cards to minimise crossings. Resolves once the new positions are applied.
export async function runLayout(sections, keepCurrent) {
  if (busy) await busy.catch(() => {});
  const job = (async () => {
    setMetrics(metrics());
    const ok = Object.values(S.notes).filter(n => n.status === 'ok');
    const inSec = new Set(sections.flatMap(s => s.ids));
    const defs = sections.map(s => ({
      sec: s,
      head: s.head || null,
      ids: [...s.ids],
      cols: s.cols || Math.min(3, Math.ceil(Math.sqrt(s.ids.length))),
      cx: s.x != null ? s.x + s.w / 2 : cen(s.ids, 'x'),
      cy: s.y != null ? s.y + s.h / 2 : cen(s.ids, 'y'),
    }));
    ok.filter(n => !inSec.has(n.id)).forEach(n =>
      defs.push({ sec: null, ids: [n.id], cols: 1, cx: n.x, cy: n.y, fixed: !!n.root }),
    );
    const L = buildLayout(defs);
    const before = keepCurrent ? layoutCost(L) : null;
    document.body.classList.add('laying-out');
    try {
      await search(L, keepCurrent);
    } finally {
      document.body.classList.remove('laying-out');
    }
    applyLayout(L);
    return { before, after: layoutCost(L), L };
  })();
  busy = job;
  try {
    return await job;
  } finally {
    if (busy === job) busy = null;
  }
}
