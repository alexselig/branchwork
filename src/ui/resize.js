// Keeps header-dependent layout in step with window and font changes.
import { placeTb } from '../canvas/render.js';
import { $ } from '../core/dom.js';
import { fitTitle } from './topbar.js';

export function init() {
  new ResizeObserver(() => {
    document.documentElement.style.setProperty('--hh', $('#top').offsetHeight + 'px');
    placeTb();
  }).observe($('#top'));
  addEventListener('resize', () => {
    placeTb();
    fitTitle();
  });
  document.fonts && document.fonts.ready.then(() => fitTitle());
}
