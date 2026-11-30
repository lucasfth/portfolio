import { pathToFileURL } from "node:url";

const signatures = {
  claim_and_save_free_game_score: ["p_run_id", "p_date", "p_normalized_nickname", "p_display_nickname", "p_level", "p_elapsed_ms"],
  claim_game_payment: ["p_run_id", "p_score", "p_payment_ref"],
  record_game_payment: ["p_run_id", "p_receipt"],
};

// PostgREST lists only endpoints available to the authenticated role. Do not
// invoke a mutation RPC, even on an invalid run, in a production release check.
export async function verifyGameDatabase(url, key, fetcher = fetch) {
  if (!key) throw new Error("Missing production Supabase preflight key");
  const endpoint = new URL("/rest/v1/", url);
  if (endpoint.protocol !== "https:" || !endpoint.hostname.endsWith(".supabase.co")) {
    throw new Error("Expected an HTTPS Supabase project URL");
  }
  const response = await fetcher(endpoint, {
    headers: { apikey: key, accept: "application/openapi+json" },
    redirect: "error", cache: "no-store", signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new Error(`PostgREST OpenAPI returned HTTP ${response.status}`);
  const { paths } = await response.json();
  for (const [name, args] of Object.entries(signatures)) {
    const properties = paths?.[`/rpc/${name}`]?.post?.parameters?.find(p => p.in === "body")?.schema?.properties;
    if (!properties || Object.keys(properties).length !== args.length || !args.every(arg => Object.hasOwn(properties, arg))) {
      throw new Error(`Required service-role RPC missing or signature mismatch: ${name}`);
    }
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    await verifyGameDatabase(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.PORTFOLIO_GAME_DATABASE_PREFLIGHT_KEY);
    console.log("Production PostgREST exposes the required game RPC signatures to the service role.");
  } catch (error) {
    console.error(`Game database preflight failed (${error.message}). Production traffic was not changed.`);
    process.exitCode = 1;
  }
}
