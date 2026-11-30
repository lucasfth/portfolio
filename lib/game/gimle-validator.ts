import type { SentenceVerdict } from "./sentence";
import { runtimeEnv } from "../runtime-env";

export const NOT_A_SENTENCE_MESSAGE = "Write a real English sentence. Word lists and scrambled word order do not count.";

async function validate(kind: "spelling" | "grammar", sentence: string): Promise<unknown> {
  const key = runtimeEnv("GAME_VALIDATOR_KEY");
  if (!key || !/^[a-f0-9]{64}$/.test(key)) throw new Error("Game validator is not configured");
  const response = await fetch("https://gimle.tail3e4ba0.ts.net:10000/validate", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ kind, sentence }),
    redirect: "manual",
    signal: AbortSignal.timeout(5000),
  }).catch(() => {
    throw new Error("Game validator transport failed");
  });
  if (!response.ok) console.error("Game validator upstream status", response.status);
  if (!response.ok) throw new Error(`Game validator unavailable (${response.status})`);
  return response.json();
}

export async function findMisspellings(sentence: string): Promise<string[]> {
  const result = await validate("spelling", sentence);
  if (Array.isArray(result) && result.every((word) => typeof word === "string")) return result;
  throw new Error("Invalid spelling verdict");
}

export async function checkGrammar(sentence: string): Promise<SentenceVerdict> {
  const result = await validate("grammar", sentence) as Partial<SentenceVerdict> | null;
  if (result && typeof result.ok === "boolean" && typeof result.verb === "boolean" &&
    typeof result.score === "number" && result.score >= 0 && result.score <= 1) return result as SentenceVerdict;
  throw new Error("Invalid grammar verdict");
}
