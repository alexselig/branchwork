// Host services: uses Claude's built-in capabilities inside an artifact, or the Anthropic API and Google Drive directly when standalone.

export const inClaude = () => !!(window.claude && window.claude.use);
export const AKEY = 'branchwork-anthropic-key';
export const GKEY = 'branchwork-google-client-id';
export const GTOK = 'branchwork-google-token';
const DRIVE_NAME = 'Google Drive';
export const DEFAULT_GOOGLE_CLIENT_ID = '';
export const hls = {
  get: k => {
    try {
      return localStorage.getItem(k);
    } catch (e) {
      return null;
    }
  },
  set: (k, v) => {
    try {
      v == null || v === '' ? localStorage.removeItem(k) : localStorage.setItem(k, v);
    } catch (e) {}
  },
};
export const apiKey = () => (hls.get(AKEY) || '').trim();
export const gClientId = () => (hls.get(GKEY) || DEFAULT_GOOGLE_CLIENT_ID || '').trim();
export const needClaude = () =>
  inClaude() ? 'open this page on claude.ai' : 'add your Anthropic API key in Settings';
export const capF = t => t.charAt(0).toUpperCase() + t.slice(1);
export function hostUse(name) {
  if (inClaude()) return window.claude.use(name);
  if (name === 'sample')
    return apiKey() ? Promise.resolve(directSample()) : Promise.reject({ code: 'offline' });
  if (name === 'downloads')
    return Promise.resolve({
      save: async ({ filename, data }) => {
        const b = data instanceof Blob ? data : new Blob([data], { type: 'application/octet-stream' });
        const u = URL.createObjectURL(b),
          a = document.createElement('a');
        a.href = u;
        a.download = filename;
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(u), 5000);
      },
    });
  if (name === 'mcp')
    return gClientId() ? Promise.resolve(directDrive()) : Promise.reject({ code: 'offline' });
  return Promise.reject({ code: 'offline' });
}
const blobB64 = b =>
  new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(',')[1]);
    r.onerror = rej;
    r.readAsDataURL(b);
  });
export function directSample() {
  const smp = async (prompt, opts = {}) => {
    const key = apiKey();
    if (!key) throw { code: 'offline' };
    const content = [];
    for (const b of opts.images || []) {
      const t = /^image\/(png|jpeg|gif|webp)$/.test(b.type) ? b.type : 'image/png';
      content.push({ type: 'image', source: { type: 'base64', media_type: t, data: await blobB64(b) } });
    }
    content.push({ type: 'text', text: String(prompt) });
    const model = opts.model || 'claude-haiku-5-5';
    let res;
    try {
      res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        signal: opts.signal,
        headers: {
          'content-type': 'application/json',
          'x-api-key': key,
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true',
        },
        body: JSON.stringify({
          model,
          max_tokens: opts.maxTokens || 16000,
          stream: true,
          messages: [{ role: 'user', content }],
        }),
      });
    } catch (e) {
      if (e && e.name === 'AbortError') throw e;
      throw { code: 'network', message: 'could not reach api.anthropic.com' };
    }
    if (!res.ok) {
      let m = '';
      try {
        const j = await res.json();
        m = (j && j.error && j.error.message) || '';
      } catch (e) {}
      throw {
        code:
          res.status === 401 || res.status === 403
            ? 'bad_key'
            : res.status === 429 || res.status === 529
              ? 'rate_limited'
              : 'api_error',
        message: res.status === 401 ? 'the API key was rejected' : m || 'HTTP ' + res.status,
      };
    }
    const rd = res.body.getReader(),
      dec = new TextDecoder();
    let buf = '',
      text = '';
    for (;;) {
      const { value, done } = await rd.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const ev = buf.slice(0, i);
        buf = buf.slice(i + 2);
        const line = ev.split('\n').find(l => l.startsWith('data:'));
        if (!line) continue;
        let d;
        try {
          d = JSON.parse(line.slice(5));
        } catch (e) {
          continue;
        }
        if (d.type === 'content_block_delta' && d.delta && d.delta.type === 'text_delta') {
          text += d.delta.text;
          if (opts.onText) opts.onText({ text });
        } else if (d.type === 'error')
          throw {
            code: d.error && d.error.type === 'overloaded_error' ? 'rate_limited' : 'api_error',
            message: (d.error && d.error.message) || 'the response stream failed',
          };
      }
    }
    return { text, modelApplied: model };
  };
  smp.limits = async () => ({ images: true });
  return smp;
}
export let gTok = null;
export const gHasToken = () => !!(gTok && gTok.exp > Date.now() + 60000);
function gLoad() {
  return (gLoad.p =
    gLoad.p ||
    new Promise((res, rej) => {
      const sc = document.createElement('script');
      sc.src = 'https://accounts.google.com/gsi/client';
      sc.async = true;
      sc.onload = res;
      sc.onerror = () => {
        gLoad.p = null;
        rej({ code: 'server_unavailable' });
      };
      document.head.append(sc);
    }));
}
async function gToken() {
  if (gHasToken()) return gTok.v;
  await gLoad();
  return new Promise((res, rej) => {
    const tc = google.accounts.oauth2.initTokenClient({
      client_id: gClientId(),
      scope: 'https://www.googleapis.com/auth/drive.file',
      callback: r => {
        if (r.error) return rej({ code: 'needs_signin', message: r.error_description || r.error });
        gTok = { v: r.access_token, exp: Date.now() + (Number(r.expires_in) || 3600) * 1000 };
        try {
          sessionStorage.setItem(GTOK, JSON.stringify(gTok));
        } catch (e) {}
        res(gTok.v);
      },
      error_callback: e =>
        rej({
          code: 'needs_signin',
          message:
            e && e.type === 'popup_failed_to_open'
              ? 'the Google sign-in window was blocked'
              : 'Google sign-in was closed',
        }),
    });
    tc.requestAccessToken({ prompt: '' });
  });
}
async function gjson(url, init = {}) {
  const tok = await gToken();
  const res = await fetch(url, {
    ...init,
    headers: { ...(init.headers || {}), Authorization: 'Bearer ' + tok },
  });
  if (res.status === 401) {
    gTok = null;
    try {
      sessionStorage.removeItem(GTOK);
    } catch (e) {}
    throw { code: 'needs_signin', message: 'Google sign-in expired' };
  }
  const txt = await res.text();
  if (!res.ok) {
    let m = '';
    try {
      m = JSON.parse(txt).error.message;
    } catch (e) {}
    throw {
      code: 'tool_error',
      message: (res.status === 404 ? 'not found: ' : '') + (m || 'HTTP ' + res.status),
    };
  }
  try {
    return JSON.parse(txt);
  } catch (e) {
    return txt;
  }
}
export const gq = q =>
  String(q)
    .replace(/\btitle\s*=/g, 'name =')
    .replace(/parentId\s*=\s*'([^']+)'/g, "'$1' in parents")
    .replace(/owner\s*=\s*'me'/g, "'me' in owners");
function directDrive() {
  const API = 'https://www.googleapis.com/drive/v3/files';
  const tools = {
    search_files: async i => {
      const q = new URLSearchParams({
        q: gq(i.query || ''),
        pageSize: String(i.pageSize || 30),
        fields: 'files(id,name,modifiedTime)',
        spaces: 'drive',
      });
      if (i.orderBy) q.set('orderBy', i.orderBy);
      const j = await gjson(API + '?' + q);
      return { files: (j.files || []).map(f => ({ id: f.id, title: f.name, modifiedTime: f.modifiedTime })) };
    },
    create_file: async i => {
      const meta = { name: i.title, mimeType: i.contentMimeType || i.mimeType || 'application/json' };
      if (i.parentId) meta.parents = [i.parentId];
      if (meta.mimeType === 'application/vnd.google-apps.folder')
        return gjson(API + '?fields=id', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(meta),
        });
      const data =
        i.textContent != null
          ? new Blob([i.textContent], { type: meta.mimeType })
          : i.base64Content && i.base64Content.$file
            ? i.base64Content.$file.data
            : new Blob([], { type: meta.mimeType });
      const fd = new FormData();
      fd.append('metadata', new Blob([JSON.stringify(meta)], { type: 'application/json' }));
      fd.append('file', data);
      return gjson('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', {
        method: 'POST',
        body: fd,
      });
    },
    download_file_content: async i => gjson(API + '/' + encodeURIComponent(i.fileId) + '?alt=media'),
    trash_file: async i =>
      gjson(API + '/' + encodeURIComponent(i.fileId) + '?fields=id', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ trashed: true }),
      }),
  };
  return {
    listTools: async () => ({ fileArgs: true, servers: [{ server: DRIVE_NAME, authStatus: 'ok' }] }),
    callTool: async (server, tool, input) => {
      if (!tools[tool]) throw { code: 'tool_error', message: 'unsupported action ' + tool };
      return tools[tool](input || {});
    },
  };
}

export function setGTok(v) {
  return (gTok = v);
}

export function init() {
  try {
    const t = JSON.parse(sessionStorage.getItem(GTOK) || 'null');
    if (t && t.exp > Date.now() + 60000) gTok = t;
  } catch (e) {}
}
