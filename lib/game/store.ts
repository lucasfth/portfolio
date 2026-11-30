import "server-only";
import { createClient } from "@supabase/supabase-js";
import type { Database, Json, Tables } from "../supabase/database.types";
import { runtimeEnv } from "../runtime-env";

type Score = Tables<"game_scores">;
export type SaveScoreInput = {
  runId: string;
  date: Score["date"];
  normalizedNickname: Score["normalized_nickname"];
  displayNickname: Score["display_nickname"];
  level: Score["level"];
  elapsedMs: Score["elapsed_ms"];
};

const NOT_CONFIGURED = "Portfolio leaderboard is not configured.";

function database(options?: { fresh: boolean }) {
  const url = runtimeEnv("SUPABASE_URL");
  const key = runtimeEnv("SUPABASE_SECRET_KEY");
  if (!url || !key) throw new Error(`${NOT_CONFIGURED} Set SUPABASE_URL and SUPABASE_SECRET_KEY.`);
  return createClient<Database>(url, key, {
    ...(options?.fresh ? { global: { fetch: (input, init) => fetch(input, { ...init, cache: "no-store" }) } } : {}),
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

export function isSetupError(error: unknown): boolean {
  return error instanceof Error && error.message.startsWith(NOT_CONFIGURED);
}

function scoreResponse(row: Score) {
  return {
    normalizedNickname: row.normalized_nickname,
    displayNickname: row.display_nickname,
    level: row.level,
    elapsedMs: row.elapsed_ms,
    createdAt: row.created_at,
  };
}

export async function fetchLeaderboard(date: string) {
  // Paginate the date-scoped query: PostgREST caps each response. JavaScript's
  // UTF-16 comparison preserves the original ranking for supplementary characters.
  const client = database({ fresh: true });
  const rows: Score[] = [];
  const pageSize = 1000;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await client
      .from("game_scores")
      .select("*")
      .eq("date", date)
      .order("normalized_nickname", { ascending: true })
      .range(offset, offset + pageSize - 1);
    if (error) throw error;
    rows.push(...data);
    if (data.length < pageSize) break;
  }
  rows.sort((left, right) => {
    if (left.level !== right.level) return right.level - left.level;
    if (left.elapsed_ms !== right.elapsed_ms) return left.elapsed_ms - right.elapsed_ms;
    if (left.normalized_nickname < right.normalized_nickname) return -1;
    if (left.normalized_nickname > right.normalized_nickname) return 1;
    return 0;
  });
  return rows.slice(0, 50).map(scoreResponse);
}


export async function claimPaidRun(score: SaveScoreInput, paymentRef: Json) {
  const { data, error } = await database().rpc("claim_game_payment", {
    p_run_id: score.runId, p_score: score, p_payment_ref: paymentRef,
  });
  if (error) throw error;
  return data;
}

type PaidRun = {
  state: "pending" | "unconfirmed" | "settled";
  score: SaveScoreInput;
  transaction?: string;
  network?: string;
  paymentRef?: { signatureHash?: string };
};

export async function hasUsedRun(runId: string) {
  const { data, error } = await database({ fresh: true }).from("game_used_runs").select("run_id").eq("run_id", runId).maybeSingle();
  if (error) throw error;
  return data !== null;
}

export async function readPaidRun(runId: string) {
  const { data, error } = await database().from("game_used_runs").select("settlement_receipt").eq("run_id", runId).maybeSingle();
  if (error) throw error;
  return data?.settlement_receipt as PaidRun | null ?? null;
}

export async function recordSettlement(runId: string, state: "settled" | "unconfirmed", transaction: string | null, network: string) {
  const client = database();
  const { data, error } = await client.rpc("record_game_payment", {
    p_run_id: runId, p_receipt: { state, transaction, network },
  });
  if (error) throw error;
  if (!data) throw new Error("Settlement receipt not saved");
}

async function saveScore(score: SaveScoreInput, rpc: "save_game_best_score" | "claim_and_save_free_game_score") {
  const { data, error } = await database().rpc(rpc, {
    p_run_id: score.runId,
    p_date: score.date,
    p_normalized_nickname: score.normalizedNickname,
    p_display_nickname: score.displayNickname,
    p_level: score.level,
    p_elapsed_ms: score.elapsedMs,
  });
  if (error) throw error;
  return data?.date ? scoreResponse(data) : null;
}

export const storeBestScore = (score: SaveScoreInput) => saveScore(score, "save_game_best_score");
export const storeFreeScore = (score: SaveScoreInput) => saveScore(score, "claim_and_save_free_game_score");
