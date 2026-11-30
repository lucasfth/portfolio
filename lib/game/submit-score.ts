import { revalidateTag } from "next/cache";
import { claimRun, fetchLeaderboard, isSetupError, readSettlement, recordSettlement, releaseRejectedRun, storeBestScore, type SaveScoreInput } from "@/lib/game/store";
import { checkSentence, normalizeNickname } from "@/lib/game/check";
import { getUtcDate } from "@/lib/game/challenge";
import { checkHuman } from "@/lib/game/human";
import { NOT_A_SENTENCE_MESSAGE, checkGrammar } from "@/lib/game/sentence";
import { findMisspellings } from "@/lib/game/spelling";
import { getRunSecret, readRun } from "@/lib/game/runToken";
import {
  decodePayment,
  matchesRequirements,
  paymentRequired,
  readX402Config,
  settlePayment,
  verifyPayment,
} from "@/lib/game/x402";

const HEADERS = { "Cache-Control": "no-store" };

function fail(status: number, error: string, extra: Record<string, unknown> = {}) {
  return Response.json({ error, ...extra }, { status, headers: HEADERS });
}

function unavailable(error: unknown) {
  return fail(503, "leaderboard_unavailable", {
    message: isSetupError(error) ? "The leaderboard is not set up yet." : "Portfolio leaderboard is temporarily unavailable.",
  });
}

/**
 * Submit a finished run: `{ token, nickname, sentence }`.
 * Sessions that pass the bot check save free. Everyone else pays per entry with x402 (HTTP 402).
 */
type ScoreRouteDependencies = {
  getRunSecret: typeof getRunSecret;
  checkSentence: typeof checkSentence;
  normalizeNickname: typeof normalizeNickname;
  getUtcDate: typeof getUtcDate;
  readRun: typeof readRun;
  checkHuman: typeof checkHuman;
  readX402Config: typeof readX402Config;
  verifyPayment: typeof verifyPayment;
  settlePayment: typeof settlePayment;
  claimRun: typeof claimRun;
  readSettlement: typeof readSettlement;
  releaseRejectedRun: typeof releaseRejectedRun;
  recordSettlement: typeof recordSettlement;
  storeBestScore: typeof storeBestScore;
  fetchLeaderboard: typeof fetchLeaderboard;
  checkGrammar: typeof checkGrammar;
  findMisspellings: typeof findMisspellings;
  revalidateTag: typeof revalidateTag;
};

const productionDependencies: ScoreRouteDependencies = {
  getRunSecret, checkSentence, normalizeNickname, getUtcDate, readRun, checkHuman, readX402Config, verifyPayment, settlePayment,
  claimRun, readSettlement, releaseRejectedRun, recordSettlement, storeBestScore, fetchLeaderboard, checkGrammar, findMisspellings, revalidateTag,
};

export async function submitScore(request: Request, dependencies: ScoreRouteDependencies = productionDependencies) {
  const { getRunSecret, checkSentence, normalizeNickname, getUtcDate, readRun, checkHuman, readX402Config, verifyPayment, settlePayment,
    claimRun, readSettlement, releaseRejectedRun, recordSettlement, storeBestScore, fetchLeaderboard, checkGrammar, findMisspellings, revalidateTag } = dependencies;
  const secret = getRunSecret();
  if (!secret) return fail(503, "game_unavailable", { message: "The game server is not set up yet." });

  let input: { token?: unknown; nickname?: unknown; sentence?: unknown };
  try {
    const text = await request.text();
    if (text.length > 4_096) return fail(413, "payload_too_large");
    input = JSON.parse(text);
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error();
  } catch {
    return fail(400, "invalid_payload", { message: "Send JSON: { token, nickname, sentence }." });
  }

  const now = new Date();
  const run = readRun(input.token, secret, now.getTime());
  if (!run) return fail(400, "invalid_run", { message: "The run token is invalid or expired." });
  if (run.cleared !== 20) return fail(400, "run_incomplete", { cleared: run.cleared });

  const save = async (score: SaveScoreInput, settlement?: { success: boolean; transaction: string; network: string }) => {
    const saved = await storeBestScore(score);
    revalidateTag(`game-leaderboard-${score.date}`, { expire: 0 });
    const scores = await fetchLeaderboard(score.date);
    const rankIndex = scores.findIndex(({ normalizedNickname }) => normalizedNickname === score.normalizedNickname);
    return Response.json({ date: score.date, score: {
      displayNickname: saved.displayNickname, level: saved.level, elapsedMs: saved.elapsedMs,
      rank: rankIndex === -1 ? null : rankIndex + 1,
    } }, { headers: { ...HEADERS, ...(settlement && {
      "PAYMENT-RESPONSE": Buffer.from(JSON.stringify(settlement)).toString("base64"),
    }) } });
  };

  const recoverPaidScore = async () => {
    const receipt = await readSettlement(run.id);
    if (!receipt) return null;
    if (receipt.state !== "settled" || !receipt.score || !receipt.transaction || !receipt.network) {
      return fail(409, "settlement_needs_reconciliation", { message: "Check the original payment. Do not pay again for this run." });
    }
    return save(receipt.score, { success: true, transaction: receipt.transaction, network: receipt.network });
  };

  try {
    const recovered = await recoverPaidScore();
    if (recovered) return recovered;
  } catch (error) {
    return unavailable(error);
  }

  const nickname = normalizeNickname(input.nickname);
  if (!nickname) return fail(400, "invalid_nickname", { message: "Use 1 to 24 characters, no links or reserved names." });

  const check = checkSentence(input.sentence, 20, now);
  if (check.ok === false) return fail(422, check.code, { failedRuleIds: check.failedRuleIds });
  const misspelled = await findMisspellings(input.sentence as string).catch(() => null);
  if (!misspelled) return fail(503, "game_validation_unavailable");
  if (misspelled.length > 0) {
    return fail(422, "misspelled_words", { misspelled, message: `Use real English words. Not recognised: ${misspelled.join(", ")}.` });
  }
  const grammar = await checkGrammar(input.sentence as string).catch(() => null);
  if (!grammar) return fail(503, "game_validation_unavailable");
  if (!grammar.ok) {
    return fail(422, "not_a_sentence", { message: NOT_A_SENTENCE_MESSAGE });
  }

  const human = await checkHuman(request);
  if (human === "unavailable") {
    return fail(503, "human_check_unavailable", { message: "The bot check is unavailable. Nothing was charged. Try again shortly." });
  }
  const config = readX402Config();
  const payment = human === "human" ? null : decodePayment(request.headers.get("payment-signature"));
  if (human === "not_human") {
    if (!config || !payment) return paymentRequired(request.url, config, "PAYMENT-SIGNATURE header is required");
    if (!matchesRequirements(payment, config.requirements)) {
      return paymentRequired(request.url, config, "Payment does not match the advertised requirements");
    }
    try {
      const verified = await verifyPayment(config, payment);
      if (!verified.isValid) return paymentRequired(request.url, config, verified.invalidReason || "Payment is invalid");
    } catch {
      return fail(502, "payment_unavailable", { message: "The payment facilitator could not be reached. Nothing was charged." });
    }
  }

  // Claim before settling: a run is never charged twice, and a replay fails before payment.
  const score = { runId: run.id, date: getUtcDate(now), ...nickname, level: 20, elapsedMs: now.getTime() - run.startedAt };
  try {
    const claimed = payment && config
      ? await claimRun(run.id, score, config.requirements.network)
      : await claimRun(run.id);
    if (!claimed) return await recoverPaidScore() ?? fail(409, "run_already_submitted");
  } catch (error) {
    return unavailable(error);
  }

  // Settle before writing, so a payment that fails settlement never reaches the board.
  let receipt: { success: true; transaction: string; network: string } | undefined;
  if (payment && config) {
    const settlement = await settlePayment(config, payment).catch(() => null);
    if (settlement?.success === false && settlement.transaction === "" &&
        settlement.network === config.requirements.network &&
        ["insufficient_funds", "invalid_payload", "invalid_payment_requirements"].includes(settlement.errorReason)) {
      try {
        await releaseRejectedRun(run.id);
      } catch (error) {
        return unavailable(error);
      }
      return paymentRequired(request.url, config, settlement.errorReason);
    }
    const transaction = typeof settlement?.transaction === "string" ? settlement.transaction : null;
    const confirmed = settlement?.success === true && Boolean(transaction) && settlement.network === config.requirements.network;
    try {
      await recordSettlement(run.id, confirmed ? "settled" : "unconfirmed", transaction, config.requirements.network);
    } catch {
      return fail(502, "settlement_not_recorded", { message: "No score was saved. Check the payment before retrying." });
    }
    if (!confirmed || !transaction) {
      // A transport failure cannot tell us whether settlement committed. Keep the
      // claim rather than allowing a second charge for this run. Reconciliation
      // must establish the transaction outcome before a retry is safe.
      return fail(502, "settlement_unconfirmed", {
        message: "Settlement could not be confirmed and no score was saved. Check the payment before starting another run.",
      });
    }
    receipt = { success: true, transaction, network: config.requirements.network };
  }

  try {
    return await save(score, receipt);
  } catch (error) {
    return unavailable(error);
  }
}
