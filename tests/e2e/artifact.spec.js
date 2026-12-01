import { test, expect } from '@playwright/test';
import path from 'path';

// The single-file build, opened with a fake Claude host (as it runs inside a Claude artifact).
const FILE = 'file://' + path.resolve('dist-artifact/index.html');
const fakeClaude = () => {
  const D = (window.__drive = { files: {}, n: 0, calls: [] });
  window.claude = {
    use: async name => {
      if (name === 'sample') {
        const f = async () => ({ text: '{"ideas":[{"text":"Hosted idea","keywords":["form"]}]}' });
        f.limits = async () => ({ images: false });
        return f;
      }
      if (name === 'downloads') return { save: async o => (window.__dl = o) };
      if (name !== 'mcp') return null;
      return {
        listTools: async () => ({
          servers: [{ server: 'Google Drive', authStatus: 'connected', tools: [] }],
          fileArgs: true,
        }),
        callTool: async (s, t, i) => {
          D.calls.push(t);
          if (t === 'search_files')
            return {
              payload: i.query.includes('folder') && D.folder ? { files: [{ id: D.folder }] } : { files: [] },
            };
          if (t === 'create_file') {
            const id = 'f' + ++D.n;
            if (i.contentMimeType === 'application/vnd.google-apps.folder') D.folder = id;
            return { payload: { id } };
          }
          return { payload: {} };
        },
      };
    },
  };
};

test('inside Claude it uses the host and hides the key fields', async ({ page }) => {
  await page.addInitScript(fakeClaude);
  await page.goto(FILE);
  await expect(page.locator('#mwrap')).toHaveAttribute('data-h', 'ok');
  await page.click('#gearB');
  await expect(page.locator('#apiSet')).toBeHidden();
  await expect(page.locator('#gcSet')).toBeHidden();
  await page.click('#driveSave');
  await expect(page.locator('#driveStat')).toHaveText('Saved to Drive just now');
  expect(await page.evaluate(() => window.__drive.calls)).toContain('create_file');
});
