// PARCEL-HOME-01: the authenticated, no-store map configuration route.
// Authorization happens before anything is read; the response is private and
// never cached, so the optional Home position is delivered only to the
// signed-in admin. The pipeline itself is dependency-injected in
// lib/admin/map-config.ts so tests exercise the shipping code.

import { adminUser } from "@/lib/admin/server";
import { mapConfigResponse } from "@/lib/admin/map-config";
import type { NextRequest } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  return mapConfigResponse(req, adminUser);
}