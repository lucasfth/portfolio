/** Workers must never use BotID, even with stale Vercel runtime metadata. */
export function usesBotId() {
  return process.env.NEXT_PUBLIC_PORTFOLIO_WORKERS_BUILD !== "1" && process.env.VERCEL === "1";
}
