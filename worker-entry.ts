import handler from "vinext/server/fetch-handler";

export default {
  fetch(...args: Parameters<typeof handler.fetch>) {
    const path = new URL(args[0].url).pathname;
    try {
      if (/^\/_vinext\/static-cache(?:[\/\\]|$)/u.test(decodeURIComponent(path))) {
        return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
      }
    } catch {
      return new Response(null, { status: 400 });
    }
    return handler.fetch(...args);
  },
};
