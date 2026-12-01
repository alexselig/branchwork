// Entry point: initialises every module in order, then loads or creates a board.

import { drawDocs, init as init_ai_agent } from './ai/agent.js';
import { sampler } from './ai/ideas.js';
import { init as init_board_attachments } from './board/attachments.js';
import {
  curId,
  setCurId,
  load,
  save,
  prepState,
  narrow,
  setNav,
  init as init_board_boards,
} from './board/boards.js';
import { S, sel, setSel, init as init_board_state } from './board/state.js';
import { demo, updUndo } from './board/tree.js';
import { init as init_brief_brief } from './brief/brief.js';
import { init as init_canvas_pointer } from './canvas/pointer.js';
import { render, init as init_canvas_render } from './canvas/render.js';
import { fit } from './canvas/view.js';
import { uid } from './core/dom.js';
import { init as init_layout_regroup } from './layout/regroup.js';
import { drawPages, init as init_pages_pages } from './pages/pages.js';
import { init as init_pages_structured } from './pages/structured.js';
import { init as init_services_host } from './services/host.js';
import { init as init_services_storage } from './services/storage.js';
import { init as init_ui_apiSettings } from './ui/apiSettings.js';
import { init as init_ui_controls } from './ui/controls.js';
import { init as init_ui_keyboard } from './ui/keyboard.js';
import { init as init_ui_resize } from './ui/resize.js';
import { setStatus } from './ui/status.js';
import { init as init_ui_toolbar } from './ui/toolbar.js';
import { syncInputs, init as init_ui_topbar } from './ui/topbar.js';

init_services_host();
init_board_state();
init_board_attachments();
init_canvas_render();
init_canvas_pointer();
init_ui_toolbar();
init_ui_keyboard();
init_ui_topbar();
init_brief_brief();
init_layout_regroup();
init_ui_controls();
init_ui_resize();
init_board_boards();
init_services_storage();
init_ui_apiSettings();
init_ai_agent();
init_pages_pages();
init_pages_structured();

if (!load()) {
  setCurId(uid());
  demo();
}
prepState();
save();
try {
  if (localStorage.getItem('brainstorm-mapper-nav') === '1' && !narrow()) setNav(true, true);
} catch (e) {}
syncInputs();
updUndo();
render();
drawDocs();
drawPages();
requestAnimationFrame(() => {
  fit();
  if (S.notes.root) {
    setSel('root');
    render();
  }
});
sampler().then(s => setStatus(!!s));
