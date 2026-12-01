import { test, expect } from '@playwright/test';
import { seedPage } from './mocks.js';

test('Expand shows a loading state on its chunk until Claude answers', async ({ page }) => {
  let release;
  const gate = new Promise(r => (release = r));
  await page.route('https://fonts.googleapis.com/**', r => r.abort());
  await page.route('https://api.anthropic.com/**', async route => {
    const text = JSON.stringify({
      chunks: [
        {
          title: 'Why cats scratch',
          summary: 'Scratching is natural and healthy.',
          parts: { 'Core points': ['Stretching', 'Stress relief'] },
        },
      ],
    });
    const ev = (t, d) => `event: ${t}\ndata: ${JSON.stringify({ type: t, ...d })}\n\n`;
    await gate;
    await route.fulfill({
      headers: { 'content-type': 'text/event-stream', 'access-control-allow-origin': '*' },
      body: ev('content_block_delta', { delta: { type: 'text_delta', text } }) + ev('message_stop', {}),
    });
  });
  await page.addInitScript(seedPage);
  await page.goto('http://localhost:4173/');

  const row = page.locator('[data-sid="c1"]');
  await row.locator('[data-s="expand"]').click();
  const busy = row.locator('.btn.working');
  await expect(busy).toBeDisabled();
  await expect(busy).toContainText('Expanding…');
  await expect(busy.locator('.spinner')).toBeVisible();
  await expect(row).toHaveAttribute('aria-busy', 'true');
  await row.screenshot({ path: 'test-results/expand-loading.png' });

  release();
  await expect(row.locator('.spoints li')).toHaveCount(4);
  await expect(row.locator('.btn.working')).toHaveCount(0);
  await expect(row.locator('[data-s="expand"]')).toBeEnabled();
  await expect(row).not.toHaveAttribute('aria-busy', 'true');
});
