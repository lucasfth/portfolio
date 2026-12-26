import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { overnightReports } from "../lib/admin/reports.mjs";

// Fault 1: the calendar has its own panel and is not listed under Overnight,
// so overnightReports must ignore calendar rows for latestNight and tonight,
// exactly as it already ignores packages rows.
test("calendar rows never choose or list; calendar-only nights are empty", () => {
  const row = (kind, night, id) => ({ id: id ?? kind, kind, night, title: `${kind} ${night}`, summary: null, details: {}, created_at: `${night}T02:00:00.000Z` });
  const reports = [
    row("calendar", "2026-10-28", "c-new"),
    row("tasks", "2026-10-28"),
    row("vault", "2026-10-28"),
    row("calendar", "2026-10-29", "c-newer"), // newer night, still a calendar
    row("tasks", "2026-10-27", "old"),
  ];
  const { latestNight, tonight } = overnightReports(reports);
  assert.equal(latestNight, "2026-10-28", "a newer calendar row must not move latestNight");
  assert.deepEqual(tonight.map(r => r.id).sort(), ["tasks", "vault"], "calendar rows are never listed under Overnight");
  assert.equal(tonight.every(r => r.night === latestNight), true);
  assert.equal(tonight.some(r => r.kind === "calendar"), false);
});

test("a calendar-only night gives latestNight null and an empty list", () => {
  const row = (kind, night) => ({ id: kind, kind, night, title: `${kind} ${night}`, summary: null, details: {}, created_at: `${night}T02:00:00.000Z` });
  const { latestNight, tonight } = overnightReports([row("calendar", "2026-10-28"), row("calendar", "2026-10-29")]);
  assert.equal(latestNight, null);
  assert.deepEqual(tonight, []);
});

// Faults 2–4, through the shipped helpers and the shipped dashboard source.
test("reportCountText is singular and plural correctly", async () => {
  const mod = await import("../lib/admin/reports.mjs");
  const reportCountText = mod.reportCountText ?? mod.default?.reportCountText;
  assert.equal(typeof reportCountText, "function", "reports.mjs must export reportCountText");
  assert.equal(reportCountText(0), "0 reports");
  assert.equal(reportCountText(1), "1 report");
  assert.equal(reportCountText(2), "2 reports");
  assert.equal(reportCountText(11), "11 reports");
});

test("nightLabel uses a short month name derived from the ISO string", async () => {
  const mod = await import("../lib/admin/reports.mjs");
  const nightLabel = mod.nightLabel;
  assert.equal(typeof nightLabel, "function", "reports.mjs must export nightLabel");
  assert.equal(nightLabel("2026-12-26"), "26 Dec");
  assert.equal(nightLabel("2026-01-01"), "1 Jan");
  // Derived from the string, so no timezone can shift the day.
  const before = process.env.TZ;
  process.env.TZ = "Pacific/Kiritimati";
  try {
    assert.equal(nightLabel("2026-12-26"), "26 Dec");
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
});

test("the dashboard uses the count helper and the night label in both places", () => {
  const dashboard = readFileSync("components/AdminDashboard.tsx", "utf8");
  // Fault 3: the Overnight cell keeps the count in value; sub shows the
  // night label instead of repeating the count.
  assert.match(dashboard, /value: reports === null \? \(reportsError \? "unavailable" : "syncing"\) : reportCountText\(tonight\.length\)/);
  assert.match(dashboard, /sub: .*nightLabel/);
  assert.doesNotMatch(dashboard, /sub: os === "ok" \? `\$\{tonight\.length\} reports`/);
  // Fault 4: the panel meta no longer says "N reports" inline.
  assert.match(dashboard, /meta=\{reports === null \? null : `\$\{reportCountText\(tonight\.length\)\} tonight`\}/);
  // Fault 2: the title uses the short-month night label via the shared helper.
  assert.match(dashboard, /title=\{latestNight \? `Night of \$\{nightLabel\(latestNight\)\}` : "No reports yet"\}/);
  assert.doesNotMatch(dashboard, /latestNight\.slice\(5\)/);
  assert.doesNotMatch(dashboard, /Night of \$\{nightLabel\}/);
});