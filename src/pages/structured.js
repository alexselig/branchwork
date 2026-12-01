// Structured pages: series columns built from groups, with prompts, drag and drop and illustrations.

import { showAgent } from '../ai/agent.js';
import { sampler } from '../ai/ideas.js';
import { select } from '../board/actions.js';
import { readImage, pickFile, modal, closeModal } from '../board/attachments.js';
import { save } from '../board/boards.js';
import { kwLocal, stats } from '../board/keywords.js';
import { stage, S, sel, setSel, view } from '../board/state.js';
import { snapshot, layout } from '../board/tree.js';
import { computeFamilies, noteColor } from '../canvas/colors.js';
import { render } from '../canvas/render.js';
import { applyView } from '../canvas/view.js';
import { $, esc, uid } from '../core/dom.js';
import { curPage, drawPages, setPage, cardRefs, cleanSvg } from './pages.js';
import { needClaude, capF } from '../services/host.js';
import { toast, track } from '../ui/status.js';
import { SPARK, gensHTML, addGen, genAction, initGenInputs } from './genCards.js';

export const DEFAULT_PARTS = 'Core points\nIllustration\nBrainstorm cards';
export const partType = n =>
  /illustrat|image|picture|visual/i.test(n)
    ? 'image'
    : /card|brainstorm|idea|topic|post-?it|sticky/i.test(n)
      ? 'cards'
      : /summary|description|pitch|hook|tagline|caption|script/i.test(n)
        ? 'text'
        : 'points';
export const parseParts = t =>
  [
    ...new Set(
      String(t)
        .split(/\n|,/)
        .map(x => x.trim().replace(/\s*\((image|cards|points|text)\)\s*$/i, m => m))
        .filter(Boolean),
    ),
  ]
    .slice(0, 8)
    .map(l => {
      const m = l.match(/^(.*?)\s*\((image|cards|points|text)\)\s*$/i);
      const name = (m ? m[1] : l).slice(0, 40);
      return { name, type: m ? m[2].toLowerCase() : partType(name) };
    });
function partsSpec(p) {
  return p.parts
    .map(x =>
      x.type === 'image'
        ? null
        : x.type === 'cards'
          ? `"${x.name}":{"cards":["c3"],"new":["new idea"]}`
          : x.type === 'text'
            ? `"${x.name}":"a short paragraph"`
            : `"${x.name}":["point","point"]`,
    )
    .filter(Boolean)
    .join(',');
}
function partsHelp(p) {
  return p.parts
    .map(
      x =>
        `- ${x.name}: ${x.type === 'image' ? 'an illustration (leave it out; it is drawn separately)' : x.type === 'cards' ? 'refs of existing cards that belong here (each card in at most one chunk) plus up to 3 new idea cards' : x.type === 'text' ? 'a short paragraph' : '3 to 5 concise points'}`,
    )
    .join('\n');
}
const chunkShape = p =>
  `{"reply":"one sentence on what you did","chunks":[{"title":"2 to 6 words","summary":"one sentence","parts":{${partsSpec(p)}}}]}`;
export function chunkText(p, cr) {
  return p.chunks
    .map(
      (c, i) =>
        `${i + 1}. ${c.title} — ${c.summary}\n` +
        p.parts
          .filter(x => x.type !== 'image')
          .map(x => {
            const v = c.parts[x.name];
            return (
              `   ${x.name}: ` +
              (x.type === 'cards'
                ? [
                    ...((v && v.cards) || []).map(id => cr.ref[id]).filter(Boolean),
                    ...((v && v.extra) || []).map(e => 'new: ' + e.text),
                  ].join(', ')
                : x.type === 'text'
                  ? v || ''
                  : (v || []).join(' | '))
            );
          })
          .join('\n'),
    )
    .join('\n');
}
export function applyChunks(p, j, cr) {
  if (!j || !Array.isArray(j.chunks)) return false;
  const used = new Set(),
    old = new Map(p.chunks.map(c => [c.title.toLowerCase(), c]));
  p.chunks = j.chunks
    .filter(c => c && c.title)
    .slice(0, 24)
    .map(c => {
      const prev = old.get(String(c.title).toLowerCase()),
        parts = {},
        src = c.parts || {};
      for (const x of p.parts) {
        const v = src[x.name];
        if (x.type === 'image') {
          parts[x.name] = (prev && prev.parts[x.name]) || null;
          continue;
        }
        if (x.type === 'cards') {
          const ids = ((v && v.cards) || [])
            .map(r => cr.back[String(r).trim()])
            .filter(id => id && !used.has(id) && S.notes[id]);
          ids.forEach(id => used.add(id));
          parts[x.name] = {
            cards: ids,
            extra: ((v && v.new) || [])
              .filter(t => typeof t === 'string' && t.trim())
              .slice(0, 10)
              .map(t => ({ id: uid(), text: t.trim().slice(0, 160) })),
          };
          continue;
        }
        if (x.type === 'text') {
          parts[x.name] = typeof v === 'string' ? v.slice(0, 1200) : '';
          continue;
        }
        parts[x.name] = (Array.isArray(v) ? v : [])
          .filter(t => typeof t === 'string' && t.trim())
          .slice(0, 12)
          .map(t => t.trim().slice(0, 240));
      }
      return {
        id: prev ? prev.id : uid(),
        title: String(c.title).slice(0, 80),
        summary: String(c.summary || '').slice(0, 300),
        parts,
        ...(prev && prev.gens ? { gens: prev.gens } : {}),
      };
    });
  return true;
}
// The chunk Claude is working on, so its row can show its own loading state: { pid, cid, what }.
let busyWork = null;
export async function askAI(p, prompt, label, tier, work) {
  const smp = await sampler();
  if (!smp) {
    toast('Structured pages need Claude. ' + capF(needClaude()) + '.');
    return null;
  }
  const model = S.model || 'claude-haiku-5-5';
  p.busy = label;
  busyWork = work ? { pid: p.id, ...work } : null;
  drawStruct(p);
  try {
    const r = await smp(prompt, {
      model,
      modelTier:
        tier ||
        { 'claude-haiku-5-5': 'quick', 'claude-sonnet-5-5': 'default', 'claude-opus-5-5': 'complex' }[
          model
        ] ||
        'default',
      cache: false,
      onText: ({ text }) => {
        document
          .querySelectorAll('#seriesView .sbusy small, #seriesView .wcount')
          .forEach(s => (s.textContent = text.length.toLocaleString() + ' characters'));
      },
    });
    track(true);
    return r.text;
  } catch (e) {
    track(false, e);
    toast(
      e && e.code === 'rate_limited'
        ? 'Too many requests; try again shortly.'
        : 'Claude couldn’t finish that. Try again.',
    );
    return null;
  } finally {
    p.busy = null;
    busyWork = null;
  }
}
export const pj = t => {
  try {
    return JSON.parse((String(t || '').match(/\{[\s\S]*\}/) || ['{}'])[0]);
  } catch (e) {
    return null;
  }
};
export function ctxHead() {
  return `Board topic: ${S.topic || '(none)'}\n${S.brief ? `Brief:\n${S.brief.slice(0, 4000)}\n` : ''}`;
}
async function buildStruct(p) {
  const cr = cardRefs();
  if (!cr.count) {
    toast('Keep some ideas on the canvas first; the page is built from your cards.');
    drawStruct(p);
    return;
  }
  const t = await askAI(
    p,
    `You are turning a brainstorm canvas into a structured page: group the ideas into chunks, categorize them, and expand each chunk.
${ctxHead()}
Cards on the canvas: ref | text | group
${cr.list.slice(0, 60000)}

Make ${p.count} chunks${p.layout === 'columns' ? ' (shown side by side as columns)' : ''}.${p.instr ? ` Follow these instructions: ${p.instr}` : ''}
Each chunk has a short title, a one-sentence summary, and these parts:
${partsHelp(p)}
Answer with only this JSON: ${chunkShape(p)}`,
    'Structuring your page…',
  );
  const j = pj(t);
  if (j && applyChunks(p, j, cr)) {
    save();
    toast(`${p.chunks.length} chunks created.`);
  } else if (t) toast('Claude’s answer couldn’t be read. Try Rebuild.');
  drawStruct(p);
}
export async function iterateStruct(p, instr) {
  const cr = cardRefs();
  snapshot();
  const t = await askAI(
    p,
    `You are refining a structured page built from a brainstorm.
${ctxHead()}
Cards: ref | text | group
${cr.list.slice(0, 50000)}

Parts in each chunk:
${partsHelp(p)}

Current chunks:
${chunkText(p, cr)}

Instruction: ${instr}
Apply the instruction and return the complete updated page. Keep chunks, titles, card placements and points the instruction does not change.
Answer with only this JSON: ${chunkShape(p)}`,
    'Updating the page…',
  );
  const j = pj(t);
  if (j && applyChunks(p, j, cr)) {
    save();
    showAgent({ reply: String(j.reply || 'Page updated.').slice(0, 300), undo: true });
  } else if (t) showAgent({ reply: 'Claude’s answer couldn’t be read. Try rephrasing.', error: true });
  drawStruct(p);
}
async function expandChunk(p, c) {
  const cr = cardRefs();
  snapshot();
  const t = await askAI(
    p,
    `${ctxHead()}
Chunk "${c.title}": ${c.summary}
Parts in each chunk:
${partsHelp(p)}
This chunk now:
${chunkText({ chunks: [c], parts: p.parts }, cr)}

Expand this chunk: add more depth to each part without repeating what is there (2 to 4 more points per points part, 3 to 5 new idea cards per cards part, a richer paragraph for text parts). Keep its existing card refs.
Answer with only this JSON: {"chunks":[{"title":${JSON.stringify(c.title)},"summary":"...","parts":{${partsSpec(p)}}}]}`,
    'Expanding “' + c.title + '”…',
    undefined,
    { cid: c.id, what: 'expand' },
  );
  const j = pj(t),
    nc = j && Array.isArray(j.chunks) && j.chunks[0];
  if (nc && nc.parts) {
    if (nc.summary) c.summary = String(nc.summary).slice(0, 300);
    for (const x of p.parts) {
      const v = nc.parts[x.name];
      if (x.type === 'points' && Array.isArray(v)) {
        const have = new Set(c.parts[x.name] || []);
        c.parts[x.name] = [
          ...(c.parts[x.name] || []),
          ...v.filter(s => typeof s === 'string' && !have.has(s.trim())).map(s => s.trim().slice(0, 240)),
        ].slice(0, 16);
      }
      if (x.type === 'text' && typeof v === 'string' && v.trim()) c.parts[x.name] = v.slice(0, 1500);
      if (x.type === 'cards' && v) {
        const cur = c.parts[x.name] || { cards: [], extra: [] };
        const have = new Set(cur.extra.map(e => e.text));
        cur.extra.push(
          ...(v.new || [])
            .filter(s => typeof s === 'string' && s.trim() && !have.has(s.trim()))
            .slice(0, 6)
            .map(s => ({ id: uid(), text: s.trim().slice(0, 160), fresh: true })),
        );
        c.parts[x.name] = cur;
      }
    }
    save();
  }
  drawStruct(p);
}
async function illustrateChunk(p, c, part) {
  const t = await askAI(
    p,
    `Draw a simple illustration for "${c.title}" (${c.summary}), part of a brainstorm about ${S.topic || 'this topic'}.
Return only one SVG element with viewBox="0 0 320 220". Style: flat Bauhaus geometry built from a few bold circles, rectangles, triangles and thick lines that suggest the subject. Fill the frame with a background rectangle. Use only these colors: #ed6c47 #1b6fa8 #f2b33d #141414 #ffffff #f5f3ee. No text, no gradients, no scripts, no images, no external links.`,
    'Drawing “' + c.title + '”…',
    'default',
    { cid: c.id, what: 'draw' },
  );
  const url = t && cleanSvg(t);
  if (url) {
    snapshot();
    c.parts[part] = url;
    save();
  } else if (t) toast('Claude’s drawing couldn’t be used. Try again.');
  drawStruct(p);
}
export function drawStruct(p) {
  if (curPage() !== p) return;
  stats();
  computeFamilies();
  const cardsParts = p.parts.filter(x => x.type === 'cards').map(x => x.name);
  const inS = new Set(p.chunks.flatMap(c => cardsParts.flatMap(n => (c.parts[n] && c.parts[n].cards) || [])));
  const loose = Object.values(S.notes).filter(n => n.status === 'ok' && !n.root && !inS.has(n.id));
  const chip = (txt, col) => `<span class="stopic" style="--c:${col}">${esc(txt)}</span>`;
  const dchip = (n, part) =>
    `<span class="stopic drag" draggable="true" data-card="${n.id}" style="--c:${noteColor(n)}" title="Drag to another chunk">${esc(n.text)}${part ? `<button class="sx" data-s="cdel" data-part="${esc(part)}" data-card="${n.id}" aria-label="Remove from this chunk" title="Remove from this chunk">×</button><button class="smore" data-s="cmore" data-part="${esc(part)}" data-card="${n.id}" aria-label="More actions" aria-haspopup="menu" title="More">•••</button>` : ''}</span>`;
  const imgPart = p.parts.find(x => x.type === 'image'),
    other = p.parts.filter(x => x.type !== 'image');
  const cell = (c, x) => {
    const v = c.parts[x.name];
    if (x.type === 'cards')
      return `<div class="stopics">${((v && v.cards) || []).map(id => (S.notes[id] ? dchip(S.notes[id], x.name) : '')).join('')}${((v && v.extra) || []).map(e => `<span class="stopic new${e.fresh ? ' fresh' : ''}" title="New idea from Claude"><b>New</b>${esc(e.text)}<button class="sx" data-s="xdel" data-part="${esc(x.name)}" data-x="${e.id}" aria-label="Delete idea" title="Delete idea">×</button><button class="sok" data-s="xadd" data-part="${esc(x.name)}" data-x="${e.id}" aria-label="Add idea as a card" title="Add as a card"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="m5 12 5 5 9-10"/></svg></button></span>`).join('') || (!(v && v.cards && v.cards.length) ? '<span class="sdash">No cards yet</span>' : '')}</div>`;
    if (x.type === 'text')
      return `<p class="stext" contenteditable="plaintext-only" data-edit="part" data-part="${esc(x.name)}">${esc(v || '')}</p>`;
    return `<ul class="spoints">${(v || []).map(t => `<li>${esc(t)}</li>`).join('') || '<li class="sdash">Nothing yet</li>'}</ul>`;
  };
  $('#seriesView').innerHTML =
    `<header class="shead"><div><small>Structured page</small><h1>${esc(p.name)}</h1></div><div class="smeta"><b>${p.chunks.length}</b><span>chunks</span></div><div class="sacts"><button class="btn" data-s="structure">Structure</button><button class="btn" data-s="rebuild">Rebuild from canvas</button></div></header>` +
    `<div class="sparts"><span>Each chunk:</span>${p.parts.map(x => `<span class="spart">${esc(x.name)} <i>${x.type}</i></span>`).join('')}${p.instr ? `<span class="sinstr" title="${esc(p.instr)}">“${esc(p.instr.slice(0, 90))}${p.instr.length > 90 ? '…' : ''}”</span>` : ''}</div>` +
    (p.busy
      ? `<div class="sbusy" role="status"><svg class="sprout" width="30" height="30" viewBox="0 0 34 34" aria-hidden="true"><path d="M17 32V16"/><path d="M17 20 8 11"/><path d="M17 17 27 8"/><circle cx="17" cy="13" r="4"/><circle cx="7" cy="9" r="3.5"/><circle cx="28" cy="7" r="3.5"/></svg><div><b>${esc(p.busy)}</b><small>0 characters</small></div></div>`
      : '') +
    (!p.chunks.length && !p.busy
      ? `<div class="sempty"><p>Nothing here yet. Build it from the canvas, add a chunk yourself, or ask Claude below.</p><div class="srowacts"><button class="btn pri" data-s="rebuild">Build from the canvas</button><button class="btn" data-s="addchunk">+ Add chunk</button><button class="btn" data-s="gaddpage">${SPARK}AI card</button></div></div>`
      : '') +
    (p.chunks.length
      ? `<div class="saddrow"><button class="btn" data-s="gaddpage" title="Add a card where Claude writes content for the whole page">${SPARK}AI card</button><button class="btn" data-s="addchunk">+ Add chunk</button></div>`
      : '') +
    (p.gens && p.gens.length
      ? `<section class="spgens" aria-label="AI cards for this page">${gensHTML(p.gens, 'page')}</section>`
      : '') +
    `<ol class="slist${p.layout === 'columns' ? ' cols' : ''}">` +
    p.chunks
      .map((c, i) => {
        const w = busyWork && busyWork.pid === p.id && busyWork.cid === c.id ? busyWork.what : null;
        return `<li class="srow${imgPart ? '' : ' noimg'}${w ? ' working' : ''}" data-sid="${c.id}"${w ? ' aria-busy="true"' : ''}>
   ${imgPart ? `<div class="simg">${w === 'draw' ? `<div class="simgload" role="status"><span class="spinner" aria-hidden="true"></span><span>Drawing…</span></div>` : ''}${c.parts[imgPart.name] ? `<img src="${esc(c.parts[imgPart.name])}" alt="${esc(imgPart.name)} for ${esc(c.title)}">` : `<button class="sdraw" data-s="draw" data-part="${esc(imgPart.name)}">Draw ${esc(imgPart.name.toLowerCase())}</button>`}<div class="simgacts">${c.parts[imgPart.name] ? `<button data-s="draw" data-part="${esc(imgPart.name)}">Redraw</button>` : ''}<button data-s="upload" data-part="${esc(imgPart.name)}">Upload</button></div></div>` : ''}
   <div class="snum">${String(i + 1).padStart(2, '0')}</div>
   <div class="sbody"><div class="stitle"><h2 contenteditable="plaintext-only" spellcheck="false" data-edit="title">${esc(c.title)}</h2></div>
    <p class="ssum" contenteditable="plaintext-only" data-edit="summary">${esc(c.summary)}</p>
    <div class="sgrid">${other.map(x => `<section class="scell"${x.type === 'cards' ? ` data-drop="${esc(x.name)}"` : ''}><h3>${esc(x.name)}</h3>${cell(c, x)}</section>`).join('')}</div>
    ${gensHTML(c.gens, 'chunk')}
    <div class="srowacts">${w === 'expand' ? `<button class="btn working" disabled><span class="spinner sm" aria-hidden="true"></span>Expanding…<small class="wcount" role="status"></small></button>` : '<button class="btn" data-s="expand">Expand</button>'}<button class="btn" data-s="gadd" title="Add a card where Claude writes content for this chunk">${SPARK}AI card</button>${cardsParts.length ? '<button class="btn" data-s="tocanvas" title="Add this chunk’s new ideas to the canvas">Add new ideas to canvas</button>' : ''}<button class="btn danger-o" data-s="del">Delete chunk</button></div>
   </div></li>`;
      })
      .join('') +
    `</ol>` +
    (p.chunks.length && cardsParts.length
      ? `<section class="sloose" data-drop="__pool"><h3>Cards not on this page (${loose.length})</h3><p class="shint">Drag cards into a chunk, or drop them here to take them off the page.</p><div class="stopics">${loose.map(n => dchip(n, null)).join('') || '<span class="sdash">Every card is on the page.</span>'}</div></section>`
      : '');
}
export function structDialog(p) {
  const isNew = !p;
  modal(`<h2>${isNew ? 'Create structured page' : 'Page structure'}</h2><p>Claude groups, categorizes and expands the canvas into chunks. Describe what each chunk should contain, one part per line. Parts with “illustration” get a drawing; parts with “cards” hold canvas cards.</p>
 <label class="field">Page name<input id="pgName" maxlength="40" value="${esc(p ? p.name : 'Structured page')}"></label>
 <label class="field">Parts in each chunk<textarea id="pgParts" rows="4">${esc(p ? p.parts.map(x => x.name).join('\n') : DEFAULT_PARTS)}</textarea></label>
 <label class="field">How many chunks<input id="pgCount" maxlength="24" value="${esc(p ? p.count : '7 to 10')}"></label>
 <label class="field">Layout<select id="pgLayout" class="apsel"><option value="rows"${p && p.layout === 'columns' ? '' : ' selected'}>Rows</option><option value="columns"${p && p.layout === 'columns' ? ' selected' : ''}>Columns</option></select></label>
 <label class="field">Instructions for structuring (optional)<textarea id="pgInstr" rows="3" placeholder="e.g. one chunk per video in a weekly series for new cat owners; core points are talking points">${esc(p ? p.instr : '')}</textarea></label>
 <div class="row">${p ? '<button class="btn left danger" data-p="del">Delete page</button>' : ''}<button class="btn" data-p="x">Cancel</button><button class="btn pri" data-p="ok">${isNew ? 'Create page' : 'Save and rebuild'}</button></div>`);
  $('#modal').onclick = ev => {
    const a = ev.target.closest('[data-p]')?.dataset.p;
    if (!a) return;
    if (a === 'x') return closeModal();
    if (a === 'del') {
      snapshot();
      S.pages = S.pages.filter(x => x !== p);
      S.page = 'main';
      save();
      closeModal();
      drawPages();
      render();
      return;
    }
    const parts = parseParts($('#pgParts').value);
    if (!parts.length) return toast('Add at least one part.');
    snapshot();
    const q = p || { id: uid(), kind: 'structured', chunks: [], created: Date.now() };
    Object.assign(q, {
      layout: $('#pgLayout').value,
      name: ($('#pgName').value.trim() || 'Structured page').slice(0, 40),
      parts,
      count: $('#pgCount').value.trim() || '7 to 10',
      instr: $('#pgInstr').value.trim(),
    });
    if (isNew) S.pages = [...(S.pages || []), q];
    S.page = q.id;
    save();
    closeModal();
    drawPages();
    buildStruct(q);
  };
}
function openCardMenu(btn, p, c, part, cardId) {
  closeCardMenu();
  const n = S.notes[cardId];
  if (!n) return;
  const m = document.createElement('div');
  m.id = 'cardMenu';
  m.setAttribute('role', 'menu');
  m.innerHTML = `<button role="menuitem" data-cm="post">Turn into a new post</button><button role="menuitem" data-cm="canvas">Show on canvas</button><button role="menuitem" data-cm="remove">Remove from this chunk</button>`;
  document.body.appendChild(m);
  const r = btn.getBoundingClientRect();
  m.style.top = Math.min(innerHeight - 150, r.bottom + 4) + 'px';
  m.style.left = Math.max(8, Math.min(innerWidth - 230, r.right - 220)) + 'px';
  m.querySelector('button').focus();
  m.onkeydown = e => {
    e.stopPropagation();
    if (e.key === 'Escape') {
      closeCardMenu();
      btn.focus();
    }
  };
  m.onclick = e => {
    const k = e.target.closest('[data-cm]')?.dataset.cm;
    if (!k) return;
    closeCardMenu();
    if (k === 'remove') {
      snapshot();
      const v = c.parts[part];
      if (v) v.cards = v.cards.filter(x => x !== cardId);
      save();
      drawStruct(p);
    }
    if (k === 'canvas') {
      setPage('main');
      setSel(null);
      select(cardId);
      requestAnimationFrame(() => {
        const r = stage.getBoundingClientRect();
        view.x = r.width / 2 - n.x * view.z;
        view.y = r.height / 2 - n.y * view.z;
        applyView();
      });
    }
    if (k === 'post') turnIntoPost(p, c, part, cardId);
  };
}
function closeCardMenu() {
  const m = $('#cardMenu');
  m && m.remove();
}
function turnIntoPost(p, c, part, cardId) {
  const n = S.notes[cardId];
  if (!n) return;
  snapshot();
  p.chunks.forEach(ch =>
    p.parts
      .filter(x => x.type === 'cards')
      .forEach(x => {
        const v = ch.parts[x.name];
        if (v) v.cards = v.cards.filter(k => k !== cardId);
      }),
  );
  const parts = {};
  p.parts.forEach(
    x =>
      (parts[x.name] =
        x.type === 'cards'
          ? { cards: [], extra: [] }
          : x.type === 'points'
            ? []
            : x.type === 'text'
              ? ''
              : null),
  );
  const cp =
    p.parts.find(x => x.name === part && x.type === 'cards') || p.parts.find(x => x.type === 'cards');
  if (cp) parts[cp.name].cards.push(cardId);
  const nc = { id: uid(), title: n.text.slice(0, 80), summary: `Spun out of “${c.title}”.`, parts };
  const i = p.chunks.indexOf(c);
  p.chunks.splice(i + 1, 0, nc);
  save();
  drawStruct(p);
  toast('New post created. Filling it in…');
  requestAnimationFrame(() => {
    const el = $(`#seriesView [data-sid="${nc.id}"]`);
    el && el.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
  });
  expandChunk(p, nc);
}
let dragCard = null;
let sv;

export function init() {
  $('#seriesView').addEventListener('click', async e => {
    const p = curPage();
    if (!p) return;
    const b = e.target.closest('[data-s]');
    if (!b || p.busy) return;
    const a = b.dataset.s,
      row = b.closest('[data-sid]'),
      c = row && p.chunks.find(x => x.id === row.dataset.sid);
    const redraw = () => curPage() === p && drawStruct(p);
    if (genAction(a, b, p, redraw)) return;
    if (a === 'gaddpage') return addGen(p, null, redraw);
    if (a === 'rebuild') {
      snapshot();
      return buildStruct(p);
    }
    if (a === 'structure') return structDialog(p);
    if (a === 'addchunk') {
      snapshot();
      const parts = {};
      p.parts.forEach(
        x =>
          (parts[x.name] =
            x.type === 'cards'
              ? { cards: [], extra: [] }
              : x.type === 'points'
                ? []
                : x.type === 'text'
                  ? ''
                  : null),
      );
      p.chunks.push({ id: uid(), title: 'New chunk', summary: 'Describe this chunk', parts });
      save();
      drawStruct(p);
      return;
    }
    if (!c) return;
    if (a === 'gadd') return addGen(p, c, redraw);
    if (a === 'expand') expandChunk(p, c);
    if (a === 'draw') illustrateChunk(p, c, b.dataset.part);
    if (a === 'upload') {
      const f = await pickFile('image/*');
      if (!f) return;
      try {
        snapshot();
        c.parts[b.dataset.part] = await readImage(f);
        save();
        drawStruct(p);
      } catch (err) {
        toast('Could not read that image.');
      }
    }
    if (a === 'del') {
      snapshot();
      p.chunks = p.chunks.filter(x => x !== c);
      save();
      drawStruct(p);
    }
    if (a === 'cmore') {
      openCardMenu(b, p, c, b.dataset.part, b.dataset.card);
      return;
    }
    if (a === 'cdel') {
      snapshot();
      const v = c.parts[b.dataset.part];
      if (v) v.cards = v.cards.filter(x => x !== b.dataset.card);
      save();
      drawStruct(p);
      return;
    }
    if (a === 'xadd') {
      const v = c.parts[b.dataset.part],
        e = v && v.extra.find(x => x.id === b.dataset.x);
      if (!e) return;
      snapshot();
      const root = Object.values(S.notes).find(n => n.root);
      let hub = Object.values(S.notes).find(n => n.cat && n.text === c.title);
      if (!hub && root) {
        hub = {
          id: uid(),
          x: root.x,
          y: root.y,
          text: c.title,
          parent: root.id,
          status: 'ok',
          att: [],
          kw: kwLocal(c.title),
          kwAuto: true,
          cat: true,
        };
        S.notes[hub.id] = hub;
        layout(root, [hub], 1);
      }
      const par = hub || root,
        k = {
          id: uid(),
          x: par.x,
          y: par.y,
          text: e.text,
          parent: par.id,
          status: 'ok',
          att: [],
          kw: kwLocal(e.text),
          kwAuto: true,
        };
      S.notes[k.id] = k;
      layout(par, [k], 0);
      v.extra = v.extra.filter(x => x !== e);
      v.cards.push(k.id);
      save();
      drawStruct(p);
      toast('Added to the canvas under “' + par.text.slice(0, 30) + '”.');
      return;
    }
    if (a === 'xdel') {
      snapshot();
      const v = c.parts[b.dataset.part];
      if (v) v.extra = v.extra.filter(x => x.id !== b.dataset.x);
      save();
      drawStruct(p);
    }
    if (a === 'tocanvas') {
      const root = Object.values(S.notes).find(n => n.root),
        parts = p.parts
          .filter(x => x.type === 'cards')
          .map(x => c.parts[x.name])
          .filter(Boolean),
        fresh = parts.flatMap(v => v.extra);
      if (!fresh.length || !root) return toast('This chunk has no new ideas to add.');
      snapshot();
      const hub = {
        id: uid(),
        x: root.x,
        y: root.y,
        text: c.title,
        parent: root.id,
        status: 'ok',
        att: [],
        kw: kwLocal(c.title),
        kwAuto: true,
        cat: true,
      };
      S.notes[hub.id] = hub;
      layout(root, [hub], 1);
      const kids = fresh.map(x => ({
        id: uid(),
        x: hub.x,
        y: hub.y,
        text: x.text,
        parent: hub.id,
        status: 'ok',
        att: [],
        kw: kwLocal(x.text),
        kwAuto: true,
      }));
      kids.forEach(k => (S.notes[k.id] = k));
      layout(hub, kids, 0);
      parts[0].cards.push(...kids.map(k => k.id));
      parts.forEach(v => (v.extra = []));
      save();
      drawStruct(p);
      toast(`Added ${kids.length} cards under a new “${c.title}” category on the canvas.`);
    }
  });
  addEventListener('pointerdown', e => {
    if ($('#cardMenu') && !e.target.closest('#cardMenu,[data-s=cmore]')) closeCardMenu();
  });
  sv = $('#seriesView');
  initGenInputs(curPage, () => {
    const p = curPage();
    if (p && p.chunks) drawStruct(p);
  });
  sv.addEventListener('dragstart', e => {
    const t = e.target.closest('[data-card]');
    if (!t) return;
    dragCard = t.dataset.card;
    e.dataTransfer.effectAllowed = 'move';
    try {
      e.dataTransfer.setData('text/plain', t.textContent);
    } catch (err) {}
    t.classList.add('dragging');
  });
  sv.addEventListener('dragend', e => {
    dragCard = null;
    sv.querySelectorAll('.dragging,.dropok').forEach(x => x.classList.remove('dragging', 'dropok'));
  });
  sv.addEventListener('dragover', e => {
    if (!dragCard) return;
    const z = e.target.closest('[data-drop]');
    if (!z) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    sv.querySelectorAll('.dropok').forEach(x => x !== z && x.classList.remove('dropok'));
    z.classList.add('dropok');
  });
  sv.addEventListener('dragleave', e => {
    const z = e.target.closest('[data-drop]');
    if (z && !z.contains(e.relatedTarget)) z.classList.remove('dropok');
  });
  sv.addEventListener('drop', e => {
    const z = e.target.closest('[data-drop]'),
      p = curPage();
    if (!z || !dragCard || !p) return;
    e.preventDefault();
    const id = dragCard;
    dragCard = null;
    snapshot();
    p.chunks.forEach(c =>
      p.parts
        .filter(x => x.type === 'cards')
        .forEach(x => {
          const v = c.parts[x.name];
          if (v) v.cards = v.cards.filter(k => k !== id);
        }),
    );
    if (z.dataset.drop !== '__pool') {
      const row = z.closest('[data-sid]'),
        c = row && p.chunks.find(x => x.id === row.dataset.sid);
      if (c) {
        const v = c.parts[z.dataset.drop] || (c.parts[z.dataset.drop] = { cards: [], extra: [] });
        v.cards.push(id);
      }
    }
    save();
    drawStruct(p);
  });
  $('#seriesView').addEventListener('focusout', e => {
    const t = e.target.closest('[data-edit]');
    if (!t) return;
    const p = curPage(),
      row = t.closest('[data-sid]'),
      c = p && row && p.chunks.find(x => x.id === row.dataset.sid);
    if (!c) return;
    const v = t.textContent.trim(),
      k = t.dataset.edit;
    if (k === 'part') {
      if (v !== (c.parts[t.dataset.part] || '')) {
        snapshot();
        c.parts[t.dataset.part] = v.slice(0, 1500);
        save();
      }
      return;
    }
    if (v && v !== c[k]) {
      snapshot();
      c[k] = v.slice(0, k === 'title' ? 80 : 300);
      save();
    }
  });
  $('#seriesView').addEventListener('keydown', e => {
    if (e.target.closest('[data-edit]')) {
      e.stopPropagation();
      if (e.key === 'Enter' && e.target.dataset.edit !== 'part') {
        e.preventDefault();
        e.target.blur();
      }
    }
  });
}
