import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { createRequestCoordinator, payloadRefreshError, reportReadResult, retainSuccessfulPayload, toggleExpanded } from "../lib/admin/dashboard-state.mjs";
import { applyCurrentResult } from "../lib/admin/apply-current-result.mjs";
import { startReportsRead } from "../lib/admin/reports-read.mjs";

const source = readFileSync("components/AdminDashboard.tsx", "utf8");
const deferred = () => {
  let resolve;
  const promise = new Promise(r => { resolve = r; });
  return { promise, resolve };
};
const settle = () => new Promise(resolve => setImmediate(resolve));

test("dashboard refresh wiring uses one generation and aborts on refresh, signout, and unmount", () => {
  assert.match(source, /const loadAll = useCallback\(async \(request = requests\.current\.begin\(\)\)/);
  assert.match(source, /const \{ id, signal \} = requests\.current\.begin\(\);[\s\S]*?const current = await loadAll\(\{ id, signal \}\)/);
  // Generation-guarded cleanup must not clear a newer refresh indicator.
  // The manual-refresh spinner is tied to its own generation so a superseded
  // refresh cannot clear a newer spinner, and readOnlyBusy is cleared only
  // when this refresh still owns it.
  assert.match(source, /if \(refreshingId\.current === id\) \{ refreshingId\.current = null; setRefreshing\(false\); \}/);
  assert.match(source, /if \(readOnlyBusy\.current === id\) readOnlyBusy\.current = null;/);
  assert.match(source, /requests\.current\.cancel\(\);\s*sub\.subscription\.unsubscribe\(\)/);
  const requests = createRequestCoordinator();
  const first = requests.begin();
  const second = requests.begin();
  assert.equal(first.signal.aborted, true);
  assert.equal(requests.isCurrent(first.id), false);
  requests.cancel();
  assert.equal(second.signal.aborted, true);
});

test("an older dashboard request resolving last cannot overwrite current payload", async () => {
  // The new pattern guards each individual apply with isCurrent(id).
  // Verify the guard pattern exists inside the .then() callbacks.
  assert.match(source, /if \(!requests\.current\.isCurrent\(id\)\) return;[\s\S]*?setWeather\(previous => retainSuccessfulPayload\(previous, w\)\)/);
  const requests = createRequestCoordinator();
  let payload = { status: "ok", value: "old baseline" };
  const older = requests.begin();
  const delayed = deferred();
  const oldCompletion = delayed.promise.then(candidate => {
    if (requests.isCurrent(older.id)) payload = retainSuccessfulPayload(payload, candidate);
  });
  const newer = requests.begin();
  if (requests.isCurrent(newer.id)) payload = retainSuccessfulPayload(payload, { status: "ok", value: "new" });
  delayed.resolve({ status: "ok", value: "stale" });
  await oldCompletion;
  assert.equal(payload.value, "new");
});

test("HTTP-200 error payload retains the last good data and dashboard has stale notice wiring", () => {
  assert.match(source, /return result\.response\.ok && body\?\.status === "ok" \? result\.body : null/);
  assert.match(source, /setWeather\(previous => retainSuccessfulPayload\(previous, w\)\); setWeatherRefreshError\(weatherRefreshErrorFor\(w\)\)/);
  assert.match(source, /Refresh unavailable \(\{error\}\); showing last available data\./);
  assert.match(source, /error=\{weatherRefreshError \?\? weather\?\.message\}/);
  const prior = { status: "ok", value: "last good" };
  const responseBody = { status: "error", message: "upstream error" };
  assert.equal(retainSuccessfulPayload(prior, responseBody), prior);
  assert.equal(payloadRefreshError(responseBody), "Request failed");
});

test("failed initial reports stay null and dashboard renders Overnight unavailable", () => {
  // The reports read lives in lib/admin/reports-read.mjs (startReportsRead);
  // loadAll calls it with the same apply shape as before.
  assert.match(source, /startReportsRead\(sb, requests\.current, id, reports, setReports, setReportsError\);/);
  const reportsRead = readFileSync("lib/admin/reports-read.mjs", "utf8");
  assert.match(reportsRead, /reportReadResult\(previousReports, \{ data: !error && Array\.isArray\(data\)[\s\S]*?setReports\(result\.reports\);\s*setReportsError\(result\.error\);/);
  assert.match(source, /reportsError \? "error" : reports === null \? "loading"/);
  assert.match(source, /error=\{reportsError\}/);
  const initial = reportReadResult(null, { data: null, error: new Error("read failed") });
  assert.equal(initial.reports, null);
  assert.equal(initial.error, "Overnight reports unavailable");
  assert.deepEqual(reportReadResult([{ id: "prior" }], { data: null, error: new Error("read failed") }).reports, [{ id: "prior" }]);
});

test("Copenhagen summary opens the shared weather detail dialog", () => {
  assert.match(source, /setDetailOpener\(event\.currentTarget\); setSelectedDetail\("weather"\)/);
  assert.match(source, /detail=\{selectedDetail === "weather" \? weatherDetail\(weather!, weatherRefreshError\) : selectedDetail\} opener=\{detailOpener\} onClose=\{closeDetail\}/);
  assert.match(readFileSync("components/AdminDetailDialog.tsx", "utf8"), /role="dialog" aria-modal="true" aria-labelledby="admin-detail-title"/);
  assert.doesNotMatch(source, /weatherExpanded/);
});

test("cron reference uses a separate copy button while the job summary opens safe details", () => {
  const cron = source.slice(source.indexOf("function CronSidebar"), source.indexOf("function FinancePanel"));
  assert.match(cron, /<button type="button" data-dialog-focusable onClick=\{event => openDetail\(scheduledJobDetail\(job,/);
  assert.match(cron, /onClick=\{\(\) => void copy\(job\.reference!\)\}/);
  assert.doesNotMatch(cron, /onClick=\{[^}]*copy\([^}]*openDetail|openDetail\([^}]*copy/);
  assert.match(cron, /\$\{job\.referenceType \?\? "reference"\}: \$\{job\.reference\}/);
});

// Behavioral 401 + no-source-read proof is in admin-route-auth.test.mjs,
// which compiles and calls the shipping GET handlers including fleet.
test("admin API route guard syntax remains a supplementary source check only", () => {
  for (const routePath of ["weather", "stocks", "github", "radar"]) {
    const routeSource = readFileSync(`app/api/admin/${routePath}/route.ts`, "utf8");
    assert.match(routeSource, /if \(!\(await adminUser\(req\)\)\)/);
    assert.match(routeSource, /status: 401/);
  }
});

test("GitHub call uses attempts:1 and the shared client timeout constant, other endpoints unchanged", () => {
  // The client must use the named shared constant, not a bare literal, so the
  // timeout comparison test in admin-github-timing.test.mjs exercises the
  // value the dashboard actually ships.
  assert.match(source, /path === "\/api\/admin\/weather" \? \{ attempts: 1 \} : githubOptions/);
  assert.match(source, /const githubOptions = path === "\/api\/admin\/github" \? \{ attempts: 1, timeoutMs: GITHUB_CLIENT_TIMEOUT_MS \} : undefined;/);
});

test("loadAll applies each result individually guarded by isCurrent(id)", () => {
  // Each of weather/stocks/github/radar is applied individually through the
  // extracted pure helper, guarded by requests.current.isCurrent(id), not a
  // batch Promise.all + batch apply.
  assert.match(source, /const applyWeather = api\("\/api\/admin\/weather", signal\)\.then\(applyCurrentResult\(requests\.current, id,/);
  assert.match(source, /const applyStocks = api\("\/api\/admin\/stocks", signal\)\.then\(applyCurrentResult\(requests\.current, id,/);
  assert.match(source, /const applyGithub = api\("\/api\/admin\/github", signal\)\.then\(applyCurrentResult\(requests\.current, id,/);
  assert.match(source, /const applyRadar = api\("\/api\/admin\/radar", signal\)\.then\(applyCurrentResult\(requests\.current, id,/);
});

test("loadAll still awaits the four applies, the reports read and privateReads before resolving", () => {
  // Verify that the individual applies and the reports read are still awaited
  // together, and that privateReads is also awaited, before the final return.
  // allSettled keeps waiting for every source when one rejects, so a rejected
  // source leaves no unhandled rejection from another.
  assert.match(source, /await Promise\.allSettled\(\[applyWeather, applyStocks, applyGithub, applyRadar, applyReports, applyMap\]\)/);
  assert.match(source, /await privateReads/);
  assert.match(source, /return requests\.current\.isCurrent\(id\);/);
});

test("reports are started with the other sources and loadAll still waits for them", () => {
  // The admin_reports read runs through startReportsRead, which loadAll starts
  // before any await so it is concurrent with weather/stocks/github/radar and
  // applied as soon as it arrives, while loadAll still awaits all of them.
  const helper = readFileSync("lib/admin/reports-read.mjs", "utf8");
  assert.match(helper, /export function startReportsRead\(sb, requests, id, previousReports, setReports, setReportsError, timeoutMs = 10_000\)/);
  assert.match(helper, /sb\.from\("admin_reports"\)\.select\("\*"\)\.order\("created_at", \{ ascending: false \}\)\.limit\(120\)/);
  assert.match(helper, /if \(!requests\.isCurrent\(id\)\) return;/);
  assert.match(helper, /reportReadResult\(previousReports, \{ data: !error && Array\.isArray\(data\)[\s\S]*?setReports\(result\.reports\);\s*setReportsError\(result\.error\);/);
  // loadAll must start the read before any await so the read is concurrent
  // with the sources; anchoring at the allSettled line skips the awaits
  // inside the privateReads IIFE.
  const callStart = source.indexOf("startReportsRead(sb, requests.current, id, reports, setReports, setReportsError);");
  const loadAllStart = source.indexOf("const loadAll = useCallback");
  assert.ok(callStart > -1, "loadAll must start the admin_reports read through startReportsRead");
  assert.ok(loadAllStart > -1 && callStart > loadAllStart, "the startReportsRead call must be inside loadAll");
  const allSettled = source.indexOf("await Promise.allSettled([applyWeather, applyStocks, applyGithub, applyRadar, applyReports, applyMap]);", callStart);
  assert.ok(allSettled > callStart, "applyReports must be awaited with the other sources");
  const firstAwait = source.indexOf("await ", callStart);
  assert.equal(firstAwait, allSettled, "no await may precede the reports read in loadAll");
  assert.match(source, /await Promise\.allSettled\(\[applyWeather, applyStocks, applyGithub, applyRadar, applyReports, applyMap\]\)/);
  assert.match(source, /await privateReads;\s*return requests\.current\.isCurrent\(id\);/);
});

test("a resolved reports read is applied while GitHub is still pending", async () => {
  // Behavioral proof of the new ordering, exercising startReportsRead itself:
  // a settled read is applied while the GitHub result has not arrived yet,
  // and loadAll stays unresolved until GitHub settles too.
  const requests = createRequestCoordinator();
  const { id } = requests.begin();
  const applied = [];
  const sb = { from: () => ({ select: () => ({ order: () => ({ limit: () => Promise.resolve({ data: [{ id: "r1", details: null }], error: null }) }) }) }) };
  const applyReports = startReportsRead(sb, requests, id, null, reports => applied.push(["reports", reports]), error => applied.push(["reportsError", error]));
  const applyGithub = new Promise(() => {}).then(applyCurrentResult(requests, id, value => applied.push(["github", value])));
  const loadAll = (async () => {
    await Promise.allSettled([applyGithub, applyReports]);
    return requests.isCurrent(id);
  })();
  let loadAllSettled = false;
  loadAll.then(() => { loadAllSettled = true; });
  await applyReports;
  assert.deepEqual(applied.map(entry => entry[0]), ["reports", "reportsError"], "reports must be applied while GitHub is still pending");
  assert.equal(applied[0][1].length, 1);
  assert.equal(applied[0][1][0].id, "r1");
  assert.deepEqual(applied[0][1][0].details, {}, "details must be normalized");
  assert.equal(applied[1][1], null, "a successful read must not set a reports error");
  assert.equal(loadAllSettled, false, "loadAll must still be unresolved while GitHub is pending");
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(loadAllSettled, false, "loadAll must still be unresolved a macrotask after the reports read");
});

test("a failed reports read never rejects the caller and keeps the previous reports", async () => {
  const requests = createRequestCoordinator();
  const { id } = requests.begin();
  const applied = [];
  const sb = { from: () => { throw new Error("network down"); } };
  const result = await startReportsRead(sb, requests, id, [{ id: "old", details: null }], reports => applied.push(["reports", reports]), error => applied.push(["reportsError", error]));
  assert.equal(result, undefined, "the read must resolve, not reject");
  assert.deepEqual(applied.map(entry => entry[0]), ["reports", "reportsError"]);
  assert.equal(applied[0][1].length, 1, "previous reports must be retained on failure");
  assert.equal(applied[0][1][0].id, "old");
  assert.equal(applied[1][1], "Overnight reports unavailable");
  // A missing Supabase client must not touch the state at all.
  const untouched = [];
  await startReportsRead(null, requests, id, null, reports => untouched.push("reports"), error => untouched.push("error"));
  assert.deepEqual(untouched, []);
});

test("a superseded request does not apply its reports read", async () => {
  const requests = createRequestCoordinator();
  const older = requests.begin();
  const applied = [];
  const read = deferred();
  const sb = { from: () => ({ select: () => ({ order: () => ({ limit: () => read.promise }) }) }) };
  const olderApply = startReportsRead(sb, requests, older.id, null, reports => applied.push(["reports", reports]), error => applied.push(["reportsError", error]));
  // A newer request supersedes the older one before the read resolves.
  requests.begin();
  read.resolve({ data: [{ id: "stale", details: null }], error: null });
  await olderApply;
  assert.deepEqual(applied, [], "a superseded request must not call setReports");
  // The current request still applies its own read.
  const current = requests.begin();
  applied.length = 0;
  const currentRead = deferred();
  const currentSb = { from: () => ({ select: () => ({ order: () => ({ limit: () => currentRead.promise }) }) }) };
  const currentApply = startReportsRead(currentSb, requests, current.id, null, reports => applied.push(["reports", reports]), error => applied.push(["reportsError", error]));
  currentRead.resolve({ data: [{ id: "fresh", details: null }], error: null });
  await currentApply;
  assert.deepEqual(applied.map(entry => entry[0]), ["reports", "reportsError"]);
  assert.equal(applied[0][1][0].id, "fresh");
  assert.equal(applied[1][1], null);
});

test("reports read has bounded completion and clears its timeout timer", async t => {
  const requests = createRequestCoordinator();
  const { id } = requests.begin();
  const applied = [];
  const read = deferred();
  const sb = { from: () => ({ select: () => ({ order: () => ({ limit: () => read.promise }) }) }) };
  const timers = new Map();
  t.mock.method(globalThis, "setTimeout", (fn, ms) => { const key = Symbol("timeout"); timers.set(key, { fn, ms }); return key; });
  t.mock.method(globalThis, "clearTimeout", key => timers.delete(key));
  const result = startReportsRead(sb, requests, id, null, reports => applied.push(["reports", reports]), error => applied.push(["reportsError", error]), 30);
  const pending = [...timers.values()];
  assert.equal(pending.length, 1);
  assert.equal(pending[0].ms, 30);
  pending[0].fn();
  await result;
  assert.equal(applied.length, 2);
  assert.equal(applied[0][1], null);
  assert.equal(applied[1][1], "Overnight reports unavailable");
  assert.equal(timers.size, 0, "the reports-read timer must be cleared");
  read.resolve({ data: [], error: null });
  await settle();
  assert.equal(applied.length, 2, "a late query result must not apply after timeout");
});

test("reports read clears its timeout timer when the query resolves first", async t => {
  const requests = createRequestCoordinator();
  const { id } = requests.begin();
  const applied = [];
  const read = deferred();
  const sb = { from: () => ({ select: () => ({ order: () => ({ limit: () => read.promise }) }) }) };
  const timers = new Map();
  t.mock.method(globalThis, "setTimeout", (fn, ms) => { const key = Symbol("timeout"); timers.set(key, { fn, ms }); return key; });
  t.mock.method(globalThis, "clearTimeout", key => timers.delete(key));
  const result = startReportsRead(sb, requests, id, null, reports => applied.push(["reports", reports]), error => applied.push(["reportsError", error]), 30);
  assert.equal(timers.size, 1);
  read.resolve({ data: [{ id: "r1", details: null }], error: null });
  await result;
  assert.deepEqual(applied.map(entry => entry[0]), ["reports", "reportsError"]);
  assert.equal(applied[0][1][0].id, "r1");
  assert.equal(applied[1][1], null);
  assert.equal(timers.size, 0, "the reports-read timer must be cleared on success");
});
