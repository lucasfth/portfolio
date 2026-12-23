import test from 'node:test';
import assert from 'node:assert/strict';
import { parseHTML } from 'linkedom';

const base = process.env.HOME_TEST_URL || 'http://127.0.0.1:4410';
const html = await fetch(base).then((r) => {
  assert.equal(r.status, 200);
  return r.text();
});
// Parse the document as HTML; this is text extraction, not HTML sanitization.
const { document } = parseHTML(html);
for (const node of document.querySelectorAll('script, style')) node.remove();
const text = document.body.textContent.replace(/\s+/g, ' ');
const headings = [...document.querySelectorAll('h2')].map((node) => node.textContent.trim());

test('HTML extraction excludes payloads and reads nested heading text', () => {
  const fixture = parseHTML('<html><body><script>payload</script ><h2><span>Selected</span> projects</h2></body></html>').document;
  for (const node of fixture.querySelectorAll('script, style')) node.remove();
  assert.equal(fixture.body.textContent, 'Selected projects');
  assert.equal(fixture.querySelector('h2').textContent, 'Selected projects');
});

test('homepage order is Writing, Aperture, Projects with no CV sections', () => {
  assert.deepEqual(headings.slice(0, 3), ['Writing', 'Aperture', 'Projects']);
  // CV section headings that belong on /about, not on the homepage.
  for (const title of ['IT Work experience', 'Volunteering', 'Languages', 'Education']) {
    assert.ok(!headings.includes(title), `CV section ${title} should not be on homepage`);
  }
});

test('home previews stay concise and link to complete collections', () => {
  const links = [...document.querySelectorAll('a[href]')].map((node) => node.getAttribute('href'));
  const projectLinks = new Set(
    [...document.querySelectorAll('#projects a[href^="/projects/"]')].map((node) => node.getAttribute('href'))
  );
  const writingLinks = new Set(
    [...document.querySelectorAll('#writing a[href^="/blog/"]')].map((node) => node.getAttribute('href'))
  );
  assert.equal(projectLinks.size, 4);
  assert.equal(writingLinks.size, 3);
  assert.ok(links.includes('/projects'));
  assert.ok(links.includes('/blog'));
  assert.ok(links.includes('/aperture'));
});

test('hero introduction is not repeated and one h1', () => {
  const tagline = 'Software engineer and photographer in Copenhagen. CTO at EcoRay.';
  assert.equal(text.split(tagline).length - 1, 1);
  assert.doesNotMatch(text, /Check out my projects here/);
  assert.equal(document.querySelectorAll('h1').length, 1);
});

test('all CV headings are present at /about', async () => {
  const aboutHtml = await fetch(base + '/about').then((r) => r.text());
  const { document: aboutDoc } = parseHTML(aboutHtml);
  for (const node of aboutDoc.querySelectorAll('script, style')) node.remove();
  const aboutHeadings = [...aboutDoc.querySelectorAll('h2')].map((n) => n.textContent.trim());
  for (const title of ['IT Work experience', 'Volunteering', 'Writing', 'Languages', 'Education']) {
    assert.ok(aboutHeadings.includes(title), `Missing ${title} at /about`);
  }
});