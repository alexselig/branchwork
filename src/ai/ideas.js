// Idea suggestions: builds the prompt for a selected card, asks Claude (or offline templates), and queues requests.

import { save } from '../board/boards.js';
import { cleanKw, kwLocal, stats } from '../board/keywords.js';
import { ASK, S, sel, ctx, loading, tok, ideaP } from '../board/state.js';
import { snapshot, kids, path, addTents } from '../board/tree.js';
import { render } from '../canvas/render.js';
import { sleep } from '../core/dom.js';
import { hostUse } from '../services/host.js';
import { toast, setHealth, setStatus, track } from '../ui/status.js';

export function sampler() {
  if (!sampler.p) sampler.p = hostUse('sample').catch(() => null);
  return sampler.p;
}
function attSummary(a) {
  if (a.type === 'image') return 'an image' + (a.name ? ` (${a.name})` : '');
  if (a.type === 'diagram') return 'a diagram: ' + a.nodes.join(' → ');
  if (a.type === 'chart')
    return `a chart "${a.title || 'untitled'}": ` + a.rows.map(r => `${r.label} ${r.value}`).join(', ');
  return `a file "${a.name}"` + (a.excerpt ? `, beginning:\n${a.excerpt.slice(0, 1500)}` : '');
}
function prompt(n) {
  const p = path(n),
    near = new Set();
  kids(n.id).forEach(k => near.add(k.text));
  if (n.parent) kids(n.parent).forEach(k => near.add(k.text));
  const board = Object.values(S.notes)
    .filter(o => o.status === 'ok')
    .map(o => o.text)
    .slice(0, 60);
  const rej = [...(S.rejected[n.id] || []), ...Object.values(S.rejected).flat()].slice(-40);
  const atts = p.flatMap(x => x.att.map(a => `- on "${x.text}": ${attSummary(a)}`));
  stats();
  const kws = Object.entries(ctx.counts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 40)
    .map(([k, c]) => `${k} (${c})`);
  return `You are brainstorming on a sticky-note board.
Board topic: ${S.topic || '(none)'}
${S.brief ? `Brief:\n${S.brief.slice(0, 6000)}\n` : ''}
Path from the starting note to the selected note: ${p.map(x => `"${x.text}"`).join(' > ')}
Selected note: "${n.text}"
${atts.length ? `Attachments that add context:\n${atts.join('\n')}\n` : ''}Already on the board (do not repeat): ${[...new Set([...near, ...board])].map(t => `"${t}"`).join(', ') || 'none'}
Dismissed ideas (avoid these and close variants): ${[...new Set(rej)].map(t => `"${t}"`).join(', ') || 'none'}

Keywords already used on the board, with counts: ${kws.join(', ') || 'none'}

Suggest ${ASK} new sticky notes that branch from the selected note and serve the board topic. Vary the angle: variations, adjacent products or ideas, materials, audiences, settings, opposites. Each must be one short phrase or sentence, at most 12 words, no numbering, no trailing period.
Give each idea 1 or 2 keywords: lowercase facets of one or two words, such as material, audience, function, setting or form. The first keyword is the group the idea belongs in. Never use words from the board topic. Reuse an existing board keyword whenever it fits, so related ideas group together.
Also give 1 or 2 keywords for the selected note itself, on the same rules.
Answer with only this JSON: {"selected_keywords":["..."],"ideas":[{"text":"...","keywords":["..."]}]}`;
}
function offline(n) {
  const t = n.text.replace(/\.$/, ''),
    l = t.charAt(0).toLowerCase() + t.slice(1);
  const tpl = [
    `Mini ${l}`,
    `${t} for small apartments`,
    `DIY ${l} kit`,
    `Eco-friendly ${l}`,
    `${t} with built-in toy`,
    `Wall-mounted ${l}`,
    `${t} subscription box`,
    `Outdoor ${l}`,
    `${t} for seniors`,
    `Modular ${l}`,
    `Travel-size ${l}`,
    `Premium ${l}`,
  ];
  return tpl
    .sort(() => Math.random() - 0.5)
    .slice(0, ASK)
    .map(text => ({ text }));
}
export function b64Blob(d) {
  const [h, b] = d.split(',');
  const bin = atob(b),
    u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return new Blob([u], { type: h.slice(5, h.indexOf(';')) });
}
export async function fetchIdeas(n) {
  const smp = await sampler();
  const have = new Set(Object.values(S.notes).map(o => o.text.toLowerCase()));
  const rej = new Set((S.rejected[n.id] || []).map(t => t.toLowerCase()));
  const clean = (a, self) => {
    const seen = new Set(),
      ideas = [];
    for (const it of a || []) {
      const o = typeof it === 'string' ? { text: it } : it;
      if (!o || typeof o.text !== 'string') continue;
      const t = o.text
          .trim()
          .replace(/^[-•\d.)\s]+/, '')
          .replace(/\.$/, '')
          .slice(0, 110),
        l = t.toLowerCase();
      if (!t || have.has(l) || rej.has(l) || seen.has(l)) continue;
      seen.add(l);
      ideas.push({
        text: t,
        kw:
          Array.isArray(o.keywords) && o.keywords.length
            ? cleanKw(o.keywords.filter(k => typeof k === 'string')).slice(0, 2)
            : kwLocal(t),
      });
    }
    return {
      ideas,
      self: Array.isArray(self) ? cleanKw(self.filter(k => typeof k === 'string')).slice(0, 2) : null,
    };
  };
  if (!smp) return clean(offline(n));
  const model = S.model || 'claude-haiku-5-5',
    opts = {
      model,
      modelTier:
        { 'claude-haiku-5-5': 'quick', 'claude-sonnet-5-5': 'default', 'claude-opus-5-5': 'complex' }[
          model
        ] || 'quick',
    };
  const imgs = path(n)
    .flatMap(x => x.att)
    .filter(a => a.type === 'image')
    .slice(-2);
  if (imgs.length) {
    try {
      const lim = await smp.limits();
      if (lim && lim.images) opts.images = imgs.map(a => b64Blob(a.src));
    } catch (e) {}
  }
  try {
    let r;
    try {
      r = await smp(prompt(n), opts);
      track(true);
    } catch (err) {
      if (err && err.code !== 'not_granted') track(false, err);
      throw err;
    }
    const txt = String(r.text || '');
    if (r.modelApplied && r.modelApplied !== model && !fetchIdeas.warned) {
      fetchIdeas.warned = true;
      toast('That model is not available here; using ' + String(r.modelApplied) + ' instead.');
    }
    const _t = txt,
      mo = txt.match(/\{[\s\S]*\}/);
    if (mo) {
      try {
        const j = JSON.parse(mo[0]);
        if (Array.isArray(j.ideas)) return clean(j.ideas, j.selected_keywords);
      } catch (e) {}
    }
    const ma = txt.match(/\[[\s\S]*\]/);
    return clean(ma ? JSON.parse(ma[0]) : []);
  } catch (e) {
    if (e && e.code === 'not_granted') {
      setStatus(false);
      setHealth('down', 'Claude is not allowed for this page');
      sampler.p = Promise.resolve(null);
      toast('Claude suggestions are off for this page, so offline ideas are shown.');
      return clean(offline(n));
    }
    toast(
      e && e.code === 'rate_limited'
        ? 'Too many requests just now. Try Ideas again in a moment.'
        : e && e.code === 'bad_key'
          ? 'Your Anthropic API key was rejected. Check it in Settings.'
          : 'Could not get ideas. Try Ideas again.',
    );
    return { ideas: [], self: null };
  }
}
const getIdeas = n => ideaP[n.id] || (ideaP[n.id] = fetchIdeas(n).catch(() => ({ ideas: [], self: null })));
let active = 0;
const waiting = [];
export async function prefetch(n) {
  if (ideaP[n.id]) return;
  ideaP[n.id] = (async () => {
    while (active >= 2) await new Promise(r => waiting.push(r));
    active++;
    try {
      return await fetchIdeas(n);
    } catch (e) {
      return { ideas: [], self: null };
    } finally {
      active--;
      const w = waiting.shift();
      w && w();
    }
  })();
}
export async function brainstorm(n, now) {
  const t = (tok[n.id] = Symbol()),
    d = now ? 0 : S.delay * 1000;
  const p = getIdeas(n);
  if (d > 0) {
    loading[n.id] = { k: 'wait', t0: Date.now(), d };
    render();
    await sleep(d);
  }
  if (tok[n.id] !== t) return;
  if (!now && sel !== n.id) {
    delete loading[n.id];
    render();
    return;
  }
  loading[n.id] = { k: 'think' };
  render();
  const res = await p,
    ideas = res.ideas;
  if (tok[n.id] !== t) return;
  delete loading[n.id];
  delete tok[n.id];
  if (!S.notes[n.id] || (!now && sel !== n.id)) {
    render();
    return;
  }
  delete ideaP[n.id];
  if (res.self && res.self.length && n.kwAuto !== false) n.kw = res.self;
  if (ideas.length) {
    snapshot();
    n.revealed = true;
    addTents(n, ideas);
    save();
  }
  render();
}
export function cancelPending(except) {
  for (const id in loading)
    if (id !== except) {
      delete loading[id];
      delete tok[id];
    }
}
