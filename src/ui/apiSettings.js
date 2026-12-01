// Standalone settings: the Anthropic API key and Google OAuth client ID fields.

import { sampler } from '../ai/ideas.js';
import { $ } from '../core/dom.js';
import {
  inClaude,
  AKEY,
  GKEY,
  GTOK,
  DEFAULT_GOOGLE_CLIENT_ID,
  hls,
  apiKey,
  gClientId,
  directSample,
  gTok,
  setGTok,
} from '../services/host.js';
import { mcpP, driveInit } from '../services/storage.js';
import { toast, health, setStatus } from './status.js';

async function directSampleWith(k) {
  const prev = hls.get(AKEY);
  hls.set(AKEY, k);
  try {
    await directSample()('Reply with the word OK.', { model: 'claude-haiku-5-5', maxTokens: 5 });
  } finally {
    hls.set(AKEY, prev);
  }
}

export function init() {
  if (!inClaude()) {
    $('#apiSet').hidden = false;
    $('#gcSet').hidden = false;
    $('#akIn').value = apiKey();
    $('#gcIn').value = hls.get(GKEY) || DEFAULT_GOOGLE_CLIENT_ID;
    const akSt = $('#akStat');
    $('#akSave').addEventListener('click', async () => {
      const k = $('#akIn').value.trim();
      if (!k) {
        akSt.textContent = 'Paste a key first.';
        return;
      }
      akSt.textContent = 'Checking the key…';
      try {
        await directSampleWith(k);
        hls.set(AKEY, k);
        sampler.p = null;
        const s = await sampler();
        setStatus(!!s);
        akSt.textContent = 'Key saved. Claude is connected.';
        health.fails = 0;
      } catch (e) {
        akSt.textContent =
          e && e.code === 'bad_key'
            ? 'Anthropic rejected that key.'
            : 'Could not check the key: ' + String((e && e.message) || 'request failed').slice(0, 90);
      }
    });
    $('#akClear').addEventListener('click', () => {
      hls.set(AKEY, null);
      $('#akIn').value = '';
      sampler.p = null;
      setStatus(false);
      akSt.textContent = 'Key removed from this browser.';
    });
    $('#gcSave').addEventListener('click', () => {
      hls.set(GKEY, $('#gcIn').value.trim());
      setGTok(null);
      try {
        sessionStorage.removeItem(GTOK);
      } catch (e) {}
      mcpP.p = null;
      driveInit();
      toast(
        gClientId()
          ? 'Google client ID saved. Turn on Drive saving, then click Save to sign in.'
          : 'Google client ID removed.',
      );
    });
    if (!apiKey())
      setTimeout(() => toast('Add your Anthropic API key in Settings to get Claude’s ideas.'), 900);
  }
}
