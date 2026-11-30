import "server-only";

import { isSameOriginBrowser } from "./x402";
import { runtimeEnv } from "../runtime-env";
import { usesBotId } from "./human-platform";

const TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const TURNSTILE_HOSTS = new Set(["lucashanson.dk", "www.lucashanson.dk"]);

/** Cloudflare Turnstile token verification (server-side; fail closed). */
export async function verifyTurnstile(
  request: Request,
  token: string,
  secret: string,
  fetcher: typeof fetch = fetch,
  expectedHostname = new URL(request.url).hostname,
  throwOnOutage = false,
): Promise<boolean> {
  try {
    const body = new URLSearchParams({ secret, response: token });
    const ip = request.headers.get("CF-Connecting-IP");
    if (ip) body.set("remoteip", ip);
    const response = await fetcher(TURNSTILE_VERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error("Siteverify unavailable");
    const result: unknown = await response.json();
    if (!result || typeof result !== "object") throw new Error("Invalid Siteverify response");
    const data = result as { success?: unknown; hostname?: unknown; action?: unknown; "error-codes"?: string[] };
    if (typeof data.success !== "boolean" || data["error-codes"]?.some(code =>
      ["internal-error", "invalid-input-secret", "missing-input-secret"].includes(code))) {
      throw new Error("Siteverify unavailable");
    }
    return data.success === true && data.hostname === expectedHostname && data.action === "game_score";
  } catch (error) {
    if (throwOnOutage) throw error;
    return false;
  }
}


export type HumanCheck = "human" | "not_human" | "unavailable" | "unsupported_host" | "missing_token" | "not_configured";

/**
 * Decides whether a leaderboard save is free.
 * On Vercel, Vercel BotID must classify the session as human: an invisible browser
 * challenge, verified server-side, plus Deep Analysis when enabled in the project.
 * On Cloudflare Workers, the submitted Turnstile token must pass Siteverify with
 * matching request hostname and `game_score` action. Missing or failed verification
 * fails closed. Verified bots such as signed AI agents are not human.
 */
async function vercelBotId() {
  const { checkBotId } = await import("botid/server");
  return checkBotId();
}

export async function checkHuman(request: Request, botId = vercelBotId): Promise<HumanCheck> {
  if (!isSameOriginBrowser(request)) return "not_human";
  if (usesBotId()) {
    try {
      const result = await botId();
      return result.isHuman && !result.isBot && !result.isVerifiedBot && !result.bypassed ? "human" : "not_human";
    } catch {
      return "unavailable";
    }
  }
  const host = new URL(request.url).hostname;
  if (!TURNSTILE_HOSTS.has(host)) return "unsupported_host";
  const secret = runtimeEnv("CLOUDFLARE_TURNSTILE_SECRET_KEY");
  if (!secret) return "not_configured";
  const token = request.headers.get("cf-turnstile-response");
  if (!token || token.length > 2048) return "missing_token";
  try {
    return (await verifyTurnstile(request, token, secret, fetch, host, true)) ? "human" : "not_human";
  } catch {
    return "unavailable";
  }
}
