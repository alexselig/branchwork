// Board brief: the brief editor, Enhance with text or images, and answerable questions.

import { sampler, b64Blob } from '../ai/ideas.js';
import { readImage, pickFiles, modal, closeModal } from '../board/attachments.js';
import { save } from '../board/boards.js';
import { cleanKw } from '../board/keywords.js';
import { IC, S, ctx, ideaP } from '../board/state.js';
import { snapshot } from '../board/tree.js';
import { render } from '../canvas/render.js';
import { $, esc } from '../core/dom.js';
import { needClaude } from '../services/host.js';
import { toast, setHealth, track } from '../ui/status.js';
import { fitTitle } from '../ui/topbar.js';

export const PEN =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4"/></svg>';
const SPK =
  '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/></svg>';
const IMG =
  '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/></svg>';
function briefText(d) {
  if (!d) return '';
  return [
    d.summary || '',
    ...d.sections.map(s => `${s.title} | ${s.points.join('; ')}`),
    ...d.questions
      .filter(q => q.q)
      .map(q => `Question | ${q.q}${q.a && q.a.trim() ? ` Answer | ${q.a.trim()}` : ' (unanswered)'}`),
  ]
    .filter(Boolean)
    .join('\n');
}
function parseBrief(txt) {
  const mo = String(txt).match(/\{[\s\S]*\}/);
  if (mo) {
    try {
      const j = JSON.parse(mo[0]);
      if (Array.isArray(j.sections))
        return {
          summary: String(j.summary || '').slice(0, 300),
          sections: j.sections
            .filter(s => s && s.title)
            .map(s => ({
              title: String(s.title).slice(0, 60),
              points: (Array.isArray(s.points) ? s.points : [s.points])
                .filter(p => typeof p === 'string' && p.trim())
                .map(p => p.trim().slice(0, 240)),
            }))
            .filter(s => s.points.length),
          questions: (j.questions || [])
            .filter(q => typeof q === 'string' && q.trim())
            .map(q => ({ q: q.trim().slice(0, 240), a: '' })),
        };
    } catch (e) {}
  }
  const d = { summary: '', sections: [], questions: [] };
  String(txt)
    .split('\n')
    .forEach(l => {
      const m = l.match(/^\s*([^|]{2,40})\|\s*(.+)$/);
      if (!m) return;
      const t = m[1].trim(),
        b = m[2].trim();
      if (/question/i.test(t))
        b.split(/(?<=\?)\s*/)
          .filter(x => x.trim())
          .forEach(q => d.questions.push({ q: q.trim(), a: '' }));
      else d.sections.push({ title: t, points: b.split(/;\s*/).filter(Boolean) });
    });
  return d.sections.length ? d : null;
}
async function enhance(kind, topic, text, images, onProgress) {
  const smp = await sampler();
  if (!smp) throw { code: 'offline' };
  const model = S.model || 'claude-haiku-5-5';
  const opts = {
    model,
    modelTier:
      { 'claude-haiku-5-5': 'quick', 'claude-sonnet-5-5': 'default', 'claude-opus-5-5': 'complex' }[model] ||
      'quick',
    cache: false,
    onText: ({ text }) => onProgress(text.length),
  };
  if (kind === 'images') {
    let ok = false;
    try {
      const l = await smp.limits();
      ok = !!(l && l.images);
    } catch (e) {}
    if (!ok) throw { code: 'no_images' };
    opts.images = images.map(b64Blob);
  }
  const p = `You are helping set up a brainstorming board.
Board topic: ${topic || '(not set)'}
Current brief, written by the person (it may include their answers to earlier questions):
${text || '(empty)'}

${kind === 'images' ? 'The attached images are reference material for this brainstorm. Work out what in them matters (subjects, materials, settings, users, style, problems shown) and fold it into the brief.' : 'Expand the brief so it gives the brainstorm clear direction.'}
Keep everything the person wrote, and treat their answers as settled facts. Anything you are guessing becomes an open question, not a fact.
Answer with only this JSON:
{"summary":"one sentence on what this brainstorm is for","sections":[{"title":"Goal","points":["..."]},{"title":"Audience","points":["..."]},{"title":"Constraints","points":["..."]},{"title":"Angles to explore","points":["..."]},{"title":"What a great idea looks like","points":["..."]}${kind === 'images' ? ',{"title":"From the images","points":["..."]}' : ''}],"questions":["..."]}
Use 2 to 5 points per section, each under 18 words. Ask 3 to 6 open questions the person can answer in a line. Leave out a section only when nothing fits.`;
  let r;
  try {
    r = await smp(p, opts);
    track(true);
  } catch (err) {
    if (err && err.code === 'not_granted') setHealth('down', 'Claude is not allowed for this page');
    else track(false, err);
    throw err;
  }
  const d = parseBrief(r.text || '');
  if (!d) throw { code: 'parse' };
  return d;
}
async function updateBrief(topic, d, answered) {
  const smp = await sampler();
  const merge = () => {
    const sec = {
      title: 'From your answers',
      points: answered.map(q => `${q.q.replace(/\?$/, '')}: ${q.a.trim()}`),
    };
    const ex = d.sections.find(s => s.title === 'From your answers');
    return {
      summary: d.summary,
      sections: ex
        ? d.sections.map(s => (s === ex ? { ...s, points: [...s.points, ...sec.points] } : s))
        : [...d.sections, sec],
    };
  };
  if (!smp) return { ...merge(), local: true };
  const model = S.model || 'claude-haiku-5-5';
  const p = `You are maintaining the brief for a brainstorming board.
Board topic: ${topic || '(not set)'}
Current brief:
Summary: ${d.summary || '(none)'}
${d.sections.map(s => `${s.title}:\n${s.points.map(x => '- ' + x).join('\n')}`).join('\n')}

The person answered these questions:
${answered.map(q => `Q: ${q.q}\nA: ${q.a.trim()}`).join('\n')}

Rewrite the brief so each answer is folded in as a settled fact, in the section where it belongs (add a section only if none fits). Remove or correct anything the answers contradict. Keep everything else. Do not ask any new questions.
Answer with only this JSON: {"summary":"...","sections":[{"title":"...","points":["..."]}]}
Use 2 to 6 points per section, each under 18 words.`;
  let r;
  try {
    r = await smp(p, {
      model,
      modelTier:
        { 'claude-haiku-5-5': 'quick', 'claude-sonnet-5-5': 'default', 'claude-opus-5-5': 'complex' }[
          model
        ] || 'quick',
      cache: false,
    });
    track(true);
  } catch (err) {
    if (err && err.code === 'not_granted') setHealth('down', 'Claude is not allowed for this page');
    else track(false, err);
    throw err;
  }
  const nd = parseBrief(r.text || '');
  if (!nd) throw { code: 'parse' };
  return { summary: nd.summary || d.summary, sections: nd.sections };
}
function briefEditor(el, store) {
  const updLabel = n => `Update brief with ${n} answer${n > 1 ? 's' : ''}`;
  el.innerHTML = `<div class="bview"></div><div class="thumbs"></div><div class="bbar"><button class="btn" data-e="text">${SPK} Enhance with text</button><button class="btn" data-e="images">${IMG} Enhance with images</button><button class="btn" data-e="undo" hidden>Undo</button><button class="btn" data-e="plain" hidden>Edit as plain text</button><span class="st" role="status"></span></div>`;
  const view = el.querySelector('.bview'),
    st = el.querySelector('.st'),
    bar = el.querySelector('.bbar');
  let prev = null,
    busy = false,
    editing = null,
    tSave = null;
  const grow = t => {
    t.style.height = 'auto';
    t.style.height = t.scrollHeight + 2 + 'px';
  };
  const draw = () => {
    if (!S) return;
    const d = store.doc();
    bar.querySelector('[data-e=plain]').hidden = !d;
    bar.querySelector('[data-e=undo]').hidden = !prev;
    el.querySelector('.thumbs').innerHTML = store
      .images()
      .map(src => `<img src="${esc(src)}" alt="Brief image">`)
      .join('');
    if (busy) return;
    if (!d) {
      view.className = 'bview plain';
      view.innerHTML = `<textarea class="btext" placeholder="${esc(store.placeholder)}" aria-label="Brief">${esc(store.text())}</textarea><p class="bhint">Write a few words or several pages, then use Enhance to turn it into a structured brief with questions to answer.</p>`;
      view.querySelector('textarea').oninput = e => store.setText(e.target.value);
      return;
    }
    view.className = 'bview cards';
    const ans = d.questions.filter(q => q.a && q.a.trim()).length;
    view.innerHTML =
      (d.summary || editing === 'sum'
        ? `<section class="bsum">${editing === 'sum' ? `<textarea data-sum rows="2">${esc(d.summary)}</textarea><button class="btn bdone" data-done>Done</button>` : `<p>${esc(d.summary)}</p><button class="bedit" data-edit="sum" aria-label="Edit summary">${PEN}</button>`}</section>`
        : '') +
      d.sections
        .map(
          (s, i) =>
            `<section class="bcard"><header><h4>${esc(s.title)}</h4>${editing === i ? '' : `<button class="bedit" data-edit="${i}" aria-label="Edit ${esc(s.title)}">${PEN}</button>`}</header>${editing === i ? `<textarea data-pts="${i}" rows="3" aria-label="${esc(s.title)}, one point per line">${esc(s.points.join('\n'))}</textarea><div class="brow"><span>One point per line</span><button class="btn bdone" data-done>Done</button></div>` : `<ul>${s.points.map(p => `<li>${esc(p)}</li>`).join('')}</ul>`}</section>`,
        )
        .join('') +
      `<section class="bqs"><header><h4>Open questions</h4><span class="bcount">${ans} of ${d.questions.length} answered</span></header><p class="bsub">Answer any you can, then update the brief. Answered questions move into the brief; the rest stay here.</p>` +
      d.questions
        .map(
          (q, i) =>
            `<div class="bq${q.a && q.a.trim() ? ' done' : ''}"><div class="bqq"><b>${i + 1}</b>${q.q ? `<p>${esc(q.q)}</p>` : `<input data-qq="${i}" placeholder="Write a question" aria-label="Question ${i + 1}">`}<button class="bx" data-qdel="${i}" aria-label="Remove question ${i + 1}">${IC.no.replace(/15/g, '12')}</button></div><textarea data-qa="${i}" rows="1" placeholder="Type your answer…" aria-label="Answer to question ${i + 1}">${esc(q.a || '')}</textarea></div>`,
        )
        .join('') +
      `<div class="bqfoot"><button class="btn bqadd" data-qadd>+ Add a question</button><button class="btn pri bupd" data-upd ${ans ? '' : 'hidden'}>${SPK} ${updLabel(ans)}</button></div></section>`;
    view.querySelectorAll('textarea').forEach(grow);
  };
  const commit = () => {
    const d = store.doc();
    clearTimeout(tSave);
    store.setDoc(d);
  };
  view.addEventListener('input', e => {
    const t = e.target,
      d = store.doc();
    if (!d) return;
    if (t.matches('[data-qa]')) {
      d.questions[+t.dataset.qa].a = t.value;
      grow(t);
      t.closest('.bq').classList.toggle('done', !!t.value.trim());
      const na = d.questions.filter(q => q.a && q.a.trim()).length;
      view.querySelector('.bcount').textContent = `${na} of ${d.questions.length} answered`;
      const ub = view.querySelector('[data-upd]');
      ub.hidden = !na;
      ub.lastChild.textContent = ' ' + updLabel(na);
      clearTimeout(tSave);
      tSave = setTimeout(commit, 300);
    }
    if (t.matches('[data-qq]')) {
      d.questions[+t.dataset.qq].q = t.value;
      clearTimeout(tSave);
      tSave = setTimeout(commit, 300);
    }
    if (t.matches('[data-pts]')) {
      d.sections[+t.dataset.pts].points = t.value
        .split('\n')
        .map(x => x.trim())
        .filter(Boolean);
      grow(t);
    }
    if (t.matches('[data-sum]')) {
      d.summary = t.value;
      grow(t);
    }
  });
  view.addEventListener('click', e => {
    const d = store.doc();
    if (!d) return;
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.edit != null) {
      editing = b.dataset.edit === 'sum' ? 'sum' : +b.dataset.edit;
      draw();
      const t = view.querySelector('[data-pts],[data-sum]');
      t && t.focus();
    } else if (b.matches('[data-done]')) {
      editing = null;
      d.sections = d.sections.filter(s => s.points.length);
      commit();
      draw();
    } else if (b.dataset.qdel != null) {
      d.questions.splice(+b.dataset.qdel, 1);
      commit();
      draw();
    } else if (b.matches('[data-upd]')) {
      runUpdate();
      return;
    } else if (b.matches('[data-qadd]')) {
      d.questions.push({ q: '', a: '' });
      commit();
      draw();
      const q = view.querySelectorAll('[data-qq]');
      q.length && q[q.length - 1].focus();
    }
  });
  view.addEventListener('focusout', e => {
    if (e.target.matches('[data-qq]') && !e.target.value.trim()) {
      const d = store.doc();
      const i = +e.target.dataset.qq;
      if (d && !d.questions[i].q) {
        setTimeout(() => {
          if (!view.contains(document.activeElement) || !document.activeElement.matches('[data-qq]')) {
            d.questions = d.questions.filter(q => q.q || q.a);
            commit();
            draw();
          }
        }, 0);
      }
    } else if (e.target.matches('[data-qq]')) {
      draw();
    }
  });
  const setBusy = (on, msg) => {
    busy = on;
    bar.querySelectorAll('button').forEach(x => (x.disabled = on));
    if (on) {
      view.className = 'bview cards';
      view.innerHTML = `<div class="bwriting"><svg class="sprout" width="34" height="34" viewBox="0 0 34 34" aria-hidden="true"><path d="M17 32V16"/><path d="M17 20 8 11"/><path d="M17 17 27 8"/><circle cx="17" cy="13" r="4"/><circle cx="7" cy="9" r="3.5"/><circle cx="28" cy="7" r="3.5"/></svg><div><b>${msg}</b><small>Folding your answers in…</small></div></div><div class="bskel"></div><div class="bskel"></div>`;
    }
  };
  async function runUpdate() {
    const d = store.doc();
    if (!d || busy) return;
    clearTimeout(tSave);
    const answered = d.questions.filter(q => q.q && q.a && q.a.trim());
    if (!answered.length) return;
    const before = { text: store.text(), doc: JSON.parse(JSON.stringify(d)) };
    setBusy(true, 'Updating your brief…');
    st.textContent = '';
    try {
      const nd = await updateBrief(store.topic(), d, answered);
      const keep = d.questions.filter(q => !(q.a && q.a.trim()));
      prev = before;
      store.setDoc({ summary: nd.summary, sections: nd.sections, questions: keep });
      st.textContent =
        (nd.local
          ? 'Answers added to the brief (offline). '
          : 'Brief updated with ' + answered.length + ' answer' + (answered.length > 1 ? 's' : '') + '. ') +
        (keep.length
          ? keep.length + ' question' + (keep.length > 1 ? 's' : '') + ' still open.'
          : 'All questions answered.');
    } catch (err) {
      st.textContent =
        err && err.code === 'rate_limited'
          ? 'Too many requests; try again shortly.'
          : err && err.code === 'parse'
            ? 'Claude’s answer could not be read. Try again.'
            : 'Could not update the brief. Your answers are kept; try again.';
    } finally {
      busy = false;
      editing = null;
      bar.querySelectorAll('button').forEach(x => (x.disabled = false));
      draw();
    }
  }
  bar.addEventListener('click', async e => {
    const b = e.target.closest('[data-e]');
    if (!b || busy) return;
    const kind = b.dataset.e;
    if (kind === 'undo') {
      if (prev) {
        store.restore(prev);
        prev = null;
        editing = null;
        st.textContent = '';
        draw();
      }
      return;
    }
    if (kind === 'plain') {
      prev = { text: store.text(), doc: JSON.parse(JSON.stringify(store.doc())) };
      store.setText(briefText(store.doc()));
      editing = null;
      draw();
      return;
    }
    let imgs = [];
    if (kind === 'images') {
      const fs = await pickFiles('image/*');
      if (!fs.length) return;
      try {
        imgs = await Promise.all(fs.slice(0, 4).map(readImage));
      } catch (err) {
        return toast('Could not read those images.');
      }
      store.addImages(imgs);
      draw();
    }
    const before = { text: store.text(), doc: store.doc() ? JSON.parse(JSON.stringify(store.doc())) : null };
    const src = store.doc() ? briefText(store.doc()) : store.text();
    busy = true;
    bar.querySelectorAll('button').forEach(x => (x.disabled = true));
    st.textContent = '';
    view.className = 'bview cards';
    view.innerHTML = `<div class="bwriting"><svg class="sprout" width="34" height="34" viewBox="0 0 34 34" aria-hidden="true"><path d="M17 32V16"/><path d="M17 20 8 11"/><path d="M17 17 27 8"/><circle cx="17" cy="13" r="4"/><circle cx="7" cy="9" r="3.5"/><circle cx="28" cy="7" r="3.5"/></svg><div><b>Writing your brief…</b><small>0 characters</small></div></div><div class="bskel"></div><div class="bskel"></div><div class="bskel short"></div>`;
    try {
      const d = await enhance(kind, store.topic(), src, imgs, n => {
        const s = view.querySelector('.bwriting small');
        if (s) s.textContent = n + ' characters';
      });
      prev = before;
      store.setDoc(d);
      st.textContent = 'Answer the questions, then update the brief with your answers.';
    } catch (err) {
      st.textContent =
        err && err.code === 'offline'
          ? 'Enhancing needs Claude; ' + needClaude() + '.'
          : err && err.code === 'no_images'
            ? 'Images were added; this model cannot read images here.'
            : err && err.code === 'bad_key'
              ? 'Your Anthropic API key was rejected. Check it in Settings.'
              : err && err.code === 'not_granted'
                ? 'Claude is not allowed for this page.'
                : err && err.code === 'rate_limited'
                  ? 'Too many requests; try again shortly.'
                  : err && err.code === 'parse'
                    ? 'Claude’s answer could not be read. Try again.'
                    : 'Could not enhance. Try again.';
    } finally {
      busy = false;
      editing = null;
      bar.querySelectorAll('button').forEach(x => (x.disabled = false));
      draw();
    }
  });
  draw();
  return { draw };
}
const rootNote = () => Object.values(S.notes).find(n => n.root);
export let drawerBrief;
export let stState = { text: '', doc: null };
export let startImgs = [];
export let startBrief;
export function addKw(n) {
  modal(
    `<h2>Add keyword</h2><p>Notes that share a keyword take its colour and group together on Regroup.</p><label class="field">Keyword<input id="kwIn" maxlength="24" list="kwList" placeholder="material"></label><datalist id="kwList">${Object.keys(
      ctx.counts,
    )
      .map(k => `<option value="${esc(k)}">`)
      .join(
        '',
      )}</datalist><div class="row"><button class="btn" data-k="x">Cancel</button><button class="btn pri" data-k="ok">Add</button></div>`,
  );
  const go = () => {
    const k = cleanKw([$('#kwIn').value])[0];
    if (k && !n.kw.includes(k)) {
      snapshot();
      n.kw = [...n.kw, k].slice(0, 4);
      n.kwAuto = false;
      save();
      render();
    }
    closeModal();
  };
  $('#kwIn').onkeydown = e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      go();
    }
  };
  $('#modal').onclick = e => {
    const m = e.target.closest('[data-k]')?.dataset.k;
    if (m === 'x') closeModal();
    if (m === 'ok') go();
  };
}

export function init() {
  drawerBrief = briefEditor($('#drawerBrief'), {
    placeholder: 'Audience, constraints, what a good idea looks like…',
    topic: () => S.topic,
    text: () => S.brief || '',
    doc: () => S.briefDoc || null,
    setText: v => {
      S.brief = v;
      S.briefDoc = null;
      save();
      fitTitle();
    },
    setDoc: d => {
      S.briefDoc = d;
      S.brief = briefText(d);
      for (const k in ideaP) delete ideaP[k];
      save();
      fitTitle();
    },
    restore: p => {
      S.brief = p.text;
      S.briefDoc = p.doc;
      save();
      fitTitle();
    },
    images: () => {
      const r = rootNote();
      return r ? r.att.filter(a => a.type === 'image').map(a => a.src) : [];
    },
    addImages: imgs => {
      const r = rootNote();
      if (r) {
        snapshot();
        imgs.forEach(src => r.att.push({ type: 'image', name: 'brief image', src }));
        save();
        render();
      }
    },
  });
  startBrief = briefEditor($('#startBrief'), {
    placeholder:
      "Who is it for, what problem are we solving, what's off the table, what does a great idea look like…",
    topic: () => $('#stTopic').value,
    text: () => stState.text,
    doc: () => stState.doc,
    setText: v => {
      stState.text = v;
      stState.doc = null;
    },
    setDoc: d => {
      stState.doc = d;
      stState.text = briefText(d);
    },
    restore: p => {
      stState = { text: p.text, doc: p.doc };
    },
    images: () => startImgs,
    addImages: imgs => startImgs.push(...imgs),
  });
}
