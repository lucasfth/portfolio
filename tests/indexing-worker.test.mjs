import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { after, test } from "node:test";
import { DOMParser, parseHTML } from "linkedom";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";

// Run after npm run build. Use the packaged Worker, real static assets and
// packaged routing settings, without production bindings or outbound traffic.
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

for (const path of ["/", "/blog", "/projects/fafnir", "/blog/nokia-klaus-voice-terminal", "/aperture", "/about", "/bitcoin", "/developers"]) {
  test(`${path} serves its own www canonical`, async () => {
    const response = await get(path);
    const doc = parseHTML(await response.text()).document;
    assert.deepEqual([...doc.querySelectorAll('link[rel="canonical"]')].map((el) => el.getAttribute("href")), [`${site}${path === "/" ? "" : path}`]);
    const openGraph = doc.querySelector('meta[property="og:url"]');
    assert.equal(openGraph?.getAttribute("content"), `${site}${path === "/" ? "" : path}`);
    for (const el of doc.querySelectorAll('meta[property="og:image"], meta[name="twitter:image"]')) {
      assert.equal(new URL(el.getAttribute("content")).origin, site);
    }
    if (path === "/") {
      assert.equal(doc.querySelector('link[rel="alternate"][type="application/rss+xml"]')?.getAttribute("href"), `${site}/rss.xml`);
    }
    assert.doesNotMatch(response.headers.get("x-robots-tag") ?? "", /\bnoindex\b/i);
    assert.doesNotMatch(doc.querySelector('meta[name="robots"]')?.getAttribute("content") ?? "", /\bnoindex\b/i);
  });
}

test("robots advertises the www sitemap", async () => {
  const robots = await get("/robots.txt");
  assert.equal(robots.headers.get("x-robots-tag"), null);
  const text = await robots.text();
  assert.deepEqual(text.match(/^Disallow:.*$/gm), ["Disallow:"]);
  assert.deepEqual(text.match(/^Sitemap: .+$/gm), [`Sitemap: ${site}/sitemap.xml`]);
});

test("the sitemap contains only www public pages", async () => {
  const sitemap = await get("/sitemap.xml");
  assert.equal(sitemap.headers.get("x-robots-tag"), null);
  const xml = new DOMParser().parseFromString(await sitemap.text(), "application/xml");
  const urls = [...xml.querySelectorAll("url > loc")].map((el) => new URL(el.textContent));
  assert.ok(urls.some((url) => url.pathname === "/projects/fafnir"));
  assert.ok(urls.some((url) => url.pathname === "/blog/nokia-klaus-voice-terminal"));
  for (const url of urls) {
    assert.equal(url.origin, site, url.href);
    assert.doesNotMatch(url.pathname, /^\/(?:admin(?:\/|$)|rss\.xml$)/);
  }
});

test("RSS stays readable with www links and stable IDs", async () => {
  const rss = await get("/rss.xml");
  assert.match(rss.headers.get("content-type") ?? "", /^application\/(?:rss\+)?xml\b/);
  const xml = new DOMParser().parseFromString(await rss.text(), "application/xml");
  assert.equal(xml.documentElement.localName, "rss");
  assert.equal(xml.querySelector("channel > link")?.textContent, `${site}/blog`);
  assert.equal(xml.querySelector('[rel="self"]')?.getAttribute("href"), `${site}/rss.xml`);
  const items = [...xml.querySelectorAll("item")];
  assert.ok(items.some((item) => item.querySelector("guid")?.textContent === "https://lucashanson.dk/blog/nokia-klaus-voice-terminal"));
  for (const item of items) assert.ok(item.querySelector("link")?.textContent.startsWith(`${site}/blog/`));
});

test("RSS returns noindex on GET and HEAD", async () => {
  const rss = await get("/rss.xml");
  assert.equal(rss.headers.get("x-robots-tag"), "noindex");
  const head = await get("/rss.xml", { method: "HEAD" });
  assert.equal(head.headers.get("x-robots-tag"), "noindex");
  assert.equal(await head.text(), "");
});

test(".md mirrors declare the canonical HTML URL", async () => {
  const cases = [
    ["/index.md", site],
    ["/about.md", `${site}/about`],
    ["/blog/first-post.md", `${site}/blog/first-post`],
  ];
  for (const [mdPath, canonical] of cases) {
    const response = await get(mdPath);
    const link = response.headers.get("link") ?? "";
    assert.ok(
      link.includes(`<${canonical}>; rel="canonical"`),
      `${mdPath}: Link header is missing the canonical declaration: ${link}`,
    );
  }
});

test("discovery documents stay on the www host", async () => {
  const llms = await get("/llms.txt");
  assert.doesNotMatch(await llms.text(), /https:\/\/lucashanson\.dk/);
  const catalog = await get("/.well-known/api-catalog");
  assert.doesNotMatch(await catalog.text(), /https:\/\/lucashanson\.dk/);
  const openapi = await get("/openapi.json");
  const spec = JSON.parse(await openapi.text());
  for (const server of spec.servers ?? []) {
    assert.equal(new URL(server.url).host, "www.lucashanson.dk");
  }
});

test("rendered content links stay on the www host", async () => {
  for (const path of ["/", "/projects/nocturne", "/blog", "/developers"]) {
    const response = await get(path);
    const doc = parseHTML(await response.text()).document;
    const bareApex = [...doc.querySelectorAll('a[href^="https://lucashanson.dk"]')]
      .map((el) => el.getAttribute("href"));
    assert.deepEqual(bareApex, [], `${path} still links to the apex host`);
  }
});
