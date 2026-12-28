import { NextRequest, NextResponse } from "next/server";
import { adminUser } from "@/lib/admin/server";
import { fetchGithub } from "@/lib/admin/sources";
import { GITHUB_COLLECTOR_DEADLINE_MS, GITHUB_CLIENT_TIMEOUT_MS } from "@/lib/admin/timeout-limits.mjs";

export const runtime = "nodejs";

// Reserve headroom so authorization plus collection still settles before the
// browser client abandons the request at GITHUB_CLIENT_TIMEOUT_MS.
const ROUTE_MARGIN_MS = 2_000;

export async function GET(req: NextRequest) {
  const authorizedAt = Date.now();
  if (!(await adminUser(req))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  // Bound the collector to the client budget remaining after authorization,
  // capped at its own nominal deadline so a fast auth does not lengthen it.
  const remaining = GITHUB_CLIENT_TIMEOUT_MS - (Date.now() - authorizedAt) - ROUTE_MARGIN_MS;
  const deadlineMs = Math.max(1, Math.min(GITHUB_COLLECTOR_DEADLINE_MS, remaining));
  const payload = await fetchGithub(deadlineMs);
  return NextResponse.json(payload, { headers: { "Cache-Control": "private, no-store" } });
}