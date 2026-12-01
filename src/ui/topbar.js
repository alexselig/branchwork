// Header and settings controls: title, delay, fonts, start screen and auto-brainstorm.

import { drawDocs } from '../ai/agent.js';
import { fetchIdeas, cancelPending } from '../ai/ideas.js';
import { save, startFreshBoard, drawBoardsSoon } from '../board/boards.js';
import { kwLocal } from '../board/keywords.js';
import {
  stage,
  world,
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
  redo,
  ideaP,
} from '../board/state.js';
import { restore, layout } from '../board/tree.js';
import { drawerBrief, stState, startImgs, startBrief } from '../brief/brief.js';
import { selEdge, setSelEdge } from '../canvas/linking.js';
import { fitSec } from '../canvas/notes.js';
import { render, placeMtb, placeEtb, placeTb } from '../canvas/render.js';
import { zoomAt, fit } from '../canvas/view.js';
import { $, uid, sleep } from '../core/dom.js';
import { regroup } from '../layout/regroup.js';
import { drawPages } from '../pages/pages.js';
import { fitNum } from './controls.js';
import { toast } from './status.js';

export function syncInputs() {
  fitTitle();
  $('#topic2').value = S.topic || '';
  drawerBrief && drawerBrief.draw();
  applyFonts();
  $('#nfs').value = S.nfs || 15;
  $('#gfs').value = S.gfs || 14;
  $('#delay').value = S.delay;
  $('#model').value = S.model || 'claude-haiku-5-5';
  $('#delayOut').textContent = S.delay > 0 ? '' : 'No delay';
  $('#auto').checked = S.auto;
}
export const fitTitle = () => {
  if (!S) return;
  const t = $('#topic');
  if (document.activeElement !== t) t.value = S.topic || '';
  const m =
    fitTitle.m ||
    (fitTitle.m = Object.assign(document.createElement('span'), {
      style: 'position:absolute;visibility:hidden;white-space:pre;left:-9999px',
    }));
  if (!m.isConnected) document.body.appendChild(m);
  const cs = getComputedStyle(t);
  m.style.font = cs.font;
  m.style.letterSpacing = cs.letterSpacing;
  m.style.textTransform = document.activeElement === t ? 'none' : cs.textTransform;
  m.textContent = t.value || t.placeholder;
  t.style.width = Math.ceil(m.offsetWidth + 30) + 'px';
  const d = S.briefDoc,
    n = d ? d.questions.filter(q => q.q && !(q.a && q.a.trim())).length : 0,
    b = $('#tq');
  b.hidden = !n;
  b.textContent = n + ' open question' + (n > 1 ? 's' : '');
};
const setTopic = v => {
  S.topic = v;
  $('#topic2').value = v;
  if (document.activeElement !== $('#topic')) $('#topic').value = v;
  fitTitle();
  save();
};
const setDelay = v => {
  v = Math.round(Math.min(60, Math.max(0, +v || 0)) * 10) / 10;
  S.delay = v;
  $('#delay').value = v;
  fitNum($('#delay'));
  $('#delayOut').textContent = v > 0 ? '' : 'No delay';
  save();
};
function toggleBrief() {
  const o = $('#brief').classList.toggle('open');
  if (o) {
    drawerBrief.draw();
    const t = $('#drawerBrief textarea');
    t && t.focus();
  }
  $('#briefTop').setAttribute('aria-expanded', $('#brief').classList.contains('open') ? 'true' : 'false');
}
function applyFonts() {
  const r = document.documentElement.style;
  r.setProperty('--nfs', S.nfs || 15);
  r.setProperty('--gfs', S.gfs || 14);
  $('#nfsOut').textContent = (S.nfs || 15) + 'px';
  $('#gfsOut').textContent = (S.gfs || 14) + 'px';
}
let fontT = null;
const onFont = () => {
  S.nfs = +$('#nfs').value;
  S.gfs = +$('#gfs').value;
  applyFonts();
  render();
  clearTimeout(fontT);
  fontT = setTimeout(() => {
    (S.sections || []).slice().forEach(fitSec);
    save();
    render();
  }, 120);
};
export function openStart() {
  startImgs.length = 0;
  stState.text = '';
  stState.doc = null;
  $('#stTopic').value = '';
  startBrief.draw();
  $('#start').hidden = false;
  $('#stTopic').focus();
}
function newBoard() {
  const t = $('#stTopic').value.trim();
  if (!t) {
    $('#stTopic').focus();
    toast('Give the board a topic first.');
    return false;
  }
  const keep = { model: S.model, delay: S.delay, auto: S.auto, nfs: S.nfs, gfs: S.gfs, minGroup: S.minGroup };
  startFreshBoard();
  setS({ ...keep, briefDoc: null });
  S.topic = t;
  S.brief = stState.text.trim();
  S.briefDoc = stState.doc;
  S.rejected = {};
  S.sections = [];
  S.kwColor = {};
  S.famHue = {};
  setFocusKw(null);
  multi.clear();
  setSelSec(null);
  setSelEdge(null);
  S.notes = {
    root: {
      id: 'root',
      x: 0,
      y: 0,
      text: t,
      parent: null,
      status: 'ok',
      root: true,
      att: startImgs.map(src => ({ type: 'image', name: 'brief image', src })),
      kw: [],
    },
  };
  setSel(null);
  $('#start').hidden = true;
  syncInputs();
  save();
  render();
  drawDocs();
  drawPages();
  fit();
  return true;
}
export let autoRun = null;
const PLAN = [
  { take: 5, pick: 1 },
  { take: 3, pick: 5 },
  { take: 3, pick: 4 },
  { take: 2, pick: 4 },
  { take: 2, pick: 4 },
];
function updAuto(title) {
  if (!autoRun) return;
  $('#autoT').textContent = title || `Branching out · tier ${autoRun.tier} of ${PLAN.length}`;
  $('#autoS').textContent = `${autoRun.count} ideas so far · keep reading, nothing is locked`;
  $('#autoTiers').innerHTML = PLAN.map(
    (_, i) => `<i class="${i + 1 < autoRun.tier ? 'on' : i + 1 === autoRun.tier ? 'now' : ''}"></i>`,
  ).join('');
}
export function glideFit() {
  world.classList.add('glide');
  fit();
  setTimeout(() => {
    world.classList.remove('glide');
    placeTb();
    placeMtb();
    placeEtb();
  }, 760);
}
function spread(list, n) {
  if (list.length <= n) return list;
  const by = new Map();
  list.forEach(x => {
    if (!by.has(x.parent)) by.set(x.parent, []);
    by.get(x.parent).push(x);
  });
  const qs = [...by.values()],
    out = [];
  while (out.length < n && qs.some(q => q.length))
    for (const q of qs) {
      if (q.length && out.length < n) out.push(q.shift());
    }
  return out;
}
async function autoBrainstorm() {
  if (autoRun) return;
  const root = Object.values(S.notes).find(n => n.root);
  if (!root) return;
  autoRun = { stop: false, tier: 0, count: 0, busy: new Set() };
  $('#autoRun').hidden = false;
  updAuto();
  let frontier = [root];
  for (let t = 0; t < PLAN.length && !autoRun.stop && frontier.length; t++) {
    autoRun.tier = t + 1;
    updAuto();
    const { take, pick } = PLAN[t],
      parents = spread(frontier, pick),
      next = [];
    const queue = [...parents];
    await Promise.all(
      [0, 1, 2].map(async () => {
        while (queue.length && !autoRun.stop) {
          const p = queue.shift();
          autoRun.busy.add(p.id);
          render();
          const res = await fetchIdeas(p).catch(() => ({ ideas: [], self: null }));
          autoRun.busy.delete(p.id);
          if (!S.notes[p.id] || autoRun.stop) {
            render();
            continue;
          }
          if (res.self && res.self.length && p.kwAuto !== false && !p.root) p.kw = res.self;
          const now = Date.now(),
            kids = [];
          res.ideas.forEach((o, i) => {
            const k = {
              id: uid(),
              x: p.x,
              y: p.y,
              text: o.text,
              kw: o.kw || kwLocal(o.text),
              kwAuto: true,
              parent: p.id,
              status: i < take ? 'ok' : 'tent',
              att: [],
              hidden: i >= take,
              _born: now,
            };
            S.notes[k.id] = k;
            if (i < take) kids.push(k);
          });
          layout(p, kids, 0);
          p.revealed = true;
          next.push(...kids);
          autoRun.count += kids.length;
          save();
          render();
          updAuto();
        }
      }),
    );
    frontier = next;
    if (!autoRun.stop) glideFit();
    await sleep(250);
  }
  updAuto('Colour-coding and grouping…');
  render();
  await sleep(500);
  const n = autoRun.count;
  await regroup(true);
  world.classList.add('glide');
  setTimeout(() => world.classList.remove('glide'), 750);
  autoRun = null;
  $('#autoRun').hidden = true;
  render();
  toast(`Auto-brainstorm added ${n} ideas in ${(S.sections || []).length} groups.`);
}

export function init() {
  $('#topic').addEventListener('input', e => {
    S.topic = e.target.value;
    $('#topic2').value = e.target.value;
    fitTitle();
    save();
  });
  $('#topic').addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Enter' || e.key === 'Escape') e.target.blur();
  });
  $('#topic').addEventListener('blur', () => {
    if (!S.topic.trim()) {
      S.topic = 'Untitled brainstorm';
      save();
    }
    fitTitle();
    drawBoardsSoon();
  });
  $('#topic').addEventListener('focus', e => {
    e.target.select();
    fitTitle();
  });
  $('#topic2').addEventListener('input', e => setTopic(e.target.value));
  $('#delay').addEventListener('change', e => setDelay(e.target.value));
  $('#delay').addEventListener('input', e => {
    if (e.target.value !== '') {
      S.delay = Math.min(60, Math.max(0, +e.target.value || 0));
      $('#delayOut').textContent = S.delay > 0 ? '' : 'No delay';
      save();
    }
  });
  $('#delay').addEventListener('keydown', e => {
    if (e.key === 'Enter') setDelay(e.target.value);
  });
  $('#dMinus').addEventListener('click', () => setDelay(Math.ceil(S.delay) - 1));
  $('#dPlus').addEventListener('click', () => setDelay(Math.floor(S.delay) + 1));
  $('#model').addEventListener('change', e => {
    S.model = e.target.value;
    for (const k in ideaP) delete ideaP[k];
    fetchIdeas.warned = false;
    save();
    toast('New ideas will come from ' + e.target.selectedOptions[0].text.split(' ·')[0] + '.');
  });
  $('#auto').addEventListener('change', e => {
    S.auto = e.target.checked;
    if (!S.auto) cancelPending();
    save();
    render();
  });
  $('#tq').addEventListener('click', toggleBrief);
  $('#briefTop').addEventListener('click', toggleBrief);
  $('#briefX').addEventListener('click', () => {
    $('#brief').classList.remove('open');
    $('#briefTop').setAttribute('aria-expanded', 'false');
  });
  $('#undoB').addEventListener('click', () => restore(undo, redo));
  $('#redoB').addEventListener('click', () => restore(redo, undo));
  $('#zIn').addEventListener('click', () => {
    const r = stage.getBoundingClientRect();
    zoomAt(r.left + r.width / 2, r.top + r.height / 2, 1.2);
  });
  $('#zOut').addEventListener('click', () => {
    const r = stage.getBoundingClientRect();
    zoomAt(r.left + r.width / 2, r.top + r.height / 2, 1 / 1.2);
  });
  $('#fitB').addEventListener('click', fit);
  $('#nfs').addEventListener('input', onFont);
  $('#gfs').addEventListener('input', onFont);
  $('#gearB').addEventListener('click', () => {
    const o = $('#settings').hidden;
    fitNum($('#delay'));
    $('#settings').hidden = !o;
    $('#gearB').setAttribute('aria-expanded', String(o));
  });
  addEventListener('pointerdown', e => {
    if (!$('#settings').hidden && !e.target.closest('#settings,#gearB')) {
      $('#settings').hidden = true;
      $('#gearB').setAttribute('aria-expanded', 'false');
    }
  });
  $('#stBlank').addEventListener('click', () => {
    if (newBoard()) {
      setSel('root');
      render();
      toast('Blank board ready. Double-click anywhere to add a note.');
    }
  });
  $('#stAuto').addEventListener('click', () => {
    if (newBoard()) autoBrainstorm();
  });
  $('#autoStop').addEventListener('click', () => {
    if (autoRun) {
      autoRun.stop = true;
      updAuto('Stopping and organizing…');
    }
  });
}
