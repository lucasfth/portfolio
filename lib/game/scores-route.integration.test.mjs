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
    settlePayment: async () => {
      if (!settlement) throw new Error("fixture transport failure");
      return { success: true, transaction: "fixture", network: requirements.network };
    },
    claimRun: async () => (events.push("claim"), true),
    readSettlement: async () => null,
    releaseRejectedRun: async () => { events.push("release"); },
    recordSettlement: async (_run, state, transaction) => { events.push([state, transaction]); },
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
  assert.deepEqual(events, ["claim", ["settled", "fixture"], "persist", "revalidate"]);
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

test("a confirmed paid score can be saved after a transient database failure without charging again", async () => {
  const { deps } = makeDeps({ human: "not_human" });
  let receipt = null;
  let claimedScore;
  let settlements = 0;
  let writes = 0;
  deps.readSettlement = async () => receipt;
  deps.claimRun = async (_id, score) => {
    if (claimedScore) return false;
    claimedScore = score;
    return true;
  };
  deps.settlePayment = async () => {
    settlements++;
    return { success: true, transaction: "fixture", network: requirements.network };
  };
  deps.recordSettlement = async (_id, state, transaction, network) => {
    receipt = { state, transaction, network, score: claimedScore };
  };
  deps.storeBestScore = async (score) => {
    if (++writes === 1) throw new Error("fixture database outage");
    assert.strictEqual(score, claimedScore);
    return { ...score };
  };
  const { extra, ...accepted } = requirements;
  const payment = Buffer.from(JSON.stringify({ x402Version: 2, accepted, payload: { fixture: true } })).toString("base64");
  assert.equal((await submitScore(request({ "payment-signature": payment }), deps)).status, 503);
  const retry = await submitScore(request(), deps);
  assert.equal(retry.status, 200);
  assert.deepEqual([settlements, writes], [1, 2]);
  assert.equal((await retry.json()).score.displayNickname, "Test Player");
});

test("score route: unconfirmed settlement cannot persist or advertise a retry payment", async () => {
  const { deps, events } = makeDeps({ human: "not_human", settlement: false });
  const accepted = { scheme: requirements.scheme, network: requirements.network, asset: requirements.asset, amount: requirements.amount, payTo: requirements.payTo, maxTimeoutSeconds: requirements.maxTimeoutSeconds };
  const payment = Buffer.from(JSON.stringify({ x402Version: 2, accepted, payload: { fixture: true } })).toString("base64");
  const response = await submitScore(request({ "payment-signature": payment }), deps);
  assert.equal(response.status, 502);
  assert.equal(response.headers.has("payment-required"), false);
  assert.equal((await response.json()).error, "settlement_unconfirmed");
  assert.deepEqual(events, ["claim", ["unconfirmed", null]]);
});

test("score route: definite pre-broadcast rejection releases the run for a funded retry", async () => {
  const { deps, events } = makeDeps({ human: "not_human" });
  let claimed = false;
  deps.claimRun = async () => claimed ? false : (claimed = true);
  deps.releaseRejectedRun = async () => { claimed = false; events.push("release"); };
  const settle = deps.settlePayment;
  deps.settlePayment = async () => ({ success: false, errorReason: "insufficient_funds", transaction: "", network: requirements.network });
  const { extra, ...accepted } = requirements;
  const payment = Buffer.from(JSON.stringify({ x402Version: 2, accepted, payload: { fixture: true } })).toString("base64");
  const first = await submitScore(request({ "payment-signature": payment }), deps);
  assert.equal(first.status, 402);
  assert.deepEqual(events, ["release"]);
  deps.settlePayment = settle;
  assert.equal((await submitScore(request({ "payment-signature": payment }), deps)).status, 200);
  assert.equal((await submitScore(request({ "payment-signature": payment }), deps)).status, 409);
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
