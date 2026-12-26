import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { nativeBodyKey } from "../lib/native-body-key.mjs";

const native = JSON.parse(readFileSync("blood/dist/native-pages.json", "utf8"));
const records = JSON.parse(readFileSync("blood/records.json", "utf8"));
const escape = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function outline(html) {
  const { document } = parseHTML(`<html><body>${html}</body></html>`);
  // React hoists image preloads as <link>; they are not Markdown content.
  document.querySelectorAll(".sr-only, link").forEach((node) => node.remove());
  return {
    text: document.body.textContent.replace(/\s+/g, ""),
    tags: [...document.body.querySelectorAll("*")].map((n) => n.localName)
      .filter((tag) => !["span", "tbody", "thead"].includes(tag)),
    links: [...document.querySelectorAll("a")].map((n) => n.getAttribute("href")),
    alts: [...document.querySelectorAll("img")].map((n) => n.getAttribute("alt")),
  };
}

test("native bodies match React Markdown for every source on the site", () => {
  assert.equal(native.bodies.length, records.bodies.length);
  for (const { key, markdown } of records.bodies) {
    assert.equal(key, nativeBodyKey(markdown));
    const body = native.bodies.find((b) => b.key === key);
    const html = body.parts.map((p) => p.html ?? `<pre><code>${escape(p.code)}</code></pre>`).join("");
    const react = renderToStaticMarkup(createElement(ReactMarkdown, { remarkPlugins: [remarkGfm] }, markdown));
    assert.deepEqual(outline(html), outline(react), markdown.slice(0, 80));
  }
});

test("native external links open safely and announce the new tab", () => {
  const html = native.bodies.flatMap((b) => b.parts).map((p) => p.html ?? "").join("");
  for (const [link, href] of html.matchAll(/<a href="([^"]*)".*?<\/a>/gs)) {
    const external = !/^[/#]/.test(href);
    assert.equal(link.includes('target="_blank" rel="noopener noreferrer"'), external, href);
    assert.equal(link.includes("(opens in a new tab)"), external, href);
  }
});

test("native lists cover the homepage and Aperture", () => {
  assert.deepEqual(native.posts.map((r) => r.id), records.posts.map((r) => r.slug));
  assert.deepEqual(native.projects.map((r) => r.id), records.projects.slice(0, 4).map((r) => r.slug));
  assert.deepEqual(native.photos.map((r) => r.id), records.homePhotos.map((r) => r.id));
  assert.deepEqual(native.galleries.map((r) => r.id), records.galleries.map((r) => r.id));
});

test("native gallery photos cover every source image with its label and alt text", () => {
  const images = records.galleries.flatMap((g) => records.galleryImages[g.id]);
  assert.deepEqual(native.images.map((r) => r.id).sort(), images.map((i) => i.src).sort());
  for (const { id, html } of native.images) {
    const { document } = parseHTML(`<html><body>${html}</body></html>`);
    const buttons = document.querySelectorAll("button.gallery-item");
    const expected = parseHTML(`<p>${images.find((i) => i.src === id).alt}</p>`).document.querySelector("p").textContent;
    assert.equal(buttons.length, 1, id);
    assert.equal(buttons[0].getAttribute("aria-label"), `Enlarge image ${expected}`);
    assert.equal(document.querySelector("img").getAttribute("alt"), expected);
  }
});
