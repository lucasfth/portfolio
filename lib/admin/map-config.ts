// PARCEL-HOME-01: the optional private Home position for the Packages map.
//
// Delivered strictly through the authenticated admin route (/api/admin/map)
// with Cache-Control: private, no-store — never through public env, the build
// or any cache. ADMIN_MAP_HOME_LAT/LON are read at request time; a missing or
// malformed pair reads as unset, so the default stays a truthful regional
// world view with no fake home.
//
// Dependency-injected like fleet-response.ts so the route and its tests share
// one pure pipeline: authorize -> read -> private no-store response.

import { runtimeEnv } from "@/lib/runtime-env";

const NUMBER = /^[+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/;

function number(value: string | undefined): number | null {
  const text = String(value ?? "").trim();
  if (!NUMBER.test(text)) return null;
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Read the optional Home position from the runtime environment.
 * Returns { lat, lon } when both values are present and valid, otherwise
 * null (unset). The raw values never leave this function unvalidated.
 */
export function adminMapHome(read: (name: string) => string | undefined = runtimeEnv) {
  const lat = number(read("ADMIN_MAP_HOME_LAT"));
  const lon = number(read("ADMIN_MAP_HOME_LON"));
  if (lat === null || lon === null) return null;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
  return { lat, lon };
}

const PRIVATE_NO_STORE = { "Cache-Control": "private, no-store", Vary: "Authorization" };

/**
 * The injected map configuration pipeline: authorize before anything is
 * read, then serve the small optional-Home payload privately. Returns 401
 * when authorize() fails, otherwise 200 with the validated position (or
 * null when unset). The response is never cached.
 */
export async function mapConfigResponse(
  req: { headers: { get(name: string): string | null } },
  authorize: (req: unknown) => Promise<string | null>,
  read: (name: string) => string | undefined = runtimeEnv,
) {
  if (!(await authorize(req))) {
    return Response.json({ error: "unauthorized" }, { status: 401, headers: PRIVATE_NO_STORE });
  }
  return Response.json({ status: "ok", home: adminMapHome(read) }, { headers: PRIVATE_NO_STORE });
}