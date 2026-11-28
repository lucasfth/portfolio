import { execFileSync } from "node:child_process";

execFileSync("node", ["scripts/gallery-manifest.mjs"], { stdio: "inherit" });

// Database migrations are applied explicitly, never as a side effect of a website build.
if (process.env.CLOUDFLARE) {
  // Ensure framework config (including next.config.js) sees the platform marker.
  process.env.CLOUDFLARE = "1";
}
execFileSync(process.execPath, [process.env.CLOUDFLARE ? "node_modules/vite/bin/vite.js" : "node_modules/next/dist/bin/next", "build"], { stdio: "inherit" });
