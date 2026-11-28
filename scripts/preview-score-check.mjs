import { randomUUID } from "node:crypto";
import { getTimeBucket, getUtcDate } from "../lib/game/rules.ts";

const base = process.env.PREVIEW_BASE_URL ?? "https://lucashanson-portfolio-trial-20261128.online-208.workers.dev";
const api = `${base}/api/game/scores`;
const signedRun = process.env.PREVIEW_SIGNED_RUN;
const sentence = process.env.PREVIEW_VALID_SENTENCE;
const token = process.env.BROWSER_TURNSTILE_TOKEN;
if (!signedRun || !sentence || !token) throw new Error("Supply signed run, witness sentence and browser token through environment without printing them.");
const headers = {
  "content-type": "application/json",
  "origin": new URL(base).origin,
  "sec-fetch-site": "same-origin",
  "sec-fetch-mode": "cors",
  "sec-fetch-dest": "empty",
  "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
};
async function submit(label, turnstileToken) {
  const response = await fetch(api, {
    method: "POST", headers: { ...headers, "cf-turnstile-response": turnstileToken },
    body: JSON.stringify({ token: signedRun, nickname: `preview-test-${Date.now()}-${label}`, sentence }),
  });
  const body = await response.json().catch(() => ({}));
  console.log(JSON.stringify({ label, status: response.status, error: body.error ?? null, scoreSavedInMemory: Boolean(body.score) }));
}
await submit("real-browser-token", token);
await submit("invalid-token", "deliberately-invalid-preview-token");
