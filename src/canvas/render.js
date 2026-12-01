// Rendering: draws cards, groups and lines, chooses where lines meet group borders, positions toolbars.

import { save } from '../board/boards.js';
import { stats } from '../board/keywords.js';
import {
  NEUTRAL,
  PAL,
  IC,
  stage,
  notesEl,
  edgesEl,
  tb,
  menu,
  multi,
  S,
  sel,
  editing,
  pendingRender,
  setPendingRender,
  ctx,
  view,
} from '../board/state.js';
import { snapshot } from '../board/tree.js';
import { ink, famOf, hueOf, computeFamilies, secColor, edgeColor } from './colors.js';
import { linkDrag, selEdge, unlink } from './linking.js';
import { noteEl, noteHTML, secOf, SPAD, SHEADf, fitSec, renderSecs, curve } from './notes.js';
import { $ } from '../core/dom.js';

function anchorPt(s, a) {
  return a.side === 't'
    ? { x: s.x + a.f * s.w, y: s.y }
    : a.side === 'b'
      ? { x: s.x + a.f * s.w, y: s.y + s.h }
      : a.side === 'l'
        ? { x: s.x, y: s.y + a.f * s.h }
        : { x: s.x + s.w, y: s.y + a.f * s.h };
}
function sideCtrl(a, b, side) {
  const dx = b.x - a.x,
    dy = b.y - a.y,
    d = Math.hypot(dx, dy),
    k = Math.max(40, Math.min(220, d * 0.45));
  const c1 = Math.abs(dx) >= Math.abs(dy) ? { x: a.x + dx * 0.5, y: a.y } : { x: a.x, y: a.y + dy * 0.5 };
  const c2 =
    side === 'l'
      ? { x: b.x - k, y: b.y }
      : side === 'r'
        ? { x: b.x + k, y: b.y }
        : side === 't'
          ? { x: b.x, y: b.y - k }
          : { x: b.x, y: b.y + k };
  return [c1, c2];
}
function sidePath(a, b, side) {
  const [c1, c2] = sideCtrl(a, b, side);
  return `M${a.x},${a.y}C${c1.x},${c1.y} ${c2.x},${c2.y} ${b.x},${b.y}`;
}
function cub(a, c1, c2, b, t) {
  const u = 1 - t;
  return {
    x: u * u * u * a.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * b.x,
    y: u * u * u * a.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * b.y,
  };
}
export function chooseAnchors() {
  const secs = (S.sections || []).filter(s => s.ids && s.ids.length && s.w),
    inSec = {};
  secs.forEach(s => s.ids.forEach(i => (inSec[i] = s)));
  const cards = Object.values(S.notes)
    .filter(n => n.status === 'ok' && !n.hidden)
    .map(n => {
      const el = noteEl(n.id),
        w = el ? el.offsetWidth : 184,
        h = el ? el.offsetHeight : 110;
      return { id: n.id, x0: n.x - w / 2 - 6, x1: n.x + w / 2 + 6, y0: n.y - h / 2 - 6, y1: n.y + h / 2 + 6 };
    });
  const FS = [0.2, 0.35, 0.5, 0.65, 0.8];
  for (const s of secs) {
    s.anch = {};
    const taken = [];
    const srcs = [
      ...new Set(
        s.ids
          .map(id => S.notes[id] && S.notes[id].parent)
          .filter(p => p && S.notes[p] && S.notes[p].status === 'ok' && inSec[p] !== s),
      ),
    ];
    srcs.sort(
      (x, y) =>
        Math.hypot(S.notes[x].x - s.x - s.w / 2, S.notes[x].y - s.y - s.h / 2) -
        Math.hypot(S.notes[y].x - s.x - s.w / 2, S.notes[y].y - s.y - s.h / 2),
    );
    for (const pid of srcs) {
      const a = S.notes[pid],
        ps = inSec[pid];
      let best = null,
        bc = 1 / 0;
      for (const side of ['t', 'b', 'l', 'r'])
        for (const f of FS) {
          const an = { side, f },
            b = anchorPt(s, an),
            [c1, c2] = sideCtrl(a, b, side);
          const pts = [];
          for (let i = 1; i < 16; i++) pts.push(cub(a, c1, c2, b, i / 16));
          let c = Math.hypot(b.x - a.x, b.y - a.y) * 0.35;
          const inn = r => pts.some(q => q.x > r.x0 && q.x < r.x1 && q.y > r.y0 && q.y < r.y1);
          for (const r of cards) {
            if (r.id === pid || inSec[r.id] === s) continue;
            if (inn(r)) c += 1000;
          }
          for (const o of secs) {
            if (o === s || o === ps) continue;
            if (inn({ x0: o.x, x1: o.x + o.w, y0: o.y, y1: o.y + o.h })) c += 600;
          }
          if (
            pts
              .slice(0, -2)
              .some(q => q.x > s.x + 4 && q.x < s.x + s.w - 4 && q.y > s.y + 4 && q.y < s.y + s.h - 4)
          )
            c += 3000;
          for (const t of taken) if (Math.hypot(t.x - b.x, t.y - b.y) < 46) c += 250;
          if (c < bc) {
            bc = c;
            best = an;
          }
        }
      s.anch[pid] = best;
      taken.push(anchorPt(s, best));
    }
  }
}
export function drawEdges() {
  const es = Object.values(S.notes).filter(
    n => !n.hidden && n.parent && S.notes[n.parent] && (n.status === 'ok' || n.parent === sel),
  );
  const kidsOf = {};
  Object.values(S.notes).forEach(n => {
    if (n.status === 'ok' && n.parent) (kidsOf[n.parent] || (kidsOf[n.parent] = [])).push(n.id);
  });
  const size = {},
    sub = (id, g) => {
      if (size[id] != null) return size[id];
      if (g > 60) return 1;
      size[id] = 1;
      let t = 1;
      (kidsOf[id] || []).forEach(k => (t += sub(k, g + 1)));
      return (size[id] = t);
    };
  const wFor = k => Math.min(16, 1.1 + 1.15 * Math.sqrt(k));
  const wOf = n => (n.status === 'ok' ? wFor(sub(n.id, 0)) : 1.4);
  const secs = (S.sections || []).filter(x => x.ids && x.ids.length && x.w),
    inSec = {};
  secs.forEach(x => x.ids.forEach(id => (inSec[id] = x)));
  const cardLines = [],
    agg = new Map();
  for (const n of es) {
    const p = S.notes[n.parent],
      sp = n.status === 'ok' ? inSec[p.id] : null,
      sc = n.status === 'ok' ? inSec[n.id] : null;
    if (!sp && !sc) {
      cardLines.push(n);
      continue;
    }
    if (sp && sc && sp === sc) continue;
    const a = p,
      b = sc || n,
      key = p.id + '>' + (sc ? 's' + secs.indexOf(sc) : n.id);
    if (!agg.has(key)) agg.set(key, { a, b, src: p, dst: n, aSec: false, bSec: !!sc });
  }
  const ctr = o => (o.w && o.ids ? { x: o.x + o.w / 2, y: o.y + o.h / 2 } : { x: o.x, y: o.y });
  const border = (r, t) => {
    const c = ctr(r),
      dx = t.x - c.x,
      dy = t.y - c.y;
    if (!dx && !dy) return c;
    const k = Math.min(dx ? r.w / 2 / Math.abs(dx) : 1 / 0, dy ? r.h / 2 / Math.abs(dy) : 1 / 0);
    return { x: c.x + dx * k, y: c.y + dy * k };
  };
  let out = '';
  for (const g of agg.values()) {
    const ca = ctr(g.a),
      cb = ctr(g.b);
    const an = g.bSec && g.b.anch && g.b.anch[g.src.id];
    const pa = g.aSec ? border(g.a, cb) : ca,
      pb = an ? anchorPt(g.b, an) : g.bSec ? border(g.b, ca) : cb;
    const k = g.bSec
      ? g.b.ids.reduce((t, id) => t + (inSec[S.notes[id] && S.notes[id].parent] === g.b ? 0 : sub(id, 0)), 0)
      : sub(g.dst.id, 0);
    const fam = g.bSec ? g.b._fam : famOf(g.dst),
      c = fam ? ink(hueOf(fam)) : null,
      w = wFor(Math.max(k, g.bSec ? g.b.ids.length : 1));
    out += `<path class="agg" d="${an ? sidePath(pa, pb, an.side) : curve(pa, pb)}" style="stroke-width:${w.toFixed(1)}${c ? `;stroke:${c}` : ''}"/>`;
    if (g.bSec)
      out += `<circle cx="${pb.x}" cy="${pb.y}" r="${(w / 2 + 2.5).toFixed(1)}" style="fill:${c || 'var(--line)'}"/>`;
    if (g.aSec)
      out += `<circle cx="${pa.x}" cy="${pa.y}" r="${(w / 2 + 1.5).toFixed(1)}" style="fill:${c || 'var(--line)'};opacity:.6"/>`;
  }
  edgesEl.innerHTML =
    out +
    cardLines
      .map(n => {
        const p = S.notes[n.parent],
          d = curve(p, n),
          c = edgeColor(p.root ? n : p),
          w = wOf(n);
        return `<path class="${n.status === 'tent' ? 't' : ''}${selEdge === n.id ? ' esel' : ''}" d="${d}" style="stroke-width:${w}${c ? `;stroke:${c}` : ''}"/>`;
      })
      .join('') +
    cardLines
      .filter(n => n.status === 'ok')
      .map(
        n =>
          `<path class="hit" data-c="${n.id}" d="${curve(S.notes[n.parent], n)}"><title>Click to select this link</title></path>`,
      )
      .join('') +
    (linkDrag && linkDrag.to ? `<path class="tmp" d="${curve(S.notes[linkDrag.from], linkDrag.to)}"/>` : '');
  placeEtb();
}
export function render() {
  if (editing) {
    setPendingRender(true);
    return;
  }
  setPendingRender(false);
  stats();
  computeFamilies();
  const shown = n => !n.hidden && (n.status === 'ok' || n.parent === sel);
  notesEl.innerHTML = Object.values(S.notes).filter(shown).map(noteHTML).join('');
  Object.values(S.notes).forEach(n => {
    if (n._born && shown(n)) delete n._born;
  });
  renderSecs();
  drawEdges();
  placeTb();
  placeMtb();
}
export function placeMtb() {
  const m = $('#mtb'),
    ids = [...multi].filter(id => S.notes[id]);
  if (ids.length < 2 || editing) {
    m.hidden = true;
    return;
  }
  const s = stage.getBoundingClientRect();
  let l = 1 / 0,
    r = -1 / 0,
    t = 1 / 0;
  ids.forEach(id => {
    const el = noteEl(id);
    if (!el) return;
    const b = el.getBoundingClientRect();
    l = Math.min(l, b.left);
    r = Math.max(r, b.right);
    t = Math.min(t, b.top);
  });
  if (m.hidden || m.dataset.n !== String(ids.length)) {
    m.dataset.n = ids.length;
    m.innerHTML = `<span class="cnt">${ids.length} selected</span><button class="grp" data-m="group" title="Group (G)"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><rect x="3" y="3" width="18" height="18" rx="4"/></svg>Group</button><span class="sw8">${PAL.map(c => `<button data-c="${c}" style="background:${c}" aria-label="Colour ${c}" title="Change colour"></button>`).join('')}<button data-c="none" style="background:${NEUTRAL}" aria-label="Default colour" title="Default colour"></button></span><button class="x" data-m="clear" aria-label="Clear selection" title="Clear selection (Esc)">${IC.no}</button>`;
  }
  m.hidden = false;
  m.style.left = (l + r) / 2 - s.left + 'px';
  m.style.top = Math.max(70, t - s.top) + 'px';
}
export function groupSelected() {
  const ids = [...multi].filter(id => S.notes[id] && S.notes[id].status === 'ok');
  if (ids.length < 2) return;
  snapshot();
  stats();
  const cnt = {};
  ids.forEach(id => (S.notes[id].kw || []).forEach(k => (cnt[k] = (cnt[k] || 0) + 1)));
  let key = Object.keys(cnt).find(k => cnt[k] === ids.length);
  const fresh = !key;
  if (!key) {
    let i = 1;
    const used = new Set([...Object.keys(ctx.counts), ...(S.sections || []).map(x => x.key)]);
    while (used.has('group ' + i)) i++;
    key = 'group ' + i;
  }
  S.sections = S.sections || [];
  S.sections.forEach(x => {
    if (x.key !== key && x.ids) x.ids = x.ids.filter(id => !ids.includes(id));
  });
  ids.forEach(id => {
    const n = S.notes[id];
    if (!n.kw.includes(key)) {
      n.kw = [key, ...n.kw].slice(0, 4);
      n.kwAuto = false;
    }
    delete n.color;
  });
  if (!S.kwColor[key]) {
    const used = new Set(Object.values(S.kwColor));
    S.kwColor[key] = PAL.find(p => !used.has(p)) || PAL[ids.length % PAL.length];
  }
  let sec = S.sections.find(x => x.key === key);
  const cx = ids.reduce((a, id) => a + S.notes[id].x, 0) / ids.length,
    cy = ids.reduce((a, id) => a + S.notes[id].y, 0) / ids.length;
  if (sec) {
    if (!sec.ids) sec.ids = [];
    ids.forEach(id => {
      if (!sec.ids.includes(id)) sec.ids.push(id);
    });
  } else {
    sec = { key, ids: [...ids] };
    S.sections.push(sec);
    const cols = Math.min(3, Math.ceil(Math.sqrt(ids.length))),
      rows = Math.ceil(ids.length / cols);
    const others = Object.values(S.notes).filter(o => o.status === 'ok' && !ids.includes(o.id));
    const hw = cols * 104 + SPAD + 110,
      hh = rows * 75 + SHEADf() + 70;
    let ox = cx,
      oy = cy;
    for (let t = 0; t < 40 && others.some(o => Math.abs(o.x - ox) < hw && Math.abs(o.y - oy) < hh); t++) {
      const a = t * 0.9,
        r = 60 + t * 35;
      ox = cx + Math.cos(a) * r * 1.4;
      oy = cy + Math.sin(a) * r;
    }
    ids.forEach((id, i) => {
      const n = S.notes[id],
        c = i % cols,
        r = Math.floor(i / cols);
      n.x = ox + (c - (cols - 1) / 2) * 208;
      n.y = oy + (r - (rows - 1) / 2) * 150;
    });
  }
  multi.clear();
  render();
  [...S.sections].forEach(fitSec);
  save();
  render();
  if (fresh) {
    const i = S.sections.indexOf(sec);
    const b = document.querySelector(`#secs .lab[data-sec="${i}"]`);
    b && b.click();
  }
}
function colorSelected(c) {
  const ids = [...multi].filter(id => S.notes[id]);
  if (!ids.length) return;
  snapshot();
  const secs = new Set(ids.map(id => secOf(id)));
  const one = secs.size === 1 && [...secs][0];
  if (one && one.ids.every(id => multi.has(id))) {
    if (c === 'none') delete one.color;
    else one.color = c;
    ids.forEach(id => delete S.notes[id].color);
  } else
    ids.forEach(id => {
      if (c === 'none') delete S.notes[id].color;
      else S.notes[id].color = c;
    });
  save();
  render();
}
export function placeEtb() {
  const e = $('#etb'),
    n = selEdge && S.notes[selEdge],
    p = n && S.notes[n.parent];
  if (!n || !p) {
    e.hidden = true;
    return;
  }
  const m = { x: (p.x + n.x) / 2, y: (p.y + n.y) / 2 };
  e.hidden = false;
  e.style.left = m.x * view.z + view.x + 'px';
  e.style.top = m.y * view.z + view.y + 'px';
}
export function placeTb() {
  const n = sel && S.notes[sel],
    el = n && noteEl(sel);
  if (!el || editing || n.status !== 'ok') {
    tb.hidden = true;
    closeMenu();
    return;
  }
  const r = el.getBoundingClientRect(),
    s = stage.getBoundingClientRect();
  tb.querySelector('[data-tb=unlink]').hidden = !n.parent;
  {
    const g = secOf(n.id),
      ub = tb.querySelector('[data-tb=ungroup]');
    ub.hidden = !g || g.head === n.id;
    if (g) {
      ub.querySelector('span').textContent = g.key || 'group';
      ub.querySelector('.gdot').style.background = secColor(g);
      ub.setAttribute('aria-label', 'Remove from group ' + (g.key || ''));
    }
  }
  {
    const cb = tb.querySelector('[data-tb=cat]'),
      isCat = !!n.cat;
    cb.hidden = !!n.root;
    cb.querySelector('span').textContent = isCat ? 'Remove category' : '+ Category';
  }
  tb.hidden = false;
  tb.style.left = r.left + r.width / 2 - s.left + 'px';
  const below = r.top - s.top < 70;
  tb.classList.toggle('below', below);
  tb.style.top = (below ? r.bottom - s.top : r.top - s.top) + 'px';
  if (!menu.hidden) placeMenu();
}
export function placeMenu() {
  const b = tb.querySelector('[data-tb=add]').getBoundingClientRect(),
    s = stage.getBoundingClientRect();
  menu.style.left = Math.min(b.left - s.left, s.width - 190) + 'px';
  menu.style.top = b.bottom - s.top + 8 + 'px';
}
export function closeMenu() {
  menu.hidden = true;
  tb.querySelector('[data-tb=add]').setAttribute('aria-expanded', 'false');
}

export function init() {
  $('#mtb').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.m === 'group') groupSelected();
    else if (b.dataset.m === 'clear') {
      multi.clear();
      render();
    } else if (b.dataset.c) colorSelected(b.dataset.c);
  });
  $('#etb').addEventListener('click', e => {
    if (e.target.closest('[data-e=unlink]') && selEdge) unlink(selEdge);
  });
}
