import { apiError, methodNotAllowed } from "../api-error";
import { markdownPage } from "@/lib/agent-content";
import { PUBLIC_SITE_URL } from "@/lib/public-site";

export async function GET(request: Request) {
  const path = new URL(request.url).searchParams.get("path") || "/";
  const { body, status } = await markdownPage(path);
  const headers: Record<string, string> = {
    "Content-Type": "text/markdown; charset=utf-8", "Vary": "Accept",
    "Cache-Control": "no-store", "Link": '</llms.txt>; rel="describedby"',
    "X-Content-Type-Options": "nosniff",
  };
  if (status === 200) {
    // This Markdown is an alternate representation of an HTML page; declare
    // that page's canonical URL so crawlers consolidate the duplicate family.
    headers["Link"] = `${headers["Link"]}, <${PUBLIC_SITE_URL}${path === "/" ? "" : path}>; rel="canonical"`;
  }
  return new Response(body, { status, headers });
}

export function POST() { return methodNotAllowed("GET"); }
export const PUT = POST;
export const PATCH = POST;
export const DELETE = POST;
export const OPTIONS = POST;
export function HEAD() { return apiError(405, "method_not_allowed", "This endpoint only supports GET.", { Allow: "GET" }); }
