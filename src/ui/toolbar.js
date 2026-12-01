// Floating card toolbar actions.

import { brainstorm } from '../ai/ideas.js';
import { expand, newChild, delNote } from '../board/actions.js';
import { addAtt } from '../board/attachments.js';
import { tb, menu, S, sel } from '../board/state.js';
import { tents } from '../board/tree.js';
import { unlink } from '../canvas/linking.js';
import { ungroup } from '../canvas/notes.js';
import { placeMenu } from '../canvas/render.js';
import { promote, demote } from '../layout/regroup.js';

export function init() {
  tb.addEventListener('click', e => {
    const b = e.target.closest('[data-tb]');
    if (!b) return;
    const n = S.notes[sel];
    if (!n) return;
    const a = b.dataset.tb;
    if (a === 'ideas') {
      if (tents(n.id).some(k => k.hidden)) expand(n.id);
      else brainstorm(n, true);
    }
    if (a === 'child') newChild(n.id);
    if (a === 'add') {
      const open = menu.hidden;
      menu.hidden = !open;
      b.setAttribute('aria-expanded', String(open));
      if (open) {
        placeMenu();
        menu.querySelector('button').focus();
      }
    }
    if (a === 'del') delNote(n.id);
    if (a === 'unlink') unlink(n.id);
    if (a === 'ungroup') ungroup(n);
    if (a === 'cat') {
      n.cat ? demote(n.id) : promote(n.id);
    }
  });
  menu.addEventListener('click', e => {
    const b = e.target.closest('[data-add]');
    if (b) addAtt(b.dataset.add);
  });
}
