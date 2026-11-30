import { createHash } from "node:crypto";
import { claimPaidRun, fetchLeaderboard, hasUsedRun, isSetupError, readPaidRun, recordSettlement, storeBestScore, storeFreeScore, type SaveScoreInput } from "@/lib/game/store";
import { checkSentence, normalizeNickname } from "@/lib/game/check";
import { getUtcDate } from "@/lib/game/challenge";
import { checkHuman } from "@/lib/game/human";
import { NOT_A_SENTENCE_MESSAGE, checkGrammar, findMisspellings } from "@/lib/game/validation";
import { getRunSecret, readRun } from "@/lib/game/runToken";
import {
  decodePayment,
  matchesRequirements,
  paymentRequired,
  isSameOriginBrowser,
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
 * Sessions that pass the bot check save free. New paid entries are disabled.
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
  storeFreeScore: typeof storeFreeScore;
  claimPaidRun: typeof claimPaidRun;
  readPaidRun: typeof readPaidRun;
  hasUsedRun: typeof hasUsedRun;
  recordSettlement: typeof recordSettlement;
  storeBestScore: typeof storeBestScore;
  fetchLeaderboard: typeof fetchLeaderboard;
  checkGrammar: typeof checkGrammar;
  findMisspellings: typeof findMisspellings;
};

const productionDependencies: ScoreRouteDependencies = {
  getRunSecret, checkSentence, normalizeNickname, getUtcDate, readRun, checkHuman, readX402Config, verifyPayment, settlePayment,
  storeFreeScore, claimPaidRun, readPaidRun, hasUsedRun, recordSettlement, storeBestScore, fetchLeaderboard, checkGrammar, findMisspellings,
};

function unconfirmedPayment() {
  return fail(502, "settlement_unconfirmed", {
    message: "Settlement could not be confirmed. No score was saved. Do not send another payment for this run.",
  });
}

export async function submitScore(request: Request, dependencies: ScoreRouteDependencies = productionDependencies) {
  const { getRunSecret, checkSentence, normalizeNickname, getUtcDate, readRun, checkHuman, readX402Config, verifyPayment, settlePayment,
    storeFreeScore, claimPaidRun, readPaidRun, hasUsedRun, recordSettlement, storeBestScore, fetchLeaderboard, checkGrammar, findMisspellings } = dependencies;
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
  const signature = request.headers.get("payment-signature");
  const signatureHash = signature && signature.length <= 8_192
    ? createHash("sha256").update(signature).digest("hex") : null;

  async function saveScore(score: SaveScoreInput, settlement?: { success: true; transaction: string; network: string }) {
    let saved;
    try {
      saved = settlement ? await storeBestScore(score) : await storeFreeScore(score);
      if (!saved) {
        if (!settlement) return fail(409, "run_already_submitted");
        throw new Error("Paid score not saved");
      }
    } catch (error) {
      return settlement ? fail(503, "paid_score_pending", {
        message: "Payment confirmed. Retry the same run with the original PAYMENT-SIGNATURE, not a new payment, to finish saving your score.",
      }) : unavailable(error);
    }

    // The score is already committed. Failure to read rank must not request a retry.
    let rank: number | null = null;
    try {
      const scores = await fetchLeaderboard(score.date);
      const index = scores.findIndex(({ normalizedNickname }) => normalizedNickname === score.normalizedNickname);
      if (index >= 0) rank = index + 1;
    } catch {
      // Rank is optional; the saved score and any payment confirmation are not.
    }
    return Response.json({
      date: score.date,
      score: { displayNickname: saved.displayNickname, level: saved.level, elapsedMs: saved.elapsedMs, rank },
    }, { headers: {
      ...HEADERS,
      ...(settlement ? { "PAYMENT-RESPONSE": Buffer.from(JSON.stringify(settlement)).toString("base64") } : {}),
    } });
  }

  // In production readX402Config always returns null. Both paid branches below
  // are inert; only injected test configurations can exercise them.
  const config = readX402Config();
  try {
    if (!config && await hasUsedRun(run.id)) return fail(409, "run_already_submitted");
    const receipt = config ? await readPaidRun(run.id) : null;
    if (receipt) {
      if (!signatureHash || receipt.paymentRef?.signatureHash !== signatureHash) return fail(409, "run_already_submitted");
      if (receipt.state !== "settled" || receipt.score?.runId !== run.id || !receipt.transaction || !receipt.network) return unconfirmedPayment();
      return saveScore(receipt.score, { success: true, transaction: receipt.transaction, network: receipt.network });
    }
  } catch (error) {
    return unavailable(error);
  }

  const nickname = normalizeNickname(input.nickname);
  if (!nickname) return fail(400, "invalid_nickname", { message: "Use 1 to 24 characters, no links or reserved names." });

  const check = checkSentence(input.sentence, 20, now);
  if (check.ok === false) return fail(422, check.code, { failedRuleIds: check.failedRuleIds });
  // Verify once, before calling Gimle, to protect its shared validator capacity.
  // The browser resets the one-use challenge even when a later save step fails.
  const human = await checkHuman(request);
  if (human === "unsupported_host") {
    return fail(403, "human_check_unsupported_host", { message: "Score saving is only available on www.lucashanson.dk. You can still play here." });
  }
  if (human === "not_configured") {
    return fail(503, "human_check_not_configured", { message: "Score saving is not configured. You can still play." });
  }
  if (human === "missing_token") {
    return fail(403, "human_token_required", { message: "Complete the browser check before saving your score." });
  }
  if (human === "unavailable") {
    return fail(503, "human_check_unavailable", { message: "The bot check is unavailable. Nothing was charged. Try again shortly." });
  }
  const payment = human === "human" ? null : decodePayment(signature);
  if (human === "not_human") {
    if (!config) {
      return isSameOriginBrowser(request)
        ? fail(403, "human_verification_required", { message: "Complete the refreshed browser check and try saving again." })
        : fail(403, "paid_entries_closed", { message: "Paid entries are closed. Submit from the game page and pass the bot check." });
    }
    if (!payment) return paymentRequired(request.url, config, "PAYMENT-SIGNATURE header is required");
    if (!matchesRequirements(payment, config.requirements)) {
      return paymentRequired(request.url, config, "Payment does not match the advertised requirements");
    }
    try {
      const verified = await verifyPayment(config, payment);
      if (verified.isValid !== true) return paymentRequired(request.url, config, verified.invalidReason || "Payment is invalid");
    } catch {
      return fail(502, "payment_unavailable", { message: "The payment facilitator could not be reached. Nothing was charged." });
    }
  }

  const misspelled = await findMisspellings(input.sentence as string).catch(() => null);
  if (!misspelled) return fail(503, "game_validation_unavailable", { message: "Sentence validation is unavailable. Retry after completing a fresh browser check." });
  if (misspelled.length > 0) {
    return fail(422, "misspelled_words", { misspelled, message: `Use real English words. Not recognised: ${misspelled.join(", ")}.` });
  }
  const grammar = await checkGrammar(input.sentence as string).catch(() => null);
  if (!grammar) return fail(503, "game_validation_unavailable", { message: "Sentence validation is unavailable. Retry after completing a fresh browser check." });
  if (!grammar.ok) {
    return fail(422, "not_a_sentence", { message: NOT_A_SENTENCE_MESSAGE });
  }

  const score = { runId: run.id, date: getUtcDate(now), ...nickname, level: 20, elapsedMs: run.clearedAt - run.startedAt };
  if (!payment || !config) return saveScore(score);

  // Claim and persist the original score before sending any settlement request.
  const { network, asset, payTo, amount } = config.requirements;
  const authorization = payment.payload?.authorization;
  const payer = authorization?.from;
  const nonce = authorization?.nonce;
  if (typeof payer !== "string" || !/^0x[\da-f]{40}$/iu.test(payer) ||
      typeof nonce !== "string" || !/^0x[\da-f]{64}$/iu.test(nonce)) {
    return paymentRequired(request.url, config, "An EIP-3009 payer and nonce are required");
  }
  try {
    if (!(await claimPaidRun(score, {
      network, asset, payTo, amount,
      signatureHash,
      payer, nonce,
    }))) return fail(409, "run_already_submitted");
  } catch (error) {
    return unavailable(error);
  }

  const settlement = await settlePayment(config, payment).catch(() => null);
  const transaction = typeof settlement?.transaction === "string" && settlement.transaction.length <= 256
    ? settlement.transaction : null;
  const confirmed = settlement?.success === true && transaction && settlement.network === network;
  try {
    await recordSettlement(run.id, confirmed ? "settled" : "unconfirmed", transaction || null, network);
  } catch {
    return unconfirmedPayment();
  }
  if (!confirmed || !transaction) return unconfirmedPayment();
  return saveScore(score, { success: true, transaction, network });
}
