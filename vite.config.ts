import { defineConfig } from "vite";
import vinext from "vinext";
import { cloudflare } from "@cloudflare/vite-plugin";
import { staticAssetsAdapter } from "@vinext/cloudflare/cache/static-assets-adapter";
import { getStaticPagePaths } from "./lib/sitemap";
import { listMarkdownFiles, readMarkdownFile } from "./lib/content-files";

// Vite/Vinext is the Workers build path for this repo, including direct
// `vite build` (Workers Builds). Set this before Vinext loads next.config.js.
process.env.CLOUDFLARE = "1";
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
      name: "portfolio-worker-content",
      transform(_code, id) {
        if (!id.endsWith("/lib/content-files.ts")) return;
        // Workers serve public assets separately from the runtime filesystem.
        const content = Object.fromEntries(["", "blog", "projects", "aperture"].map(dir => [
          dir, Object.fromEntries(listMarkdownFiles(dir).map(file => [file, readMarkdownFile(dir, file)])),
        ]));
        return `const content = ${JSON.stringify(content)};
          export const listMarkdownFiles = dir => Object.keys(content[dir] ?? {});
          export const readMarkdownFile = (dir, name) => Object.hasOwn(content[dir] ?? {}, name) ? content[dir][name] : undefined;`;
      },
    },
    {
      name: "portfolio-game-validator",
      transform(code, id) {
        if (id.endsWith("/lib/game/gimle-validator.ts")) {
          return 'import { env } from "cloudflare:workers";\n' + code.replace('process.env.GAME_VALIDATOR_KEY', 'env.GAME_VALIDATOR_KEY');
        }
        if (!id.endsWith("/app/api/game/play/route.ts") && !id.endsWith("/lib/game/submit-score.ts")) return;
        return code.replace(/from "@\/lib\/game\/(sentence|spelling)"/g, 'from "@/lib/game/gimle-validator"');
      },
    },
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
    // Serve immutable pages without running the full Markdown renderer on the edge.
  vinext({ prerender: true, cache: { cdn: staticAssetsAdapter() } }),
    cloudflare({
      viteEnvironment: {
        name: "rsc",
        childEnvironments: ["ssr"],
      },
    }),
  ],
});
