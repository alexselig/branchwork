// Boards: several boards kept in browser storage, switching, deleting and the boards sidebar.

import { drawDocs } from '../ai/agent.js';
import { cancelPending } from '../ai/ideas.js';
import { modal, closeModal } from './attachments.js';
import { kwLocal } from './keywords.js';
import {
  KEY,
  expanded,
  multi,
  selSec,
  setSelSec,
  S,
  setS,
  sel,
  setSel,
  focusKw,
  setFocusKw,
  undo,
  setUndo,
  redo,
  setRedo,
  ideaP,
} from './state.js';
import { demo, updUndo } from './tree.js';
import { selEdge, setSelEdge } from '../canvas/linking.js';
import { render, placeMtb, placeEtb, placeTb } from '../canvas/render.js';
import { fit } from '../canvas/view.js';
import { $, esc, uid } from '../core/dom.js';
import { drawPages } from '../pages/pages.js';
import { driveBusy, driveDirty, driveT, driveOn, saveToDrive, noteDriveChange } from '../services/storage.js';
import { toast } from '../ui/status.js';
import { syncInputs, openStart } from '../ui/topbar.js';

const LKEY = 'brainstorm-mapper-boards';
const CKEY = 'brainstorm-mapper-current';
export const BKEY = id => 'brainstorm-mapper-board-' + id;
export let boards = [];
export let curId = null;
export const lsGet = k => {
  try {
    return JSON.parse(localStorage.getItem(k));
  } catch (e) {
    return null;
  }
};
export const lsSet = (k, v) => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
    return true;
  } catch (e) {
    return false;
  }
};
export const lsDel = k => {
  try {
    localStorage.removeItem(k);
  } catch (e) {}
};
function boardMeta() {
  return {
    id: curId,
    title: S.topic || 'Untitled brainstorm',
    cards: Object.values(S.notes).filter(n => n.status === 'ok' && !n.root).length,
    updated: Date.now(),
  };
}
export function load() {
  boards = lsGet(LKEY) || [];
  curId = lsGet(CKEY);
  if (!boards.length) {
    const old = lsGet(KEY);
    if (old && old.notes) {
      curId = uid();
      setS(old);
      boards = [boardMeta()];
      lsSet(BKEY(curId), S);
      lsSet(LKEY, boards);
      lsSet(CKEY, curId);
      return true;
    }
    return false;
  }
  if (!boards.some(b => b.id === curId)) curId = boards[0].id;
  const v = lsGet(BKEY(curId));
  if (v && v.notes) {
    setS(v);
    return true;
  }
  return false;
}
let warned = false;
export function save() {
  if (!curId) {
    curId = uid();
  }
  const ok = lsSet(
    BKEY(curId),
    JSON.parse(JSON.stringify(S, (k, v) => (k === '_born' || k === '_fam' ? undefined : v))),
  );
  if (!ok && !warned) {
    warned = true;
    toast('This board is too large to keep in the browser; large images may not be saved.');
  }
  const m = boardMeta(),
    i = boards.findIndex(b => b.id === curId);
  if (i < 0) boards.unshift(m);
  else boards[i] = m;
  lsSet(LKEY, boards);
  lsSet(CKEY, curId);
  if (!$('#boards').hidden && !drawingBoards) drawBoardsSoon();
  if (typeof noteDriveChange === 'function' && !driveBusy) noteDriveChange();
}
export function resetUI() {
  cancelPending();
  for (const k in ideaP) delete ideaP[k];
  setSel(null);
  multi.clear();
  setSelSec(null);
  setSelEdge(null);
  setFocusKw(null);
  expanded.clear();
  setUndo([]);
  setRedo([]);
  updUndo();
}
export function prepState() {
  S.sections = (S.sections || []).filter(x => !x.head);
  S.model = S.model || 'claude-haiku-5-5';
  S.rejected = S.rejected || {};
  S.kwColor = S.kwColor || {};
  Object.values(S.notes).forEach(n => {
    n.att = n.att || [];
    delete n.isNew;
    if (!n.kw) n.kw = n.root ? [] : kwLocal(n.text);
  });
}
function switchBoard(id) {
  if (id === curId) return closeBoards();
  save();
  if (driveOn && driveDirty) {
    clearTimeout(driveT);
    saveToDrive(true);
  }
  const v = lsGet(BKEY(id));
  if (!v || !v.notes) return toast('That board could not be opened.');
  const keep = { model: S.model, delay: S.delay, auto: S.auto, nfs: S.nfs, gfs: S.gfs, minGroup: S.minGroup };
  resetUI();
  curId = id;
  setS(v);
  prepState();
  for (const k in keep) if (S[k] == null && keep[k] != null) S[k] = keep[k];
  lsSet(CKEY, curId);
  syncInputs();
  render();
  drawDocs();
  drawPages();
  closeBoards();
  if (!$('#boards').hidden) drawBoards();
  requestAnimationFrame(() => {
    fit();
    if (S.notes.root) {
      setSel('root');
      render();
    }
  });
}
export function startFreshBoard() {
  save();
  resetUI();
  curId = uid();
}
function deleteBoard(id) {
  lsDel(BKEY(id));
  boards = boards.filter(b => b.id !== id);
  lsSet(LKEY, boards);
  if (id === curId) {
    if (boards.length) {
      curId = null;
      const nx = boards.slice().sort((a, b) => b.updated - a.updated)[0];
      const v = lsGet(BKEY(nx.id));
      resetUI();
      curId = nx.id;
      setS(v);
      prepState();
      lsSet(CKEY, curId);
      syncInputs();
      render();
      requestAnimationFrame(fit);
    } else {
      resetUI();
      curId = uid();
      demo();
      save();
      syncInputs();
      render();
      requestAnimationFrame(fit);
    }
  }
  drawBoards();
  toast('Board deleted.');
}
export const ago = t => {
  const s = (Date.now() - t) / 1000;
  return s < 60
    ? 'just now'
    : s < 3600
      ? Math.round(s / 60) + ' min ago'
      : s < 86400
        ? Math.round(s / 3600) + ' h ago'
        : Math.round(s / 86400) + ' d ago';
};
let confirmDel = null;
let drawingBoards = false;
let dbT = null;
export const drawBoardsSoon = () => {
  clearTimeout(dbT);
  dbT = setTimeout(() => {
    if (!$('#boards').hidden && !confirmDel) drawBoards();
  }, 400);
};
export function drawBoards() {
  drawingBoards = true;
  save();
  drawingBoards = false;
  const list = boards.slice().sort((a, b) => b.updated - a.updated);
  $('#boardList').innerHTML = list
    .map(
      b =>
        `<li class="${b.id === curId ? 'cur' : ''}">${
          confirmDel === b.id
            ? `<div class="bdel"><span>Delete “${esc(b.title.slice(0, 40))}”? This can’t be undone.</span><button class="btn" data-bx="cancel">Cancel</button><button class="btn danger" data-bx="yes" data-id="${b.id}">Delete</button></div>`
            : `<button class="bopen" data-open="${b.id}"><b>${esc(b.title)}</b><small>${b.cards} card${b.cards === 1 ? '' : 's'} · ${b.id === curId ? 'open now' : ago(b.updated)}</small></button><button class="ib bx" data-del="${b.id}" aria-label="Delete board ${esc(b.title)}" title="Delete board"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg></button>`
        }</li>`,
    )
    .join('');
}
export const narrow = () => matchMedia('(max-width:700px)').matches;
export function setNav(open, keep) {
  $('#boards').hidden = !open;
  document.body.classList.toggle('nav-open', open);
  $('#brandB').setAttribute('aria-expanded', String(open));
  if (open) {
    confirmDel = null;
    drawBoards();
  }
  if (!keep)
    try {
      localStorage.setItem('brainstorm-mapper-nav', open ? '1' : '0');
    } catch (e) {}
  placeTb();
  placeMtb();
  placeEtb();
}
function openBoards() {
  setNav(true);
}
function closeBoards() {
  if (narrow()) setNav(false, true);
}

export function setCurId(v) {
  return (curId = v);
}

export function init() {
  $('#brandB').addEventListener('click', () => setNav($('#boards').hidden));
  $('#boards').addEventListener('click', e => {
    const o = e.target.closest('[data-open]'),
      d = e.target.closest('[data-del]'),
      x = e.target.closest('[data-bx]');
    if (o) return switchBoard(o.dataset.open);
    if (d) {
      const b = boards.find(x => x.id === d.dataset.del);
      if (!b) return;
      modal(
        `<h2>Delete this board?</h2><p><b>${esc(b.title)}</b> · ${b.cards} card${b.cards === 1 ? '' : 's'}</p><p>It will be removed from this browser, with all its cards, pages and documents. This can’t be undone. Copies already saved to Google Drive or exported stay where they are.</p><div class="row"><button class="btn" data-bd="x">Cancel</button><button class="btn danger" data-bd="yes">Delete board</button></div>`,
      );
      $('#modal').onclick = ev => {
        const k = ev.target.closest('[data-bd]')?.dataset.bd;
        if (!k) return;
        closeModal();
        if (k === 'yes') deleteBoard(b.id);
      };
      setTimeout(() => {
        const c = $('#modal [data-bd=x]');
        c && c.focus();
      }, 0);
      return;
    }
    if (x) {
      if (x.dataset.bx === 'yes') deleteBoard(x.dataset.id);
      else {
        confirmDel = null;
        drawBoards();
      }
      return;
    }
    if (e.target.closest('#boardsNew')) {
      closeBoards();
      openStart();
    }
  });
  addEventListener('pointerdown', e => {
    if (narrow() && !$('#boards').hidden && !e.target.closest('#boards,#brandB')) setNav(false, true);
  });
}
