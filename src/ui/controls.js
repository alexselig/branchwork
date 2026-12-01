// Footer controls: the Regroup menu, minimum group size, group renaming.
import { save } from '../board/boards.js';
import { cleanKw } from '../board/keywords.js';
import { S, focusKw, setFocusKw } from '../board/state.js';
import { snapshot } from '../board/tree.js';
import { render } from '../canvas/render.js';
import { $ } from '../core/dom.js';
import { regroup, cleanup } from '../layout/regroup.js';

let regPop;
const closeReg = () => {
  regPop.hidden = true;
  $('#regMore').setAttribute('aria-expanded', 'false');
};
export const fitNum = el => {
  el.style.width = Math.max(1, String(el.value).length) + 0.4 + 'ch';
};
const setMinG = v => {
  v = Math.round(Math.min(10, Math.max(2, +v || 3)));
  S.minGroup = v;
  $('#minG').value = v;
  fitNum($('#minG'));
  save();
};
function renameGroup(sec, val) {
  const nk = cleanKw([val])[0],
    old = sec.key;
  if (!nk || nk === old) return;
  snapshot();
  if (old) {
    Object.values(S.notes).forEach(n => {
      if ((n.kw || []).includes(old)) n.kw = [...new Set(n.kw.map(k => (k === old ? nk : k)))];
    });
    if (!S.kwColor[nk]) S.kwColor[nk] = S.kwColor[old];
    S.sections.forEach(s => {
      if (s.key === old) s.key = nk;
    });
    if (focusKw === old) setFocusKw(nk);
  } else {
    (sec.ids || []).forEach(id => {
      const n = S.notes[id];
      if (n && !n.kw.includes(nk)) {
        n.kw = [nk, ...n.kw].slice(0, 4);
        n.kwAuto = false;
      }
    });
    sec.key = nk;
  }
  save();
}

export function init() {
  regPop = $('#regPop');
  $('#regMore').addEventListener('click', () => {
    const o = regPop.hidden;
    regPop.hidden = !o;
    $('#regMore').setAttribute('aria-expanded', String(o));
    if (o) {
      $('#minG').value = S.minGroup || 3;
      fitNum($('#minG'));
    }
  });
  $('#minG').addEventListener('input', e => fitNum(e.target));
  $('#delay').addEventListener('input', e => fitNum(e.target));
  $('#minG').addEventListener('change', e => setMinG(e.target.value));
  $('#minG').addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Enter') setMinG(e.target.value);
    if (e.key === 'Escape') closeReg();
  });
  $('#mgMinus').addEventListener('click', () => setMinG((S.minGroup || 3) - 1));
  $('#mgPlus').addEventListener('click', () => setMinG((S.minGroup || 3) + 1));
  $('#regNow').addEventListener('click', () => {
    setMinG($('#minG').value);
    closeReg();
    regroup();
  });
  addEventListener('pointerdown', e => {
    if (!regPop.hidden && !e.target.closest('#regPop,#regMore')) closeReg();
  });
  $('#cleanB').addEventListener('click', cleanup);
  $('#secs').addEventListener('click', e => {
    const b = e.target.closest('.lab');
    if (!b) return;
    const sec = S.sections[+b.dataset.sec];
    if (!sec) return;
    const inp = document.createElement('input');
    inp.className = 'secin';
    inp.value = sec.key;
    inp.placeholder = 'Group name';
    inp.maxLength = 24;
    inp.setAttribute('aria-label', 'Group name');
    b.replaceWith(inp);
    inp.focus();
    inp.select();
    let done = false;
    const finish = ok => {
      if (done) return;
      done = true;
      if (ok) renameGroup(sec, inp.value);
      render();
    };
    inp.onkeydown = ev => {
      ev.stopPropagation();
      if (ev.key === 'Enter') finish(true);
      if (ev.key === 'Escape') finish(false);
    };
    inp.onblur = () => finish(true);
  });
  $('#ungB').addEventListener('click', () => {
    snapshot();
    S.sections = [];
    save();
    render();
  });
}
