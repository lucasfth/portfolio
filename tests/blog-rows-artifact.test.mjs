import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stageBlogRows } from "../blood/build-blood.mjs";

function writeRow(dir, name, row) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, name), `${JSON.stringify(row)}\n`);
}

function validRow(slug = "first-post") {
  return {
    slug,
    html: `<a href="/blog/${encodeURIComponent(slug)}">native</a>`,
  };
}

test("blog row stager preserves exact source order and explicit schema", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "blood-blog-rows-"));
  const artifact = join(dir, "blog-rows.json");
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  writeRow(dir, "02.json", validRow("second"));
  writeRow(dir, "01.json", validRow("first"));
  const rows = stageBlogRows(dir, artifact);

  assert.deepEqual(rows.map((row) => row.slug), ["first", "second"]);

  assert.deepEqual(rows.map((row) => row.slug), ["first", "second"]);
  assert.deepEqual(Object.keys(rows[0]), ["slug", "html"]);
  assert.deepEqual(JSON.parse(readFileSync(artifact, "utf8")), rows);
});

test("blog row stager rejects missing, malformed, duplicate and mismatched native rows", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "blood-blog-rows-invalid-"));
  const artifact = join(dir, "blog-rows.json");
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  assert.throws(() => stageBlogRows(join(dir, "missing"), artifact), /directory is missing/);

  writeRow(dir, "02.json", validRow("second"));
  assert.throws(() => stageBlogRows(dir, artifact), /order is invalid/);

  writeRow(dir, "01.json", { ...validRow("first"), extra: true });
  assert.throws(() => stageBlogRows(dir, artifact), /exactly slug and html/);

  writeRow(dir, "01.json", { slug: "first", html: "<a href=\"/blog/other\">x</a>" });
  assert.throws(() => stageBlogRows(dir, artifact), /href does not match/);

  writeRow(dir, "01.json", validRow("same"));
  writeRow(dir, "02.json", validRow("same"));
  assert.throws(() => stageBlogRows(dir, artifact), /duplicate slugs/);
});