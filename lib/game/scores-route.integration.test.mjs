import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import test from "node:test";
import { submitScore } from "./submit-score.ts";
import { signRun, createRun } from "./runToken.ts";
import { verifyTurnstile } from "./human.ts";

const secret = "route-test-secret-012345678901234567";
const completed = { ...createRun(Date.now() - 10_000), cleared: 20, clearedAt: Date.now() - 1_000 };
const token = signRun(completed, secret);
const requirements = { scheme: "exact", network: "eip155:8453", asset: "0xasset", amount: "100000", payTo: "0xrecipient", maxTimeoutSeconds: 300, extra: {} };

const payload = { authorization: { from: `0x${"12".repeat(20)}`, nonce: `0x${"ab".repeat(32)}` } };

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
    storeFreeScore: async (score) => ({ ...score }),
    claimPaidRun: async () => (events.push("claim"), true),
    readPaidRun: async () => null,
    hasUsedRun: async () => false,
    recordSettlement: async (_run, state, transaction) => { events.push([state, transaction]); },
    storeBestScore: async (input) => (events.push("persist"), { displayNickname: input.displayNickname, level: 20, elapsedMs: 9000 }),
    fetchLeaderboard: async () => (events.push("read-rank"), [{ normalizedNickname: "test player" }]), checkGrammar: async () => ({ ok: true }),
    findMisspellings: async () => [],
  };
  return { deps, events };
}
function request(extraHeaders = {}) {
  return new Request("https://lucashanson.dk/api/game/scores", { method: "POST", headers: { "content-type": "application/json", ...extraHeaders }, body: JSON.stringify({ token, nickname: "Test Player", sentence: "A fixture sentence." }) });
}

test("score route: closed payments reject a signature without offering or settling", async () => {
  const { deps, events } = makeDeps({ human: "not_human" });
  deps.readX402Config = () => null;
  deps.verifyPayment = async () => { events.push("verify"); };
  deps.settlePayment = async () => { events.push("settle"); };
  const response = await submitScore(request({ "PAYMENT-SIGNATURE": "fixture" }), deps);
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error, "paid_entries_closed");
  assert.equal(response.headers.has("PAYMENT-REQUIRED"), false);
  const browser = await submitScore(request({ origin: "https://lucashanson.dk", "sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "user-agent": "Mozilla/5.0 Chrome/131.0.0.0" }), deps);
  assert.equal(browser.status, 403);
  assert.equal((await browser.json()).error, "human_verification_required");
  assert.deepEqual(events, []);
});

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
  const payment = Buffer.from(JSON.stringify({ x402Version: 2, accepted, payload })).toString("base64");
  const response = await submitScore(request({ "payment-signature": payment }), deps);
  assert.equal(response.status, 200);
  assert.deepEqual(events, ["claim", ["settled", "fixture"], "persist", "read-rank"]);
  assert.equal((await response.json()).score.rank, 1);
  assert.ok(response.headers.has("PAYMENT-RESPONSE"));
});

test("score route: free save retries after a write failure without entering payment", async () => {
  const { deps, events } = makeDeps();
  const save = deps.storeFreeScore;
  let writes = 0;
  deps.storeFreeScore = async score => {
    if (++writes === 1) throw new Error("fixture write failure");
    if (writes > 2) return null;
    return save(score);
  };
  assert.equal((await submitScore(request(), deps)).status, 503);
  assert.equal((await submitScore(request(), deps)).status, 200);
  assert.equal((await submitScore(request(), deps)).status, 409);
  assert.deepEqual(events, ["read-rank"]);
});

test("score route: rank read failure does not report a committed score as unsaved", async () => {
  const { deps } = makeDeps();
  deps.fetchLeaderboard = async () => { throw new Error("fixture read failure"); };
  const response = await submitScore(request(), deps);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).score.rank, null);
});

test("score route: invalid payment cannot claim or persist", async () => {
  const { deps, events } = makeDeps({ human: "not_human", validPayment: false });
  const accepted = { scheme: requirements.scheme, network: requirements.network, asset: requirements.asset, amount: requirements.amount, payTo: requirements.payTo, maxTimeoutSeconds: requirements.maxTimeoutSeconds };
  const payment = Buffer.from(JSON.stringify({ x402Version: 2, accepted, payload })).toString("base64");
  const response = await submitScore(request({ "payment-signature": payment }), deps);
  assert.equal(response.status, 402);
  assert.deepEqual(events, []);
});

test("score route: a paid score survives a write failure and retries without charging again", async () => {
  const { deps } = makeDeps({ human: "not_human" });
  let receipt = null;
  let dispatches = 0;
  let originalScore;
  deps.readPaidRun = async () => receipt;
  deps.claimPaidRun = async (score, paymentRef) => {
    originalScore = score;
    receipt = { state: "pending", score, paymentRef };
    return true;
  };
  const settle = deps.settlePayment;
  deps.settlePayment = async (...args) => { dispatches++; return settle(...args); };
  deps.recordSettlement = async (_id, state, transaction, network) => {
    receipt = { ...receipt, state, transaction, network };
  };
  const save = deps.storeBestScore;
  deps.storeBestScore = async () => { throw new Error("fixture write failure"); };
  const { extra, ...accepted } = requirements;
  const payment = Buffer.from(JSON.stringify({ x402Version: 2, accepted, payload })).toString("base64");
  assert.equal((await submitScore(request({ "payment-signature": payment }), deps)).status, 503);
  deps.checkHuman = async () => { throw new Error("retry must not recheck payment or Turnstile"); };
  deps.storeBestScore = async score => { assert.deepEqual(score, originalScore); return save(score); };
  for (const headers of [{}, { "payment-signature": "different" }]) {
    const denied = await submitScore(request(headers), deps);
    assert.equal(denied.status, 409);
    assert.equal(denied.headers.has("payment-response"), false);
  }
  const retry = await submitScore(request({ "payment-signature": payment }), deps);
  assert.equal(retry.status, 200);
  assert.equal(dispatches, 1);
  assert.ok(retry.headers.has("PAYMENT-RESPONSE"));
});

test("score route: unconfirmed settlement cannot persist or advertise a retry payment", async () => {
  const { deps, events } = makeDeps({ human: "not_human", settlement: false });
  const accepted = { scheme: requirements.scheme, network: requirements.network, asset: requirements.asset, amount: requirements.amount, payTo: requirements.payTo, maxTimeoutSeconds: requirements.maxTimeoutSeconds };
  const payment = Buffer.from(JSON.stringify({ x402Version: 2, accepted, payload })).toString("base64");
  const response = await submitScore(request({ "payment-signature": payment }), deps);
  assert.equal(response.status, 502);
  assert.equal(response.headers.has("payment-required"), false);
  assert.equal((await response.json()).error, "settlement_unconfirmed");
  assert.deepEqual(events, ["claim", ["unconfirmed", null]]);
});

test("score route: loss of settlement receipt never triggers a second charge", async () => {
  const { deps, events } = makeDeps({ human: "not_human" });
  let receipt;
  let dispatches = 0;
  deps.readPaidRun = async () => receipt;
  deps.claimPaidRun = async (score, paymentRef) => (receipt = { state: "pending", score, paymentRef }, true);
  const settle = deps.settlePayment;
  deps.settlePayment = async (...args) => { dispatches++; return settle(...args); };
  deps.recordSettlement = async () => { throw new Error("fixture receipt write failure"); };
  const { extra, ...accepted } = requirements;
  const payment = Buffer.from(JSON.stringify({ x402Version: 2, accepted, payload })).toString("base64");
  for (let i = 0; i < 2; i++) {
    const response = await submitScore(request({ "payment-signature": payment }), deps);
    assert.equal(response.status, 502);
    assert.equal((await response.json()).error, "settlement_unconfirmed");
    assert.equal(response.headers.has("payment-required"), false);
    assert.equal(response.headers.has("payment-response"), false);
  }
  assert.equal(dispatches, 1);
  assert.equal(receipt.state, "pending");
  assert.deepEqual(events, []);
});

test("score route: facilitator rejection never releases a dispatched claim", async () => {
  const { deps, events } = makeDeps({ human: "not_human" });
  let receipt = null;
  deps.claimPaidRun = async (score, paymentRef) => (receipt = { state: "pending", score, paymentRef }, true);
  deps.readPaidRun = async () => receipt;
  deps.recordSettlement = async (_id, state) => { receipt.state = state; };
  deps.settlePayment = async () => {
    events.push("settle");
    return { success: false, errorReason: "insufficient_funds", transaction: "", network: requirements.network };
  };
  const { extra, ...accepted } = requirements;
  const payment = Buffer.from(JSON.stringify({ x402Version: 2, accepted, payload })).toString("base64");
  const first = await submitScore(request({ "payment-signature": payment }), deps);
  assert.equal(first.status, 502);
  assert.equal(first.headers.has("payment-required"), false);
  assert.equal((await submitScore(request({ "payment-signature": payment }), deps)).status, 502);
  assert.deepEqual(events, ["settle"]);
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


test("score route rejects missing or unavailable browser checks before calling Gimle", async () => {
  for (const [human, status, code] of [
    ["missing_token", 403, "human_token_required"],
    ["unsupported_host", 403, "human_check_unsupported_host"],
    ["not_configured", 503, "human_check_not_configured"],
    ["unavailable", 503, "human_check_unavailable"],
    ["not_human", 403, "paid_entries_closed"],
  ]) {
    const { deps } = makeDeps({ human });
    deps.readX402Config = () => null;
    deps.findMisspellings = deps.checkGrammar = async () => assert.fail("unauthorized request reached Gimle");
    const response = await submitScore(new Request("https://www.lucashanson.dk/api/game/scores", {
      method: "POST", body: JSON.stringify({ token, nickname: "Test Player", sentence: "Fixture." }),
    }), deps);
    assert.equal(response.status, status);
    assert.equal((await response.json()).error, code);
  }
});


test("score route cannot recover even a matching paid receipt while payments are locked", async () => {
  const { deps } = makeDeps();
  const signature = "original-fixture-signature";
  deps.hasUsedRun = async () => true;
  deps.readX402Config = () => null;
  deps.readPaidRun = async () => ({ state: "settled", score: { runId: completed.id }, transaction: "fixture", network: "fixture", paymentRef: {
    signatureHash: createHash("sha256").update(signature).digest("hex"),
  } });
  deps.storeBestScore = deps.storeFreeScore = async () => assert.fail("locked receipt wrote a score");
  const response = await submitScore(new Request("https://www.lucashanson.dk/api/game/scores", {
    method: "POST", headers: { "payment-signature": signature }, body: JSON.stringify({ token }),
  }), deps);
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error, "run_already_submitted");
});


test("already saved free runs stop before browser and validator checks", async () => {
  const { deps } = makeDeps();
  deps.readX402Config = () => null;
  deps.hasUsedRun = async (id) => { assert.equal(id, completed.id); return true; };
  deps.checkHuman = deps.findMisspellings = deps.checkGrammar = async () => assert.fail("already used run reached verification");
  const response = await submitScore(new Request("https://www.lucashanson.dk/api/game/scores", {
    method: "POST", body: JSON.stringify({ token, nickname: "Test Player", sentence: "Fixture." }),
  }), deps);
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error, "run_already_submitted");
});
