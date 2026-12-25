import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseHTML } from "linkedom";

const { document } = parseHTML(readFileSync(process.argv[2], "utf8"));
assert.deepEqual([...document.querySelectorAll('link[rel="canonical"]')].map((link) => link.getAttribute("href")), ["https://www.lucashanson.dk/blog"]);
const rows = [...document.querySelectorAll('main .reveal a[href^="/blog/"]')];
assert.ok(rows.length, "no Blog rows in served HTML");
assert.equal(new Set(rows.map((row) => row.getAttribute("href"))).size, rows.length);
for (const row of rows) {
  assert.equal(row.getAttribute("data-renderer"), "blood", row.getAttribute("href"));
  assert.ok(row.querySelector("h2, h3")?.textContent.trim(), row.getAttribute("href"));
}
console.log(`Verified ${rows.length} native Blog rows in served HTML`);
