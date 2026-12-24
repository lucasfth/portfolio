/**
 * Browser regression tests for Blood-generated enhancements.
 * Tests lightbox and theme toggle functionality.
 */
import { chromium } from '../../tools/node_modules/playwright/index.mjs';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import test from 'node:test';
import assert from 'node:assert/strict';

const __dirname = dirname(fileURLToPath(import.meta.url));
const BASE = process.env.BLOOD_TEST_BASE || 'http://127.0.0.1:4423';
const DIST = join(__dirname, '..', 'blood', 'dist');

test('theme toggle exists and works with computed colors', async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();

  await page.goto(`${BASE}/`);

  // Check theme toggle button exists
  const toggle = page.locator('#theme-toggle');
  assert.equal(await toggle.count(), 1, 'Theme toggle should exist');

  // Get initial computed background
  const initialBg = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue('--color-background').trim()
  );
  assert.ok(initialBg, 'Initial background should be set');

  // Click toggle
  await toggle.click();

  // Check theme changed
  const newTheme = await page.evaluate(() =>
    document.documentElement.getAttribute('data-theme')
  );
  assert.ok(['dark', 'light'].includes(newTheme), 'Theme should be set after toggle');

  // Check computed background changed
  const newBg = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue('--color-background').trim()
  );
  assert.notEqual(newBg, initialBg, 'Background should change after toggle');

  // Check localStorage
  const savedTheme = await page.evaluate(() =>
    localStorage.getItem('theme')
  );
  assert.equal(savedTheme, newTheme, 'Theme should be saved to localStorage');

  // Reload and check theme persists
  await page.reload();
  const persistedTheme = await page.evaluate(() =>
    document.documentElement.getAttribute('data-theme')
  );
  assert.equal(persistedTheme, newTheme, 'Theme should persist after reload');

  // Check computed background persists
  const persistedBg = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue('--color-background').trim()
  );
  assert.equal(persistedBg, newBg, 'Background should persist after reload');

  // Navigate to another route and check theme persists
  await page.goto(`${BASE}/blog`);
  const routeTheme = await page.evaluate(() =>
    document.documentElement.getAttribute('data-theme')
  );
  assert.equal(routeTheme, newTheme, 'Theme should persist across routes');

  await browser.close();
});

test('gallery lightbox opens and closes with native dialog', async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();

  await page.goto(`${BASE}/aperture/urban`);

  // Check gallery items exist
  const galleryItems = page.locator('.gallery-item');
  const itemCount = await galleryItems.count();
  assert.ok(itemCount > 0, 'Gallery should have items');

  // Click first item
  await galleryItems.first().click();

  // Check lightbox opened (native dialog)
  const dialog = page.locator('dialog.lightbox');
  assert.equal(await dialog.count(), 1, 'Lightbox dialog should open');

  // Check dialog is open
  const isOpen = await dialog.evaluate(el => el.open);
  assert.ok(isOpen, 'Dialog should be open');

  // Check lightbox has image
  const lightboxImg = dialog.locator('img');
  assert.equal(await lightboxImg.count(), 1, 'Lightbox should have image');

  // Check close button
  const closeBtn = dialog.locator('.lightbox-close');
  assert.equal(await closeBtn.count(), 1, 'Lightbox should have close button');

  // Click close
  await closeBtn.click();

  // Check lightbox closed
  assert.equal(await dialog.count(), 0, 'Lightbox should close');

  await browser.close();
});

test('gallery lightbox keyboard navigation with native dialog', async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();

  await page.goto(`${BASE}/aperture/urban`);

  // Click first item
  await page.locator('.gallery-item').first().click();

  // Check lightbox opened
  const dialog = page.locator('dialog.lightbox');
  assert.equal(await dialog.count(), 1, 'Lightbox should open');

  // Get initial image src
  const initialSrc = await dialog.locator('img').getAttribute('src');

  // Press right arrow
  await page.keyboard.press('ArrowRight');

  // Check image changed
  const newSrc = await dialog.locator('img').getAttribute('src');
  assert.notEqual(newSrc, initialSrc, 'Image should change on right arrow');

  // Press left arrow
  await page.keyboard.press('ArrowLeft');

  // Check image changed back
  const restoredSrc = await dialog.locator('img').getAttribute('src');
  assert.equal(restoredSrc, initialSrc, 'Image should restore on left arrow');

  // Press Escape
  await page.keyboard.press('Escape');

  // Check lightbox closed
  assert.equal(await dialog.count(), 0, 'Lightbox should close on Escape');

  await browser.close();
});

test('gallery lightbox focus restoration to exact trigger', async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();

  await page.goto(`${BASE}/aperture/urban`);

  // Get all gallery items
  const galleryItems = page.locator('.gallery-item');
  const itemCount = await galleryItems.count();
  assert.ok(itemCount > 1, 'Gallery should have multiple items');

  // Focus third item (index 2)
  const thirdItem = galleryItems.nth(2);
  await thirdItem.focus();

  // Verify focus is on third item
  let focusedClass = await page.evaluate(() => document.activeElement?.className);
  assert.ok(focusedClass?.includes('gallery-item'), 'Focus should be on gallery item');

  // Click to open lightbox
  await thirdItem.click();

  // Check lightbox opened
  const dialog = page.locator('dialog.lightbox');
  assert.equal(await dialog.count(), 1, 'Lightbox should open');

  // Close lightbox with Escape
  await page.keyboard.press('Escape');

  // Wait for focus to restore to exact trigger (third item)
  await page.waitForFunction(() => {
    const active = document.activeElement;
    const items = Array.from(document.querySelectorAll('.gallery-item'));
    const index = items.indexOf(active);
    return index === 2 && active?.className?.includes('gallery-item');
  }, { timeout: 5000 });

  // Verify focus
  const focusedElement = await page.evaluate(() => {
    const active = document.activeElement;
    return {
      className: active?.className,
      tagName: active?.tagName,
      index: Array.from(document.querySelectorAll('.gallery-item')).indexOf(active)
    };
  });

  assert.equal(focusedElement.index, 2, 'Focus should restore to exact trigger (third item)');
  assert.ok(focusedElement.className?.includes('gallery-item'), 'Focused element should be gallery item');

  await browser.close();
});


test('gallery lightbox preserves modifier-click behavior', async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();

  await page.goto(`${BASE}/aperture/urban`);

  // Check gallery items exist
  const galleryItems = page.locator('.gallery-item');
  const itemCount = await galleryItems.count();
  assert.ok(itemCount > 0, 'Gallery should have items');

  // Get first item's link href
  const firstItem = galleryItems.first();
  const href = await firstItem.getAttribute('href');

  // Click with meta key (should not open lightbox)
  await firstItem.click({ modifiers: ['Meta'] });

  // Check lightbox did NOT open
  const dialog = page.locator('dialog.lightbox');
  assert.equal(await dialog.count(), 0, 'Lightbox should not open with meta-click');

  // Click with ctrl key (should not open lightbox)
  await firstItem.click({ modifiers: ['Control'] });

  // Check lightbox did NOT open
  assert.equal(await dialog.count(), 0, 'Lightbox should not open with ctrl-click');

  await browser.close();
});

test('no-JS gallery remains usable', async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ javaScriptEnabled: false });

  await page.goto(`${BASE}/aperture/urban`);

  // Check gallery items exist and are clickable
  const galleryItems = page.locator('.gallery-item');
  const itemCount = await galleryItems.count();
  assert.ok(itemCount > 0, 'Gallery should have items without JS');

  // Check images are visible
  const images = page.locator('.gallery-item img');
  const imageCount = await images.count();
  assert.ok(imageCount > 0, 'Gallery should have images without JS');

  // Verify images have proper attributes
  for (let i = 0; i < Math.min(imageCount, 3); i++) {
    const img = images.nth(i);
    const src = await img.getAttribute('src');
    const alt = await img.getAttribute('alt');
    assert.ok(src, `Image ${i} should have src`);
    assert.ok(alt !== null, `Image ${i} should have alt attribute`);
  }

  await browser.close();
});
