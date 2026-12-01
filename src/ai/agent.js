// Board agent: freeform instructions to Claude (regroup, add cards, write documents) and the documents it writes.

import { sampler } from './ideas.js';
import { modal, closeModal } from '../board/attachments.js';
import { save } from '../board/boards.js';
import { cleanKw, kwLocal } from '../board/keywords.js';
import { IC, S, undo, redo } from '../board/state.js';
import { snapshot, restore, layout } from '../board/tree.js';
import { chooseAnchors, render } from '../canvas/render.js';
import { $, esc, uid } from '../core/dom.js';
import { runLayout } from '../layout/optimizer.js';
import { curPage } from '../pages/pages.js';
import { iterateStruct } from '../pages/structured.js';
import { needClaude, capF, hostUse } from '../services/host.js';
import { dcall, driveErr, driveFolder } from '../services/storage.js';
import { track } from '../ui/status.js';
import { glideFit } from '../ui/topbar.js';

let agentBusy = null;
const mdEsc = t =>
  esc(t)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*(?!\s)(.+?)\*/g, '$1<em>$2</em>');
function mdRender(md) {
  const out = [];
  let list = null;
  const flush = () => {
    if (list) {
      out.push(`<${list.t}>${list.items.map(i => `<li>${mdEsc(i)}</li>`).join('')}</${list.t}>`);
      list = null;
    }
  };
  String(md)
    .split('\n')
    .forEach(l => {
      let m;
      if ((m = l.match(/^(#{1,4})\s+(.*)/))) {
        flush();
        const h = Math.min(4, m[1].length + 1);
        out.push(`<h${h}>${mdEsc(m[2])}</h${h}>`);
      } else if ((m = l.match(/^\s*[-*•]\s+(.*)/))) {
        if (!list || list.t !== 'ul') {
          flush();
          list = { t: 'ul', items: [] };
        }
        list.items.push(m[1]);
      } else if ((m = l.match(/^\s*\d+[.)]\s+(.*)/))) {
        if (!list || list.t !== 'ol') {
          flush();
          list = { t: 'ol', items: [] };
        }
        list.items.push(m[1]);
      } else if (!l.trim()) {
        flush();
      } else {
        flush();
        out.push(`<p>${mdEsc(l)}</p>`);
      }
    });
  flush();
  return out.join('');
}
function boardContext() {
  const ok = Object.values(S.notes).filter(n => n.status === 'ok'),
    ref = {},
    back = {};
  ok.forEach((n, i) => {
    const r = n.root ? 'c0' : 'c' + (i + 1);
    ref[n.id] = r;
    back[r] = n.id;
  });
  const secOfId = {};
  (S.sections || []).forEach(s => (s.ids || []).forEach(id => (secOfId[id] = s.key || '(unnamed)')));
  const lines = ok.map(
    n =>
      `${ref[n.id]} | ${n.text.replace(/\s+/g, ' ').slice(0, 160)}${n.root ? ' | TOPIC CARD' : ''}${n.cat ? ' | category hub' : ''} | keywords: ${(n.kw || []).join(', ') || '-'} | parent: ${(n.parent && ref[n.parent]) || '-'} | group: ${secOfId[n.id] || '-'}`,
  );
  return { ref, back, text: lines.join('\n'), count: ok.length };
}
async function runAgent(instr) {
  const sp = curPage();
  if (sp) return iterateStruct(sp, instr);
  const smp = await sampler();
  if (!smp)
    return showAgent({
      reply: 'Claude isn’t available here. ' + capF(needClaude()) + ' to give it instructions.',
      error: true,
    });
  const ctx = boardContext();
  const p = `You are the board agent inside Branchwork, a sticky-note brainstorming canvas. The person gives you an instruction about their board; carry it out by returning actions.

Board topic: ${S.topic || '(none)'}
${S.brief ? `Brief:\n${S.brief.slice(0, 5000)}\n` : ''}
Cards (${ctx.count}), one per line: ref | text | keywords | parent | group
${ctx.text.slice(0, 60000)}

Instruction: ${instr}

Actions you can return:
- {"type":"group","replace":true|false,"groups":[{"name":"1 to 3 words","cards":["c3","c7"]}]} to arrange cards into named groups. replace:true removes the existing groups first. Never name a group "other", "misc" or "general".
- {"type":"add","parent":"c4" or "c0" for the topic card,"cards":[{"text":"one short sentence or phrase","keywords":["one or two"]}]} to add new idea cards.
- {"type":"edit","card":"c5","text":"new text"} to rewrite a card.
- {"type":"document","title":"...","markdown":"..."} to write a document from the board (use # headings, - bullets, **bold**).
Use only refs that exist. Do exactly what was asked, nothing more.
Answer with only this JSON: {"reply":"one or two sentences telling the person what you did","actions":[...]}`;
  const model = S.model || 'claude-haiku-5-5';
  agentBusy = new AbortController();
  showAgent({ busy: true, instr });
  let r;
  try {
    r = await smp(p, {
      model,
      modelTier:
        { 'claude-haiku-5-5': 'quick', 'claude-sonnet-5-5': 'default', 'claude-opus-5-5': 'complex' }[
          model
        ] || 'default',
      cache: false,
      signal: agentBusy.signal,
      onText: ({ text }) => {
        const s = $('#agentOut .aw small');
        if (s) s.textContent = text.length + ' characters';
      },
    });
    track(true);
  } catch (e) {
    agentBusy = null;
    if (e && e.code !== 'not_granted') track(false, e);
    return showAgent({
      reply:
        (e && e.name === 'AbortError') || (e && e.code === 'cancelled')
          ? 'Stopped.'
          : e && e.code === 'rate_limited'
            ? 'Too many requests just now. Try again shortly.'
            : 'Claude couldn’t finish that. Try again or rephrase.',
      error: true,
    });
  }
  agentBusy = null;
  let j = null;
  try {
    j = JSON.parse((String(r.text || '').match(/\{[\s\S]*\}/) || ['{}'])[0]);
  } catch (e) {}
  if (!j || !Array.isArray(j.actions))
    return showAgent({
      reply: 'Claude’s answer couldn’t be read. Try rephrasing the instruction.',
      error: true,
    });
  await applyAgent(j, ctx, instr);
}
async function applyAgent(j, ctx, instr) {
  const id = r => ctx.back[String(r || '').trim()];
  snapshot();
  const done = [],
    docs = [];
  let regroup = false,
    added = 0,
    edited = 0;
  for (const a of j.actions) {
    if (!a || !a.type) continue;
    if (a.type === 'group' && Array.isArray(a.groups)) {
      const vague = /^(other|others|misc|miscellaneous|general|various)$/i;
      const gs = a.groups
        .map(g => ({
          name:
            cleanKw([String(g.name || '')])[0] ||
            String(g.name || '')
              .toLowerCase()
              .slice(0, 24),
          ids: [
            ...new Set(
              (g.cards || []).map(id).filter(x => x && S.notes[x] && !S.notes[x].root && !S.notes[x].cat),
            ),
          ],
        }))
        .filter(g => g.name && !vague.test(g.name) && g.ids.length);
      if (!gs.length) continue;
      const taken = new Set(gs.flatMap(g => g.ids));
      S.sections = a.replace
        ? []
        : (S.sections || [])
            .map(s => ({ ...s, ids: (s.ids || []).filter(i => !taken.has(i)) }))
            .filter(s => s.ids.length);
      gs.forEach(g => {
        g.ids.forEach(i => {
          const n = S.notes[i];
          if (!n.kw.includes(g.name)) {
            n.kw = [g.name, ...n.kw].slice(0, 4);
            n.kwAuto = false;
          }
        });
        S.sections.push({ key: g.name, scope: 'root', ids: g.ids, n: g.ids.length });
      });
      regroup = true;
      done.push(`${gs.length} group${gs.length > 1 ? 's' : ''}`);
    }
    if (a.type === 'add' && Array.isArray(a.cards)) {
      const par = S.notes[id(a.parent)] || Object.values(S.notes).find(n => n.root);
      if (!par) continue;
      const now = Date.now(),
        kids = a.cards
          .filter(c => c && typeof c.text === 'string' && c.text.trim())
          .slice(0, 40)
          .map(c => {
            const k = {
              id: uid(),
              x: par.x,
              y: par.y,
              text: c.text.trim().slice(0, 200),
              kw: cleanKw(c.keywords || []).slice(0, 2),
              kwAuto: true,
              parent: par.id,
              status: 'ok',
              att: [],
              _born: now,
            };
            if (!k.kw.length) k.kw = kwLocal(k.text);
            S.notes[k.id] = k;
            return k;
          });
      layout(par, kids, 0);
      added += kids.length;
    }
    if (a.type === 'edit') {
      const n = S.notes[id(a.card)];
      if (n && typeof a.text === 'string' && a.text.trim()) {
        n.text = a.text.trim().slice(0, 240);
        edited++;
      }
    }
    if (a.type === 'document' && a.markdown) {
      docs.push({
        id: uid(),
        title: String(a.title || 'Document').slice(0, 120),
        markdown: String(a.markdown).slice(0, 100000),
        created: Date.now(),
        prompt: instr,
      });
    }
  }
  if (added) done.push(`${added} new card${added > 1 ? 's' : ''}`);
  if (edited) done.push(`${edited} card${edited > 1 ? 's' : ''} rewritten`);
  if (docs.length) {
    S.docs = [...(S.docs || []), ...docs];
    done.push(`${docs.length} document${docs.length > 1 ? 's' : ''}`);
  }
  save();
  render();
  if (regroup || added) {
    render();
    await runLayout(S.sections || [], !regroup);
    render();
    chooseAnchors();
    render();
    glideFit();
  }
  save();
  drawDocs();
  showAgent({ reply: String(j.reply || 'Done.').slice(0, 400), done, docs, undo: true });
  if (docs.length) openDoc(docs[docs.length - 1].id);
}
export function showAgent(o) {
  const box = $('#agentOut');
  box.hidden = false;
  agentEl.classList.add('open');
  $('#agentFab').setAttribute('aria-expanded', 'true');
  if (o.busy) {
    box.innerHTML = `<div class="aw"><svg class="sprout" width="28" height="28" viewBox="0 0 34 34" aria-hidden="true"><path d="M17 32V16"/><path d="M17 20 8 11"/><path d="M17 17 27 8"/><circle cx="17" cy="13" r="4"/><circle cx="7" cy="9" r="3.5"/><circle cx="28" cy="7" r="3.5"/></svg><div><b>Working on it…</b><small>0 characters</small></div><button class="btn" data-ag="stop">Stop</button></div>`;
    return;
  }
  box.innerHTML = `<div class="ar${o.error ? ' err' : ''}"><p>${esc(o.reply)}</p>${o.done && o.done.length ? `<p class="adone">${esc(o.done.join(' · '))}</p>` : ''}<div class="aacts">${(o.docs || []).map(d => `<button class="btn" data-doc="${d.id}">Open “${esc(d.title.slice(0, 40))}”</button>`).join('')}${o.undo ? '<button class="btn" data-ag="undo">Undo</button>' : ''}<button class="btn" data-ag="close">Close</button></div></div>`;
}
function openDoc(docId) {
  const d = (S.docs || []).find(x => x.id === docId);
  if (!d) return;
  modal(
    `<div class="dochead"><h2>${esc(d.title)}</h2><button class="ib" data-d="x" aria-label="Close document">${IC.no}</button></div><div class="docbody">${mdRender(d.markdown)}</div><div class="row"><button class="btn left danger" data-d="del">Delete</button><button class="btn" data-d="copy">Copy</button><button class="btn" data-d="md">Download .md</button><button class="btn pri" data-d="drive">Save to Google Docs</button></div><p class="docst" role="status"></p>`,
    'doc',
  );
  $('#modal').onclick = async e => {
    const a = e.target.closest('[data-d]')?.dataset.d;
    if (!a) return;
    const st = $('#modal .docst');
    if (a === 'x') return closeModal();
    if (a === 'del') {
      S.docs = S.docs.filter(x => x.id !== docId);
      save();
      drawDocs();
      return closeModal();
    }
    if (a === 'copy') {
      try {
        await navigator.clipboard.writeText(d.markdown);
        st.textContent = 'Copied as Markdown.';
      } catch (err) {
        st.textContent = 'Copy isn’t allowed in this view.';
      }
    }
    if (a === 'md') {
      const dl = await hostUse('downloads').catch(() => null);
      if (!dl) {
        st.textContent = 'Downloads aren’t available here; use Copy.';
        return;
      }
      try {
        await dl.save({
          filename: d.title.replace(/[\\/:*?"<>|]/g, ' ').slice(0, 80) + '.md',
          data: d.markdown,
        });
        st.textContent = 'Downloaded.';
      } catch (err) {
        st.textContent = 'Download was cancelled.';
      }
    }
    if (a === 'drive') {
      st.textContent = 'Saving to Google Docs…';
      try {
        const folder = await driveFolder();
        let r;
        try {
          r = await dcall('create_file', {
            title: d.title,
            parentId: folder,
            textContent: d.markdown,
            contentMimeType: 'text/markdown',
          });
        } catch (err) {
          if (err && err.code === 'tool_error')
            r = await dcall('create_file', {
              title: d.title,
              parentId: folder,
              textContent: d.markdown,
              contentMimeType: 'text/plain',
            });
          else throw err;
        }
        const url = r && r.viewUrl;
        st.innerHTML =
          url && /^https:\/\//.test(url)
            ? `Saved. <a href="${esc(url)}" target="_blank" rel="noopener">Open in Google Docs</a>`
            : 'Saved to your Branchwork folder in Google Drive.';
      } catch (err) {
        st.textContent = driveErr(err);
      }
    }
  };
}
export function drawDocs() {
  const b = $('#agentDocs'),
    n = (S.docs || []).length;
  b.hidden = !n;
  b.textContent = n + ' doc' + (n > 1 ? 's' : '');
  $('#agentFab').classList.toggle('has', !!n);
  $('#agentFab').title = n ? `Ask Claude (/) · ${n} document${n > 1 ? 's' : ''}` : 'Ask Claude (/)';
}
let agentEl;
const openAgent = () => {
  agentEl.classList.add('open');
  $('#agentFab').setAttribute('aria-expanded', 'true');
  $('#agentIn').focus();
};
const closeAgent = () => {
  agentEl.classList.remove('open');
  $('#agentFab').setAttribute('aria-expanded', 'false');
  $('#agentFab').focus();
};

export function init() {
  agentEl = $('#agent');
  $('#agentFab').addEventListener('click', openAgent);
  $('#agentX').addEventListener('click', closeAgent);
  $('#agentForm').addEventListener('submit', e => {
    e.preventDefault();
    const t = $('#agentIn').value.trim();
    if (!t || agentBusy) return;
    $('#agentIn').value = '';
    runAgent(t);
  });
  $('#agentIn').addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Escape') {
      $('#agentOut').hidden = true;
      closeAgent();
    }
  });
  $('#agentOut').addEventListener('click', e => {
    const d = e.target.closest('[data-doc]');
    if (d) return openDoc(d.dataset.doc);
    const a = e.target.closest('[data-ag]')?.dataset.ag;
    if (a === 'stop' && agentBusy) agentBusy.abort();
    if (a === 'undo') {
      restore(undo, redo);
      $('#agentOut').hidden = true;
    }
    if (a === 'close') {
      $('#agentOut').hidden = true;
      closeAgent();
    }
  });
  $('#agentDocs').addEventListener('click', () => {
    const ds = S.docs || [];
    if (ds.length === 1) return openDoc(ds[0].id);
    showAgent({ reply: 'Documents on this board:', docs: ds });
  });
  addEventListener('keydown', e => {
    if (
      e.key === '/' &&
      !/INPUT|TEXTAREA/.test(e.target.tagName) &&
      !e.target.isContentEditable &&
      $('#scrim').hidden
    ) {
      e.preventDefault();
      openAgent();
    }
  });
}
