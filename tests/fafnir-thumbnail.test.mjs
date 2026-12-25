import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseHTML } from 'linkedom';

const readOutput = (path) => readFileSync(new URL(`../blood/dist/${path}`, import.meta.url), 'utf8');

function assertPicture(picture) {
  assert.ok(picture, 'Expected theme-aware Fafnir picture');
  assert.equal(picture.querySelector('source[media="(prefers-color-scheme: light)"]')?.getAttribute('srcset'), '/images/fafnir-latte.png');
  assert.equal(picture.querySelector('img')?.getAttribute('src'), '/images/fafnir-mocha.png');
}

function assertThumb(picture) {
  assert.ok(picture, 'Expected theme-aware Fafnir thumbnail');
  const light = picture.querySelector('source[media="(prefers-color-scheme: light)"]');
  assert.match(light?.getAttribute('srcset') ?? '', /^\/_next\/image\?url=%2Fimages%2Ffafnir-latte\.png&/);
  assert.match(picture.querySelector('img')?.getAttribute('src') ?? '', /^\/_next\/image\?url=%2Fimages%2Ffafnir-mocha\.png&/);
}

test('shipped Projects fragment renders Fafnir in both OS themes', () => {
  const { html } = JSON.parse(readOutput('projects/projects-fragment.json'));
  const { document } = parseHTML(html);
  const listings = document.querySelector('[data-renderer=blood]');
  const thumb = listings.querySelector('a.fn-project-thumb-link[href="/projects/fafnir"]');
  assertThumb(thumb?.querySelector('picture'));
  assert.equal(thumb.getAttribute('aria-label'), 'fafnir');
  assert.equal(thumb.querySelector('img').getAttribute('alt'), '');
  assert.equal(listings.querySelector('h2 a[href="/projects/fafnir"]')?.textContent.trim(), 'fafnir');
  const ordinary = listings.querySelector('a.fn-project-thumb-link[href="/projects/nocturne"]');
  assert.ok(ordinary.querySelector('img'));
  assert.equal(ordinary.querySelector('picture'), null);
});

test('standalone home and project detail reuse the themed artwork', () => {
  const home = parseHTML(readOutput('index.html')).document;
  assertThumb(home.querySelector('a.fn-project-thumb-link[href="/projects/fafnir"] picture'));
  const detail = parseHTML(readOutput('projects/fafnir/index.html')).document;
  assertPicture(detail.querySelector('main figure picture'));
});