import { defineConfig } from "vite";
import vinext from "vinext";
import { cloudflare } from "@cloudflare/vite-plugin";
import { getStaticPagePaths } from "./lib/sitemap";

const turnstileSiteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "";

export default defineConfig({
  define: {
    "process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY": JSON.stringify(turnstileSiteKey),
  },
  resolve: {
    // The sentence scorer is server-only. Keep ONNX Runtime out of browser
    // resolution so its bundled WASM cannot leak into a client chunk.
    conditions: ["onnxruntime-web-use-extern-wasm"],
  },
  plugins: [
    {
      name: "portfolio-worker-og",
      transform(code, id) {
        if (!id.endsWith("/app/api/og/route.tsx")) return;
        return `import { env as workerEnv } from "cloudflare:workers";\n` + code
          .replace('from "@vercel/og"', 'from "@cf-wasm/og/workerd"')
          .replace('return fetch(url);', 'return workerEnv.ASSETS.fetch(new Request(url));');
      },
    },
    {
      name: "portfolio-sitemap-paths",
      transform(_code, id) {
        if (!id.endsWith("/lib/sitemap.ts")) return;
        return `export const getStaticPagePaths = () => ${JSON.stringify(getStaticPagePaths())};`;
      },
    },
    vinext(),
    cloudflare({
      viteEnvironment: {
        name: "rsc",
        childEnvironments: ["ssr"],
      },
    }),
  ],
});
