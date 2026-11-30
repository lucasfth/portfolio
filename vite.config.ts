import { defineConfig } from "vite";
import vinext from "vinext";
import { cloudflare } from "@cloudflare/vite-plugin";
import { staticAssetsAdapter } from "@vinext/cloudflare/cache/static-assets-adapter";
import { getStaticPagePaths } from "./lib/sitemap";
import { listMarkdownFiles, readMarkdownFile } from "./lib/content-files";

// Vite/Vinext is the Workers build path for this repo, including direct
// `vite build` (Workers Builds). Set this before Vinext loads next.config.js.
process.env.CLOUDFLARE = "1";
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";

// Reject a misplaced service key before Vite can publish it in a client chunk.
function isPublicSupabaseKey(key: string) {
  if (/^sb_publishable_[\w-]+$/.test(key)) return true;
  if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(key)) return false;
  try {
    return JSON.parse(Buffer.from(key.split(".")[1], "base64url").toString()).role === "anon";
  } catch {
    return false;
  }
}
if (supabaseAnonKey && !isPublicSupabaseKey(supabaseAnonKey)) {
  throw new Error("NEXT_PUBLIC_SUPABASE_ANON_KEY must be a Supabase publishable key or anon-role JWT");
}

function replaceRequired(code: string, target: string | RegExp, replacement: string, id: string) {
  const transformed = code.replace(target, replacement);
  if (transformed === code) throw new Error(`Required Workers transform no longer matches: ${id}`);
  return transformed;
}

export default defineConfig({
  define: {
    "process.env.VERCEL": "undefined",
    "process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY": JSON.stringify(process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? ""),
    "process.env.NEXT_PUBLIC_SUPABASE_URL": JSON.stringify(supabaseUrl),
    "process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY": JSON.stringify(supabaseAnonKey),
    __PORTFOLIO_STATIC_PAGE_PATHS__: JSON.stringify(getStaticPagePaths()),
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
        if (id.endsWith("/lib/runtime-env.ts")) {
          return 'import { env } from "cloudflare:workers";\n' + replaceRequired(code, 'return process.env[name];', 'const value = env[name]; return typeof value === "string" ? value : undefined;', id);
        }
        if (!id.endsWith("/app/api/game/play/route.ts") && !id.endsWith("/lib/game/submit-score.ts")) return;
        return replaceRequired(code, /from "@\/lib\/game\/(sentence|spelling)"/g, 'from "@/lib/game/gimle-validator"', id);
      },
    },
    {
      name: "portfolio-worker-og",
      transform(code, id) {
        if (!id.endsWith("/app/api/og/route.tsx")) return;
        const workerOg = replaceRequired(code, 'from "@vercel/og"', 'from "@cf-wasm/og/workerd"', id);
        return `import { env as workerEnv } from "cloudflare:workers";\n` +
          replaceRequired(workerOg, 'return fetch(url, { redirect: "error" });', 'return workerEnv.ASSETS.fetch(new Request(url));', id);
      },
    },
    {
      name: "portfolio-sitemap-paths",
      transform(_code, id) {
        if (!id.endsWith("/lib/sitemap.ts")) return;
        return "export const getStaticPagePaths = () => __PORTFOLIO_STATIC_PAGE_PATHS__;";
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
