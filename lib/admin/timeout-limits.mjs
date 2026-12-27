// Shared timeout limits, safe to import from the client bundle: this module
// has no server-only imports and no dependencies.
//
// GITHUB_COLLECTOR_DEADLINE_MS is the collector's whole-run budget; the
// browser client waiting on /api/admin/github must allow strictly longer so
// the server finishes collecting before the client abandons the request.

export const GITHUB_COLLECTOR_DEADLINE_MS = 20_000;
export const GITHUB_CLIENT_TIMEOUT_MS = 25_000;
