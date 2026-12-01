// Linking: drag a handle to link cards, select a line to unlink.

import { save } from '../board/boards.js';
import { S } from '../board/state.js';
import { snapshot } from '../board/tree.js';
import { render } from './render.js';
import { toast } from '../ui/status.js';

export let linkMode = null;
export let linkDrag = null;
export let selEdge = null;
function canLink(from, to) {
  if (!from || !to || from === to) return 'Pick a different card.';
  if (to.root) return 'The topic card can’t be linked under another card.';
  let c = from;
  while (c) {
    if (c.id === to.id) return 'That would make a loop.';
    c = c.parent && S.notes[c.parent];
  }
  return null;
}
export function linkCards(fromId, toId) {
  const from = S.notes[fromId],
    to = S.notes[toId],
    why = canLink(from, to);
  if (why) return toast(why);
  if (to.parent === fromId) return toast('Those cards are already linked.');
  snapshot();
  to.parent = fromId;
  if (to.status !== 'ok') {
    to.status = 'ok';
    to.hidden = false;
  }
  save();
  render();
  toast('Linked.');
}
export function unlink(childId) {
  const n = S.notes[childId];
  if (!n || !n.parent) return;
  snapshot();
  n.parent = null;
  selEdge = null;
  save();
  render();
  toast('Unlinked. It now starts its own colour family.');
}

export function setLinkMode(v) {
  return (linkMode = v);
}

export function setLinkDrag(v) {
  return (linkDrag = v);
}

export function setSelEdge(v) {
  return (selEdge = v);
}
