import assert from "node:assert/strict";
import test from "node:test";
import { fetchJsonWithRetry } from "../lib/admin/fetch-json-with-retry.mjs";

const originalFetch = globalThis.fetch;

test.afterEach(() => { globalThis.fetch = originalFetch; });

test("returns parsed JSON for 200", async () => {
  globalThis.fetch = async () => new Response('{"ok":true}', { status: 200 });
  const { response, body } = await fetchJsonWithRetry("/data", {}, { timeoutMs: 100 });
  assert.equal(response.status, 200);
  assert.deepEqual(body, { ok: true });
});

test("does not retry 404", async () => {
  let calls = 0;
  globalThis.fetch = async () => { calls++; return new Response("", { status: 404 }); };
  const result = await fetchJsonWithRetry("/data", {}, { timeoutMs: 100 });
  assert.equal(result.response.status, 404);
  assert.equal(result.body, null);
  assert.equal(calls, 1);
});

test("retries 503 once then returns JSON", async () => {
  let calls = 0;
  globalThis.fetch = async () => ++calls === 1
    ? new Response("", { status: 503 })
    : new Response('{"ok":true}', { status: 200 });
  const result = await fetchJsonWithRetry("/data", {}, { timeoutMs: 100 });
  assert.deepEqual(result.body, { ok: true });
  assert.equal(calls, 2);
});

test("retries invalid JSON from successful GET deliberately", async () => {
  let calls = 0;
  globalThis.fetch = async () => ++calls === 1
    ? new Response("not json", { status: 200 })
    : new Response('{"ok":true}', { status: 200 });
  const result = await fetchJsonWithRetry("/data", {}, { timeoutMs: 100 });
  assert.deepEqual(result.body, { ok: true });
  assert.equal(calls, 2);
});

test("caller abort rejects without retry", async () => {
  let calls = 0;
  const caller = new AbortController();
  globalThis.fetch = (_url, { signal }) => {
    calls++;
    return new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true }));
  };
  const request = fetchJsonWithRetry("/data", { signal: caller.signal }, { timeoutMs: 5_000 });
  caller.abort(new DOMException("caller cancelled", "AbortError"));
  await assert.rejects(request, { name: "AbortError" });
  assert.equal(calls, 1);
});

test("timeout remains active while reading response body", async () => {
  let calls = 0;
  globalThis.fetch = (_url, { signal }) => {
    calls++;
    return Promise.resolve({
      ok: true,
      status: 200,
      json: () => new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true })),
    });
  };
  const start = Date.now();
  await assert.rejects(fetchJsonWithRetry("/data", {}, { timeoutMs: 30, attempts: 1 }));
  assert.ok(Date.now() - start < 500);
  assert.equal(calls, 1);
});

test("timeout settles when fetch ignores abort", async () => {
  globalThis.fetch = () => new Promise(() => {});
  await assert.rejects(fetchJsonWithRetry("/data", {}, { timeoutMs: 30, attempts: 1 }), error => error.name === "TimeoutError");
});

test("timeout settles when fetch ignores abort during body read", async () => {
  globalThis.fetch = async () => ({ ok: true, status: 200, json: () => new Promise(() => {}) });
  await assert.rejects(fetchJsonWithRetry("/data", {}, { timeoutMs: 30, attempts: 1 }), error => error.name === "TimeoutError");
});

test("retries a timeout then succeeds on the next attempt", async () => {
  let calls = 0;
  globalThis.fetch = (_url, { signal }) => {
    calls++;
    if (calls === 1) {
      // First attempt: never settles on its own; only the timeout aborts it.
      return new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true }));
    }
    return Promise.resolve(new Response('{"ok":true}', { status: 200 }));
  };
  const result = await fetchJsonWithRetry("/data", {}, { timeoutMs: 30, attempts: 3 });
  assert.deepEqual(result.body, { ok: true });
  assert.equal(calls, 2, "the timed-out attempt must be retried, not thrown immediately");
});

test("timeout is retried with backoff before the final TimeoutError", async () => {
  let calls = 0;
  globalThis.fetch = () => { calls++; return new Promise(() => {}); };
  const start = Date.now();
  await assert.rejects(
    fetchJsonWithRetry("/data", {}, { timeoutMs: 20, attempts: 3 }),
    error => error.name === "TimeoutError"
  );
  assert.equal(calls, 3, "all configured attempts are honored on timeout");
  // Backoff between attempts: 300 + 600 ms minimum, plus 3 x 20 ms timeouts.
  assert.ok(Date.now() - start >= 880, "timeout retries wait for the configured backoff");
});

test("caller abort during a timeout stays terminal and is not retried", async () => {
  let calls = 0;
  const caller = new AbortController();
  globalThis.fetch = (_url, { signal }) => {
    calls++;
    return new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true }));
  };
  const request = fetchJsonWithRetry("/data", { signal: caller.signal }, { timeoutMs: 5_000, attempts: 3 });
  caller.abort(new DOMException("caller cancelled", "AbortError"));
  await assert.rejects(request, { name: "AbortError" });
  assert.equal(calls, 1, "a caller abort is terminal even while a timeout is pending");
});

test("POST is rejected before fetch", async () => {
  let calls = 0;
  globalThis.fetch = async () => { calls++; return new Response("{}", { status: 200 }); };
  await assert.rejects(fetchJsonWithRetry("/data", { method: "POST" }), TypeError);
  assert.equal(calls, 0);
});
