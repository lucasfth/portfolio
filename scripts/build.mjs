import { execFileSync } from "node:child_process";

execFileSync("node", ["scripts/gallery-manifest.mjs"], { stdio: "inherit" });

// Database migrations are applied explicitly, never as a side effect of a website build.
execFileSync(process.execPath, ["node_modules/next/dist/bin/next", "build"], { stdio: "inherit", env: { ...process.env, CLOUDFLARE: "" } });
