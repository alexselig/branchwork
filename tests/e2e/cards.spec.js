import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route('https://fonts.googleapis.com/**', r => r.abort());
  await page.goto('http://localhost:4173/');
});

test('keep and dismiss sit at opposite edges of a suggestion card', async ({ page }) => {
  const card = page.locator('.note.tent').first();
  const [c, ok, no] = await Promise.all([
    card.boundingBox(),
    card.locator('[data-act="ok"]').boundingBox(),
    card.locator('[data-act="no"]').boundingBox(),
  ]);
  expect(ok.x - c.x).toBeLessThan(20);
  expect(c.x + c.width - (no.x + no.width)).toBeLessThan(20);
  expect(no.x - (ok.x + ok.width)).toBeGreaterThan(c.width / 3);
});

test('the expand button shows and hides a card’s details', async ({ page }) => {
  const card = page.locator('.note.tent').first();
  await expect(card.locator('.details')).toHaveCount(0);
  await card.locator('[data-act="details"]').click();
  await expect(card.locator('.details')).toContainText('Builds on');
  await expect(card.locator('.txt')).toBeVisible();
  await card.locator('[data-act="details"]').click();
  await expect(card.locator('.details')).toHaveCount(0);
});
