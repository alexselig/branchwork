// Attachments on cards: images, diagrams, charts and files, plus the shared modal dialog.

import { save } from './boards.js';
import { IC, S, sel, ideaP } from './state.js';
import { snapshot } from './tree.js';
import { render, closeMenu } from '../canvas/render.js';
import { $, esc } from '../core/dom.js';
import { toast } from '../ui/status.js';

export function readImage(file) {
  return new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onerror = rej;
    fr.onload = () => {
      const img = new Image();
      img.onerror = rej;
      img.onload = () => {
        const sc = Math.min(1, 520 / Math.max(img.width, img.height)),
          c = document.createElement('canvas');
        c.width = Math.round(img.width * sc);
        c.height = Math.round(img.height * sc);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        res(c.toDataURL('image/jpeg', 0.82));
      };
      img.src = fr.result;
    };
    fr.readAsDataURL(file);
  });
}
const isText = f =>
  /^text\/|json|csv|xml|markdown|yaml/.test(f.type) ||
  /\.(txt|md|csv|tsv|json|html?|xml|ya?ml|rtf)$/i.test(f.name);
export async function fileToAtt(f) {
  if (f.type.startsWith('image/')) return { type: 'image', name: f.name, src: await readImage(f) };
  return {
    type: 'file',
    name: f.name,
    size: f.size,
    excerpt: isText(f) ? (await f.text()).slice(0, 3000) : '',
  };
}
export function attach(n, a, idx) {
  snapshot();
  if (idx == null) n.att.push(a);
  else n.att[idx] = a;
  delete ideaP[n.id];
  save();
  render();
}
export function pickFiles(accept) {
  return new Promise(res => {
    const fi = $('#fileIn');
    fi.value = '';
    fi.accept = accept || '';
    fi.multiple = true;
    fi.onchange = () => {
      fi.multiple = false;
      res([...fi.files]);
    };
    fi.click();
  });
}
export function pickFile(accept) {
  return new Promise(res => {
    const fi = $('#fileIn');
    fi.value = '';
    fi.accept = accept || '';
    fi.multiple = false;
    fi.onchange = () => res(fi.files[0] || null);
    fi.click();
  });
}
function parseRows(txt) {
  return txt
    .split('\n')
    .map(l => l.split(/[,:\t]/))
    .filter(p => p.length >= 2 && p[0].trim())
    .map(p => ({ label: p[0].trim().slice(0, 30), value: parseFloat(p[p.length - 1]) || 0 }))
    .slice(0, 8);
}
export function modal(html, cls) {
  $('#modal').className = 'modal' + (cls ? ' ' + cls : '');
  $('#modal').innerHTML = html;
  $('#scrim').hidden = false;
  const f = $('#modal').querySelector('input,textarea,button');
  f && f.focus();
}
export function closeModal() {
  $('#scrim').hidden = true;
  $('#modal').innerHTML = '';
}
export async function addAtt(type, idx) {
  const n = S.notes[sel];
  if (!n) return;
  closeMenu();
  const cur = idx != null ? n.att[idx] : null;
  if ((type === 'image' || type === 'file') && !cur) {
    const f = await pickFile(type === 'image' ? 'image/*' : '');
    if (!f) return;
    try {
      attach(n, await fileToAtt(f));
    } catch (e) {
      toast('Could not read that file.');
    }
    return;
  }
  const rm = cur ? '<button class="btn left" data-m="rm">Remove</button>' : '';
  if (type === 'image')
    return (
      modal(
        `<img src="${esc(cur.src)}" alt="Attached image"><div class="row" style="justify-self:stretch">${rm}<button class="btn" data-m="x">Close</button></div>`,
        'pic',
      ),
      bindModal(n, idx)
    );
  if (type === 'file')
    return (
      modal(
        `<h2>${esc(cur.name)}</h2><p>${cur.excerpt ? 'The start of this file is shared with Claude when brainstorming.' : 'Only the file name is shared; its contents are not text.'}</p>${cur.excerpt ? `<pre>${esc(cur.excerpt.slice(0, 1200))}</pre>` : ''}<div class="row">${rm}<button class="btn" data-m="x">Close</button></div>`,
      ),
      bindModal(n, idx)
    );
  if (type === 'diagram')
    modal(
      `<h2>${cur ? 'Edit' : 'Add'} diagram</h2><p>One step per line, or a flow such as Scratch → Reward → Repeat.</p><label class="field">Steps<textarea id="mDia">${esc(cur ? cur.nodes.join('\n') : '')}</textarea></label><div class="row">${rm}<button class="btn" data-m="x">Cancel</button><button class="btn pri" data-m="ok">Save</button></div>`,
    );
  if (type === 'chart')
    modal(
      `<h2>${cur ? 'Edit' : 'Add'} chart</h2><label class="field">Title<input id="mTitle" value="${esc(cur ? cur.title : '')}" placeholder="Where cats scratch"></label><label class="field">Rows: label, value<textarea id="mRows" placeholder="Sofa, 45&#10;Rug, 30&#10;Door frame, 25">${esc(cur ? cur.rows.map(r => r.label + ', ' + r.value).join('\n') : '')}</textarea></label><div class="row">${rm}<button class="btn" data-m="x">Cancel</button><button class="btn pri" data-m="ok">Save</button></div>`,
    );
  bindModal(n, idx, type);
}
function bindModal(n, idx, type) {
  $('#modal').onclick = e => {
    const m = e.target.closest('[data-m]')?.dataset.m;
    if (!m) return;
    if (m === 'x') return closeModal();
    if (m === 'rm') {
      snapshot();
      n.att.splice(idx, 1);
      delete ideaP[n.id];
      save();
      render();
      return closeModal();
    }
    if (type === 'diagram') {
      const nodes = $('#mDia')
        .value.split(/\n|->|→/)
        .map(s => s.trim())
        .filter(Boolean)
        .slice(0, 6);
      if (!nodes.length) return closeModal();
      attach(n, { type: 'diagram', nodes }, idx);
    }
    if (type === 'chart') {
      const rows = parseRows($('#mRows').value);
      if (!rows.length) return toast('Add at least one "label, value" row.');
      attach(n, { type: 'chart', title: $('#mTitle').value.trim().slice(0, 60), rows }, idx);
    }
    closeModal();
  };
}
export function attHTML(a, i) {
  if (a.type === 'image')
    return `<img class="att" data-att="${i}" src="${esc(a.src)}" alt="Attached image" draggable="false">`;
  if (a.type === 'diagram') {
    const h = a.nodes.length * 26 - 6;
    return `<svg class="att dia" data-att="${i}" viewBox="0 0 160 ${h}" role="img" aria-label="Diagram">${a.nodes.map((t, j) => `<rect x="10" y="${j * 26}" width="140" height="18" rx="3" fill="#fff" stroke="#1d1d1f" stroke-width="1"/><text x="80" y="${j * 26 + 12.5}" text-anchor="middle" font-size="9.5" font-family="Figtree" fill="#1d1d1f">${esc(t.length > 28 ? t.slice(0, 27) + '…' : t)}</text>${j < a.nodes.length - 1 ? `<path d="M80 ${j * 26 + 18}v8" stroke="#1d1d1f"/>` : ''}`).join('')}</svg>`;
  }
  if (a.type === 'chart') {
    const mx = Math.max(...a.rows.map(r => Math.abs(r.value)), 1);
    return `<div class="att chart" data-att="${i}">${a.title ? `<b>${esc(a.title)}</b>` : ''}${a.rows.map(r => `<div class="bar"><span>${esc(r.label)}</span><i style="width:${Math.max(3, (Math.abs(r.value) / mx) * 100).toFixed(0)}%"></i></div>`).join('')}</div>`;
  }
  return `<div class="att file" data-att="${i}">${IC.clip}<span>${esc(a.name)}</span></div>`;
}

export function init() {
  $('#scrim').addEventListener('pointerdown', e => {
    if (e.target.id === 'scrim') closeModal();
  });
}
