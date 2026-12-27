// The admin_reports read extracted from AdminDashboard's loadAll so tests can
// exercise the real code path: the query shape, the isCurrent guard, and the
// apply of reportReadResult through setReports/setReportsError. Returning a
// promise (never throwing synchronously) keeps every caller well-formed, and
// the catch branch keeps a failed read from rejecting the caller at all.
import { reportReadResult } from "./dashboard-state.mjs";

export function startReportsRead(sb, requests, id, previousReports, setReports, setReportsError, timeoutMs = 10_000) {
  return (async () => {
    if (!sb) return;
    try {
      let timer;
      const queryPromise = sb.from("admin_reports").select("*").order("created_at", { ascending: false }).limit(120);
      const timeoutPromise = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new DOMException("Reports read timed out", "TimeoutError")), timeoutMs);
      });
      let outcome;
      try {
        outcome = await Promise.race([queryPromise, timeoutPromise]);
      } finally {
        clearTimeout(timer);
      }
      const { data, error } = outcome;
      if (!requests.isCurrent(id)) return;
      const result = reportReadResult(previousReports, { data: !error && Array.isArray(data) ? data.map(r => ({ ...r, details: r.details && typeof r.details === "object" ? r.details : {} })) : null, error });
      setReports(result.reports);
      setReportsError(result.error);
    } catch {
      if (!requests.isCurrent(id)) return;
      const result = reportReadResult(previousReports, { data: null, error: true });
      setReports(result.reports);
      setReportsError(result.error);
    }
  })();
};