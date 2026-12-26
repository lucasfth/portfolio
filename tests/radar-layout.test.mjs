import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Module, createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { parseHTML } from 'linkedom';
import swc from 'next/dist/build/swc/index.js';
import { renderRadar } from '../lib/radar/native.ts';

// Built by `npm run build:blood`.
const wasm = new WebAssembly.Module(readFileSync(new URL('../blood/dist/radar.wasm', import.meta.url)));
const hostname = `npub${'a'.repeat(59)}.blossom.band`;
const long = { title: 'long'.repeat(50), summary: 'unbroken'.repeat(75), source: 'Nostr', url: `https://${hostname}/post`, tag: 'other' };
const pick = (tag, title) => ({ title, summary: `"Quoted" & <b>æøå</b> 🚀 it's`, source: 'R&D', url: `https://www.example.com/?q="${title}"&x=1`, tag });
const mixed = [pick('web', 'First'), pick('unknown', 'Stray'), pick('local-llm', 'Model'), pick('web', 'Second'), long];

async function page({ edition, stale = false, native }) {
  const file = fileURLToPath(new URL('../app/radar/page.tsx', import.meta.url));
  const mod = new Module(file);
  const require = createRequire(file);
  mod.require = name => {
    if (name === '@/components/PageHero') return { default: () => null, __esModule: true };
    if (name === '@/components/PageSection') return { default: ({ children }) => children, __esModule: true };
    if (name === '@/lib/public-site') return { PUBLIC_SITE_URL: 'https://example.test' };
    if (name === '@/lib/radar/native') return { renderRadar: view => native ? renderRadar(view, wasm) : undefined };
    if (name === '@/lib/radar/publication') return {
      getRadarEdition: async () => { if (!edition) throw new Error('offline'); return edition; },
      radarEditionStale: () => stale,
    };
    return require(name);
  };
  mod._compile(swc.transformSync(readFileSync(file, 'utf8'), {
    filename: file,
    jsc: { parser: { syntax: 'typescript', tsx: true }, transform: { react: { runtime: 'automatic' } } },
    module: { type: 'commonjs' },
  }).code, file);
  const { document } = parseHTML(`<main>${renderToStaticMarkup(await mod.exports.default())}</main>`);
  return document.querySelector('main');
}

const edition = items => ({ generated: '2026-11-26T04:08:00Z', count_scanned: 327, items });

// Tags, attributes and text in document order, ignoring attribute order and the renderer marker.
function outline(node) {
  if (node.nodeType === 3) return node.textContent;
  const attributes = [...node.attributes].filter(a => a.name !== 'data-renderer').map(a => `${a.name}=${a.value}`).sort();
  return [node.localName, attributes, [...node.childNodes].map(outline)];
}

for (const [name, options] of Object.entries({
  'a mixed edition': { edition: edition(mixed) },
  'a stale edition': { edition: edition(mixed), stale: true },
  'an empty edition': { edition: edition([]) },
  'an unavailable edition': { edition: null },
})) {
  test(`Blood and React render the same Radar markup for ${name}`, async () => {
    const blood = (await page({ ...options, native: true })).firstElementChild;
    const react = await page({ ...options, native: false });
    assert.ok(blood.querySelector('[data-renderer="blood"]'), 'Blood must have rendered this page');
    assert.equal(react.querySelector('[data-renderer="blood"]'), null);
    assert.deepEqual([...blood.childNodes].map(outline), [...react.childNodes].map(outline));
  });
}

// Assert the wrapping contract on the rendered Radar row, not browser geometry.
test('Radar keeps long feed text in a shrinkable, wrapping column beside the arrow', async () => {
  const row = (await page({ edition: edition([long]), native: true })).querySelector('li > a');
  assert.equal(row.getAttribute('href'), long.url);
  const [text, icon] = row.children;
  assert.deepEqual([...text.children].map(node => node.textContent), [long.title, long.summary, `Nostr / ${hostname}`]);
  assert.ok(text.classList.contains('min-w-0'), 'the text column must be allowed to shrink');
  assert.ok(icon.classList.contains('shrink-0'), 'the arrow must keep its width');
  assert.ok(text.classList.contains('wrap-anywhere'), 'the text column must wrap unbroken feed text');
});

test('Blood grows its output for the largest edition and rejects unusable modules', () => {
  const item = { title: '&'.repeat(200), url: `https://e.dk/${'&'.repeat(2000)}`, summary: "'".repeat(600), source: '"'.repeat(200), host: 'e.dk', tag: 'web' };
  const html = renderRadar({ status: 's', notice: '', items: Array.from({ length: 40 }, () => item) }, wasm);
  assert.equal(html.match(/<li /g).length, 40);
  assert.ok(html.endsWith('</ul></div>'));
  assert.equal(renderRadar({ status: '', notice: '', items: [] }, null), undefined);
  const error = console.error;
  console.error = () => {};
  try {
    const empty = new WebAssembly.Module(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]));
    assert.equal(renderRadar({ status: '', notice: '', items: [] }, empty), undefined);
  } finally { console.error = error; }
});
