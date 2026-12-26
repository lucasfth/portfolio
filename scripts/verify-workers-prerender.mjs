import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { appIsrCacheKey } from "vinext/internal/server/isr-cache";

const manifest = JSON.parse(readFileSync("dist/server/vinext-prerender.json", "utf8"));
const publicPages = new Set(["/", "/about", "/aperture", "/bitcoin", "/blog", "/contact", "/developers", "/privacy", "/projects", "/404"]);
for (const collection of ["aperture", "blog", "projects"]) {
  for (const file of readdirSync(`public/content/${collection}`)) {
    if (file.endsWith(".md")) publicPages.add(`/${collection}/${file.slice(0, -3)}`);
  }
}
const live = new Set(["/admin", "/game", "/radar", "/stats"]);
for (const route of live) {
  assert.ok(manifest.routes.some(row => row.route === route && row.status === "skipped"), `${route} must stay dynamic`);
}
const rendered = manifest.routes.filter(row => row.status === "rendered");
for (const row of rendered) {
  const path = row.path ?? row.route;
  assert.ok(publicPages.has(path), `Route is not approved for public prerender: ${path}`);
}
const dir = ".cloudflare/output/v1/workers/default/assets/_vinext/static-cache";
const files = readdirSync(dir).filter(name => /\.(html|rsc)$/.test(name));
assert.ok(files.length > 0, "No immutable HTML/RSC to inspect");
const expected = rendered.filter(row => row.router === "app").flatMap(row => {
  const path = row.path ?? row.route;
  return (path === "/404" ? ["html"] : ["html", "rsc"]).map(kind => {
    const hash = createHash("sha256").update(appIsrCacheKey(path, kind, manifest.buildId)).digest("hex");
    return `${hash}.${kind}`;
  });
});
assert.deepEqual(files.sort(), expected.sort(), "Only expected public HTML/RSC may be packaged");
for (const file of files) {
  const text = readFileSync(`${dir}/${file}`, "utf8").replaceAll('\\"', '"');
  assert.ok(!/https?:\/\/[^\s"<>]*(?:workers\.dev|vinext\.invalid|supabase\.co\/rest\/v1)|\/_vinext\/static-cache|"(?:runToken|access_token|refresh_token|normalizedNickname|normalized_nickname|count_scanned|settlement_receipt|paymentRef|admin_reports)"\s*:/i.test(text), `Forbidden data in ${file}`);
}
const output = ".cloudflare/output/v1/workers/default";
let scanned = 0;
let remoteValidator = false;
for (const subtree of ["assets", "bundle"]) {
  for (const name of readdirSync(`${output}/${subtree}`, { recursive: true })) {
    if (!/\.(?:js|mjs|cjs|json|html|rsc|map)$/u.test(name)) continue;
    const text = readFileSync(`${output}/${subtree}/${name}`, "utf8");
    if (subtree === "bundle" && /\.(?:js|mjs|cjs)$/u.test(name)) {
      assert.ok(!/onnxruntime-web\/(?:dist|wasm)|model_q8\.onnx|harper\.js\/binary/u.test(text), `Local validator packaged in ${name}`);
      remoteValidator ||= text.includes(":10000/validate") && text.includes("GAME_VALIDATOR_KEY");
    }
    assert.ok(!/\bsb_secret_[\w-]{16,}/u.test(text), `Secret key in ${subtree}/${name}`);
    for (const [, payload] of text.matchAll(/\beyJ[\w-]+\.(eyJ[\w-]+)\.[\w-]+/gu)) {
      const decoded = Buffer.from(payload, "base64url").toString("utf8");
      assert.ok(!/"role"\s*:\s*"(?:service_role|supabase_admin)"/u.test(decoded), `Privileged JWT in ${subtree}/${name}`);
    }
    scanned++;
  }
}
assert.ok(remoteValidator, "No remote game validator found in the executable Worker bundle");
assert.ok(scanned > files.length, "No Worker chunks inspected");
console.log(`${scanned} packaged text files scanned for privileged keys`);
console.log(`${files.length} immutable HTML/RSC files inspected; admin, game, Radar and Stats are request-time`);


// Opt-in CI requirement: verify the packaged Blood Projects and Blog slices.
const bloodMarkerEnabled = process.env.BLOOD_MARKER_VERIFICATION === "true";
if (bloodMarkerEnabled) {
  const packagedHtml = (path) => {
    const hash = createHash("sha256").update(appIsrCacheKey(path, "html", manifest.buildId)).digest("hex");
    const file = join(dir, `${hash}.html`);
    assert.ok(existsSync(file), `Packaged HTML is missing for ${path}`);
    return readFileSync(file, "utf8");
  };

  const projectsHtml = packagedHtml("/projects");
  assert.ok(projectsHtml.includes('data-renderer="blood"'), "/projects must contain data-renderer=blood marker");
  for (const file of readdirSync("public/content/projects")) {
    if (file.endsWith(".md")) {
      assert.ok(projectsHtml.includes(`href="/projects/${file.slice(0, -3)}"`), `Missing project link for ${file}`);
    }
  }

  const blogPath = "/blog";
  const blogHtml = packagedHtml(blogPath);
  const trackedBlogRows = JSON.parse(readFileSync("lib/generated/blog-rows.json", "utf8"));
  assert.ok(Array.isArray(trackedBlogRows), "Tracked Blog artifact must be an array");
  assert.ok(trackedBlogRows.length > 0, "Staged Blog artifact must contain rows");
  assert.ok(blogHtml.includes('data-renderer="blood"'), "/blog must contain native row markers");
  for (const row of trackedBlogRows) {
    assert.deepEqual(Object.keys(row).sort(), ["html", "slug"]);
    assert.ok(blogHtml.includes(row.html), `Packaged /blog is missing native row ${row.slug}`);
    assert.ok(blogHtml.includes(`href="/blog/${encodeURIComponent(row.slug)}"`), `Missing encoded Blog link for ${row.slug}`);
  }

  // The packaged HTML must retain the existing React Reveal wrappers and
  // their deterministic 0,60,...,780ms delays around each native row. The RSC
  // payload carries the same native row HTML through the client reference.
  for (let index = 0; index < trackedBlogRows.length; index++) {
    const expectedDelay = index * 60;
    const wrapper = expectedDelay === 0
      ? 'class="reveal">'
      : `class="reveal" style="transition-delay:${expectedDelay}ms">`;
    assert.ok(blogHtml.includes(wrapper), `Missing Reveal wrapper for delay ${expectedDelay}ms`);
  }
  const rscHash = createHash("sha256").update(appIsrCacheKey(blogPath, "rsc", manifest.buildId)).digest("hex");
  const rsc = readFileSync(join(dir, `${rscHash}.rsc`), "utf8").replaceAll('\\"', '"');
  for (const row of trackedBlogRows) {
    assert.ok(rsc.includes(row.html), `Blog RSC is missing native row ${row.slug}`);
  }

  // Every page body and list must come from Blood, never the React fallback.
  const native = JSON.parse(readFileSync("lib/generated/native-pages.json", "utf8"));
  assert.ok(native, "Native page artifact must be staged");
  const slugs = (folder) => readdirSync(`public/content/${folder}`)
    .filter((file) => file.endsWith(".md")).map((file) => file.slice(0, -3));
  const bodyRoutes = ["/about", "/bitcoin", "/contact", "/privacy", "/developers",
    ...slugs("projects").map((slug) => `/projects/${slug}`),
    ...native.posts.map((post) => `/blog/${post.id}`)];
  for (const path of bodyRoutes) {
    const html = packagedHtml(path);
    const bodies = html.match(/<div class="md-body"[^>]*>/g) ?? [];
    assert.ok(bodies.length > 0, `${path} has no rendered body`);
    assert.ok(bodies.every((tag) => tag.includes('data-renderer="blood"')), `${path} fell back to React Markdown`);
  }
  const homeHtml = packagedHtml("/");
  for (const row of [...native.posts, ...native.projects, ...native.photos]) {
    assert.ok(homeHtml.includes(row.html), `Homepage is missing native row ${row.id}`);
  }
  const apertureHtml = packagedHtml("/aperture");
  for (const row of native.galleries) {
    assert.ok(apertureHtml.includes(row.html), `/aperture is missing native tile ${row.id}`);
  }

  const galleryHtml = slugs("aperture").map((slug) => packagedHtml(`/aperture/${slug}`)).join("");
  assert.ok(native.images.length > 0, "Native gallery photos must be staged");
  for (const row of native.images) {
    assert.ok(galleryHtml.includes(row.html), `Gallery pages are missing native photo ${row.id}`);
  }

  console.log("Blood marker, Projects links, Blog rows, encoded hrefs and Reveal delays verified in packaged HTML/RSC");
}