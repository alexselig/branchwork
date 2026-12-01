// Fake Anthropic and Google endpoints, so end-to-end tests never touch real services.
export const IDEAS = JSON.stringify({
  selected_keywords: ['furniture'],
  ideas: Array.from({ length: 7 }, (_, i) => ({ text: `Idea number ${i}`, keywords: ['form'] })),
});

const sse = text =>
  [
    { type: 'message_start', message: { model: 'claude-haiku-5-5' } },
    { type: 'content_block_delta', delta: { type: 'text_delta', text: text.slice(0, 20) } },
    { type: 'content_block_delta', delta: { type: 'text_delta', text: text.slice(20) } },
    { type: 'message_stop' },
  ]
    .map(e => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`)
    .join('');

export async function mockAnthropic(page, calls = []) {
  await page.route('https://api.anthropic.com/**', async route => {
    const req = route.request();
    const body = JSON.parse(req.postData());
    calls.push({ key: req.headers()['x-api-key'], model: body.model });
    const cors = { 'access-control-allow-origin': '*' };
    if (req.headers()['x-api-key'] !== 'good-key')
      return route.fulfill({
        status: 401,
        headers: cors,
        body: JSON.stringify({ error: { message: 'invalid x-api-key' } }),
      });
    await route.fulfill({
      status: 200,
      headers: { ...cors, 'content-type': 'text/event-stream' },
      body: sse(body.max_tokens === 5 ? 'OK' : IDEAS),
    });
  });
  return calls;
}

export async function mockGoogle(page) {
  const files = {};
  await page.route('https://accounts.google.com/gsi/client', route =>
    route.fulfill({
      headers: { 'content-type': 'text/javascript' },
      body: `window.google={accounts:{oauth2:{initTokenClient:o=>({requestAccessToken:()=>setTimeout(()=>o.callback({access_token:'tok',expires_in:3600}),10)})}}};`,
    }),
  );
  await page.route('https://www.googleapis.com/**', async route => {
    const req = route.request(),
      url = new URL(req.url()),
      json = { 'content-type': 'application/json', 'access-control-allow-origin': '*' };
    const reply = o => route.fulfill({ headers: json, body: JSON.stringify(o) });
    if (url.pathname.startsWith('/upload/')) {
      const raw = req.postDataBuffer().toString('utf8');
      const name = /"name":"([^"]*)"/.exec(raw)[1];
      const body = raw
        .split('\r\n\r\n')
        .pop()
        .replace(/\r\n--[^\r\n]*--\r\n?$/, '');
      const id = String(Object.keys(files).length + 1);
      files[id] = { name, body };
      return reply({ id });
    }
    const fid = url.pathname.split('/files/')[1];
    if (req.method() === 'POST')
      return ((files.F = { name: 'Branchwork', folder: true }), reply({ id: 'F' }));
    if (req.method() === 'PATCH') return ((files[fid].trashed = true), reply({ id: fid }));
    if (url.searchParams.get('alt') === 'media')
      return route.fulfill({ headers: json, body: files[fid].body });
    const q = url.searchParams.get('q');
    const list = Object.entries(files)
      .filter(([, f]) => !f.trashed && (q.includes('folder') ? f.folder : !f.folder))
      .map(([id, f]) => ({ id, name: f.name, modifiedTime: new Date().toISOString() }));
    return reply({ files: list });
  });
  return files;
}

// A board with one structured page and one chunk, seeded into browser storage.
export const seedPage = () => {
  if (sessionStorage.getItem('seeded')) return;
  sessionStorage.setItem('seeded', '1');
  const id = 'b1';
  const board = {
    topic: 'Cat scratching post',
    brief: 'Ideas for a cat scratching post product line.',
    notes: {
      root: {
        id: 'root',
        x: 0,
        y: 0,
        text: 'Cat scratching post',
        parent: null,
        status: 'ok',
        root: true,
        att: [],
        kw: [],
      },
    },
    rejected: {},
    sections: [],
    page: 'pg1',
    pages: [
      {
        id: 'pg1',
        kind: 'structured',
        name: 'Video series',
        layout: 'rows',
        count: '7 to 10',
        instr: '',
        parts: [{ name: 'Core points', type: 'points' }],
        chunks: [
          {
            id: 'c1',
            title: 'Why cats scratch',
            summary: 'Scratching is natural.',
            parts: { 'Core points': ['Claws', 'Scent'] },
          },
        ],
      },
    ],
  };
  localStorage.setItem(
    'brainstorm-mapper-boards',
    JSON.stringify([{ id, topic: board.topic, at: Date.now() }]),
  );
  localStorage.setItem('brainstorm-mapper-current', JSON.stringify(id));
  localStorage.setItem('brainstorm-mapper-board-' + id, JSON.stringify(board));
  localStorage.setItem('branchwork-anthropic-key', 'good-key');
};
