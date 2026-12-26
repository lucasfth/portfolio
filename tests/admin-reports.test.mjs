import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { overnightReports, todaysCalendar } from "../lib/admin/reports.mjs";

const row = (kind, night, id) => ({ id: id ?? kind, kind, night, title: `${kind} ${night}`, summary: null, details: {}, created_at: `${night}T02:00:00.000Z` });

// Fault A regression: Overnight counts only the latest night but must list
// only rows from that night, ignoring "packages" rows when choosing it.
test("overnightReports lists one night only; packages rows never choose or list", () => {
  const reports = [
    row("packages", "2026-10-28", "p-new"),
    row("tasks", "2026-10-28"),
    row("vault", "2026-10-28"),
    row("tasks", "2026-10-27", "old"),
    row("news", "2026-10-27", "old2"),
  ];
  const { latestNight, tonight } = overnightReports(reports);
  assert.equal(latestNight, "2026-10-28");
  assert.deepEqual(tonight.map(r => r.id).sort(), ["tasks", "vault"]);
  assert.equal(tonight.every(r => r.night === latestNight), true);
  assert.equal(tonight.some(r => r.kind === "packages"), false);
});

// A packages row written just after midnight describes the night that just
// ended; it must not take latestNight forward to the new night.
test("a packages row written just after midnight does not change latestNight", () => {
  const reports = [
    row("packages", "2026-10-28", "p-after-midnight"), // written 00:05 for the night of 27 ending at 28? no: night 28
    row("tasks", "2026-10-27"),
    row("vault", "2026-10-27"),
  ];
  const { latestNight, tonight } = overnightReports(reports);
  assert.equal(latestNight, "2026-10-27", "packages row must be ignored when choosing the night");
  assert.deepEqual(tonight.map(r => r.id).sort(), ["tasks", "vault"]);
});

test("overnightReports handles empty, null and malformed input without throwing", () => {
  for (const input of [null, undefined, [], [null], [{}], [{ kind: "tasks" }], ["junk"]]) {
    const { latestNight, tonight } = overnightReports(input);
    assert.equal(latestNight, null);
    assert.deepEqual(tonight, []);
  }
});

test("todaysCalendar matches the Copenhagen ISO date the dashboard header shows", () => {
  const now = new Date("2026-10-28T22:30:00.000Z"); // 23:30 Copenhagen, still 2026-10-28
  const iso = now.toLocaleDateString("en-CA", { timeZone: "Europe/Copenhagen", year: "numeric", month: "2-digit", day: "2-digit" });
  assert.equal(iso, "2026-10-28");
  const today = row("calendar", "2026-10-28");
  assert.equal(todaysCalendar([today], iso), today);
  // Same instant, one day earlier: refused.
  assert.equal(todaysCalendar([row("calendar", "2026-10-27")], iso), null);
});

test("todaysCalendar accepts only today's calendar row, never yesterday's", () => {
  const today = row("calendar", "2026-10-28");
  const yesterday = row("calendar", "2026-10-27");
  assert.equal(todaysCalendar([yesterday, today], "2026-10-28"), today);
  assert.equal(todaysCalendar([today, yesterday], "2026-10-28"), today, "order must not matter");
  assert.equal(todaysCalendar([today], "2026-10-29"), null, "yesterday's calendar refused as today's");
  assert.equal(todaysCalendar([today], "2026-10-27"), null);
  assert.equal(todaysCalendar([today], "nonsense"), null, "an invalid Copenhagen date yields null");
  assert.equal(todaysCalendar([today], ""), null);
  assert.equal(todaysCalendar(null, "2026-10-28"), null);
  assert.equal(todaysCalendar([null, {}], "2026-10-28"), null);
});

// The dashboard must wire both panels through these helpers, not through a
// reportsByKind map built over every loaded row.
test("the dashboard's todaysCalendar call uses a Copenhagen ISO date, not cphDate()", () => {
  const dashboard = readFileSync("components/AdminDashboard.tsx", "utf8");
  const call = /todaysCalendar\(([^;]*?)\);/.exec(dashboard);
  assert.ok(call, "the dashboard must call todaysCalendar");
  const args = call[1];
  assert.doesNotMatch(args, /cphDate\(\)/, "the human-readable header date must not be used as a night key");
  assert.match(args, /cphIsoDate\(\)/);
  // The ISO helper exists and formats a Copenhagen day as YYYY-MM-DD.
  const helper = /function cphIsoDate\(\)[\s\S]*?\n\}/.exec(dashboard);
  assert.ok(helper, "the dashboard must define cphIsoDate");
  assert.match(helper[0], /Intl\.DateTimeFormat\("en-CA"/);
  assert.match(helper[0], /timeZone: "Europe\/Copenhagen"/);
  // Calendar freshness never invents a timestamp: a missing one is said aloud.
  assert.match(dashboard, /fetch time unavailable/);
  assert.doesNotMatch(dashboard, /packagesStale\([^)]*generatedAt \?\? ""/);
});

// Fault B: a job whose status is literally "unknown" says STATUS UNKNOWN;
// any other unrecognised value keeps the raw value visible.
test("an unrecognised job status shows STATUS UNKNOWN only when the value is itself unknown", () => {
  const dashboard = readFileSync("components/AdminDashboard.tsx", "utf8");
  assert.match(dashboard, /status === "unknown" \? "STATUS UNKNOWN" : `UNKNOWN · \$\{job\.status\}`/);
  // The raw value is still shown for every other unrecognised status.
  assert.match(dashboard, /UNKNOWN · \$\{job\.status\}/);
  // The recognised-status branch is untouched: a known value is uppercased.
  assert.match(dashboard, /: job\.status\.toUpperCase\(\);/);
});

test("AdminDashboard wires Overnight and Calendar through lib/admin/reports.mjs", () => {
  const dashboard = readFileSync("components/AdminDashboard.tsx", "utf8");
  assert.match(dashboard, /from "@\/lib\/admin\/reports\.mjs"/);
  assert.match(dashboard, /overnightReports\(reports\)/);
  const panel = dashboard.slice(dashboard.indexOf('eyebrow="Overnight"'), dashboard.indexOf('eyebrow="Overnight"') + 4000);
  assert.match(panel, /tonight\.length/);
  // Calendar panel exists with its own id and says so when there is no report.
  assert.match(dashboard, /eyebrow="Calendar"/);
  assert.match(dashboard, /No calendar report for today/);
});