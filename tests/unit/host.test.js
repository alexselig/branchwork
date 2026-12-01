import { describe, it, expect, beforeEach, vi } from 'vitest';
import { gq, directSample, AKEY } from '../../src/services/host.js';

const store = {};
globalThis.localStorage = {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v) => (store[k] = String(v)),
  removeItem: k => delete store[k],
};

const sse = events =>
  new Response(events.map(e => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''), {
    status: 200,
    headers: { 'content-type': 'text/event-stream' },
  });

describe('Google Drive query translation', () => {
  it('maps connector-style queries to the Drive API', () => {
    expect(gq("title = 'Branchwork' and owner = 'me'")).toBe("name = 'Branchwork' and 'me' in owners");
    expect(gq("parentId = 'abc' and trashed = false")).toBe("'abc' in parents and trashed = false");
  });
});

describe('direct Anthropic sampling', () => {
  beforeEach(() => {
    store[AKEY] = 'sk-test';
    vi.restoreAllMocks();
  });

  it('streams text and reports progress', async () => {
    const fetchMock = vi.fn(async () =>
      sse([
        { type: 'message_start', message: { model: 'claude-haiku-5-5' } },
        { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Hello ' } },
        { type: 'content_block_delta', delta: { type: 'text_delta', text: 'world' } },
        { type: 'message_stop' },
      ]),
    );
    vi.stubGlobal('fetch', fetchMock);
    const seen = [];
    const r = await directSample()('Hi', {
      model: 'claude-sonnet-5-5',
      onText: ({ text }) => seen.push(text),
    });
    expect(r).toEqual({ text: 'Hello world', modelApplied: 'claude-sonnet-5-5' });
    expect(seen).toEqual(['Hello ', 'Hello world']);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.anthropic.com/v1/messages');
    expect(init.headers['x-api-key']).toBe('sk-test');
    expect(JSON.parse(init.body)).toMatchObject({ model: 'claude-sonnet-5-5', stream: true });
  });

  it('maps a rejected key to bad_key', async () => {
    vi.stubGlobal(
      'fetch',
      async () => new Response(JSON.stringify({ error: { message: 'invalid x-api-key' } }), { status: 401 }),
    );
    await expect(directSample()('Hi')).rejects.toMatchObject({ code: 'bad_key' });
  });

  it('maps overload and rate limits to rate_limited', async () => {
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 529 }));
    await expect(directSample()('Hi')).rejects.toMatchObject({ code: 'rate_limited' });
  });

  it('refuses without a key', async () => {
    delete store[AKEY];
    await expect(directSample()('Hi')).rejects.toMatchObject({ code: 'offline' });
  });
});
