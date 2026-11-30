import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { appIsrCacheKey } from "vinext/internal/server/isr-cache";

const manifest = JSON.parse(readFileSync("dist/server/vinext-prerender.json", "utf8"));
const live = new Set(["/admin", "/game", "/radar", "/stats"]);
for (const route of live) {
  assert.ok(manifest.routes.some(row => row.route === route && row.status === "skipped"), `${route} must stay dynamic`);
}
const rendered = manifest.routes.filter(row => row.status === "rendered");
for (const row of rendered) {
  const path = row.path ?? row.route;
  assert.ok(!live.has(path) && !path.startsWith("/api/"), `Private or live route prerendered: ${path}`);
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
  assert.doesNotMatch(readFileSync(`${dir}/${file}`, "utf8"), /https?:\/\/[^\s"<>]*(?:workers\.dev|vinext\.invalid)|\/_vinext\/static-cache|"(?:runToken|access_token|refresh_token|normalizedNickname|count_scanned)"\s*:/i, file);
}
console.log(`${files.length} immutable HTML/RSC files inspected; admin, game, Radar and Stats are request-time`);
