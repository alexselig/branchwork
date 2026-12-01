import { describe, it, expect } from 'vitest';
import {
  packBlock,
  layoutCost,
  optimize,
  separate,
  setMetrics,
  hydrate,
  snapL,
  GAP,
} from '../../src/layout/engine.js';

const card = (w = 184, h = 110) => ({ w, h });
function block(ids, opts = {}) {
  const sz = {};
  ids.forEach(id => (sz[id] = card()));
  return {
    sec: !!opts.sec,
    head: opts.head || null,
    ids,
    cols: opts.cols || 2,
    cx: opts.cx || 0,
    cy: opts.cy || 0,
    sz,
    fixed: !!opts.fixed,
  };
}
function layoutOf(blocks, edges) {
  blocks.forEach(packBlock);
  const L = hydrate({ blocks, edges, links: [] });
  const lw = new Map();
  edges.forEach(([p, c]) => {
    const i = blocks.indexOf(L.of[p]),
      j = blocks.indexOf(L.of[c]);
    if (i === j) return;
    const k = Math.min(i, j) + ',' + Math.max(i, j);
    lw.set(k, (lw.get(k) || 0) + 1);
  });
  L.links = [...lw].map(([k, w]) => [...k.split(',').map(Number), w]);
  return L;
}

describe('layout engine', () => {
  setMetrics({ spad: 26, shead: 58 });

  it('packs a group into a grid sized from its cards', () => {
    const b = block(['a', 'b', 'c', 'd'], { sec: true, cols: 2 });
    packBlock(b);
    expect(b.rel).toHaveLength(4);
    expect(b.w).toBe(2 * 184 + 24 + 26 * 2);
    expect(b.h).toBe(58 + 110 * 2 + 26 + 26);
  });

  it('puts a hub card on top of its group', () => {
    const b = block(['x', 'h', 'y', 'z'], { sec: true, head: 'h', cols: 3 });
    packBlock(b);
    expect(b.ids[0]).toBe('h');
    expect(b.rel[0]).toMatchObject({ id: 'h', x: 0 });
  });

  it('separates overlapping blocks', () => {
    const L = layoutOf([block(['a'], { cx: 0 }), block(['b'], { cx: 10 })], []);
    separate(L, GAP);
    const [a, b] = L.blocks;
    expect(Math.abs(a.cx - b.cx) >= (a.w + b.w) / 2 || Math.abs(a.cy - b.cy) >= (a.h + b.h) / 2).toBe(true);
  });

  it('never makes a layout worse than the one it started from', () => {
    const root = block(['root'], { fixed: true });
    const groups = [0, 1, 2].map(g =>
      block([`g${g}a`, `g${g}b`, `g${g}c`], { sec: true, cx: (g - 1) * 50, cy: 40 }),
    );
    const loose = [0, 1, 2, 3].map(i => block([`l${i}`], { cx: i * 30, cy: -20 }));
    const edges = [
      ...groups.flatMap((b, g) => b.ids.map(id => ['root', id])),
      ...loose.map((b, i) => [groups[i % 3].ids[0], b.ids[0]]),
    ];
    const L = layoutOf([root, ...groups, ...loose], edges);
    separate(L, GAP);
    const start = layoutCost(L);
    const best = optimize(L, true);
    expect(best).toBeLessThanOrEqual(start);
    expect(layoutCost(L)).toBeCloseTo(best, 5);
    expect(snapL(L)).toHaveLength(8);
  });
});
