import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseHTML } from "linkedom";

const rows = JSON.parse(readFileSync(new URL("../blood/dist/blog/blog-rows.json", import.meta.url), "utf8"));
const source = readFileSync(new URL("../components/PostRow.tsx", import.meta.url), "utf8");

test("native blog rows preserve the production content order and exact PostRow structure", () => {
  assert.ok(rows.length > 0);
  assert.deepEqual(Object.keys(rows[0]).sort(), ["html", "slug"]);

  rows.forEach((row, index) => {
    const { document } = parseHTML(`<div id="root">${row.html}</div>`);
    const anchor = document.querySelector("#root")?.firstElementChild;
    assert.equal(anchor.tagName, "A");
    assert.equal(anchor.getAttribute("data-renderer"), "blood");
    assert.equal(anchor.getAttribute("href"), `/blog/${encodeURIComponent(row.slug)}`);
    assert.equal(anchor.className, "group flex items-center justify-between gap-6 border-b border-border py-6 transition-colors duration-300 hover:bg-foreground/[0.03]");

    const [left, right] = [...anchor.children];
    assert.equal(left.className, "flex min-w-0 items-baseline gap-6");
    assert.equal(right.className, "flex shrink-0 items-center gap-4");

    const [number, content] = [...left.children];
    assert.equal(number.className, "hidden font-mono text-xs text-muted-foreground sm:block");
    assert.equal(number.textContent, String(index + 1).padStart(2, "0"));
    assert.equal(content.className, "min-w-0");

    const [title, mobileDate, description] = [...content.children];
    assert.equal(title.tagName, "H2");
    assert.equal(title.className, "text-balance font-heading text-xl tracking-tight sm:text-3xl");
    assert.equal(mobileDate.tagName, "TIME");
    assert.deepEqual([...mobileDate.getAttributeNames()].sort(), ["class", "dateTime"]);
    assert.equal(mobileDate.getAttribute("class"), "mt-2 block font-mono text-xs text-muted-foreground md:hidden");
    assert.equal(description.tagName, "P");
    assert.equal(description.className, "mt-1 line-clamp-2 max-w-xl text-sm text-muted-foreground");

    const [desktopDate, arrowWrap] = [...right.children];
    assert.equal(desktopDate.tagName, "SPAN");
    assert.equal(desktopDate.className, "hidden font-mono text-xs uppercase tracking-[0.14em] text-muted-foreground md:block");
    assert.equal(desktopDate.textContent, mobileDate.textContent);
    assert.equal(arrowWrap.className, "grid size-9 place-items-center rounded-full border border-border text-muted-foreground transition-all duration-300 group-hover:border-border-strong group-hover:text-foreground");
    assert.equal(arrowWrap.querySelector("svg").getAttribute("width"), "16");
    assert.equal(arrowWrap.querySelector("svg").getAttribute("height"), "16");
  });
});

test("production Reveal wrapper keeps stagger and per-row native HTML fallback", () => {
  const page = readFileSync(new URL("../app/blog/page.tsx", import.meta.url), "utf8");
  assert.match(page, /blogRows\?\.\[i\]\?\.slug === post\.slug/);
  assert.match(page, /<Reveal key=\{post\.slug\} delay=\{i \* 60\}>/);
  assert.match(page, /<div dangerouslySetInnerHTML=\{\{ __html: blogRows\[i\]\.html \}\} \/>/);
  assert.match(page, /<PostRow post=\{post\} index=\{i\} \/>/);
  assert.match(source, /className="group flex items-center justify-between gap-6 border-b border-border py-6 transition-colors duration-300 hover:bg-foreground\/\[0\.03\]"/);
});