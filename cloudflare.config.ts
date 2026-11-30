import { bindings, defineConfig, defineWorker } from "cf/config";

export default defineConfig({
  worker: defineWorker({
    name: process.env.PORTFOLIO_PREVIEW === "1"
      ? "lucashanson-portfolio-migration-preview"
      : "lucashanson-portfolio-trial-20261128",
    entrypoint: "./worker-entry.ts",
    compatibilityDate: "2026-11-28",
    compatibilityFlags: ["nodejs_compat"],
    assets: {
      htmlHandling: "none",
      notFoundHandling: "none",
      runWorkerFirst: ["/*", "!/_next/static/*", "!/*/_next/static/*"],
    },
    env: {
      ASSETS: bindings.assets(),
      GAME_RATE_LIMIT: bindings.rateLimit({ namespace: "27101", simple: { limit: 30, period: 10 } }),
    },
  }),
});
