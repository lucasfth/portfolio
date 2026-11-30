import assert from "node:assert/strict";
import test from "node:test";
import { submitScore } from "./submit-score.ts";
import { signRun, createRun } from "./runToken.ts";
import { verifyTurnstile } from "./human.ts";

const secret = "route-test-secret-012345678901234567";
const completed = { ...createRun(Date.now() - 10_000), cleared: 20, clearedAt: Date.now() - 1_000 };
const token = signRun(completed, secret);
const requirements = { scheme: "exact", network: "eip155:8453", asset: "0xasset", amount: "100000", payTo: "0xrecipient", maxTimeoutSeconds: 300, extra: {} };

function makeDeps({ human = "human", validPayment = true, settlement = true } = {}) {
  const events = [];
  const deps = {
    getRunSecret: () => secret,
    readRun: (_token, _secret, now) => now > completed.startedAt ? completed : null,
    checkSentence: () => ({ ok: true }), normalizeNickname: () => ({ displayNickname: "Test Player", normalizedNickname: "test player" }),
    getUtcDate: () => "2026-11-28", checkHuman: async () => human,
    readX402Config: () => ({ requirements }), verifyPayment: async () => ({ isValid: validPayment, invalidReason: "invalid fixture payment" }),
    settlePayment: async () => settlement ? { success: true, transaction: "fixture" } : { success: false, errorReason: "fixture settlement failure" },
    claimRun: async () => (events.push("claim"), true),
    storeBestScore: async (input) => (events.push("persist"), { displayNickname: input.displayNickname, level: 20, elapsedMs: 9000 }),
    fetchLeaderboard: async () => [{ normalizedNickname: "test player" }], checkGrammar: async () => ({ ok: true }),
    findMisspellings: async () => [], revalidateTag: () => events.push("revalidate"),
  };
  return { deps, events };
}
function request(extraHeaders = {}) {
  return new Request("https://lucashanson.dk/api/game/scores", { method: "POST", headers: { "content-type": "application/json", ...extraHeaders }, body: JSON.stringify({ token, nickname: "Test Player", sentence: "A fixture sentence." }) });
}

test("score route: 402 occurs before claim/persistence when payment is absent", async () => {
  const { deps, events } = makeDeps({ human: "not_human" });
  const response = await submitScore(request(), deps);
  assert.equal(response.status, 402);
  assert.ok(response.headers.has("PAYMENT-REQUIRED"));
  assert.deepEqual(events, []);
});

test("score route: valid payment verifies, settles, then writes fake persistence", async () => {
  const { deps, events } = makeDeps({ human: "not_human" });
  const accepted = { scheme: requirements.scheme, network: requirements.network, asset: requirements.asset, amount: requirements.amount, payTo: requirements.payTo, maxTimeoutSeconds: requirements.maxTimeoutSeconds };
  const payment = Buffer.from(JSON.stringify({ x402Version: 2, accepted, payload: { fixture: true } })).toString("base64");
  const response = await submitScore(request({ "payment-signature": payment }), deps);
  assert.equal(response.status, 200);
  assert.deepEqual(events, ["claim", "persist", "revalidate"]);
  assert.equal((await response.json()).score.rank, 1);
  assert.ok(response.headers.has("PAYMENT-RESPONSE"));
});

test("score route: invalid payment cannot claim or persist", async () => {
  const { deps, events } = makeDeps({ human: "not_human", validPayment: false });
  const accepted = { scheme: requirements.scheme, network: requirements.network, asset: requirements.asset, amount: requirements.amount, payTo: requirements.payTo, maxTimeoutSeconds: requirements.maxTimeoutSeconds };
  const payment = Buffer.from(JSON.stringify({ x402Version: 2, accepted, payload: { fixture: true } })).toString("base64");
  const response = await submitScore(request({ "payment-signature": payment }), deps);
  assert.equal(response.status, 402);
  assert.deepEqual(events, []);
});

test("score route: unconfirmed settlement cannot persist or advertise a retry payment", async () => {
  const { deps, events } = makeDeps({ human: "not_human", settlement: false });
  const accepted = { scheme: requirements.scheme, network: requirements.network, asset: requirements.asset, amount: requirements.amount, payTo: requirements.payTo, maxTimeoutSeconds: requirements.maxTimeoutSeconds };
  const payment = Buffer.from(JSON.stringify({ x402Version: 2, accepted, payload: { fixture: true } })).toString("base64");
  const response = await submitScore(request({ "payment-signature": payment }), deps);
  assert.equal(response.status, 502);
  assert.equal(response.headers.has("payment-required"), false);
  assert.equal((await response.json()).error, "settlement_unconfirmed");
  assert.deepEqual(events, ["claim"]);
});

test("Turnstile token response must be valid and match route hostname/action", async () => {
  const req = request();
  const fetcher = (result) => async (_url, init) => {
    assert.equal(init.method, "POST");
    assert.equal(new URLSearchParams(init.body).get("response"), "test-token");
    return Response.json(result);
  };
  assert.equal(await verifyTurnstile(req, "test-token", "test-secret", fetcher({ success: true, hostname: "lucashanson.dk", action: "game_score" })), true);
  assert.equal(await verifyTurnstile(req, "test-token", "test-secret", fetcher({ success: false, hostname: "lucashanson.dk", action: "game_score" })), false);
  assert.equal(await verifyTurnstile(req, "test-token", "test-secret", fetcher({ success: true, hostname: "attacker.example", action: "game_score" })), false);
  assert.equal(await verifyTurnstile(req, "test-token", "test-secret", fetcher({ success: true, hostname: "lucashanson.dk", action: "other" })), false);
});
