// Card actions: select, accept or dismiss suggestions, add, edit and delete cards.

import { prefetch, brainstorm, cancelPending } from '../ai/ideas.js';
import { save } from './boards.js';
import { kwLocal } from './keywords.js';
import { tb, flipped, S, sel, setSel, editing, setEditing, loading, ideaP } from './state.js';
import { snapshot, kids, tents, visTents, layout } from './tree.js';
import { noteEl, fitSec } from '../canvas/notes.js';
import { render, closeMenu } from '../canvas/render.js';
import { uid } from '../core/dom.js';

export function select(id) {
  if (sel === id) return;
  setSel(id);
  cancelPending(id);
  closeMenu();
  const n = id && S.notes[id];
  if (n && n.status === 'ok') {
    const v = visTents(n.id);
    if (v.length) layout(n, v, 0);
  }
  render();
  if (n && n.status === 'ok' && S.auto && n.text && !n.revealed && !tents(n.id).length && !loading[n.id])
    brainstorm(n, false);
}
export function accept(k, noSnap) {
  if (!noSnap) snapshot();
  k.status = 'ok';
  k.hidden = false;
  if (S.auto) prefetch(k);
}
export function dismiss(k, noSnap) {
  if (!noSnap) snapshot();
  (S.rejected[k.parent] || (S.rejected[k.parent] = [])).push(k.text);
  delete S.notes[k.id];
  const next = tents(k.parent).find(x => x.hidden);
  if (next && !noSnap) {
    next.hidden = false;
    next.x = k.x;
    next.y = k.y;
  }
}
export function expand(pid) {
  const p = S.notes[pid],
    h = tents(pid).filter(x => x.hidden);
  if (!h.length) return;
  snapshot();
  h.forEach(x => (x.hidden = false));
  layout(p, h, 1);
  save();
  render();
}
export function newChild(pid) {
  const p = S.notes[pid];
  if (!p) return;
  snapshot();
  const k = {
    id: uid(),
    x: p.x,
    y: p.y,
    text: '',
    parent: pid,
    status: 'ok',
    att: [],
    kw: [],
    kwAuto: true,
    isNew: true,
  };
  S.notes[k.id] = k;
  layout(p, [k], 0);
  setSel(k.id);
  cancelPending();
  render();
  edit(k.id);
}
export function newFree(x, y, text) {
  snapshot();
  const k = {
    id: uid(),
    x,
    y,
    text: text || '',
    parent: null,
    status: 'ok',
    att: [],
    kw: text ? kwLocal(text) : [],
    kwAuto: true,
    isNew: !text,
  };
  S.notes[k.id] = k;
  setSel(k.id);
  cancelPending();
  render();
  if (!text) edit(k.id);
  return k;
}
export function delNote(id) {
  const n = S.notes[id];
  if (!n) return;
  snapshot();
  tents(id).forEach(k => delete S.notes[k.id]);
  kids(id).forEach(k => (k.parent = n.parent || null));
  delete S.notes[id];
  if (sel === id) setSel(null);
  const sc = (S.sections || []).find(x => (x.ids || []).includes(id));
  if (sc) fitSec(sc);
  save();
  render();
}
export function edit(id) {
  if (flipped.has(id)) {
    flipped.delete(id);
    render();
  }
  const el = noteEl(id);
  if (!el) return;
  const n = S.notes[id],
    t = el.querySelector('.txt'),
    orig = n.text;
  setEditing(id);
  el.classList.add('editing');
  tb.hidden = true;
  t.contentEditable = 'true';
  t.focus();
  const r = document.createRange();
  r.selectNodeContents(t);
  const s = getSelection();
  s.removeAllRanges();
  s.addRange(r);
  t.onkeydown = e => {
    e.stopPropagation();
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      t.blur();
    }
    if (e.key === 'Escape') {
      t.textContent = orig;
      t.blur();
    }
  };
  t.onblur = () => {
    t.contentEditable = 'false';
    setEditing(null);
    const v = t.textContent.trim().slice(0, 240),
      nn = S.notes[id];
    if (nn) {
      const wasNew = nn.isNew;
      delete nn.isNew;
      if (!v) {
        if (wasNew) {
          delete S.notes[id];
          if (sel === id) setSel(null);
        }
      } else {
        if (v !== nn.text) {
          if (!wasNew) snapshot();
          nn.text = v;
          delete ideaP[id];
          if (nn.kwAuto !== false && !nn.root) nn.kw = kwLocal(v);
        }
        if (nn.status === 'tent') accept(nn, true);
        if (wasNew && sel === id && S.auto && !nn.revealed) {
          save();
          render();
          brainstorm(nn, false);
          return;
        }
      }
    }
    save();
    render();
  };
}
