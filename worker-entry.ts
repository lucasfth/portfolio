import handler from "vinext/server/fetch-handler";

export default {
  async fetch(...args: Parameters<typeof handler.fetch>) {
    const [request, env] = args;
    let path: string;
    try {
      path = decodeURIComponent(new URL(request.url).pathname);
      if (/^\/_vinext\/static-cache(?:[\/\\]|$)/u.test(path)) {
        return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
      }
    } catch {
      return new Response(null, { status: 400 });
    }
    if (request.method === "POST" && /^\/api\/game\/(?:play|scores)\/?$/iu.test(path)) {
      const limiter = (env as { GAME_RATE_LIMIT?: { limit(input: { key: string }): Promise<{ success: boolean }> } }).GAME_RATE_LIMIT;
      try {
        if (!limiter) throw new Error("Missing GAME_RATE_LIMIT");
        const ip = request.headers.get("cf-connecting-ip") || "unknown";
        if (!(await limiter.limit({ key: ip })).success) {
          return Response.json({ error: "game_rate_limited", message: "Too many game requests. Try again shortly." }, {
            status: 429, headers: { "Cache-Control": "no-store", "Retry-After": "10" },
          });
        }
      } catch {
        return Response.json({ error: "game_rate_limit_unavailable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
      }
    }
    // This path runs Worker-first; retain Vinext's asset response and caching.
    if (path === "/rss.xml" && (request.method === "GET" || request.method === "HEAD")) {
      const response = await handler.fetch(...args);
      const tagged = new Response(response.body, response);
      tagged.headers.set("X-Robots-Tag", "noindex");
      return tagged;
    }
    return handler.fetch(...args);
  },
};
