// Add page: a blank page or one designed from a prompt, with suggested prompts.

import { sampler } from '../ai/ideas.js';
import { modal, closeModal } from '../board/attachments.js';
import { save } from '../board/boards.js';
import { S } from '../board/state.js';
import { snapshot } from '../board/tree.js';
import { $, esc, uid } from '../core/dom.js';
import { drawPages, cardRefs } from './pages.js';
import { DEFAULT_PARTS, partType, parseParts, applyChunks, askAI, pj, ctxHead } from './structured.js';
import { toast, track } from '../ui/status.js';

const FALLBACK_SUGG = t => [
  `Create a page with seven columns of series about ${t || 'this topic'}, each series mapped out in more detail in grouped chunks`,
  `Group everything into 8 themes, each with core points, an illustration and its brainstorm cards`,
  `Turn this into a content plan: one chunk per week with a hook, talking points and supporting cards`,
];
export function addPageDialog() {
  modal(`<h2>Add page</h2><p>Start a blank page, or describe the page and Claude will structure your canvas into it.</p>
 <div class="apchoice" role="radiogroup" aria-label="Page type"><button class="btn on" data-ap="prompt" role="radio" aria-checked="true">From a prompt</button><button class="btn" data-ap="blank" role="radio" aria-checked="false">Blank page</button></div>
 <div id="apPrompt"><label class="field">What should the page be?<textarea id="apText" rows="3" placeholder="e.g. a page with seven columns of series, each mapped out in grouped chunks"></textarea></label>
 <div class="apsugg"><span>Suggestions</span><div id="apSugg" aria-busy="true"><div class="apload" role="status"><span class="spinner" aria-hidden="true"></span><span class="vh">Loading suggested prompts</span></div></div></div></div>
 <div id="apBlank" hidden><label class="field">Page name<input id="apName" maxlength="40" value="New page"></label><label class="field">Parts in each chunk<textarea id="apParts" rows="3">${esc(DEFAULT_PARTS)}</textarea></label><label class="field">Layout<select id="apLayout" class="apsel"><option value="rows">Rows</option><option value="columns">Columns</option></select></label></div>
 <div class="row"><button class="btn" data-ap="x">Cancel</button><button class="btn pri" data-ap="go">Create page</button></div>`);
  let mode = 'prompt';
  const drawSugg = list => {
    const box = $('#apSugg');
    if (!box) return;
    box.removeAttribute('aria-busy');
    box.innerHTML = list.map(t => `<button class="apsg" data-sg="${esc(t)}">${esc(t)}</button>`).join('');
  };
  (async () => {
    const smp = await sampler();
    if (!smp) return drawSugg(FALLBACK_SUGG(S.topic));
    const cr = cardRefs();
    try {
      const r = await smp(
        `${ctxHead()}
Cards (${cr.count}): ${cr.list
          .split('\n')
          .slice(0, 80)
          .map(l => l.split(' | ')[1])
          .join('; ')
          .slice(0, 6000)}

Suggest 3 different prompts the person could use to turn this brainstorm into a structured page (for example columns of series, themes with talking points and illustrations, or a plan by week). Make them specific to this topic and brief, one sentence each, written as instructions.
Answer with only JSON: {"suggestions":["...","...","..."]}`,
        { model: S.model || 'claude-haiku-5-5', modelTier: 'quick', cache: false },
      );
      track(true);
      const j = pj(r.text);
      drawSugg(
        j && Array.isArray(j.suggestions) && j.suggestions.length
          ? j.suggestions.filter(x => typeof x === 'string').slice(0, 3)
          : FALLBACK_SUGG(S.topic),
      );
    } catch (e) {
      track(false, e);
      drawSugg(FALLBACK_SUGG(S.topic));
    }
  })();
  $('#apText').onkeydown = e => e.stopPropagation();
  $('#modal').onclick = ev => {
    const sg = ev.target.closest('[data-sg]');
    if (sg) {
      $('#apText').value = sg.dataset.sg;
      $('#apText').focus();
      return;
    }
    const a = ev.target.closest('[data-ap]')?.dataset.ap;
    if (!a) return;
    if (a === 'x') return closeModal();
    if (a === 'prompt' || a === 'blank') {
      mode = a;
      $('#apPrompt').hidden = a !== 'prompt';
      $('#apBlank').hidden = a !== 'blank';
      $('#modal')
        .querySelectorAll('.apchoice .btn')
        .forEach(b => {
          const on = b.dataset.ap === a;
          b.classList.toggle('on', on);
          b.setAttribute('aria-checked', String(on));
        });
      return;
    }
    if (a === 'go') {
      if (mode === 'blank') {
        const parts = parseParts($('#apParts').value);
        if (!parts.length) return toast('Add at least one part.');
        snapshot();
        const p = {
          id: uid(),
          kind: 'structured',
          name: ($('#apName').value.trim() || 'New page').slice(0, 40),
          parts,
          layout: $('#apLayout').value,
          count: '7 to 10',
          instr: '',
          chunks: [],
          created: Date.now(),
        };
        S.pages = [...(S.pages || []), p];
        S.page = p.id;
        save();
        closeModal();
        drawPages();
        return;
      }
      const t = $('#apText').value.trim();
      if (!t) {
        $('#apText').focus();
        return toast('Describe the page, or pick a suggestion.');
      }
      snapshot();
      const p = {
        id: uid(),
        kind: 'structured',
        name: 'New page',
        parts: parseParts(DEFAULT_PARTS),
        layout: 'rows',
        count: 'as the prompt says',
        instr: t,
        chunks: [],
        created: Date.now(),
      };
      S.pages = [...(S.pages || []), p];
      S.page = p.id;
      save();
      closeModal();
      drawPages();
      designPage(p, t);
    }
  };
}
async function designPage(p, prompt) {
  const cr = cardRefs();
  const txt = await askAI(
    p,
    `The person wants a new page made from their brainstorm canvas.
Request: ${prompt}
${ctxHead()}
Cards on the canvas: ref | text | group
${cr.list.slice(0, 60000)}

Design the page and fill it:
- page.name: 1 to 4 words
- page.layout: "columns" if the request asks for columns or side-by-side series, otherwise "rows"
- page.parts: the 2 to 5 parts every chunk has, each {"name":"...","type":"points|cards|text|image"}. Use "cards" for a part that holds canvas cards, "image" only when illustrations or visuals are wanted.
- chunks: as many as the request asks for (otherwise 7 to 10). Each has a short title, a one-sentence summary and parts keyed by part name: points → array of 3 to 5 strings; cards → {"cards":["c3"],"new":["new idea"]} using each card ref at most once across the page; text → a short paragraph; image → leave out.
Group, categorize and expand the canvas content; use as many existing cards as genuinely fit.
Answer with only JSON: {"reply":"one sentence on what you made","page":{"name":"...","layout":"rows","parts":[{"name":"...","type":"points"}]},"chunks":[{"title":"...","summary":"...","parts":{}}]}`,
    'Designing your page…',
  );
  const j = pj(txt);
  if (j && j.page && Array.isArray(j.page.parts) && j.page.parts.length) {
    p.name = String(j.page.name || p.name).slice(0, 40);
    p.layout = j.page.layout === 'columns' ? 'columns' : 'rows';
    p.parts = j.page.parts
      .filter(x => x && x.name)
      .slice(0, 6)
      .map(x => ({
        name: String(x.name).slice(0, 40),
        type: ['points', 'cards', 'text', 'image'].includes(x.type) ? x.type : partType(x.name),
      }));
  }
  if (j && applyChunks(p, j, cr)) {
    save();
    toast(String(j.reply || `${p.chunks.length} chunks created.`).slice(0, 160));
  } else if (txt) toast('Claude’s answer couldn’t be read. Use Rebuild on the page.');
  drawPages();
}
