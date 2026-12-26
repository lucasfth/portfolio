// Corrections round 6: malformed overnight rows. Failing first — the panel
// renders r.title, r.summary and r.details.lines without checking types and
// an invalid created_at prints "Invalid Date". overnightReportText does not
// exist yet.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { overnightReportText } from "../lib/admin/reports.mjs";

// 1. title: the string when non-blank, otherwise "Untitled report".
test("title is the non-blank string or \"Untitled report\"", () => {
  assert.equal(overnightReportText({ title: "Weather at close" }).title, "Weather at close");
  assert.equal(overnightReportText({ title: "  spaced  " }).title, "  spaced  ", "surrounding whitespace is kept; the line is not blank");
  assert.equal(overnightReportText({ title: "" }).title, "Untitled report");
  assert.equal(overnightReportText({ title: "   " }).title, "Untitled report");
  assert.equal(overnightReportText({ title: null }).title, "Untitled report");
  assert.equal(overnightReportText({ title: 42 }).title, "Untitled report");
  assert.equal(overnightReportText({ title: { a: 1 } }).title, "Untitled report");
  assert.equal(overnightReportText({ title: [1, 2] }).title, "Untitled report");
  assert.equal(overnightReportText({}).title, "Untitled report");
});

// 2. summary: the string when non-blank, otherwise null.
test("summary is the non-blank string or null", () => {
  assert.equal(overnightReportText({ summary: "Six tasks done" }).summary, "Six tasks done");
  assert.equal(overnightReportText({ summary: "  spaced  " }).summary, "  spaced  ");
  assert.equal(overnightReportText({ summary: "" }).summary, null);
  assert.equal(overnightReportText({ summary: "   " }).summary, null);
  assert.equal(overnightReportText({ summary: null }).summary, null);
  assert.equal(overnightReportText({ summary: 42 }).summary, null);
  assert.equal(overnightReportText({ summary: { a: 1 } }).summary, null);
  assert.equal(overnightReportText({}).summary, null);
});

// 3. lines: only the non-blank string lines, at most 12, filtered before the
// limit is applied.
test("lines are the non-blank string lines, at most 12, filtered before the limit", () => {
  assert.deepEqual(overnightReportText({ details: { lines: [null, 42, { a: 1 }, "", "ok"] } }).lines, ["ok"]);
  assert.deepEqual(overnightReportText({ details: { lines: ["a", " b "] } }).lines, ["a", " b "], "whitespace inside a line is content");
  assert.deepEqual(overnightReportText({ details: { lines: [] } }).lines, []);
  // Filtered before the limit: 13 valid lines after one invalid one keep 12.
  const afterInvalid = ["x", ...Array.from({ length: 13 }, (_, i) => `l${i}`)];
  const result = overnightReportText({ details: { lines: afterInvalid } }).lines;
  assert.equal(result.length, 12);
  assert.equal(result[0], "x");
  assert.equal(result[11], "l10", "13 valid lines after an invalid one: the last kept line is l10");
  // Exactly 12 valid lines all survive.
  assert.deepEqual(overnightReportText({ details: { lines: Array.from({ length: 12 }, (_, i) => `l${i}`) } }).lines.length, 12);
  // lines that are not an array at all.
  assert.deepEqual(overnightReportText({ details: { lines: "not-an-array" } }).lines, []);
  assert.deepEqual(overnightReportText({ details: { lines: null } }).lines, []);
  assert.deepEqual(overnightReportText({ details: { lines: 42 } }).lines, []);
  assert.deepEqual(overnightReportText({ details: { lines: { 0: "ok" } } }).lines, [], "an object is not an array");
  assert.deepEqual(overnightReportText({ details: {} }).lines, []);
  // Missing and null details never throw.
  assert.deepEqual(overnightReportText({}).lines, []);
  assert.deepEqual(overnightReportText({ details: null }).lines, []);
  assert.deepEqual(overnightReportText({ details: "junk" }).lines, []);
  assert.deepEqual(overnightReportText({ details: 42 }).lines, []);
});

// 4. reportedAt: created_at when it is a string that parses to a valid date,
// otherwise null. Date.parse normalises some impossible calendar dates, so a
// string whose own date part is not a real calendar date is invalid.
test("reportedAt is the created_at string when it parses, otherwise null", () => {
  assert.equal(overnightReportText({ created_at: "2026-10-28T02:00:00.000Z" }).reportedAt, "2026-10-28T02:00:00.000Z");
  assert.equal(overnightReportText({ created_at: "2026-10-28" }).reportedAt, "2026-10-28", "a plain ISO date is valid");
  assert.equal(overnightReportText({ created_at: "2026-10-28T23:59:59.999-05:00" }).reportedAt, "2026-10-28T23:59:59.999-05:00", "a non-UTC offset naming a real date is valid");
  assert.equal(overnightReportText({ created_at: "not a date" }).reportedAt, null);
  assert.equal(overnightReportText({ created_at: "2026-02-30T02:00:00.000Z" }).reportedAt, null, "Date.parse normalises Feb 30 to Mar 2; the string must be rejected");
  assert.equal(overnightReportText({ created_at: "2026-04-31T12:00:00Z" }).reportedAt, null, "Apr 31 does not exist");
  assert.equal(overnightReportText({ created_at: "2026-12-32" }).reportedAt, null);
  assert.equal(overnightReportText({ created_at: "2028-02-29T02:00:00.000Z" }).reportedAt, "2028-02-29T02:00:00.000Z", "a real leap day survives");
  assert.equal(overnightReportText({ created_at: "" }).reportedAt, null, "the empty string does not parse to a valid date");
  assert.equal(overnightReportText({ created_at: null }).reportedAt, null);
  assert.equal(overnightReportText({ created_at: undefined }).reportedAt, null);
  assert.equal(overnightReportText({ created_at: 1761613200000 }).reportedAt, null, "a number never becomes a date string");
  assert.equal(overnightReportText({ created_at: { a: 1 } }).reportedAt, null);
  assert.equal(overnightReportText({}).reportedAt, null);
});

// 5. The helper never throws on null, wrong types or missing details.
test("overnightReportText never throws on malformed reports", () => {
  for (const report of [
    null,
    undefined,
    "junk",
    42,
    [],
    {},
    { title: {}, summary: [], details: { lines: [{}] } },
    { details: { lines: [null, "ok"] }, created_at: true },
  ]) {
    const out = overnightReportText(report);
    assert.equal(typeof out.title, "string");
    assert.ok(out.summary === null || typeof out.summary === "string");
    assert.ok(Array.isArray(out.lines));
    assert.ok(out.reportedAt === null || typeof out.reportedAt === "string");
  }
});

// 6. A fully valid report passes through unchanged.
test("a fully valid report looks exactly as it does today", () => {
  const report = {
    id: 1,
    night: "2026-10-28",
    kind: "tasks",
    title: "Tasks done overnight",
    summary: "Six tasks completed",
    details: { lines: ["Committed the vault", "Refreshed Muninn"] },
    created_at: "2026-10-28T02:00:00.000Z",
  };
  assert.deepEqual(overnightReportText(report), {
    title: "Tasks done overnight",
    summary: "Six tasks completed",
    lines: ["Committed the vault", "Refreshed Muninn"],
    reportedAt: "2026-10-28T02:00:00.000Z",
  });
});

// 7. The Overnight panel renders only the helper's values: no inline type
// guards, no raw r.title, r.summary or r.details.lines, and the unavailable
// time is said aloud instead of printing "Invalid Date".
test("the Overnight panel uses overnightReportText and never renders raw row fields", () => {
  const dashboard = readFileSync("components/AdminDashboard.tsx", "utf8");
  assert.match(dashboard, /overnightReportText\(/, "the panel calls the helper");
  const panel = dashboard.slice(dashboard.indexOf('eyebrow="Overnight"'), dashboard.indexOf('eyebrow="Overnight"') + 4000);
  assert.doesNotMatch(panel, /r\.title/);
  assert.doesNotMatch(panel, /r\.summary/);
  assert.doesNotMatch(panel, /r\.details\.lines/);
  assert.doesNotMatch(panel, /new Date\(r\.created_at\)/, "the raw date is gone; an invalid created_at no longer prints Invalid Date");
  assert.match(panel, /Report time unavailable/, "a null reportedAt is said aloud");
  // No inline type guards in the panel body.
  assert.doesNotMatch(panel, /Array\.isArray\(/, "no inline Array.isArray guard");
  assert.doesNotMatch(panel, /typeof \w+\.[a-z]/, "no inline typeof guard on row fields");
});