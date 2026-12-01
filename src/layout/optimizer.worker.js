// Runs the layout search off the main thread so the page stays responsive.
import { optimize, setMetrics, hydrate, snapL, packBlock } from './engine.js';

self.onmessage = e => {
  const { id, L, keepCurrent, metrics } = e.data;
  setMetrics(metrics);
  hydrate(L);
  L.blocks.forEach(packBlock);
  const cost = optimize(L, keepCurrent);
  self.postMessage({ id, best: snapL(L), cost });
};
