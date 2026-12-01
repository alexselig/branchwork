// Status: toasts and the Claude connection indicator.
import { online, setOnline } from '../board/state.js';
import { $ } from '../core/dom.js';
import { needClaude } from '../services/host.js';

export function toast(m) {
  const t = $('#toast');
  t.textContent = m;
  t.classList.add('show');
  clearTimeout(toast.h);
  toast.h = setTimeout(() => t.classList.remove('show'), 3200);
}
export const health = { state: 'connecting', fails: 0, recent: [], note: '' };
const ERR =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><circle cx="12" cy="12" r="10"/><path d="M12 7v6M12 16.5v.5"/></svg>';
export function setHealth(state, note) {
  const prev = health.state;
  health.state = state;
  if (note != null) health.note = note;
  const w = $('#mwrap'),
    label = {
      ok: 'Connected to Claude',
      warn: 'Connected, with recent errors',
      down: 'Not connected to Claude',
      connecting: 'Connecting to Claude',
    }[state];
  w.dataset.h = state;
  $('#mind').innerHTML = state === 'down' ? ERR : '';
  const tip = label + (health.note ? ': ' + health.note : '');
  w.title = tip;
  $('#mStat').textContent = tip;
  if (state === 'down' && prev !== 'down' && prev !== 'connecting') toast(tip);
}
export function setStatus(on) {
  setOnline(on);
  setHealth(
    on ? 'ok' : 'down',
    on ? '' : needClaude() + ' for Claude’s suggestions; simple offline ideas are shown meanwhile',
  );
}
export function track(ok, err) {
  if (health.state === 'down' && online === false) return;
  health.recent = [...health.recent, ok].slice(-6);
  health.fails = ok ? 0 : health.fails + 1;
  const why = err
    ? err.code === 'rate_limited'
      ? 'rate limited, retry shortly'
      : err.code === 'not_granted'
        ? 'not allowed for this page'
        : err.code === 'bad_key'
          ? 'API key rejected; check it in Settings'
          : String(err.message || err.code || 'request failed').slice(0, 80)
    : '';
  if (health.fails >= 3) setHealth('down', why || 'several requests failed in a row');
  else if (health.recent.includes(false))
    setHealth('warn', ok ? 'a recent request failed; working again' : why);
  else setHealth('ok', '');
}
