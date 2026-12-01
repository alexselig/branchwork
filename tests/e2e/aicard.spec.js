import { test, expect } from '@playwright/test';
import { seedPage } from './mocks.js';

const MD = '## Hook\nYour cat is not being naughty.\n\n- **Claws** need upkeep\n- Scent marks territory';

test('an AI card writes content for a chunk and for the page', async ({ page }) => {
  const prompts = [];
  await page.route('https://fonts.googleapis.com/**', r => r.abort());
  await page.route('https://api.anthropic.com/**', async route => {
    const body = JSON.parse(route.request().postData());
    prompts.push(body.messages[0].content.at(-1).text);
    const ev = (t, d) => `event: ${t}\ndata: ${JSON.stringify({ type: t, ...d })}\n\n`;
    await route.fulfill({
      headers: { 'content-type': 'text/event-stream', 'access-control-allow-origin': '*' },
      body:
        ev('message_start', { message: { model: body.model } }) +
        ev('content_block_delta', { delta: { type: 'text_delta', text: MD.slice(0, 15) } }) +
        ev('content_block_delta', { delta: { type: 'text_delta', text: MD.slice(15) } }) +
        ev('message_stop', {}),
    });
  });
  await page.addInitScript(seedPage);
  await page.goto('http://localhost:4173/');
  await expect(page.locator('#seriesView h1')).toHaveText('Video series');

  // Chunk-level card: add, type a prompt, generate with Ctrl+Enter.
  await page.locator('[data-sid="c1"] [data-s="gadd"]').click();
  const card = page.locator('[data-sid="c1"] .gcard');
  await expect(card.locator('textarea')).toBeFocused();
  await card.locator('textarea').fill('Write a 30-second hook');
  await card.locator('textarea').press('Control+Enter');
  await expect(card.locator('.gout h3')).toHaveText('Hook');
  await expect(card.locator('.gout strong')).toHaveText('Claws');
  await expect(card.locator('[data-s="ggen"]')).toContainText('Regenerate');
  expect(prompts[0]).toContain('Request: Write a 30-second hook');
  expect(prompts[0]).toContain('chunk "Why cats scratch"');

  // Page-level card from a suggested prompt.
  await page.locator('[data-s="gaddpage"]').first().click();
  const pcard = page.locator('.spgens .gcard');
  await pcard.locator('[data-s="gsugg"]').first().click();
  await expect(pcard.locator('.gout h3')).toHaveText('Hook');
  expect(prompts[1]).toContain('belongs to the whole page');

  // Cards survive a reload, and can be deleted.
  await page.reload();
  await expect(page.locator('[data-sid="c1"] .gcard .gout h3')).toHaveText('Hook');
  await expect(page.locator('[data-sid="c1"] .gcard textarea')).toHaveValue('Write a 30-second hook');
  await page.locator('[data-sid="c1"] .gcard [data-s="gdel"]').click();
  await expect(page.locator('[data-sid="c1"] .gcard')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/aicard.png', fullPage: true });
});
