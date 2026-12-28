import { runtimeEnv } from "@/lib/runtime-env";
import "server-only";
import { createClient } from "@supabase/supabase-js";
import type { NextRequest } from "next/server";
import { ADMIN_EMAIL } from "@/lib/admin/config";

let client: ReturnType<typeof createClient> | null = null;

function serverClient() {
  const url = runtimeEnv("SUPABASE_URL");
  const key = runtimeEnv("SUPABASE_SECRET_KEY");
  if (!url || !key) return null;
  if (!client) {
    client = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
  }
  return client;
}

/**
 * Verify the Bearer token and confirm it belongs to the single admin.
 * Returns the lowercase email on success, null otherwise.
 *
 * The identity lookup is bounded: a hung auth endpoint fails closed (null,
 * which the route turns into a 401) instead of leaving every admin route
 * waiting indefinitely. The timeout matches the Supabase RPC bound used in
 * fleet-store and only settles the race; it does not cancel getUser.
 */
const ADMIN_USER_TIMEOUT_MS = 5_000;
export async function adminUser(req: NextRequest): Promise<string | null> {
  const header = req.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : null;
  if (!token) return null;
  const db = serverClient();
  if (!db) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const { data, error } = await Promise.race([
      db.auth.getUser(token),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new DOMException("Authorization timed out", "TimeoutError")), ADMIN_USER_TIMEOUT_MS);
      }),
    ]);
    if (error || !data.user) return null;
    const email = (data.user.email ?? "").toLowerCase();
    return email === ADMIN_EMAIL.toLowerCase() ? email : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}