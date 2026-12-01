// Pointer input: dragging cards and groups, panning, selection and link gestures.

import { brainstorm, cancelPending } from '../ai/ideas.js';
import { select, accept, dismiss, expand, newFree, edit } from '../board/actions.js';
import { fileToAtt, attach, addAtt } from '../board/attachments.js';
import { save } from '../board/boards.js';
import {
  stage,
  notesEl,
  menu,
  multi,
  selSec,
  setSelSec,
  S,
  sel,
  setSel,
  editing,
  hoverTent,
  setHoverTent,
  justDragged,
  setJustDragged,
  focusKw,
  setFocusKw,
  view,
} from '../board/state.js';
import { snapStr, snapshot, tents, visTents, layout } from '../board/tree.js';
import { addKw } from '../brief/brief.js';
import { linkMode, setLinkMode, linkDrag, setLinkDrag, selEdge, setSelEdge, linkCards } from './linking.js';
import { noteEl, secOf, fitSec, renderSecs, ungroup, toggleDetails } from './notes.js';
import { drawEdges, render, placeMtb, placeTb, closeMenu } from './render.js';
import { applyView, zoomAt, toWorld } from './view.js';
import { $ } from '../core/dom.js';
import { toast } from '../ui/status.js';

let drag = null;

export function init() {
  stage.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    if (e.target.closest('#tb,#mtb,#menu,button,.secin')) return;
    if (!menu.hidden) closeMenu();
    const hp = e.target.closest('path.hit');
    if (hp && !linkMode) {
      setSelEdge(hp.dataset.c);
      multi.clear();
      setSelSec(null);
      if (sel) {
        setSel(null);
        cancelPending();
      }
      render();
      return;
    }
    if (selEdge) {
      setSelEdge(null);
      $('#etb').hidden = true;
    }
    const el = e.target.closest('.note');
    if (linkMode) {
      if (el) linkCards(linkMode, el.dataset.id);
      setLinkMode(null);
      document.body.classList.remove('linking');
      return;
    }
    if (el) {
      const id = el.dataset.id,
        n = S.notes[id];
      if (editing === id) return;
      if (editing) document.activeElement.blur();
      setSelSec(null);
      if (e.shiftKey && n.status === 'ok' && !n.root) {
        if (!multi.size && sel && sel !== id && S.notes[sel] && !S.notes[sel].root) multi.add(sel);
        multi.has(id) ? multi.delete(id) : multi.add(id);
        if (sel) {
          setSel(null);
          cancelPending();
        }
        render();
        if (!multi.has(id)) return;
      } else if (!(multi.has(id) && multi.size > 1)) {
        if (multi.size) multi.clear();
        if (n.status === 'ok') select(id);
        render();
      }
      const base = multi.has(id) && multi.size > 1 ? [...multi].map(x => S.notes[x]).filter(Boolean) : [n];
      const mem = [...new Set(base.flatMap(m => [m, ...(m.status === 'ok' ? tents(m.id) : [])]))];
      drag = {
        k: 'note',
        sx: e.clientX,
        sy: e.clientY,
        moved: false,
        snap: snapStr(),
        mem: mem.map(m => ({ m, x: m.x, y: m.y })),
      };
    } else {
      if (editing) document.activeElement.blur();
      const se = e.target.closest('.sec');
      if (se) {
        const sc = S.sections[+se.dataset.si];
        if (sc) {
          multi.clear();
          if (sel) {
            setSel(null);
            cancelPending();
          }
          setSelSec(sc);
          render();
          const ns = (sc.ids || []).map(x => S.notes[x]).filter(Boolean),
            mem = [...new Set(ns.flatMap(m => [m, ...tents(m.id)]))];
          drag = {
            k: 'sec',
            sec: sc,
            ox: sc.x,
            oy: sc.y,
            sx: e.clientX,
            sy: e.clientY,
            moved: false,
            snap: snapStr(),
            mem: mem.map(m => ({ m, x: m.x, y: m.y })),
          };
          return;
        }
      }
      drag = { k: 'pan', sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y, moved: false };
    }
  });
  addEventListener('pointermove', e => {
    const t = e.target.closest && e.target.closest('.note.tent');
    setHoverTent(t ? t.dataset.id : null);
    if (!drag) return;
    const dx = e.clientX - drag.sx,
      dy = e.clientY - drag.sy;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    drag.moved = true;
    if (drag.k === 'pan') {
      stage.classList.add('panning');
      view.x = drag.vx + dx;
      view.y = drag.vy + dy;
      applyView();
      return;
    }
    for (const o of drag.mem) {
      o.m.x = o.x + dx / view.z;
      o.m.y = o.y + dy / view.z;
      const el = noteEl(o.m.id);
      if (el) {
        el.style.left = o.m.x + 'px';
        el.style.top = o.m.y + 'px';
      }
    }
    if (drag.k === 'sec') {
      drag.sec.x = drag.ox + dx / view.z;
      drag.sec.y = drag.oy + dy / view.z;
      renderSecs();
    } else {
      const ss = new Set(drag.mem.map(o => secOf(o.m.id)).filter(Boolean));
      if (ss.size) {
        ss.forEach(fitSec);
        renderSecs();
      }
    }
    drawEdges();
    placeTb();
    placeMtb();
  });
  addEventListener('pointerup', () => {
    if (!drag) return;
    stage.classList.remove('panning');
    if (drag.moved) {
      setJustDragged(true);
      setTimeout(() => setJustDragged(false), 0);
      if (drag.k === 'note') {
        const ps = new Set(drag.mem.map(o => o.m).filter(m => m.status === 'ok'));
        ps.forEach(p => {
          const v = visTents(p.id);
          if (v.length && (p.id === sel || ps.size > 1)) layout(p, v, 0);
        });
        render();
      }
      if (drag.k !== 'pan') {
        snapshot(drag.snap);
        save();
      }
    } else if (drag.k === 'pan') {
      setSelSec(null);
      if (multi.size) multi.clear();
      select(null);
      render();
    }
    drag = null;
  });
  notesEl.addEventListener(
    'pointerdown',
    e => {
      const h = e.target.closest('.lnk');
      if (!h) return;
      e.stopPropagation();
      e.preventDefault();
      setLinkDrag({
        from: h.closest('.note').dataset.id,
        to: null,
        sx: e.clientX,
        sy: e.clientY,
        moved: false,
      });
      document.body.classList.add('linking');
    },
    true,
  );
  addEventListener(
    'pointermove',
    e => {
      if (!linkDrag) return;
      if (Math.hypot(e.clientX - linkDrag.sx, e.clientY - linkDrag.sy) > 4) linkDrag.moved = true;
      linkDrag.to = toWorld(e.clientX, e.clientY);
      document.querySelectorAll('.note.linkhov').forEach(x => x.classList.remove('linkhov'));
      const t = document.elementFromPoint(e.clientX, e.clientY),
        el = t && t.closest('.note');
      if (el && el.dataset.id !== linkDrag.from) el.classList.add('linkhov');
      drawEdges();
    },
    true,
  );
  addEventListener(
    'pointerup',
    e => {
      if (!linkDrag) return;
      const ld = linkDrag;
      setLinkDrag(null);
      document.body.classList.remove('linking');
      document.querySelectorAll('.note.linkhov').forEach(x => x.classList.remove('linkhov'));
      const t = document.elementFromPoint(e.clientX, e.clientY),
        el = t && t.closest('.note');
      if (!ld.moved) {
        setLinkMode(ld.from);
        document.body.classList.add('linking');
        toast('Click the card to link to. Esc cancels.');
        drawEdges();
        return;
      }
      if (el && el.dataset.id !== ld.from) linkCards(ld.from, el.dataset.id);
      else drawEdges();
    },
    true,
  );
  stage.addEventListener(
    'wheel',
    e => {
      if (e.target.closest('#menu')) return;
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.01));
      else {
        view.x -= e.deltaX;
        view.y -= e.deltaY;
        applyView();
      }
    },
    { passive: false },
  );
  stage.addEventListener('dblclick', e => {
    if (e.target.closest('#tb,#menu,button,[data-att]')) return;
    const el = e.target.closest('.note');
    if (el) return edit(el.dataset.id);
    const p = toWorld(e.clientX, e.clientY);
    newFree(p.x, p.y);
  });
  notesEl.addEventListener('click', e => {
    if (justDragged) return;
    const el = e.target.closest('.note');
    if (!el) return;
    const id = el.dataset.id,
      n = S.notes[id],
      b = e.target.closest('[data-act]'),
      act = b && b.dataset.act;
    if (act === 'ok') {
      accept(n);
      save();
      render();
    } else if (act === 'no') {
      dismiss(n);
      save();
      render();
    } else if (act === 'more') expand(id);
    else if (act === 'now') brainstorm(n, true);
    else if (act === 'rmkw') {
      snapshot();
      n.kw = n.kw.filter(k => k !== b.dataset.kw);
      n.kwAuto = false;
      if (focusKw === b.dataset.kw) setFocusKw(null);
      save();
      render();
    } else if (act === 'addkw') addKw(n);
    else if (act === 'details') toggleDetails(id);
    else if (act === 'ungroup') ungroup(n);
    else if (e.target.closest('.chip[data-kw]') && !b) {
      const k = e.target.closest('.chip').dataset.kw;
      setFocusKw(focusKw === k ? null : k);
      render();
    } else {
      const a = e.target.closest('[data-att]');
      if (a && n.status === 'ok' && sel === id) addAtt(n.att[+a.dataset.att].type, +a.dataset.att);
    }
  });
  stage.addEventListener('dragover', e => e.preventDefault());
  stage.addEventListener('drop', async e => {
    e.preventDefault();
    const fs = [...(e.dataTransfer.files || [])];
    if (!fs.length) return;
    const el = e.target.closest('.note');
    let n = el && S.notes[el.dataset.id];
    if (!n || n.status !== 'ok') {
      const p = toWorld(e.clientX, e.clientY);
      n = newFree(p.x, p.y, fs[0].name.replace(/\.[^.]+$/, ''));
    }
    setSel(n.id);
    for (const f of fs.slice(0, 4)) {
      try {
        attach(n, await fileToAtt(f));
      } catch (err) {
        toast('Could not read ' + f.name);
      }
    }
  });
}
