# Paid game score recovery

Apply the game settlement migrations in order: `20261130093033_game_settlement.sql`, `20261130101458_game_settlement_recovery.sql`, then `20261130111712_game_payment_authorizations.sql`. For direct `psql` application, use `-X -v ON_ERROR_STOP=1 --single-transaction -f` for the recovery migration; the other two carry their own transactions. Keep published migration files unchanged and use the migration ledger rather than trying to replay previously applied DDL. The first adds `settlement_receipt`; use the migration ledger or confirm the existing column before applying it, never rerun the raw ALTER TABLE blindly. Verify the RPC signatures and grants via the database catalog, reload PostgREST’s schema cache if needed, and verify the Worker on a no-charge fixture before promoting. On rollback, restore the previous Worker version first. Retain the additive migration and its receipts: dropping the column would erase payment evidence. Do not use an older payment handler to retry a run already claimed by this version.

`supabase/operations/retire_legacy_game_payment_rpcs.sql` is a separate post-cutover operation, not an additive migration. It revokes execution of the superseded payment RPCs. Before applying it, verify the active and rollback Workers do not need those RPCs: rollback must keep paid entries disabled and must not restore the old grants. Run `npm run test:game:db` against an isolated database with the full game migration chain applied; the SQL suite verifies grants and exercises the active RPCs as `service_role`.

The following automated claim and retry flow is disabled in production; its tests use injected configuration. When enabled, the claim stores the exact validated score, network, asset, recipient, amount, payer, nonce and a hash of the submitted header, not the reusable signature. Once settlement is dispatched, the application never releases the claim or tries a second charge. While payments are locked, confirmed receipts must use the operator recovery procedure below. If payments are reopened, a signed, unexpired run token and the original, unchanged `PAYMENT-SIGNATURE` can retry saving a confirmed score. The retry never calls settlement. Missing or different signatures cannot read the receipt. Older receipts without a signature hash require operator recovery. Retries use the recorded score, even across UTC midnight. After token expiry, recover through the database as below.

## Operator reconciliation

The score handler has a code-level lock on new payments. No runtime flag can reopen them. Do not remove the lock until the portfolio operator has tested the real facilitator against an isolated database and set up alerting for pending receipts older than the 20-second facilitator timeout. A Worker crash between facilitator acceptance and receipt write requires reconciliation; no automatic resend is safe. Report only counts in alerts, not run tokens, payment headers or receipt contents.

Run this read-only query with the operator database role. A nonzero count requires investigation; do not attach rows or receipt details to alerts.

```sql
select count(*) as receipts_needing_reconciliation
from public.game_used_runs
where settlement_receipt->>'state' = 'unconfirmed'
   or (settlement_receipt->>'state' = 'pending'
       and used_at < extract(epoch from clock_timestamp()) * 1000 - 20000);
```

1. Read only the exact reported run ID in `public.game_used_runs`. Do not print the receipt in public logs or dashboards. For a `settled` receipt with a transaction, skip to step 3. A `pending` receipt may be in flight: wait for the facilitator timeout and re-read before investigating. Neither `pending` nor `unconfirmed` proves failure.
2. Verify the transaction on the recorded network with a trusted chain endpoint. For EIP-3009/USDC, confirm finality, successful execution, the recorded token contract’s `AuthorizationUsed` event for the exact payer and nonce (or the facilitator’s verified correlation and transaction trace), and the matching transfer to the configured recipient for the recorded amount. A wallet screenshot, nonce-used flag alone, missing transaction hash, or facilitator timeout is not proof. If not provable, leave the receipt unchanged and do not collect a second payment. Handle a proven mismatch or refund separately; do not convert it into a leaderboard score.
3. In a single privileged database transaction, lock the exact run row (`SELECT … FOR UPDATE`), re-check its evidence and state, and, only if independently confirmed, set `state` to `settled` and attach the verified `transaction` and `network` with a JSON merge that preserves `score` and `paymentRef`. Call `public.save_game_best_score` with the original receipt's `score.runId`, `score.date`, `score.normalizedNickname`, `score.displayNickname`, `score.level` and `score.elapsedMs`. Confirm the result and receipt by exact-row readback. Use the same inputs on a retry: the database keeps the better score for each nickname/day. Never delete a paid claim or edit a receipt's original score. Record the transaction and operator decision in the private incident log.

## Validator dependency

For score saves, run the local sentence rules first, verify the browser challenge once, then call Gimle. This prevents unverified score submissions from using the same validator capacity as gameplay. A validation outage after verification consumes the one-use token; the page resets the widget and lets the player retry without starting a new run. Do not retry upstream within the same request: retries during an outage compete for the same limited slots.

The Gimle Tailscale Funnel `/validate` is a single point of failure for game moves and score validation. It requires a bearer key; a missing or incorrect key must yield `401`. Run `scripts/verify-game-play.py` for a no-score smoke check. A typed validator outage returns exit 75; releases warn only if the same outage affected the baseline and candidate. A candidate-only outage still rolls back.

For rotation, atomically replace the mode-0600 Gimle key file with the current and next keys, one per line. The service reads it on each request. Verify the new key in an isolated runtime, then switch the Worker’s single `GAME_VALIDATOR_KEY` binding. Keep both server keys during the rollback window and remove the old key after it closes. Do not log keys. The deployed Gimle service must be on the dual-key implementation before using this procedure.

The Workers game endpoints share a per-client-IP rate limit (30 POSTs per 10 seconds per Cloudflare location). The IP is supplied by Cloudflare, never from X-Forwarded-For. Requests without that header share a fallback bucket. This is a burst guard, not a global concurrency limit; Gimle keeps its own concurrency cap.
