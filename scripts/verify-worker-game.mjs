import { createHmac } from "node:crypto";
import { createWitness, getTimeBucket, getUtcDate } from "../lib/game/challenge.ts";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { setTimeout } from "node:timers/promises";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";

const root = resolve(".cloudflare/output/v1/workers/default");
const config = JSON.parse(readFileSync(`${root}/worker.config.json`, "utf8"));
const main = config.manifest.mainModule;
const files = readdirSync(`${root}/bundle`, { recursive: true }).filter(
  (path) => path !== main && /\.(js|wasm)$/.test(path),
);
const modules = [main, ...files].map((path) => ({
  path,
  type: path.endsWith(".wasm") ? "CompiledWasm" : "ESModule",
  contents: readFileSync(`${root}/bundle/${path}`),
}));
const key = "b".repeat(64);
const calls = [];
const ogAssets = new Set(["/fonts/Inter-Bold.ttf", "/fonts/SpaceMono-Regular.ttf", "/brand/hbit-mark-warm-on-dark.svg"]);
const ogReads = new Set();
const runSecret = "a".repeat(48);
let challengeHostname = "wrong.lucashanson.dk";
let verificationCalls = 0;
let runUsed = false;
let healthy = true;
let scores = [];
let leaderboardReads = 0;
let radarReads = 0;
const worker = new Miniflare(convertV4MiniflareOptions({ workers: [{
  name: "portfolio",
  modules,
  compatibilityDate: config.compatibilityDate,
  compatibilityFlags: config.compatibilityFlags,
  bindings: {
    GAME_RUN_SECRET: runSecret, GAME_VALIDATOR_KEY: key,
    CLOUDFLARE_TURNSTILE_SECRET_KEY: "fixture-turnstile-key",
    SUPABASE_URL: "https://leaderboard.test", SUPABASE_SECRET_KEY: "fixture-key",
  },
  ratelimits: { GAME_RATE_LIMIT: { namespace_id: "27101", simple: { limit: 30, period: 10 } } },
  serviceBindings: { ASSETS(request) {
    const { pathname } = new URL(request.url);
    if (!ogAssets.has(pathname)) return new Response(null, { status: 404 });
    ogReads.add(pathname);
    return new Response(readFileSync(`${root}/assets${pathname}`));
  } },
  outboundService: async (request) => {
    const url = new URL(request.url);
    if (url.href === "https://challenges.cloudflare.com/turnstile/v0/siteverify") {
      assert.equal(request.method, "POST");
      verificationCalls++;
      return Response.json({ success: true, hostname: challengeHostname, action: "game_score" });
    }
    if (url.pathname === "/rest/v1/rpc/get_radar_edition") {
      radarReads++;
      return Response.json({ generated: new Date().toISOString(), count_scanned: 9, items: [
        { title: "Blødt <radar>", url: "https://www.example.com/a?b=1&c=2", source: "Fixture", summary: "R&D", tag: "web", score: 5, kind: "news", ts: 1 },
      ] });
    }
    if (url.origin === "https://leaderboard.test") {
      if (url.pathname === "/rest/v1/game_used_runs") {
        assert.equal(request.method, "GET");
        assert.equal(url.searchParams.get("select"), "run_id");
        return Response.json(runUsed ? [{ run_id: "fixture" }] : []);
      }
      assert.equal(url.pathname, "/rest/v1/game_scores");
      assert.equal(url.searchParams.get("date"), "eq.2026-11-28");
      assert.equal(request.method, "GET");
      leaderboardReads++;
      return Response.json(scores);
    }
    assert.equal(request.url, "https://gimle.tail3e4ba0.ts.net:10000/validate");
    assert.equal(request.method, "POST");
    assert.ok(request.headers.get("authorization") === `Bearer ${key}`);
    const { kind, sentence } = await request.json();
    calls.push(kind);
    if (!healthy) return new Response(null, { status: 503 });
    if (kind === "spelling") return Response.json(sentence.includes("teachar") ? ["teachar"] : []);
    assert.equal(kind, "grammar");
    return Response.json({ ok: true, verb: true, score: 1 });
  },
}] }));

async function play(body) {
  const response = await worker.dispatchFetch("https://www.lucashanson.dk/api/game/play", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  });
  return [response.status, await response.json()];
}
async function leaderboard() {
  const response = await worker.dispatchFetch("https://www.lucashanson.dk/api/game/leaderboard?date=2026-11-28");
  const body = await response.json();
  assert.equal(response.status, 200, JSON.stringify(body));
  return { cache: response.headers.get("cache-control"), scores: body.scores };
}
try {
  for (const prefix of ["/_vinext/static-cache/", "/_vinext%2Fstatic-cache/"]) {
    const response = await worker.dispatchFetch(`https://www.lucashanson.dk${prefix}index.json`);
    assert.equal(response.status, 404);
    assert.equal(response.headers.get("cache-control"), "no-store");
  }
  const og = await worker.dispatchFetch("https://www.lucashanson.dk/api/og?title=Packaged%20Worker");
  assert.equal(og.status, 200);
  assert.match(og.headers.get("content-type") ?? "", /^image\/png\b/);
  assert.equal(Buffer.from(await og.arrayBuffer()).subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  assert.deepEqual(ogReads, ogAssets);
  console.log("Packaged Worker: OG PNG rendered using packaged font and mark assets.");
  const radar = await worker.dispatchFetch("https://www.lucashanson.dk/radar", { headers: { accept: "text/html" } });
  const radarHtml = await radar.text();
  assert.equal(radar.status, 200);
  assert.ok(radarHtml.includes('<p data-renderer="blood"'), "/radar must be rendered by Blood in the Worker");
  // The Supabase URL is baked in at build time; without it Radar can only show its unavailable state.
  const live = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL);
  assert.equal(radarReads, live ? 1 : 0, "Radar must read the live edition once per request");
  if (live) assert.ok(radarHtml.includes('<h3 class="text-lg font-medium tracking-tight">Blødt &lt;radar&gt;</h3>'), "Radar items must be escaped and rendered");
  if (live) assert.ok(radarHtml.includes('href="https://www.example.com/a?b=1&amp;c=2"'));
  console.log(`Packaged Worker: Radar rendered by Blood WebAssembly (${live ? "live edition" : "unavailable state"}).`);
  for (const [path, title] of [["/radar", "Radar"], ["/stats", "stats"]]) {
    const markdown = await worker.dispatchFetch(`https://www.lucashanson.dk${path}`, { headers: { accept: "text/markdown" } });
    const body = await markdown.text();
    assert.equal(markdown.status, 200, `${path} must be available as Markdown`);
    assert.match(markdown.headers.get("content-type") ?? "", /^text\/markdown\b/);
    assert.match(markdown.headers.get("vary") ?? "", /accept/i);
    assert.ok(body.startsWith(`# Lucas Hanson: ${title}\n`), `${path} must serve its own Markdown`);
    if (path === "/radar") assert.ok(body.includes(live ? "https://www.example.com/a?b=1&c=2" : "temporarily unavailable"));
    if (path === "/radar" && live) assert.ok(body.includes("### Blødt \\<radar\\>\n"), "Radar Markdown must escape feed text");
  }
  console.log("Packaged Worker: Radar and Stats are available as Markdown.");
  const before = await leaderboard();
  assert.deepEqual(before.scores, []);
  scores = [{ normalized_nickname: "fixture player", display_nickname: "Fixture Player", level: 20, elapsed_ms: 12345, created_at: "2026-11-28T12:00:00Z" }];
  const after = await leaderboard();
  assert.deepEqual(after.scores, [{ displayNickname: "Fixture Player", level: 20, elapsedMs: 12345, createdAt: "2026-11-28T12:00:00Z" }]);
  assert.equal(leaderboardReads, 2);
  assert.deepEqual([before.cache, after.cache], ["no-store", "no-store"]);
  console.log("Packaged Worker: consecutive leaderboard requests read fresh data and are not cacheable.");

  const [started, init] = await play({});
  assert.equal(started, 200);
  assert.equal(init.nextRule.id, "R01");
  const date = init.nextRule.description.match(/\d{4}-\d{2}-\d{2}/)[0];
  const move = { token: init.token, sentence: `The teacher marked ${date} on the classroom calendar.` };
  await setTimeout(2000);
  const [rejected, rejectedBody] = await play({ ...move, sentence: move.sentence.replace("teacher", "teachar") });
  assert.deepEqual([rejected, rejectedBody.error], [422, "misspelled_words"]);
  const [cleared, clearedBody] = await play(move);
  assert.deepEqual([cleared, clearedBody.cleared, clearedBody.nextRule?.id], [200, 1, "R02"]);
  healthy = false;
  const [unavailable, unavailableBody] = await play(move);
  assert.deepEqual([unavailable, unavailableBody.error], [503, "game_validation_unavailable"]);
  assert.deepEqual(calls, ["spelling", "spelling", "grammar", "spelling"]);
  console.log("Packaged Worker: native validator binding, rejection, valid move, and outage verified against a local outbound fixture.");

  const now = new Date();
  const payload = Buffer.from(JSON.stringify({ id: "fixture", startedAt: now.getTime() - 30_000, cleared: 20, clearedAt: now.getTime() - 2_000 })).toString("base64url");
  const token = `${payload}.${createHmac("sha256", runSecret).update(payload).digest("base64url")}`;
  async function submit() {
    const response = await worker.dispatchFetch("https://www.lucashanson.dk/api/game/scores", {
      method: "POST", headers: { "content-type": "application/json", "cf-turnstile-response": "fixture", origin: "https://www.lucashanson.dk", "sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36" },
      body: JSON.stringify({ token, nickname: "Fixture Player", sentence: createWitness(getUtcDate(now), getTimeBucket(now)) }),
    });
    return [response.status, (await response.json()).error];
  }
  assert.deepEqual(await submit(), [403, "human_verification_required"]);
  assert.equal(calls.length, 4);
  challengeHostname = "www.lucashanson.dk";
  assert.deepEqual(await submit(), [503, "game_validation_unavailable"]);
  assert.equal(calls.length, 5);
  runUsed = true;
  assert.deepEqual(await submit(), [409, "run_already_submitted"]);
  assert.equal(verificationCalls, 2);
  assert.equal(calls.length, 5);
  console.log("Packaged Worker: Siteverify hostname binds to the request URL; already saved runs skip verification.");
  const burst = await Promise.all(Array.from({ length: 40 }, async (_, i) => {
    const route = i % 2 === 0 ? "play" : "scores";
    const response = await worker.dispatchFetch(`https://www.lucashanson.dk/api/game/${route}`, { method: "POST", body: "null" });
    return response.status;
  }));
  assert.ok(burst.includes(400) && burst.includes(429), JSON.stringify(burst));
  assert.equal(calls.length, 5);
  console.log("Packaged Worker: play and score routes share a rate limit before upstream calls.");
} finally {
  await worker.dispose();
}
