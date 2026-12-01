// Layout engine: pure geometry and search, with no DOM or app state.
// It runs in a Web Worker (optimizer.worker.js) and, as a fallback, on the main thread.
// Groups are rigid blocks; the search minimises lines crossing cards and group boxes.

export const GAP = 80;
// Card-group padding and header height, measured on the main thread and passed in.
const M = { spad: 26, shead: 58 };
export function setMetrics(m) {
  Object.assign(M, m);
}

// Rebuilds the lookups a layout needs after it has been copied to a worker.
export function hydrate(L) {
  L.of = {};
  L.blocks.forEach(b => b.ids.forEach(id => (L.of[id] = b)));
  return L;
}

export function packBlock(b) {
  if (!b.sec) {
    const z = b.sz[b.ids[0]];
    b.w = z.w;
    b.h = z.h;
    b.rel = [{ id: b.ids[0], x: 0, y: 0 }];
    return;
  }
  if (b.head && b.ids.length > 1) {
    if (b.ids[0] !== b.head) b.ids = [b.head, ...b.ids.filter(x => x !== b.head)];
    const rest = b.ids.slice(1),
      cols = Math.max(1, Math.min(b.cols, rest.length)),
      rows = Math.ceil(rest.length / cols),
      CG = 24,
      RG = 26,
      H = Math.round(M.shead * 0.55);
    const colW = Math.max(...rest.map(id => b.sz[id].w)),
      hz = b.sz[b.head],
      rh = [];
    for (let r = 0; r < rows; r++)
      rh[r] = Math.max(...rest.slice(r * cols, r * cols + cols).map(id => b.sz[id].h));
    b.w = Math.max(cols * colW + (cols - 1) * CG, hz.w) + M.spad * 2;
    b.h = H + hz.h + RG + rh.reduce((a, c) => a + c, 0) + (rows - 1) * RG + M.spad;
    let y = -b.h / 2 + H;
    b.rel = [{ id: b.head, x: 0, y: y + hz.h / 2 }];
    y += hz.h + RG;
    const gw = cols * colW + (cols - 1) * CG;
    for (let r = 0; r < rows; r++) {
      rest
        .slice(r * cols, r * cols + cols)
        .forEach((id, c) => b.rel.push({ id, x: -gw / 2 + c * (colW + CG) + colW / 2, y: y + rh[r] / 2 }));
      y += rh[r] + RG;
    }
    return;
  }
  const ids = b.ids,
    cols = Math.max(1, Math.min(b.cols, ids.length)),
    rows = Math.ceil(ids.length / cols),
    CG = 24,
    RG = 26,
    H = M.shead;
  const colW = Math.max(...ids.map(id => b.sz[id].w)),
    rh = [];
  for (let r = 0; r < rows; r++)
    rh[r] = Math.max(...ids.slice(r * cols, r * cols + cols).map(id => b.sz[id].h));
  b.w = cols * colW + (cols - 1) * CG + M.spad * 2;
  b.h = H + rh.reduce((a, c) => a + c, 0) + (rows - 1) * RG + M.spad;
  let y = -b.h / 2 + H;
  b.rel = [];
  for (let r = 0; r < rows; r++) {
    ids
      .slice(r * cols, r * cols + cols)
      .forEach((id, c) =>
        b.rel.push({ id, x: -b.w / 2 + M.spad + c * (colW + CG) + colW / 2, y: y + rh[r] / 2 }),
      );
    y += rh[r] + RG;
  }
}
export function bez(a, d, t) {
  const dx = d.x - a.x,
    dy = d.y - a.y,
    h = Math.abs(dx) >= Math.abs(dy);
  const c1 = h ? { x: a.x + dx / 2, y: a.y } : { x: a.x, y: a.y + dy / 2 },
    c2 = h ? { x: a.x + dx / 2, y: d.y } : { x: d.x, y: a.y + dy / 2 },
    u = 1 - t;
  return {
    x: u * u * u * a.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * d.x,
    y: u * u * u * a.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * d.y,
  };
}
export function layoutCost(L) {
  const P = {},
    rects = [];
  for (const b of L.blocks) {
    for (const r of b.rel) {
      const z = b.sz[r.id],
        x = b.cx + r.x,
        y = b.cy + r.y;
      P[r.id] = { x, y };
      rects.push({
        x0: x - z.w / 2 - 6,
        y0: y - z.h / 2 - 6,
        x1: x + z.w / 2 + 6,
        y1: y + z.h / 2 + 6,
        id: r.id,
      });
    }
    if (b.sec)
      rects.push({ x0: b.cx - b.w / 2, y0: b.cy - b.h / 2, x1: b.cx + b.w / 2, y1: b.cy + b.h / 2, blk: b });
  }
  let hits = 0,
    len = 0;
  const H = [];
  const seen = new Set();
  for (const [p0, c0] of L.edges) {
    const bp = L.of[p0],
      bc = L.of[c0];
    if (bp === bc && bp && bp.sec) continue;
    const key = p0 + '>' + (bc && bc.sec ? 'b' + L.blocks.indexOf(bc) : c0);
    if (seen.has(key)) continue;
    seen.add(key);
    const p = p0,
      c = c0,
      a = P[p],
      d = bc && bc.sec ? { x: bc.cx, y: bc.cy } : P[c];
    if (!a || !d) continue;
    len += Math.hypot(d.x - a.x, d.y - a.y);
    const pts = [];
    for (let i = 1; i < 14; i++) pts.push(bez(a, d, i / 14));
    for (const r of rects) {
      if (r.id === p || r.id === c) continue;
      if (r.blk && (r.blk === L.of[p] || r.blk === L.of[c])) continue;
      if (pts.some(q => q.x > r.x0 && q.x < r.x1 && q.y > r.y0 && q.y < r.y1)) {
        hits += r.blk ? 0.6 : 1;
        H.push({ blk: r.blk || L.of[r.id], dx: d.x - a.x, dy: d.y - a.y, ends: [L.of[p], L.of[c]] });
      }
    }
  }
  let x0 = 1 / 0,
    y0 = 1 / 0,
    x1 = -1 / 0,
    y1 = -1 / 0;
  for (const b of L.blocks) {
    x0 = Math.min(x0, b.cx - b.w / 2);
    x1 = Math.max(x1, b.cx + b.w / 2);
    y0 = Math.min(y0, b.cy - b.h / 2);
    y1 = Math.max(y1, b.cy + b.h / 2);
  }
  let shape = 0;
  for (const b of L.blocks)
    if (b.sec && b.ids.length > 3)
      shape += Math.max(0, b.h / b.w - 1.3) * 3500 + Math.max(0, b.w / b.h - 3.2) * 3500;
  L._hits = H;
  return (
    hits * 1000 + len * 0.25 + (x1 - x0 + y1 - y0) * 0.35 + Math.abs(x1 - x0 - (y1 - y0) * 1.6) * 0.15 + shape
  );
}
export function separate(L, gap) {
  const B = L.blocks;
  for (let pass = 0; pass < 80; pass++) {
    let moved = false;
    for (let i = 0; i < B.length; i++)
      for (let j = i + 1; j < B.length; j++) {
        const a = B[i],
          b = B[j],
          dx = b.cx - a.cx,
          dy = b.cy - a.cy;
        const ox = (a.w + b.w) / 2 + gap - Math.abs(dx),
          oy = (a.h + b.h) / 2 + gap - Math.abs(dy);
        if (ox <= 0 || oy <= 0) continue;
        moved = true;
        const fa = a.fixed ? 0 : b.fixed ? 1 : 0.5,
          fb = 1 - fa;
        if (ox < oy) {
          const s = dx === 0 ? (Math.random() < 0.5 ? -1 : 1) : Math.sign(dx);
          a.cx -= s * ox * fa;
          b.cx += s * ox * fb;
        } else {
          const s = dy === 0 ? (Math.random() < 0.5 ? -1 : 1) : Math.sign(dy);
          a.cy -= s * oy * fa;
          b.cy += s * oy * fb;
        }
      }
    if (!moved) break;
  }
}
export function forceInit(L, order) {
  const B = L.blocks,
    root = B.find(b => b.fixed),
    others = order.map(i => B[i]).filter(b => !b.fixed);
  const area = B.reduce((a, b) => a + b.w * b.h, 0),
    R = 180 + Math.sqrt(area) * 0.45;
  others.forEach((b, k) => {
    const a = (k / others.length) * Math.PI * 2;
    b.cx = (root ? root.cx : 0) + Math.cos(a) * R * 1.25;
    b.cy = (root ? root.cy : 0) + Math.sin(a) * R * 0.85;
  });
  const rad = b => Math.max(b.w, b.h) * 0.5;
  for (let it = 0; it < 160; it++) {
    const k = 1 - it / 160;
    for (const [i, j, w] of L.links) {
      const a = B[i],
        b = B[j],
        dx = b.cx - a.cx,
        dy = b.cy - a.cy,
        d = Math.hypot(dx, dy) || 1,
        t = rad(a) + rad(b) + 70,
        f = (0.06 * k * Math.min(3, w) * (d - t)) / d;
      if (!a.fixed) {
        a.cx += dx * f;
        a.cy += dy * f;
      }
      if (!b.fixed) {
        b.cx -= dx * f;
        b.cy -= dy * f;
      }
    }
    for (let i = 0; i < B.length; i++)
      for (let j = i + 1; j < B.length; j++) {
        const a = B[i],
          b = B[j],
          dx = b.cx - a.cx,
          dy = b.cy - a.cy,
          d = Math.hypot(dx, dy) || 1,
          m = rad(a) + rad(b) + 90;
        if (d < m) {
          const f = (0.5 * (m - d)) / d;
          if (!a.fixed) {
            a.cx -= dx * f * (b.fixed ? 1 : 0.5);
            a.cy -= dy * f * (b.fixed ? 1 : 0.5);
          }
          if (!b.fixed) {
            b.cx += dx * f * (a.fixed ? 1 : 0.5);
            b.cy += dy * f * (a.fixed ? 1 : 0.5);
          }
        }
      }
    if (it % 40 === 39) separate(L, 40);
  }
  separate(L, GAP);
}
export const snapL = L => L.blocks.map(b => ({ cx: b.cx, cy: b.cy, cols: b.cols, ids: [...b.ids] }));
export function restoreL(L, s) {
  L.blocks.forEach((b, i) => {
    const o = s[i];
    b.cx = o.cx;
    b.cy = o.cy;
    const re = b.cols !== o.cols || b.ids.join() !== o.ids.join();
    b.cols = o.cols;
    b.ids = o.ids;
    if (re) packBlock(b);
  });
}
export function optimize(L, keepCurrent) {
  const B = L.blocks,
    t0 = performance.now(),
    budget = 900;
  let best = null,
    bestC = 1 / 0;
  const tryState = () => {
    const c = layoutCost(L);
    if (c < bestC) {
      bestC = c;
      best = snapL(L);
    }
    return c;
  };
  if (keepCurrent) {
    separate(L, GAP);
    tryState();
  }
  const idx = B.map((_, i) => i),
    byW = [...idx].sort(
      (a, b) => L.links.filter(l => l.includes(b)).length - L.links.filter(l => l.includes(a)).length,
    );
  const seeds = [byW, idx, [...idx].reverse()];
  for (let s = 0; s < 5; s++) seeds.push([...idx].sort(() => Math.random() - 0.5));
  for (const order of seeds) {
    if (performance.now() - t0 > budget * 0.45) break;
    forceInit(L, order);
    tryState();
  }
  restoreL(L, best);
  let cur = bestC;
  const movable = B.filter(b => !b.fixed);
  while (performance.now() - t0 < budget && movable.length) {
    const s = snapL(L),
      b = movable[(Math.random() * movable.length) | 0],
      r = Math.random();
    if (r < 0.3) {
      const o = movable[(Math.random() * movable.length) | 0];
      if (o === b) continue;
      [b.cx, o.cx] = [o.cx, b.cx];
      [b.cy, o.cy] = [o.cy, b.cy];
    } else if (r < 0.6) {
      const nb = L.links
        .filter(l => l[0] === B.indexOf(b) || l[1] === B.indexOf(b))
        .sort((x, y) => y[2] - x[2]);
      const o =
        nb.length && Math.random() < 0.8
          ? B[nb[0][0] === B.indexOf(b) ? nb[0][1] : nb[0][0]]
          : B[(Math.random() * B.length) | 0];
      if (o === b) continue;
      const side = (Math.random() * 4) | 0;
      b.cx = o.cx + (side === 0 ? (o.w + b.w) / 2 + 60 : side === 1 ? -(o.w + b.w) / 2 - 60 : 0);
      b.cy = o.cy + (side === 2 ? (o.h + b.h) / 2 + 60 : side === 3 ? -(o.h + b.h) / 2 - 60 : 0);
    } else if (r < 0.8 && b.sec && b.ids.length > 1) {
      b.cols = 1 + ((b.cols + (Math.random() < 0.5 ? 0 : 2)) % Math.min(4, b.ids.length));
      packBlock(b);
    } else if (b.sec && b.ids.length > 2) {
      const i = (Math.random() * b.ids.length) | 0,
        j = (Math.random() * b.ids.length) | 0;
      if (i === j) continue;
      [b.ids[i], b.ids[j]] = [b.ids[j], b.ids[i]];
      packBlock(b);
    } else {
      b.cx += (Math.random() - 0.5) * 300;
      b.cy += (Math.random() - 0.5) * 300;
    }
    separate(L, GAP);
    const c = layoutCost(L);
    if (c < cur) {
      cur = c;
      if (c < bestC) {
        bestC = c;
        best = snapL(L);
      }
    } else restoreL(L, s);
  }
  restoreL(L, best);
  cur = layoutCost(L);
  /* targeted pass: push cards and groups off the lines that run through them, or move a line's end instead */
  const t1 = performance.now();
  for (let it = 0; it < 120 && performance.now() - t1 < 650; it++) {
    const hs = L._hits.filter(h => h.blk && !h.blk.fixed);
    if (!hs.length) break;
    const h = hs[(Math.random() * hs.length) | 0],
      ln = Math.hypot(h.dx, h.dy) || 1,
      nx = -h.dy / ln,
      ny = h.dx / ln;
    const movers = [h.blk, ...h.ends.filter(e => e && !e.fixed && e !== h.blk)];
    let ok = false;
    for (const b of movers) {
      for (const m of [110, -110, 200, -200, 320, -320]) {
        const sn = snapL(L);
        b.cx += nx * m;
        b.cy += ny * m;
        separate(L, GAP);
        const c = layoutCost(L);
        if (c < cur) {
          cur = c;
          ok = true;
          break;
        }
        restoreL(L, sn);
      }
      if (ok) break;
      if (b.sec && b.ids.length > 2) {
        for (let t = 0; t < 6 && !ok; t++) {
          const sn = snapL(L),
            i = (Math.random() * b.ids.length) | 0,
            j = (Math.random() * b.ids.length) | 0;
          if (i === j) continue;
          [b.ids[i], b.ids[j]] = [b.ids[j], b.ids[i]];
          packBlock(b);
          separate(L, GAP);
          const c = layoutCost(L);
          if (c < cur) {
            cur = c;
            ok = true;
          } else restoreL(L, sn);
        }
        if (ok) break;
      }
    }
  }
  if (cur < bestC) {
    bestC = cur;
    best = snapL(L);
  }
  restoreL(L, best);
  return bestC;
}
