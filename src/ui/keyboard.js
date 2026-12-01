// Keyboard shortcuts.

import { select, accept, dismiss, newChild, delNote, edit } from '../board/actions.js';
import { closeModal } from '../board/attachments.js';
import { save } from '../board/boards.js';
import {
  multi,
  selSec,
  setSelSec,
  S,
  sel,
  hoverTent,
  setHoverTent,
  focusKw,
  setFocusKw,
  undo,
  redo,
} from '../board/state.js';
import { snapshot, restore, tents, visTents } from '../board/tree.js';
import { linkMode, setLinkMode, selEdge, setSelEdge, unlink } from '../canvas/linking.js';
import { toggleDetails } from '../canvas/notes.js';
import { render, groupSelected, closeMenu } from '../canvas/render.js';
import { $ } from '../core/dom.js';

export function init() {
  addEventListener('keydown', e => {
    const tag = e.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || e.target.isContentEditable) return;
    if (!$('#scrim').hidden) {
      if (e.key === 'Escape') closeModal();
      return;
    }
    if (!$('#start').hidden) return;
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      e.shiftKey ? restore(redo, undo) : restore(undo, redo);
      return;
    }
    if (mod && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      restore(redo, undo);
      return;
    }
    if (mod) return;
    const k = e.key.toLowerCase(),
      h = hoverTent && S.notes[hoverTent];
    if (h && (k === 'y' || k === 'n')) {
      k === 'y' ? accept(h) : dismiss(h);
      setHoverTent(null);
      save();
      render();
      return;
    }
    const n = sel && S.notes[sel];
    if (linkMode && e.key === 'Escape') {
      setLinkMode(null);
      document.body.classList.remove('linking');
      return;
    }
    if (selEdge) {
      if (e.key === 'Escape') {
        setSelEdge(null);
        render();
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        unlink(selEdge);
        return;
      }
    }
    if (multi.size) {
      if (e.key === 'Escape') {
        multi.clear();
        render();
        return;
      }
      if (k === 'g') {
        groupSelected();
        return;
      }
    }
    if (selSec) {
      if (e.key === 'Escape') {
        setSelSec(null);
        render();
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        snapshot();
        S.sections = S.sections.filter(x => x !== selSec);
        setSelSec(null);
        save();
        render();
        return;
      }
    }
    if (e.key === 'Escape' && !$('#settings').hidden) {
      $('#settings').hidden = true;
      $('#gearB').setAttribute('aria-expanded', 'false');
      return;
    }
    if (e.key === 'Escape') {
      closeMenu();
      if (focusKw) {
        setFocusKw(null);
        render();
        return;
      }
      $('#brief').classList.remove('open');
      select(null);
      return;
    }
    if (!n) return;
    if (/^[1-9]$/.test(e.key)) {
      const t = visTents(n.id)[+e.key - 1];
      if (t) {
        accept(t);
        save();
        render();
      }
      return;
    }
    if (e.shiftKey && k === 'a') {
      const v = visTents(n.id);
      if (v.length) {
        snapshot();
        v.forEach(t => accept(t, true));
        save();
        render();
      }
      return;
    }
    if (e.shiftKey && k === 'x') {
      const v = tents(n.id);
      if (v.length) {
        snapshot();
        v.forEach(t => dismiss(t, true));
        save();
        render();
      }
      return;
    }
    if (k === 'f' && !e.shiftKey) {
      toggleDetails(n.id);
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      newChild(n.id);
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      edit(n.id);
      return;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      delNote(n.id);
    }
  });
}
