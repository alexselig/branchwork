// Storage: Google Drive saving and opening, plus board export and import as JSON files.

import { drawDocs } from '../ai/agent.js';
import { pickFile } from '../board/attachments.js';
import {
  BKEY,
  boards,
  curId,
  setCurId,
  lsGet,
  lsSet,
  lsDel,
  save,
  resetUI,
  prepState,
  ago,
  drawBoards,
} from '../board/boards.js';
import { S, setS, sel, setSel } from '../board/state.js';
import { render } from '../canvas/render.js';
import { fit } from '../canvas/view.js';
import { $, esc, uid } from '../core/dom.js';
import { drawPages } from '../pages/pages.js';
import { inClaude, hostUse, gHasToken } from './host.js';
import { toast } from '../ui/status.js';
import { syncInputs } from '../ui/topbar.js';

const DRIVE = 'Google Drive',
  FOLDER_KEY = 'branchwork-drive-folder',
  AUTO_KEY = 'branchwork-drive-auto';
export const mcpP = () => (mcpP.p = mcpP.p || hostUse('mcp').catch(() => null));
export async function dcall(tool, input) {
  const m = await mcpP();
  if (!m) throw { code: 'offline' };
  const r = await m.callTool(DRIVE, tool, input, { cache: false });
  return r && r.payload !== undefined ? r.payload : r;
}
export function driveErr(e) {
  const c = e && e.code;
  return c === 'offline'
    ? inClaude()
      ? 'Open Branchwork on claude.ai to use Google Drive.'
      : 'Add a Google client ID in Settings to use Google Drive.'
    : c === 'needs_signin'
      ? 'Sign in to Google Drive: click Save' +
        (e.message ? ' (' + String(e.message).slice(0, 60) + ')' : '') +
        '.'
      : c === 'needs_reauth'
        ? 'Reconnect Google Drive in claude.ai Settings → Connectors.'
        : c === 'server_not_connected'
          ? 'Add Google Drive in claude.ai Settings → Connectors.'
          : c === 'selection_required'
            ? 'Choose which Google Drive to use when claude.ai asks.'
            : c === 'not_in_manifest' || c === 'not_granted' || c === 'capability_disabled'
              ? 'Google Drive isn’t allowed for this page.'
              : c === 'approval_required'
                ? 'Google Drive needs your approval. Try again and choose Allow.'
                : c === 'blocked_by_policy'
                  ? 'Your organization blocks this Google Drive action.'
                  : c === 'server_unavailable'
                    ? 'Google Drive didn’t answer. Try again in a moment.'
                    : c === 'tool_error'
                      ? 'Google Drive refused: ' + String(e.message || '').slice(0, 120)
                      : 'Google Drive request failed. Try again.';
}
const setDriveStat = (t, bad) => {
  const el = $('#driveStat');
  el.textContent = t;
  el.classList.toggle('bad', !!bad);
  updSaveBtn(bad);
};
const IC_DISK =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M5 3h11l3 3v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M7 3v6h8V3M7 21v-7h10v7"/></svg>';
const IC_SYNC =
  '<svg width="18" height="17" viewBox="1 3 22 19" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M17.5 20H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/><path d="m9 14.5 2 2 4-4"/></svg>';
const IC_SYNCING =
  '<svg class="spin" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/></svg>';
function updSaveBtn(bad) {
  const b = $('#saveTop');
  if (!b) return;
  if (!driveOn) {
    b.innerHTML = IC_DISK + 'Export';
    b.title = 'Export this board as a file';
    b.classList.remove('warn');
    return;
  }
  const st = driveBusy
    ? 'Saving…'
    : bad
      ? 'Retry save'
      : !inClaude() && !gHasToken()
        ? 'Sign in'
        : driveDirty
          ? 'Save'
          : 'Saved';
  b.innerHTML = (driveBusy ? IC_SYNCING : IC_SYNC) + st;
  b.classList.toggle('warn', !!bad);
  b.title = bad
    ? 'Saving to Google Drive failed. Click to try again.'
    : 'Auto-saves to Google Drive. Click to save now.';
}
export async function driveFolder() {
  const cached = lsGet(FOLDER_KEY);
  if (cached) return cached;
  const r = await dcall('search_files', {
    query:
      "title = 'Branchwork' and mimeType = 'application/vnd.google-apps.folder' and trashed = false and owner = 'me'",
    excludeContentSnippets: true,
    pageSize: 5,
  });
  let id = r && r.files && r.files[0] && r.files[0].id;
  if (!id) {
    let c;
    try {
      c = await dcall('create_file', {
        title: 'Branchwork',
        contentMimeType: 'application/vnd.google-apps.folder',
      });
    } catch (e) {
      if (e && e.code === 'tool_error')
        c = await dcall('create_file', {
          title: 'Branchwork',
          mimeType: 'application/vnd.google-apps.folder',
        });
      else throw e;
    }
    id = c && (c.id || (c.file && c.file.id));
  }
  if (!id) throw { code: 'tool_error', message: 'could not find or create the Branchwork folder' };
  lsSet(FOLDER_KEY, id);
  return id;
}
const packBoard = () =>
  JSON.stringify({
    app: 'branchwork',
    version: 1,
    id: curId,
    savedAt: Date.now(),
    board: JSON.parse(
      JSON.stringify(S, (k, v) => (k === '_born' || k === '_fam' || k === 'driveId' ? undefined : v)),
    ),
  });
export let driveBusy = false;
export let driveDirty = false;
export let driveT = null;
export let driveOn = false;
export async function saveToDrive(auto) {
  if (driveBusy) return;
  if (auto && !inClaude() && !gHasToken()) {
    setDriveStat('Click Save to sign in to Google Drive', true);
    return;
  }
  driveBusy = true;
  setDriveStat('Saving to Drive…');
  updSaveBtn();
  const board = S,
    bid = curId,
    json = packBoard(),
    topic = S.topic;
  try {
    const folder = await driveFolder();
    const title = `${(topic || 'Untitled brainstorm').replace(/[\\/:*?"<>|]/g, ' ').slice(0, 80)} · Branchwork.json`;
    const input = {
      title,
      parentId: folder,
      contentMimeType: 'application/json',
      disableConversionToGoogleType: true,
    };
    if (json.length < 900000) input.textContent = json;
    else {
      const m = await mcpP();
      let ok = false;
      try {
        ok = !!(await m.listTools()).fileArgs;
      } catch (e) {}
      if (!ok)
        throw {
          code: 'tool_error',
          message: 'this board is too large to save to Drive from here (remove some images)',
        };
      input.base64Content = {
        $file: {
          data: new Blob([json], { type: 'application/json' }),
          name: 'board.json',
          type: 'application/json',
        },
      };
    }
    let r;
    try {
      r = await dcall('create_file', input);
    } catch (e) {
      if (e && e.code === 'tool_error' && /parent|not ?found|404/i.test(String(e.message))) {
        lsDel(FOLDER_KEY);
        input.parentId = await driveFolder();
        r = await dcall('create_file', input);
      } else throw e;
    }
    const id = r && (r.id || (r.file && r.file.id));
    const prev = board.driveId;
    board.driveId = id || prev;
    board.driveSaved = Date.now();
    if (bid === curId) {
      driveDirty = false;
      save();
    } else
      lsSet(
        BKEY(bid),
        JSON.parse(JSON.stringify(board, (k, v) => (k === '_born' || k === '_fam' ? undefined : v))),
      );
    if (prev && id && prev !== id) dcall('trash_file', { fileId: prev }).catch(() => {});
    setDriveStat('Saved to Drive just now');
    if (!auto) toast('Saved to Google Drive, in your Branchwork folder.');
  } catch (e) {
    setDriveStat(driveErr(e), true);
    if (!auto) toast(driveErr(e));
  } finally {
    driveBusy = false;
    updSaveBtn($('#driveStat').classList.contains('bad'));
  }
}
function storeNote() {
  const n = $('#storeNote');
  if (n)
    n.textContent = driveOn
      ? 'Boards are saved to Google Drive (Branchwork folder) and in this browser.'
      : 'Boards are saved in this browser only.';
}
export function noteDriveChange() {
  if (!driveOn) return;
  driveDirty = true;
  updSaveBtn();
  clearTimeout(driveT);
  driveT = setTimeout(() => {
    if (driveDirty) saveToDrive(true);
  }, 20000);
}
export function decodeContent(p) {
  if (p && typeof p === 'object' && (p.app === 'branchwork' || p.board)) return p;
  const strs = [];
  const walk = (o, k) => {
    if (typeof o === 'string') strs.push([k, o]);
    else if (o && typeof o === 'object') for (const kk in o) walk(o[kk], kk);
  };
  walk(p, '');
  strs.sort(
    (a, b) =>
      (['content', 'data', 'base64Content', 'text'].includes(b[0]) ? 1e9 : 0) +
      b[1].length -
      (['content', 'data', 'base64Content', 'text'].includes(a[0]) ? 1e9 : 0) -
      a[1].length,
  );
  for (const [, v] of strs) {
    for (const t of [
      v,
      (() => {
        try {
          return decodeURIComponent(escape(atob(v.replace(/\s/g, ''))));
        } catch (e) {
          return null;
        }
      })(),
    ]) {
      if (!t) continue;
      try {
        const j = JSON.parse(t);
        if (j && (j.app === 'branchwork' || j.board)) return j;
      } catch (e) {}
    }
  }
  return null;
}
async function listDrive() {
  const ul = $('#driveList');
  ul.innerHTML = '<li class="dl-note">Looking in Google Drive…</li>';
  try {
    const folder = await driveFolder();
    const r = await dcall('search_files', {
      query: `parentId = '${folder}' and trashed = false`,
      orderBy: 'modifiedTime desc',
      excludeContentSnippets: true,
      pageSize: 30,
    });
    const files = ((r && r.files) || []).filter(f => /Branchwork\.json$/.test(f.title || ''));
    ul.innerHTML = files.length
      ? files
          .map(
            f =>
              `<li><button class="bopen" data-dopen="${esc(f.id)}"><b>${esc(String(f.title).replace(/ · Branchwork\.json$/, ''))}</b><small>Drive · ${f.modifiedTime ? ago(Date.parse(f.modifiedTime)) : ''}</small></button></li>`,
          )
          .join('')
      : '<li class="dl-note">No Branchwork boards in your Drive yet.</li>';
    setDriveStat('Connected');
  } catch (e) {
    ul.innerHTML = `<li class="dl-note bad">${esc(driveErr(e))}</li>`;
    setDriveStat(driveErr(e), true);
  }
}
async function openFromDrive(fileId) {
  setDriveStat('Opening from Drive…');
  try {
    const p = await dcall('download_file_content', { fileId });
    const j = decodeContent(p);
    if (!j || !j.board || !j.board.notes)
      throw { code: 'tool_error', message: 'that file is not a Branchwork board' };
    importBoard(j, fileId);
    setDriveStat('Opened from Drive');
  } catch (e) {
    setDriveStat(driveErr(e), true);
    toast(driveErr(e));
  }
}
function importBoard(j, driveId) {
  save();
  const id =
    j.id && !boards.some(b => b.id === j.id && b.id !== curId)
      ? j.id
      : j.id && boards.some(b => b.id === j.id)
        ? j.id
        : uid();
  const keep = { model: S.model, delay: S.delay, auto: S.auto, nfs: S.nfs, gfs: S.gfs, minGroup: S.minGroup };
  resetUI();
  setCurId(id);
  setS(j.board);
  if (driveId) S.driveId = driveId;
  prepState();
  for (const k in keep) if (S[k] == null && keep[k] != null) S[k] = keep[k];
  save();
  syncInputs();
  render();
  drawDocs();
  drawPages();
  drawBoards();
  requestAnimationFrame(() => {
    fit();
    if (S.notes.root) {
      setSel('root');
      render();
    }
  });
  toast(`Opened “${(S.topic || 'board').slice(0, 40)}”.`);
}
async function exportFile() {
  const name = `${(S.topic || 'brainstorm').replace(/[\\/:*?"<>|]/g, ' ').slice(0, 60)}.branchwork.json`,
    data = packBoard();
  const d = await hostUse('downloads').catch(() => null);
  if (d) {
    try {
      await d.save({ filename: name, data });
      toast('Board exported.');
      return;
    } catch (e) {
      toast('Export was cancelled or blocked.');
      return;
    }
  }
  try {
    await navigator.clipboard.writeText(data);
    toast('Downloads aren’t available here, so the board was copied to your clipboard as JSON.');
  } catch (e) {
    toast('Export isn’t available in this view.');
  }
}
export async function driveInit() {
  const m = await mcpP();
  const pref = lsGet(AUTO_KEY);
  const off = why => {
    driveOn = false;
    updSaveBtn();
    $('#driveAuto').checked = false;
    $('#driveAuto').disabled = true;
    $('#driveSave').disabled = true;
    $('#driveOpen').disabled = true;
    setDriveStat(why);
    storeNote();
  };
  if (!m)
    return off(
      inClaude()
        ? 'Google Drive is available when Branchwork is open on claude.ai. Saving in this browser.'
        : 'Add a Google OAuth client ID above to save boards to Drive. Saving in this browser.',
    );
  ['#driveAuto', '#driveSave', '#driveOpen'].forEach(q => ($(q).disabled = false));
  let info = null;
  try {
    info = (await m.listTools(DRIVE)).servers.find(x => x.server === DRIVE);
  } catch (e) {}
  if (!info)
    return off(
      'Google Drive isn’t connected. Add it in claude.ai Settings → Connectors. Saving in this browser.',
    );
  if (info.authStatus === 'needs_reauth') {
    off('Reconnect Google Drive in claude.ai Settings → Connectors. Saving in this browser.');
    return;
  }
  driveOn = pref !== 'off';
  $('#driveAuto').checked = driveOn;
  storeNote();
  updSaveBtn();
  setDriveStat(
    driveOn
      ? !inClaude() && !gHasToken()
        ? 'On · click Save to sign in to Google'
        : S.driveSaved
          ? 'On · last saved ' + ago(S.driveSaved)
          : 'On · saves after your next change'
      : 'Off · boards stay in this browser',
  );
}

export function init() {
  $('#driveSave').addEventListener('click', () => saveToDrive(false));
  $('#driveOpen').addEventListener('click', () => {
    const ul = $('#driveList');
    if (ul.dataset.open === '1') {
      ul.dataset.open = '0';
      ul.innerHTML = '';
      return;
    }
    ul.dataset.open = '1';
    listDrive();
  });
  $('#driveList').addEventListener('click', e => {
    const b = e.target.closest('[data-dopen]');
    if (b) openFromDrive(b.dataset.dopen);
  });
  $('#driveAuto').addEventListener('change', e => {
    lsSet(AUTO_KEY, e.target.checked ? 'on' : 'off');
    driveOn = e.target.checked;
    storeNote();
    updSaveBtn();
    setDriveStat(driveOn ? 'Saving to Drive is on' : 'Drive is off; boards stay in this browser');
    if (driveOn) saveToDrive(inClaude());
  });
  $('#expB').addEventListener('click', exportFile);
  $('#saveTop').addEventListener('click', () => {
    if (driveOn) {
      clearTimeout(driveT);
      saveToDrive(false);
    } else exportFile();
  });
  updSaveBtn();
  $('#impB').addEventListener('click', async () => {
    const f = await pickFile('.json,application/json');
    if (!f) return;
    try {
      const j = JSON.parse(await f.text());
      if (!j || !j.board || !j.board.notes) throw 0;
      importBoard(j);
    } catch (e) {
      toast('That file isn’t a Branchwork board.');
    }
  });
  driveInit();
}
