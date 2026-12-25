import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { after, test } from "node:test";
import { parseHTML } from "linkedom";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";

const root = resolve(".cloudflare/output/v1/workers/default");
const config = JSON.parse(readFileSync(`${root}/worker.config.json`, "utf8"));
const main = config.manifest.mainModule;
const files = readdirSync(`${root}/bundle`, { recursive: true }).filter(
  (path) => path !== main && !path.startsWith("ssr/") && /\.(js|wasm)$/.test(path),
);
const worker = new Miniflare(convertV4MiniflareOptions({ workers: [{
  name: "portfolio",
  modules: [main, ...files].map((path) => ({
    path,
    type: path.endsWith(".wasm") ? "CompiledWasm" : "ESModule",
    contents: readFileSync(`${root}/bundle/${path}`),
  })),
  compatibilityDate: config.compatibilityDate,
  compatibilityFlags: config.compatibilityFlags,
  assets: {
    directory: `${root}/assets`,
    binding: "ASSETS",
    run_worker_first: config.assets.runWorkerFirst,
    routerConfig: { has_user_worker: true },
    assetConfig: {
      html_handling: config.assets.htmlHandling,
      not_found_handling: config.assets.notFoundHandling,
    },
  },
  outboundService(request) { throw new Error(`Unexpected outbound request: ${request.url}`); },
}] }));
after(() => worker.dispose());

const site = "https://www.lucashanson.dk";
async function get(path, init) {
  const response = await worker.dispatchFetch(`${site}${path}`, { redirect: "manual", ...init });
  if (response.status !== 200) assert.fail(`${path}: HTTP ${response.status}: ${(await response.text()).slice(0, 1000)}`);
  return response;
}

test("packaged /blog keeps native rows inside the existing React Reveal order", async () => {
  const rows = JSON.parse(readFileSync("lib/generated/blog-rows.json", "utf8"));
  const response = await get("/blog");
  const { document } = parseHTML(await response.text());
  const revealed = [...document.querySelectorAll(".reveal")];
  assert.equal(revealed.length, rows.length);
  revealed.forEach((wrapper, index) => {
    assert.equal(wrapper.getAttribute("style") ?? "", index === 0 ? "" : `transition-delay:${index * 60}ms`);
    const anchor = wrapper.querySelector("a[href]");
    assert.ok(anchor, `Reveal ${index} has no row anchor`);
    assert.equal(anchor.getAttribute("data-renderer"), "blood");
    assert.equal(anchor.getAttribute("href"), `/blog/${encodeURIComponent(rows[index].slug)}`);
    assert.equal(anchor.className, "group flex items-center justify-between gap-6 border-b border-border py-6 transition-colors duration-300 hover:bg-foreground/[0.03]");
    // Compare the parsed DOM rather than serializer-specific self-closing tags
    // and entity syntax; the source artifact itself is checked byte-for-byte by
    // tests/blog-rows.test.mjs and scripts/verify-workers-prerender.mjs.
    const parsed = parseHTML(`<div id="root">${rows[index].html}</div>`).document.querySelector("#root");
    assert.equal(wrapper.querySelector("div")?.innerHTML, parsed?.innerHTML);
  });
});

test("packaged /blog negotiates Markdown without losing the HTML route", async () => {
  const html = await get("/blog", { headers: { accept: "text/html" } });
  assert.match(html.headers.get("content-type") ?? "", /^text\/html\b/);
  const markdown = await get("/blog", { headers: { accept: "text/markdown" } });
  assert.match(markdown.headers.get("content-type") ?? "", /^text\/markdown\b/);
  assert.ok((await markdown.text()).trim().length > 0);
});