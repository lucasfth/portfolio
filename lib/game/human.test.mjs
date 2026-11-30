import test from "node:test";
import assert from "node:assert/strict";
import { checkHuman, verifyTurnstile } from "./human.ts";
const hostname = "www.lucashanson.dk";
const request = new Request(`https://${hostname}/api/game/scores`, {
  headers: { "CF-Connecting-IP": "192.0.2.7" },
});

test("missing tokens and missing configuration fail closed with distinct results", async (t) => {
  t.mock.method(globalThis, "fetch", () => assert.fail("unexpected Siteverify call"));
  const browser = (token) => new Request(request, { headers: {
    origin: `https://${hostname}`, "sec-fetch-site": "same-origin", "sec-fetch-mode": "cors",
    "user-agent": "Mozilla/5.0 Chrome/131.0.0.0", ...(token ? { "cf-turnstile-response": token } : {}),
  } });
  t.mock.property(process, "env", { ...process.env, VERCEL: "", CLOUDFLARE_TURNSTILE_SECRET_KEY: "test-only-secret" });
  assert.equal(await checkHuman(browser()), "missing_token");
  assert.equal(await checkHuman(browser("x".repeat(2049))), "missing_token");
  delete process.env.CLOUDFLARE_TURNSTILE_SECRET_KEY;
  assert.equal(await checkHuman(browser("test-token")), "not_configured");
});

function fakeSiteverify(payload) {
  return async (url, init) => {
    assert.equal(url, "https://challenges.cloudflare.com/turnstile/v0/siteverify");
    assert.equal(init.method, "POST");
    assert.equal(init.headers["Content-Type"], "application/x-www-form-urlencoded");
    const form = new URLSearchParams(init.body);
    assert.equal(form.get("response"), "test-token");
    assert.equal(form.get("secret"), "test-only-secret");
    assert.equal(form.get("remoteip"), "192.0.2.7");
    return Response.json(payload);
  };
}

test("accepts valid verified token with expected hostname and action", async () => {
  assert.equal(await verifyTurnstile(request, "test-token", "test-only-secret", fakeSiteverify({ success: true, hostname, action: "game_score" })), true);
});

test("rejects Siteverify invalid token", async () => {
  assert.equal(await verifyTurnstile(request, "test-token", "test-only-secret", fakeSiteverify({ success: false, "error-codes": ["invalid-input-response"] })), false);
});

test("rejects verified token for another hostname", async () => {
  assert.equal(await verifyTurnstile(request, "test-token", "test-only-secret", fakeSiteverify({ success: true, hostname: "other.example", action: "game_score" })), false);
});

test("rejects verified token for another action", async () => {
  assert.equal(await verifyTurnstile(request, "test-token", "test-only-secret", fakeSiteverify({ success: true, hostname, action: "login" })), false);
});

test("rejects Siteverify replay/duplicate response", async () => {
  let redeemed = false;
  const replayVerifier = async () => {
    if (redeemed) return Response.json({ success: false, "error-codes": ["timeout-or-duplicate"] });
    redeemed = true;
    return Response.json({ success: true, hostname, action: "game_score" });
  };
  assert.equal(await verifyTurnstile(request, "test-token", "test-only-secret", replayVerifier), true);
  assert.equal(await verifyTurnstile(request, "test-token", "test-only-secret", replayVerifier), false);
});

test("rejects Siteverify transport and malformed response failures", async () => {
  assert.equal(await verifyTurnstile(request, "test-token", "test-only-secret", async () => new Response("no", { status: 502 })), false);
  assert.equal(await verifyTurnstile(request, "test-token", "test-only-secret", async () => new Response("not-json")), false);
});


test("shared mode selects BotID on Vercel and Turnstile for Workers", async (t) => {
  t.mock.property(process, "env", { ...process.env, VERCEL: "1", NEXT_PUBLIC_PORTFOLIO_WORKERS_BUILD: "", CLOUDFLARE_TURNSTILE_SECRET_KEY: "test-only-secret" });
  const browser = new Request(request, { headers: {
    ...Object.fromEntries(request.headers), origin: `https://${hostname}`, "sec-fetch-site": "same-origin",
    "sec-fetch-mode": "cors", "user-agent": "Mozilla/5.0 Chrome/131.0.0.0", "cf-turnstile-response": "test-token",
  } });
  t.mock.method(globalThis, "fetch", fakeSiteverify({ success: true, hostname, action: "game_score" }));
  const human = { isHuman: true, isBot: false, isVerifiedBot: false, bypassed: false };
  assert.equal(await checkHuman(browser, async () => human), "human");
  assert.equal(await checkHuman(browser, async () => ({ ...human, bypassed: true })), "not_human");
  assert.equal(await checkHuman(browser, async () => { throw new Error("offline"); }), "unavailable");
  assert.equal(globalThis.fetch.mock.callCount(), 0);
  process.env.NEXT_PUBLIC_PORTFOLIO_WORKERS_BUILD = "1";
  assert.equal(await checkHuman(browser, async () => assert.fail("unexpected BotID call")), "human");
  assert.equal(globalThis.fetch.mock.callCount(), 1);
});
