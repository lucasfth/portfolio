import assert from "node:assert/strict";
import test from "node:test";
import { verifyGameDatabase } from "./verify-game-database.mjs";

const url = "https://fixture.supabase.co";
const signatures = {
  claim_and_save_free_game_score: ["p_run_id", "p_date", "p_normalized_nickname", "p_display_nickname", "p_level", "p_elapsed_ms"],
  claim_game_payment: ["p_run_id", "p_score", "p_payment_ref"],
  record_game_payment: ["p_run_id", "p_receipt"],
};
function fixture({ omit } = {}) {
  return (endpoint, init) => {
    assert.equal(endpoint.href, `${url}/rest/v1/`);
    assert.equal(init.method ?? "GET", "GET");
    assert.equal(init.redirect, "error");
    assert.equal(init.headers.apikey, "fixture");
    const paths = Object.fromEntries(Object.entries(signatures).filter(([name]) => name !== omit).map(([name, args]) => [
      `/rpc/${name}`, { post: { parameters: [{ in: "body", schema: { properties: Object.fromEntries(args.map(arg => [arg, {}])) } }] } },
    ]));
    return Response.json({ paths });
  };
}
test("release preflight reads authenticated metadata without invoking RPCs", async () => {
  await verifyGameDatabase(url, "fixture", fixture());
});
test("release preflight fails closed before migration or on the wrong role", async () => {
  await assert.rejects(verifyGameDatabase(url, "fixture", fixture({ omit: "claim_and_save_free_game_score" })), /claim_and_save_free_game_score/u);
  await assert.rejects(verifyGameDatabase(url, "fixture", () => new Response(null, { status: 401 })), /HTTP 401/u);
});
