// Corrections brief items 1, 2 and 6. Failing first.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { calendarFetchTime, calendarCellLabel } from "../lib/admin/reports.mjs";

test("item 1: the calendar fetch time comes from a validated created_at, not details.generatedAt", () => {
  assert.equal(calendarFetchTime({ created_at: "2026-10-28T05:00:00.000Z" }), "2026-10-28T05:00:00.000Z");
  // A row that only carries generatedAt proves nothing about when it was fetched.
  assert.equal(calendarFetchTime({ details: { generatedAt: "2026-10-28T05:00:00.000Z" } }), null);
  assert.equal(calendarFetchTime({ created_at: "not-a-date" }), null);
  assert.equal(calendarFetchTime({ created_at: null }), null);
  assert.equal(calendarFetchTime(null), null);
  assert.equal(calendarFetchTime(undefined), null);

  const dashboard = readFileSync("components/AdminDashboard.tsx", "utf8");
  // The generatedAt lookup for the calendar timestamp is gone.
  assert.doesNotMatch(dashboard, /details as \{ generatedAt\?: unknown \}/);
  assert.match(dashboard, /calendarFetchTime\(/);
  assert.match(dashboard, /fetch time unavailable/);
});

test("item 2: the Calendar board cell counts lines, and never repeats them via the summary", () => {
  assert.equal(calendarCellLabel({ details: { lines: ["a"] }, summary: "x" }), "1 event");
  assert.equal(calendarCellLabel({ details: { lines: ["a", "b", "c"] }, summary: "x" }), "3 events");
  assert.equal(calendarCellLabel({ details: { lines: [] }, summary: "Quiet day" }), "Quiet day");
  assert.equal(calendarCellLabel({ details: {}, summary: null }), "no lines");
  assert.equal(calendarCellLabel(null), "no lines");

  const dashboard = readFileSync("components/AdminDashboard.tsx", "utf8");
  assert.match(dashboard, /calendarCellLabel\(/);
  assert.doesNotMatch(dashboard, /calendar \? "reported" : "not reported yet"/);
  // The panel prints the summary only when there are no lines to repeat.
  const panel = dashboard.slice(dashboard.indexOf('eyebrow="Calendar"'), dashboard.indexOf('eyebrow="Overnight"'));
  assert.match(panel, /hasLines = Array\.isArray\(lines\) && lines\.length > 0[\s\S]*?calendar\.summary && !hasLines/);
});

test("item 6: stale data shows with its warning, and a failed refresh shows the previous rows", () => {
  const dashboard = readFileSync("components/AdminDashboard.tsx", "utf8");
  const packagesPanel = dashboard.slice(dashboard.indexOf('eyebrow="Packages"'), dashboard.indexOf('eyebrow="Calendar"'));
  // Stale data is not hidden behind the warning: the warning rides on the data.
  assert.match(packagesPanel, /ready=\{packages !== null\}/);
  assert.match(packagesPanel, /packagesStalled && packages \? "Package data is older than expected"/);
  // A failed reports read keeps the previous rows visible.
  assert.match(dashboard, /reportsError && packages \? /);
  assert.match(dashboard, /reportsError && calendar \? /);
  // The shared Panel already pairs the warning with retained children.
  assert.match(dashboard, /error && ready \? <p role="status"[\s\S]*?showing last available data/);
});