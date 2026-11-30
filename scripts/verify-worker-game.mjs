import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { setTimeout } from "node:timers/promises";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";

const root = resolve(".cloudflare/output/v1/workers/default");
const config = JSON.parse(readFileSync(`${root}/worker.config.json`, "utf8"));
const main = config.manifest.mainModule;
const files = readdirSync(`${root}/bundle`, { recursive: true }).filter(
  (path) => path !== main && !path.startsWith("ssr/") && /\.(js|wasm)$/.test(path),
);
const modules = [main, ...files].map((path) => ({
  path,
  type: path.endsWith(".wasm") ? "CompiledWasm" : "ESModule",
  contents: readFileSync(`${root}/bundle/${path}`),
}));
const key = "b".repeat(64);
const calls = [];
let healthy = true;
const worker = new Miniflare(convertV4MiniflareOptions({ workers: [{
  name: "portfolio",
  modules,
  compatibilityDate: config.compatibilityDate,
  compatibilityFlags: config.compatibilityFlags,
  bindings: { GAME_RUN_SECRET: "a".repeat(48), GAME_VALIDATOR_KEY: key },
  serviceBindings: { ASSETS: () => new Response(null, { status: 404 }) },
  outboundService: async (request) => {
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
try {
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
} finally {
  await worker.dispose();
}
