import { test, expect } from '@playwright/test';

test('Add page shows a spinner while suggested prompts load', async ({ page }) => {
  let release;
  const gate = new Promise(r => (release = r));
  await page.route('https://fonts.googleapis.com/**', r => r.abort());
  await page.route('https://api.anthropic.com/**', async route => {
    await gate;
    const text = JSON.stringify({
      suggestions: ['A weekly video series', 'A launch plan', 'A buyer’s guide'],
    });
    const ev = (t, d) => `event: ${t}\ndata: ${JSON.stringify({ type: t, ...d })}\n\n`;
    await route.fulfill({
      headers: { 'content-type': 'text/event-stream', 'access-control-allow-origin': '*' },
      body: ev('content_block_delta', { delta: { type: 'text_delta', text } }) + ev('message_stop', {}),
    });
  });
  await page.addInitScript(() => localStorage.setItem('branchwork-anthropic-key', 'good-key'));
  await page.goto('http://localhost:4173/');
  await page.click('#pageBtn');
  await page.click('[data-padd]');
  const box = page.locator('#apSugg');
  await expect(box.locator('.spinner')).toBeVisible();
  await expect(box).toHaveAttribute('aria-busy', 'true');
  await expect(box.getByRole('status')).toHaveText('Loading suggested prompts');
  await page.locator('.modal').screenshot({ path: 'test-results/addpage-loading.png' });
  release();
  await expect(box.locator('.apsg')).toHaveCount(3);
  await expect(box.locator('.spinner')).toHaveCount(0);
  await expect(box).not.toHaveAttribute('aria-busy', 'true');
});
