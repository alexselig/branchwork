import { test, expect } from '@playwright/test';
import { mockAnthropic, mockGoogle } from './mocks.js';

test.beforeEach(async ({ page }) => {
  await page.route('https://fonts.googleapis.com/**', r => r.abort());
});

test('asks for an API key, rejects a bad one and uses a good one for ideas', async ({ page }) => {
  const calls = await mockAnthropic(page);
  await page.goto('http://localhost:4173/');
  await expect(page.locator('#mwrap')).toHaveAttribute('data-h', 'down');
  await expect(page.locator('#mStat')).toContainText('Anthropic API key');

  await page.click('#gearB');
  await expect(page.locator('#apiSet')).toBeVisible();
  await page.fill('#akIn', 'bad-key');
  await page.click('#akSave');
  await expect(page.locator('#akStat')).toHaveText('Anthropic rejected that key.');
  await page.fill('#akIn', 'good-key');
  await page.click('#akSave');
  await expect(page.locator('#akStat')).toHaveText('Key saved. Claude is connected.');
  await expect(page.locator('#mwrap')).toHaveAttribute('data-h', 'ok');
  await page.click('#gearB');

  // Keep a suggestion from the demo board, then select it: its ideas come from the API.
  await page.keyboard.press('2');
  await page.locator('.note', { hasText: 'Cat tower' }).click();
  await expect(page.locator('.note', { hasText: 'Idea number' }).first()).toBeVisible();
  expect(calls.filter(c => c.key === 'good-key').length).toBeGreaterThanOrEqual(2);
});

test('saves to and opens from Google Drive', async ({ page }) => {
  const files = await mockGoogle(page);
  await page.goto('http://localhost:4173/');
  await page.click('#gearB');
  await expect(page.locator('#driveAuto')).toBeDisabled();
  await page.fill('#gcIn', 'test.apps.googleusercontent.com');
  await page.click('#gcSave');
  await expect(page.locator('#driveAuto')).toBeEnabled();
  await expect(page.locator('#driveAuto')).toBeChecked();
  await expect(page.locator('#driveStat')).toHaveText('On · click Save to sign in to Google');
  await expect(page.locator('#saveTop')).toContainText('Sign in');
  await page.click('#saveTop');
  await expect(page.locator('#driveStat')).toHaveText('Saved to Drive just now');
  expect(Object.values(files).some(f => /Branchwork\.json$/.test(f.name))).toBe(true);

  await page.click('#gearB');
  await page.click('#driveOpen');
  await page.locator('[data-dopen]').first().click();
  await expect(page.locator('#driveStat')).toHaveText('Opened from Drive');
});

test('cleans up the layout in a background worker', async ({ page }) => {
  await page.goto('http://localhost:4173/');
  await page.keyboard.press('Shift+A');
  await page.click('#cleanB');
  await expect(page.locator('#toast')).toContainText('Cleaned up');
  expect(page.workers().length).toBe(1);
});
