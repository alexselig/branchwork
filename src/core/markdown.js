// A small, safe Markdown renderer for Claude's answers: headings, lists, paragraphs, bold and italics.

import { esc } from './dom.js';

const mdEsc = t =>
  esc(t)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*(?!\s)(.+?)\*/g, '$1<em>$2</em>');
export function mdRender(md) {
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
