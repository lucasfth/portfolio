import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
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


// Opt-in CI requirement: verify Blood marker and links in packaged /projects HTML
const bloodMarkerEnabled = process.env.BLOOD_MARKER_VERIFICATION === "true";
if (bloodMarkerEnabled) {
  const projectsPath = "/projects";
  const htmlHash = createHash("sha256").update(appIsrCacheKey(projectsPath, "html", manifest.buildId)).digest("hex");
  const htmlFile = join(dir, `${htmlHash}.html`);

  const html = readFileSync(htmlFile, "utf8");
  assert.ok(html.includes('data-renderer="blood"'), "/projects must contain data-renderer=blood marker");
  for (const file of readdirSync("public/content/projects")) {
    if (file.endsWith(".md")) {
      assert.ok(html.includes(`href="/projects/${file.slice(0, -3)}"`), `Missing project link for ${file}`);
    }
  }
  console.log("Blood marker and project links verified in packaged /projects HTML");
}
