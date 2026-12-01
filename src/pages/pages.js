// Pages: the page menu, switching between the canvas and structured pages.

import { save } from '../board/boards.js';
import { S } from '../board/state.js';
import { PEN } from '../brief/brief.js';
import { render, placeMtb, placeEtb, placeTb } from '../canvas/render.js';
import { $, esc } from '../core/dom.js';
import { addPageDialog } from './addPage.js';
import { drawStruct, structDialog } from './structured.js';

export const curPage = () =>
  S.page && S.page !== 'main' ? (S.pages || []).find(p => p.id === S.page) : null;
export function drawPages() {
  const ps = S.pages || [],
    cur = S.page || 'main',
    cp = curPage();
  $('#pageLbl').textContent = cp ? cp.name : 'Brainstorm';
  const chk =
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="m5 12 5 5 9-10"/></svg>';
  $('#pageMenu').innerHTML =
    `<div class="pmh">Pages</div><button role="menuitemradio" aria-checked="${cur === 'main'}" class="pmi${cur === 'main' ? ' on' : ''}" data-page="main"><i>${cur === 'main' ? chk : ''}</i><span>Brainstorm<small>Canvas</small></span></button>` +
    ps
      .map(
        p =>
          `<div class="pmrow"><button role="menuitemradio" aria-checked="${cur === p.id}" class="pmi${cur === p.id ? ' on' : ''}" data-page="${p.id}"><i>${cur === p.id ? chk : ''}</i><span>${esc(p.name)}<small>${p.chunks.length} chunk${p.chunks.length === 1 ? '' : 's'} · ${p.layout === 'columns' ? 'columns' : 'rows'}</small></span></button><button class="pmedit" data-pedit="${p.id}" aria-label="Edit page ${esc(p.name)}" title="Structure, rename or delete">${PEN}</button></div>`,
      )
      .join('') +
    `<button role="menuitem" class="pmadd" data-padd="1"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M12 5v14M5 12h14"/></svg>Add page</button>`;
  const sp = curPage();
  document.body.classList.toggle('on-series', !!sp);
  $('#seriesView').hidden = !sp;
  $('#agentIn').placeholder = sp
    ? 'Ask Claude: “make it 10 chunks”, “merge 2 and 5”, “add a part for hooks”'
    : 'Ask Claude: “group these into 10 posts” or “write a doc of 7 series ideas”';
  if (sp) drawStruct(sp);
}
export function setPage(id) {
  S.page = id;
  save();
  drawPages();
  if (id === 'main') {
    render();
    requestAnimationFrame(() => {
      placeTb();
      placeMtb();
      placeEtb();
    });
  }
}
let pmenu;
const closePM = () => {
  pmenu.hidden = true;
  $('#pageBtn').setAttribute('aria-expanded', 'false');
};
export function cardRefs() {
  const ok = Object.values(S.notes).filter(n => n.status === 'ok' && !n.root),
    ref = {},
    back = {};
  ok.forEach((n, i) => {
    const r = 'c' + (i + 1);
    ref[n.id] = r;
    back[r] = n.id;
  });
  const secOfId = {};
  (S.sections || []).forEach(s => (s.ids || []).forEach(id => (secOfId[id] = s.key)));
  return {
    ref,
    back,
    list: ok
      .map(
        n => `${ref[n.id]} | ${n.text.replace(/\s+/g, ' ').slice(0, 140)} | group: ${secOfId[n.id] || '-'}`,
      )
      .join('\n'),
    count: ok.length,
  };
}
export function cleanSvg(t) {
  const m = String(t).match(/<svg[\s\S]*<\/svg>/i);
  if (!m) return null;
  let v = m[0]
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/(href|xlink:href)\s*=\s*("(?!#)[^"]*"|'(?!#)[^']*')/gi, '');
  if (!/xmlns=/.test(v)) v = v.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(v);
}

export function init() {
  pmenu = $('#pageMenu');
  $('#pageBtn').addEventListener('click', () => {
    if (!pmenu.hidden) return closePM();
    drawPages();
    const r = $('#pageBtn').getBoundingClientRect();
    pmenu.style.top = r.bottom + 6 + 'px';
    pmenu.style.right = Math.max(8, innerWidth - r.right) + 'px';
    pmenu.hidden = false;
    $('#pageBtn').setAttribute('aria-expanded', 'true');
    const f = pmenu.querySelector('.pmi.on') || pmenu.querySelector('button');
    f && f.focus();
  });
  pmenu.addEventListener('click', e => {
    const b = e.target.closest('[data-page]'),
      ed = e.target.closest('[data-pedit]'),
      ad = e.target.closest('[data-padd]');
    if (ed) {
      closePM();
      const p = (S.pages || []).find(x => x.id === ed.dataset.pedit);
      if (p) structDialog(p);
      return;
    }
    if (ad) {
      closePM();
      addPageDialog();
      return;
    }
    if (b) {
      closePM();
      setPage(b.dataset.page);
    }
  });
  pmenu.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Escape') {
      closePM();
      $('#pageBtn').focus();
    }
  });
  addEventListener('pointerdown', e => {
    if (!pmenu.hidden && !e.target.closest('#pageMenu,#pageBtn')) closePM();
  });
}
