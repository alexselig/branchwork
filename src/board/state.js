// Shared app state: the current board (S), selection, view and undo stacks, and key DOM elements.
import { $ } from '../core/dom.js';

export const KEY = 'brainstorm-mapper-v1',
  VIS = 5,
  ASK = 7,
  NEUTRAL = '#efece3';
export const PAL = [
  '#ffe58f',
  '#ffc4d8',
  '#bcdcff',
  '#bfeccb',
  '#dccfff',
  '#ffd2ac',
  '#b3ebe4',
  '#f6c7bf',
  '#e2f1a3',
  '#e6d9c4',
];
const BULB =
  '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7V16h8v-1.3A7 7 0 0 0 12 2z"/></svg>';
export const IC = {
  ok: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6"><path d="m5 12 5 5 9-10"/></svg>',
  no: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  clip: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m21 11-9 9a5 5 0 0 1-7-7l9-9a3.5 3.5 0 0 1 5 5l-9 9a2 2 0 0 1-3-3l8-8"/></svg>',
};
export let stage;
export let world;
export let notesEl;
export let edgesEl;
export let tb;
export let menu;
export let flipped;
export let multi;
export let selSec = null;
export let flipAnim = null;
export let S;
export let sel = null;
export let editing = null;
export let pendingRender = false;
export let hoverTent = null;
export let justDragged = false;
export let focusKw = null;
export let ctx = { counts: {} };
export let view = { x: 0, y: 0, z: 1 };
export let undo = [];
export let redo = [];
export const loading = {},
  tok = {},
  ideaP = {};
export let online = null;

export function setSelSec(v) {
  return (selSec = v);
}

export function setFlipAnim(v) {
  return (flipAnim = v);
}

export function setS(v) {
  return (S = v);
}

export function setSel(v) {
  return (sel = v);
}

export function setEditing(v) {
  return (editing = v);
}

export function setPendingRender(v) {
  return (pendingRender = v);
}

export function setHoverTent(v) {
  return (hoverTent = v);
}

export function setJustDragged(v) {
  return (justDragged = v);
}

export function setFocusKw(v) {
  return (focusKw = v);
}

export function setCtx(v) {
  return (ctx = v);
}

export function setView(v) {
  return (view = v);
}

export function setUndo(v) {
  return (undo = v);
}

export function setRedo(v) {
  return (redo = v);
}

export function setOnline(v) {
  return (online = v);
}

export function init() {
  stage = $('#stage');
  world = $('#world');
  notesEl = $('#notes');
  edgesEl = $('#edges');
  tb = $('#tb');
  menu = $('#menu');
  flipped = new Set();
  multi = new Set();
}
