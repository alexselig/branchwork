// Regroup and Clean up: categories as hub nodes, grouping by keyword within each hub, and tidying.

import { sampler, brainstorm } from '../ai/ideas.js';
import { save } from '../board/boards.js';
import { cleanKw, stats } from '../board/keywords.js';
import { S, sel, setSel } from '../board/state.js';
import { snapshot } from '../board/tree.js';
import { fitSec } from '../canvas/notes.js';
import { chooseAnchors, render } from '../canvas/render.js';
import { $ } from '../core/dom.js';
import { runLayout } from './optimizer.js';
import { toast, track } from '../ui/status.js';
import { glideFit } from '../ui/topbar.js';

function scopeOf(n) {
  let c = n.parent && S.notes[n.parent],
    g = 0;
  while (c && g++ < 80) {
    if (c.cat) return c.id;
    if (c.root) return 'root';
    c = c.parent && S.notes[c.parent];
  }
  return 'root';
}
export function promote(id) {
  const h = S.notes[id];
  if (!h || h.root) return;
  const hasKids = Object.values(S.notes).some(k => k.parent === id && k.status === 'ok');
  snapshot();
  h.cat = true;
  delete h.color;
  const was = (S.sections || []).find(x => (x.ids || []).includes(id));
  S.sections = (S.sections || [])
    .map(x => ({ ...x, ids: (x.ids || []).filter(i => i !== id) }))
    .filter(x => x.ids.length);
  if (was && was.w) {
    h.x = was.x + was.w + 170;
    h.y = was.y + Math.min(was.h / 2, 160);
  }
  if (!hasKids) {
    [...S.sections].forEach(fitSec);
    setSel(id);
    save();
    render();
    toast(`“${h.text.slice(0, 40)}” is now a category. Brainstorming ideas for it…`);
    brainstorm(h, true);
    return;
  }
  regroup(true, id);
  toast(`“${h.text.slice(0, 40)}” is now a category. Its ideas are grouped around it.`);
}
export function demote(id) {
  const h = S.notes[id];
  if (!h) return;
  snapshot();
  delete h.cat;
  S.sections = (S.sections || []).filter(x => x.scope !== id);
  save();
  render();
  toast('Category removed. Use Regroup to fold its ideas back into the board’s groups.');
}
function groupScope(list, min) {
  const counts = {};
  list.forEach(n => (n.kw || []).forEach(k => (counts[k] = (counts[k] || 0) + 1)));
  const banned = new Set(),
    pick = n => {
      let best = '',
        bc = min - 1;
      for (const k of n.kw || []) {
        if (banned.has(k)) continue;
        const c = counts[k] || 0;
        if (c > bc) {
          best = k;
          bc = c;
        }
      }
      return best;
    };
  let groups;
  for (let pass = 0; pass < 8; pass++) {
    groups = new Map();
    list.forEach(n => {
      const g = pick(n);
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(n);
    });
    const small = [...groups].filter(([k, v]) => k && v.length < min).map(([k]) => k);
    if (!small.length) break;
    small.forEach(k => banned.add(k));
  }
  const loose = groups.get('') || [];
  groups.delete('');
  for (let t = loose.length - 1; t >= 0; t--) {
    const n = loose[t],
      k = (n.kw || []).find(k => groups.has(k));
    if (k) {
      groups.get(k).push(n);
      loose.splice(t, 1);
    }
  }
  return { groups, loose };
}
export async function regroup(noSnap, onlyScope) {
  stats();
  const ok = Object.values(S.notes).filter(n => n.status === 'ok' && !n.root && !n.cat);
  if (ok.length < 2 && !onlyScope) return toast('Keep a few ideas first, then regroup.');
  if (noSnap !== true) snapshot();
  const min = S.minGroup || 3,
    byScope = new Map();
  ok.forEach(n => {
    const sc = scopeOf(n);
    if (onlyScope && sc !== onlyScope) return;
    if (!byScope.has(sc)) byScope.set(sc, []);
    byScope.get(sc).push(n);
  });
  const inScope = new Set([...byScope.values()].flat().map(n => n.id));
  const keep = onlyScope
    ? (S.sections || [])
        .map(x => ({ ...x, ids: (x.ids || []).filter(i => !inScope.has(i)) }))
        .filter(x => x.ids.length && !x.head)
    : [];
  const fresh = [],
    looseBy = [];
  for (const [sc, list] of byScope) {
    const { groups, loose } = groupScope(list, min);
    [...groups.keys()]
      .sort((a, b) => groups.get(b).length - groups.get(a).length)
      .forEach(k =>
        fresh.push({ key: k, scope: sc, ids: groups.get(k).map(n => n.id), n: groups.get(k).length }),
      );
    if (loose.length) looseBy.push([sc, loose]);
  }
  S.sections = [...keep, ...fresh];
  render();
  await runLayout(S.sections, !!onlyScope);
  render();
  await runLayout(S.sections, true);
  render();
  chooseAnchors();
  save();
  render();
  glideFit();
  (async () => {
    for (const [sc, l] of looseBy) await clusterLoose(l, min, sc);
  })();
}
async function clusterLoose(loose, min, scope) {
  scope = scope || 'root';
  const smp = await sampler();
  if (!smp) {
    toast(
      `${loose.length} card${loose.length > 1 ? 's' : ''} didn’t fit a group of ${min}+ and stay on their own.`,
    );
    return;
  }
  const secs = (S.sections || []).filter(x => x.key && (x.scope || 'root') === scope);
  const hub = scope === 'root' ? null : S.notes[scope];
  toast(`Finding groups for ${loose.length} loose card${loose.length > 1 ? 's' : ''}…`);
  const model = S.model || 'claude-haiku-5-5';
  const p = `You are organizing sticky notes on a brainstorming board about "${S.topic || 'a topic'}"${hub ? `, within the category "${hub.text}"` : ''}.
Existing groups: ${secs.map(x => `"${x.key}"`).join(', ') || 'none'}.
Loose notes that are not in any group yet:
${loose.map((n, i) => `${i + 1}. ${n.text}`).join('\n')}

Put loose notes into existing groups where they clearly fit, and form new groups of at least ${min} loose notes that share a clear theme. Group names are 1 to 3 lowercase words naming the theme; never use vague names such as "other", "misc", "general" or "various". A note that fits nowhere stays out; do not force it.
Answer with only JSON: {"join":[{"group":"existing group name","notes":[1,2]}],"new":[{"name":"...","notes":[3,4,5]}]}`;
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
    track(false, err);
    toast(`${loose.length} card${loose.length > 1 ? 's' : ''} stay on their own; grouping them failed.`);
    return;
  }
  let j = null;
  try {
    j = JSON.parse((String(r.text || '').match(/\{[\s\S]*\}/) || ['{}'])[0]);
  } catch (e) {}
  if (!j) return;
  const used = new Set(),
    at = k => {
      const n = loose[+k - 1];
      return n && !used.has(n.id) && S.notes[n.id] ? n : null;
    };
  let moved = 0,
    made = 0;
  const vague = /^(other|others|misc|miscellaneous|general|various|everything else)$/i;
  (j.join || []).forEach(g => {
    const sec = secs.find(
      x =>
        x.key ===
        String(g.group || '')
          .toLowerCase()
          .trim(),
    );
    if (!sec) return;
    (g.notes || []).forEach(k => {
      const n = at(k);
      if (!n) return;
      used.add(n.id);
      sec.ids.push(n.id);
      if (!n.kw.includes(sec.key)) {
        n.kw = [sec.key, ...n.kw].slice(0, 4);
        n.kwAuto = false;
      }
      moved++;
    });
  });
  (j.new || []).forEach(g => {
    const name = cleanKw([String(g.name || '')])[0];
    if (!name || vague.test(name)) return;
    const ns = (g.notes || []).map(at).filter(Boolean);
    if (ns.length < min) return;
    ns.forEach(n => {
      used.add(n.id);
      if (!n.kw.includes(name)) {
        n.kw = [name, ...n.kw].slice(0, 4);
        n.kwAuto = false;
      }
    });
    S.sections.push({ key: name, scope, ids: ns.map(n => n.id), n: ns.length });
    made++;
    moved += ns.length;
  });
  if (!moved) {
    toast(`${loose.length} card${loose.length > 1 ? 's' : ''} didn’t fit a group and stay on their own.`);
    return;
  }
  await runLayout(S.sections, true);
  render();
  chooseAnchors();
  save();
  render();
  glideFit();
  const left = loose.length - moved;
  toast(
    `Grouped ${moved} more card${moved > 1 ? 's' : ''}${made ? ` (${made} new group${made > 1 ? 's' : ''})` : ''}${left ? `; ${left} stay on their own` : ''}.`,
  );
}
export async function cleanup() {
  const ok = Object.values(S.notes).filter(n => n.status === 'ok');
  if (ok.length < 2) return toast('Nothing to clean up yet.');
  snapshot();
  (S.sections || []).forEach(s => {
    if (!s.ids) s.ids = [];
  });
  S.sections = (S.sections || []).filter(s => s.ids.length);
  const r = await runLayout(S.sections, true);
  render();
  chooseAnchors();
  save();
  render();
  glideFit();
  const crosses = c => Math.floor(c / 1000);
  toast(
    r.before != null && crosses(r.after) < crosses(r.before)
      ? `Cleaned up: line crossings went from ${crosses(r.before)} to ${crosses(r.after)}.`
      : `Cleaned up. ${crosses(r.after) ? crosses(r.after) + ' crossings left' : 'No lines cross cards or groups.'}`,
  );
}

export function init() {
  $('#regB').addEventListener('click', () => regroup());
}
