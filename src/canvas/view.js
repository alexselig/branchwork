// Viewport: pan, zoom and fit-to-content.

import { stage, world, S, sel, view, setView } from '../board/state.js';
import { placeMtb, placeEtb, placeTb } from './render.js';
import { $ } from '../core/dom.js';

export function applyView() {
  world.style.transform = `translate(${view.x}px,${view.y}px) scale(${view.z})`;
  const g = 24 * view.z;
  stage.style.backgroundSize = `${g}px ${g}px`;
  stage.style.backgroundPosition = `${view.x}px ${view.y}px`;
  $('#zLbl').textContent = Math.round(view.z * 100) + '%';
  placeTb();
  placeMtb();
  placeEtb();
}
export function zoomAt(cx, cy, f) {
  const r = stage.getBoundingClientRect(),
    px = cx - r.left,
    py = cy - r.top,
    nz = Math.min(2.5, Math.max(0.2, view.z * f));
  view.x = px - (px - view.x) * (nz / view.z);
  view.y = py - (py - view.y) * (nz / view.z);
  view.z = nz;
  applyView();
}
export function fit() {
  const ns = Object.values(S.notes).filter(n => !n.hidden && (n.status === 'ok' || n.parent === sel)),
    r = stage.getBoundingClientRect();
  if (!ns.length) {
    setView({ x: r.width / 2, y: r.height / 2, z: 1 });
    return applyView();
  }
  const xs = ns.map(n => n.x),
    ys = ns.map(n => n.y),
    x0 = Math.min(...xs) - 150,
    x1 = Math.max(...xs) + 150,
    y0 = Math.min(...ys) - 110,
    y1 = Math.max(...ys) + 130;
  const z = Math.min(1.1, Math.max(0.25, Math.min(r.width / (x1 - x0), (r.height - 150) / (y1 - y0))));
  setView({ z, x: r.width / 2 - ((x0 + x1) / 2) * z, y: (r.height - 110) / 2 - ((y0 + y1) / 2) * z });
  applyView();
}
export const toWorld = (cx, cy) => {
  const r = stage.getBoundingClientRect();
  return { x: (cx - r.left - view.x) / view.z, y: (cy - r.top - view.y) / view.z };
};
