// Card and group markup: note HTML, group frames and sizes, expandable details and line curves.

import { attHTML } from '../board/attachments.js';
import { save } from '../board/boards.js';
import { IC, notesEl, edgesEl, expanded, multi, selSec, S, sel, focusKw, loading } from '../board/state.js';
import { snapshot, tents, visTents, path } from '../board/tree.js';
import { secFrame, secColor, noteColor, chipColor } from './colors.js';
import { render } from './render.js';
import { $, esc } from '../core/dom.js';
import { demote } from '../layout/regroup.js';
import { autoRun } from '../ui/topbar.js';

export const noteEl = id => notesEl.querySelector(`[data-id="${id}"]`);
export function noteHTML(n) {
  const tent = n.status === 'tent',
    vt = tent ? visTents(n.parent) : [],
    num = tent && n.parent === sel ? vt.indexOf(n) + 1 : 0,
    isSel = sel === n.id;
  const all = tents(n.id),
    hid = isSel ? all.filter(k => k.hidden).length : 0,
    L = loading[n.id];
  const col = noteColor(n),
    dim = focusKw && !(n.kw || []).includes(focusKw) && !n.root;
  const chips =
    (n.kw || [])
      .map(k => {
        const c = chipColor(k);
        return `<span class="chip${focusKw === k ? ' on' : ''}" data-kw="${esc(k)}" title="Highlight notes tagged ${esc(k)}"><i class="${c ? '' : 'none'}" style="background:${c || 'transparent'}"></i>${esc(k)}${!n.root ? `<button data-act="rmkw" data-kw="${esc(k)}" aria-label="Remove keyword ${esc(k)}">${IC.no.replace(/15/g, '11')}</button>` : ''}</span>`;
      })
      .join('') +
    (!n.root
      ? '<button class="chip add" data-act="addkw" aria-label="Add keyword" title="Add keyword">+</button>'
      : '');
  const open = expanded.has(n.id),
    DETAILS = `<button class="xpand" data-act="details" aria-expanded="${open}" aria-label="${open ? 'Hide details' : 'Show details'}" title="${open ? 'Hide details' : 'Details'} (F)"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" aria-hidden="true"><path d="${open ? 'm6 15 6-6 6 6' : 'm6 9 6 6 6-6'}"/></svg></button>`;
  let pill = '';
  if (L && L.k === 'wait') {
    const el = (Date.now() - L.t0) / 1000;
    pill = `<div class="pill"><i class="ring" style="--d:${L.d / 1000}s;--e:-${el.toFixed(2)}s"></i>Ideas in ${Math.max(1, Math.ceil(L.d / 1000 - el))}s<button data-act="now">Show now</button></div>`;
  } else if (L) pill = '<div class="pill"><i class="dots"></i>Brainstorming…</div>';
  return (
    `<div class="note${tent ? ' tent' : ''}${n.root ? ' root' : ''}${isSel ? ' sel' : ''}${n.cat ? ' cat' : ''}${multi.has(n.id) ? ' msel' : ''}${n._born ? ' grow' : ''}${autoRun && autoRun.busy.has(n.id) ? ' busy' : ''}${dim ? ' dim' : ''}${open ? ' expanded' : ''}" data-id="${n.id}" style="--c:${col};left:${n.x.toFixed(1)}px;top:${n.y.toFixed(1)}px${open && collapsedH.has(n.id) ? `;transform:translate(-50%,-${collapsedH.get(n.id) / 2}px)` : ''}">` +
    (num && num < 10 ? `<span class="num">${num}</span>` : '') +
    `<div class="txt">${esc(n.text)}</div>` +
    (n.att.length ? `<div class="atts">${n.att.map(attHTML).join('')}</div>` : '') +
    (open ? detailsHTML(n, chips) : '') +
    (tent
      ? `<div class="acts"><button class="ok" data-act="ok" aria-label="Keep idea" title="Keep (Y)">${IC.ok}</button>${DETAILS}<button class="no" data-act="no" aria-label="Dismiss idea" title="Dismiss (N)">${IC.no}</button></div>`
      : DETAILS) +
    (isSel && !tent
      ? `<button class="lnk" data-act="lnk" aria-label="Link to another card" title="Drag to another card to link it">${'<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6"><path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1"/></svg>'}</button>`
      : '') +
    (hid
      ? `<button class="more" data-act="more" aria-label="Show ${hid} more ideas" title="Show ${hid} more ideas">+${hid}</button>`
      : '') +
    pill +
    `</div>`
  );
}
export const secOf = id => (S.sections || []).find(s => (s.ids || []).includes(id));
function gtag(n, isSel) {
  const s = isSel && n.status === 'ok' && secOf(n.id);
  if (!s) return '';
  return `<div><span class="gtag" title="In group ${esc(s.key || 'Other')}"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><rect x="3" y="3" width="18" height="18" rx="4"/></svg><span>${esc(s.key || 'Other')}</span><button data-act="ungroup" aria-label="Remove from group ${esc(s.key || 'Other')}" title="Remove from group">${IC.no.replace(/15/g, '10')}</button></span></div>`;
}
export const SPAD = 26,
  SHEADf = () => Math.round(36 + (S.gfs || 14) * 1.6);
export function fitSec(s) {
  if (!s.ids) return;
  s.ids = s.ids.filter(id => S.notes[id] && S.notes[id].status === 'ok');
  if (!s.ids.length) {
    S.sections = S.sections.filter(x => x !== s);
    return;
  }
  let x0 = 1 / 0,
    y0 = 1 / 0,
    x1 = -1 / 0,
    y1 = -1 / 0;
  s.ids.forEach(id => {
    const n = S.notes[id],
      el = noteEl(id),
      w = el ? el.offsetWidth : 184,
      h = el ? el.offsetHeight : 110;
    x0 = Math.min(x0, n.x - w / 2);
    x1 = Math.max(x1, n.x + w / 2);
    y0 = Math.min(y0, n.y - h / 2);
    y1 = Math.max(y1, n.y + h / 2);
  });
  Object.assign(s, {
    x: x0 - SPAD,
    y: y0 - SHEADf(),
    w: x1 - x0 + SPAD * 2,
    h: y1 - y0 + SHEADf() + SPAD,
    n: s.ids.length,
  });
}
export function renderSecs() {
  const secs = S.sections || [];
  $('#secs').innerHTML = secs
    .map(
      (s, i) =>
        `<div class="sec${focusKw && s.key !== focusKw ? ' dim' : ''}${selSec === s ? ' ssel' : ''}" data-si="${i}" style="--sc:${secColor(s)};--sf:${secFrame(s).f};--sb:${secFrame(s).b};left:${s.x}px;top:${s.y}px;width:${s.w}px;height:${s.h}px">${s.head ? `<span class="lab" style="cursor:default">${s.ids.length - 1} ideas</span>` : `<button class="lab" data-sec="${i}" title="Rename group">${esc(s.key || 'Other')}<span>${s.n}</span></button>`}</div>`,
    )
    .join('');
  edgesEl.classList.remove('faint');
  $('#ungB').hidden = !secs.length;
}
export function ungroup(n) {
  const s = secOf(n.id);
  if (!s) return;
  if (s.head === n.id) return demote(n.id);
  snapshot();
  s.ids = s.ids.filter(id => id !== n.id);
  if (s.key && n.kw.includes(s.key)) {
    n.kw = n.kw.filter(k => k !== s.key);
    n.kwAuto = false;
  }
  fitSec(s);
  if (S.sections.includes(s) && n.x > s.x && n.x < s.x + s.w && n.y > s.y && n.y < s.y + s.h)
    n.y = s.y + s.h + 90;
  save();
  render();
}
// The expanded section of a card: keywords, what it builds on, and the context Claude used.
function detailsHTML(n, chips) {
  const p = path(n),
    atts = p.flatMap(x => x.att.map(a => ({ a, on: x }))),
    rej = (S.rejected[n.id] || []).length;
  const sum = a =>
    a.type === 'image'
      ? 'Image'
      : a.type === 'diagram'
        ? 'Diagram: ' + a.nodes.join(' → ')
        : a.type === 'chart'
          ? 'Chart: ' + (a.title || a.rows.map(r => r.label).join(', '))
          : 'File: ' + a.name;
  return (
    `<div class="details">` +
    (n.root ? '' : `<h4>Keywords</h4><div class="chips">${chips}</div>`) +
    (p.length > 1
      ? `<h4>Builds on</h4><p>${p
          .slice(0, -1)
          .map(x => esc(x.text))
          .join(' › ')}</p>`
      : '') +
    (atts.length
      ? `<h4>Attachments used</h4><ul>${atts.map(({ a, on }) => `<li>${esc(sum(a).slice(0, 70))}${on !== n ? ` <span style="opacity:.6">(from ${esc(on.text.slice(0, 24))})</span>` : ''}</li>`).join('')}</ul>`
      : '') +
    `<h4>Also used</h4><p>${S.topic ? 'Board topic “' + esc(S.topic) + '”' : 'Board topic'}${S.brief ? ' and brief' : ''}${rej ? ` · avoids ${rej} dismissed idea${rej > 1 ? 's' : ''}` : ''}</p></div>`
  );
}
// Collapsed heights of expanded cards, so an expanded card keeps its top edge and grows downward.
const collapsedH = new Map();
export function toggleDetails(id) {
  if (expanded.has(id)) expanded.delete(id);
  else {
    const el = noteEl(id);
    if (el) collapsedH.set(id, el.offsetHeight);
    expanded.add(id);
  }
  render();
}
export function curve(p, c) {
  const dx = c.x - p.x,
    dy = c.y - p.y;
  return Math.abs(dx) >= Math.abs(dy)
    ? `M${p.x},${p.y}C${p.x + dx * 0.5},${p.y} ${p.x + dx * 0.5},${c.y} ${c.x},${c.y}`
    : `M${p.x},${p.y}C${p.x},${p.y + dy * 0.5} ${c.x},${p.y + dy * 0.5} ${c.x},${c.y}`;
}
