// AI cards on structured pages: type a prompt, and Claude writes the content into the card.
// A card belongs either to one chunk (it sees that chunk) or to the page (it sees every chunk).

import { sampler } from '../ai/ideas.js';
import { save, ago } from '../board/boards.js';
import { S } from '../board/state.js';
import { snapshot } from '../board/tree.js';
import { $, esc, uid } from '../core/dom.js';
import { mdRender } from '../core/markdown.js';
import { needClaude, capF } from '../services/host.js';
import { toast, track } from '../ui/status.js';
import { cardRefs } from './pages.js';
import { chunkText, ctxHead } from './structured.js';

export const SPARK =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M12 3v4M12 17v4M3 12h4M17 12h4M6.3 6.3l2.5 2.5M15.2 15.2l2.5 2.5M6.3 17.7l2.5-2.5M15.2 8.8l2.5-2.5"/></svg>';

const SUGGEST = {
  chunk: ['Write a 30-second video script', 'Draft a social post', 'List open questions to research'],
  page: [
    'Write an introduction for this page',
    'Summarise the page in five bullets',
    'Draft a publishing calendar',
  ],
};
const MODEL_NAME = {
  'claude-haiku-5-5': 'Haiku 5.5',
  'claude-sonnet-5-5': 'Sonnet 5.5',
  'claude-opus-5-5': 'Opus 5.5',
};

// Cards being generated right now: id → { text, ctrl }. Kept out of the board so it is never saved.
const running = new Map();

export const newGen = (prompt = '') => ({ id: uid(), prompt, out: '', at: 0, model: '' });

function genHTML(g, scope) {
  const run = running.get(g.id),
    text = run ? run.text : g.out,
    empty = !text && !run;
  const sugg =
    empty && !g.prompt
      ? `<div class="gsugg">${SUGGEST[scope].map(t => `<button type="button" data-s="gsugg" data-t="${esc(t)}">${esc(t)}</button>`).join('')}</div>`
      : '';
  const action = run
    ? `<button class="btn" data-s="gstop">Stop</button>`
    : `<button class="btn pri" data-s="ggen">${SPARK}${g.out ? 'Regenerate' : 'Generate'}</button>`;
  const foot =
    g.out && !run
      ? `<div class="gfoot"><small>${esc(MODEL_NAME[g.model] || 'Claude')}${g.at ? ' · ' + ago(g.at) : ''}</small><button class="btn" data-s="gcopy">Copy</button></div>`
      : '';
  return `<article class="gcard${run ? ' busy' : ''}" data-gid="${g.id}">
  <div class="ghead"><span class="gtag">${SPARK}AI card</span><button class="gx" data-s="gdel" aria-label="Delete AI card" title="Delete AI card">×</button></div>
  <div class="gprompt"><textarea data-gp rows="2" aria-label="Prompt for this AI card" placeholder="Ask Claude to write something for this ${scope === 'page' ? 'page' : 'chunk'}…">${esc(g.prompt)}</textarea>${action}</div>
  ${sugg}
  <div class="gout docbody" aria-live="polite">${text ? mdRender(text) : run ? '<p class="gwait">Writing…</p>' : ''}</div>
  ${foot}
</article>`;
}

// Markup for a list of AI cards; scope is 'chunk' or 'page'.
export const gensHTML = (list, scope) =>
  list && list.length ? `<div class="sgens">${list.map(g => genHTML(g, scope)).join('')}</div>` : '';

function promptFor(p, c, g) {
  const cr = cardRefs();
  const where = c
    ? `This card belongs to the chunk "${c.title}": ${c.summary}\nThe chunk's content:\n${chunkText({ chunks: [c], parts: p.parts }, cr)}`
    : `This card belongs to the whole page. The page's chunks:\n${chunkText(p, cr).slice(0, 24000) || '(none yet)'}`;
  return `You are writing content for a card on a structured page made from a brainstorm.
${ctxHead()}
Page: ${p.name}
${where}

Request: ${g.prompt}

Write the content itself, in Markdown (short headings, lists and bold are fine). No preamble and no closing remarks.`;
}

function paint(id) {
  const el = $(`#seriesView [data-gid="${id}"] .gout`),
    run = running.get(id);
  if (el && run) el.innerHTML = run.text ? mdRender(run.text) : '<p class="gwait">Writing…</p>';
}

async function generate(p, c, g, redraw) {
  if (running.has(g.id)) return;
  if (!g.prompt.trim()) {
    toast('Type what you want Claude to write first.');
    $(`#seriesView [data-gid="${g.id}"] textarea`)?.focus();
    return;
  }
  const smp = await sampler();
  if (!smp) return toast('AI cards need Claude. ' + capF(needClaude()) + '.');
  const model = S.model || 'claude-haiku-5-5',
    ctrl = new AbortController(),
    run = { text: '', ctrl, frame: 0 };
  running.set(g.id, run);
  redraw();
  try {
    const r = await smp(promptFor(p, c, g), {
      model,
      modelTier:
        { 'claude-haiku-5-5': 'quick', 'claude-sonnet-5-5': 'default', 'claude-opus-5-5': 'complex' }[
          model
        ] || 'default',
      cache: false,
      signal: ctrl.signal,
      onText: ({ text }) => {
        run.text = text;
        if (!run.frame) run.frame = requestAnimationFrame(() => ((run.frame = 0), paint(g.id)));
      },
    });
    track(true);
    const out = String(r.text || '').trim();
    if (out) {
      snapshot();
      Object.assign(g, { out, at: Date.now(), model: r.modelApplied || model });
      save();
    } else toast('Claude returned nothing. Try rephrasing the prompt.');
  } catch (e) {
    if (ctrl.signal.aborted || (e && e.name === 'AbortError')) {
      toast('Stopped.');
    } else {
      track(false, e);
      toast(
        e && e.code === 'rate_limited'
          ? 'Too many requests; try again shortly.'
          : e && e.code === 'bad_key'
            ? 'Your Anthropic API key was rejected. Check it in Settings.'
            : 'Claude couldn’t write that. Try again.',
      );
    }
  } finally {
    running.delete(g.id);
    redraw();
  }
}

// Finds the AI card a control belongs to, with its chunk (or null for a page-level card).
function locate(p, el) {
  const card = el.closest('[data-gid]');
  if (!card) return null;
  const row = card.closest('[data-sid]'),
    c = row ? p.chunks.find(x => x.id === row.dataset.sid) : null,
    list = c ? c.gens || [] : p.gens || [],
    g = list.find(x => x.id === card.dataset.gid);
  return g ? { c, g, list } : null;
}

// Adds an empty AI card to a chunk, or to the page when c is null, and focuses its prompt.
export function addGen(p, c, redraw) {
  snapshot();
  const g = newGen(),
    owner = c || p;
  owner.gens = [...(owner.gens || []), g];
  save();
  redraw();
  requestAnimationFrame(() => {
    const t = $(`#seriesView [data-gid="${g.id}"] textarea`);
    if (t) {
      t.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      t.focus();
    }
  });
}

// Handles clicks on AI card controls. Returns true when the click was for an AI card.
export function genAction(a, b, p, redraw) {
  if (!['ggen', 'gstop', 'gdel', 'gcopy', 'gsugg'].includes(a)) return false;
  const hit = locate(p, b);
  if (!hit) return true;
  const { c, g, list } = hit;
  if (a === 'gsugg') {
    g.prompt = b.dataset.t;
    generate(p, c, g, redraw);
  }
  if (a === 'ggen') {
    const t = b.closest('[data-gid]').querySelector('textarea');
    if (t) g.prompt = t.value.trim().slice(0, 2000);
    generate(p, c, g, redraw);
  }
  if (a === 'gstop') running.get(g.id)?.ctrl.abort();
  if (a === 'gcopy')
    navigator.clipboard.writeText(g.out).then(
      () => toast('Copied.'),
      () => toast('Copying isn’t allowed here.'),
    );
  if (a === 'gdel') {
    running.get(g.id)?.ctrl.abort();
    snapshot();
    list.splice(list.indexOf(g), 1);
    save();
    redraw();
  }
  return true;
}

// Keeps prompts in step as they are typed; Ctrl/Cmd+Enter generates.
export function initGenInputs(getPage, redraw) {
  const sv = $('#seriesView');
  sv.addEventListener('input', e => {
    const t = e.target.closest('textarea[data-gp]'),
      p = getPage();
    if (!t || !p) return;
    const hit = locate(p, t);
    if (hit) hit.g.prompt = t.value.slice(0, 2000);
  });
  sv.addEventListener('change', e => {
    if (e.target.closest('textarea[data-gp]')) save();
  });
  sv.addEventListener('keydown', e => {
    const t = e.target.closest('textarea[data-gp]');
    if (!t) return;
    e.stopPropagation();
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      const p = getPage(),
        hit = p && locate(p, t);
      if (hit) {
        hit.g.prompt = t.value.trim().slice(0, 2000);
        generate(p, hit.c, hit.g, redraw);
      }
    }
  });
}
