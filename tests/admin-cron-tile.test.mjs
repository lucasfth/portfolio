import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Module, createRequire } from "node:module";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import swc from "next/dist/build/swc/index.js";
import { resolveSharedAdminModule } from "./helpers/shared-admin-modules.mjs";

// One compiled copy of the real AdminDashboard module shared by every test.
// Tests reach the pure cron helpers the same way admin-board-health.test.mjs
// reaches Board and FinancePanel: compile the real file and export internals.
// The shared shadcn components must resolve to real source, not the {} stub,
// because CronSidebar renders StatusBadge inside a PanelShell frame.
const file = process.cwd() + "/components/AdminDashboard.tsx";
const code = swc.transformSync(readFileSync(file, "utf8"), { filename: file, jsc: { parser: { syntax: "typescript", tsx: true }, transform: { react: { runtime: "automatic" } }, target: "es2022" }, module: { type: "commonjs" } }).code;
const mod = new Module(file); mod.filename = file;
const require = createRequire(file);
// Shared admin components come from real source; the data modules this harness
// controls stay with its own mapping, including inside those components.
const load = id => resolveSharedAdminModule(require, null,
  next => next === "@/lib/admin/finance.mjs" ? require("../lib/admin/finance.mjs")
    : next === "@/lib/admin/detail-content.mjs" ? require("../lib/admin/detail-content.mjs")
    : next.startsWith("@/") ? {} : undefined)(id) ?? (id.startsWith("@/") ? {} : require(id));
mod.require = load;
mod._compile(code + "\nexports.__CronHealth=cronHealth;exports.__CronCellText=cronCellText;exports.__CronCellState=cronCellState;exports.__CronSidebar=CronSidebar;", file);
const cronHealth = mod.exports.__CronHealth;
const cronCellText = mod.exports.__CronCellText;
const cronCellState = mod.exports.__CronCellState;
const CronSidebar = mod.exports.__CronSidebar;

const GENERATED_AT = "2026-10-29T10:00:00.000Z";
const LAST_RUN = "2026-10-29T09:00:00.000Z";

const job = (id, status, extra = {}) => ({ id, name: id, kind: "maintenance", enabled: true, status, lastRun: LAST_RUN, nextRun: null, reference: null, referenceType: null, summary: "synthetic", details: null, ...extra });
const payload = jobs => ({ generatedAt: GENERATED_AT, jobs, limitations: [] });
const sidebarHtml = jobs => renderToStaticMarkup(React.createElement(CronSidebar, { data: payload(jobs), error: null, openDetail: () => {} }));
// Paused jobs are hidden until "Show paused jobs" is clicked. Re-compile
// CronSidebar with its second useState hook (showPaused) preset to true so
// the paused row is rendered.
const pausedFile = file;
const pausedModule = new Module(pausedFile); pausedModule.filename = pausedFile;
let pausedHook = 0;
pausedModule.require = id => id === "react" ? Object.assign({}, React, { useState: initial => { const i = pausedHook++; return [i === 1, () => {}]; } }) : load(id);
pausedModule._compile(code + "\nexports.__CronSidebar=CronSidebar;", pausedFile);
const sidebarWithPausedShown = jobs => { pausedHook = 0; return renderToStaticMarkup(React.createElement(pausedModule.exports.__CronSidebar, { data: payload(jobs), error: null, openDetail: () => {} })); };

// Tile expectations run through the real cronHealth, cronCellText and
// cronCellState; the board literal wiring is pinned by admin-tabs.test.mjs
// and the final test.
const tile = (jobs, cronError = null) => {
  const { failed, unknown } = cronHealth(jobs);
  return { value: cronCellText(failed, unknown), state: cronCellState(cronError, failed, unknown, Boolean(jobs)) };
};

test("failed jobs alone keep the exact existing tile text and error state", () => {
  const result = tile([job("a", "failed"), job("b", "FAILURE"), job("c", "ok")]);
  assert.equal(result.value, "2 failed jobs");
  assert.equal(result.state, "error");
});

test("one failed job keeps the singular wording", () => {
  const result = tile([job("a", "error")]);
  assert.equal(result.value, "1 failed job");
  assert.equal(result.state, "error");
});

test("unknown with lastRun counts separately and appends the unknown suffix", () => {
  const result = tile([job("a", "unknown"), job("b", "ok")]);
  assert.equal(result.value, "0 failed jobs · 1 unknown");
  assert.equal(result.state, "error");
});

test("unknown without lastRun has not run yet: not counted, labelled NOT RUN YET", () => {
  const result = tile([job("a", "unknown", { lastRun: null })]);
  assert.equal(result.value, "0 failed jobs");
  assert.equal(result.state, "ok");
  assert.match(sidebarHtml([job("a", "unknown", { lastRun: null })]), /NOT RUN YET/);
});

test("paused unknown never counts and stays PAUSED", () => {
  const paused = job("a", "unknown", { enabled: false });
  const result = tile([paused]);
  assert.equal(result.value, "0 failed jobs");
  assert.equal(result.state, "ok");
  assert.match(sidebarWithPausedShown([paused]), /PAUSED/);
});

test("unrecognised value is counted and keeps the UNKNOWN value label", () => {
  const result = tile([job("a", "weird-status")]);
  assert.equal(result.value, "0 failed jobs · 1 unknown");
  assert.equal(result.state, "error");
  assert.match(sidebarHtml([job("a", "weird-status")]), /UNKNOWN · weird-status/);
});

test("matching is case-insensitive", () => {
  const result = tile([job("a", "UNKNOWN")]);
  assert.equal(result.value, "0 failed jobs · 1 unknown");
  assert.match(sidebarHtml([job("a", "UNKNOWN")]), /STATUS UNKNOWN/);
});

test("mixed failed plus unknown appends the suffix in the documented example", () => {
  const result = tile([job("a", "failed"), job("b", "failed"), job("c", "unknown"), job("d", "ok")]);
  assert.equal(result.value, "2 failed jobs · 1 unknown");
  assert.equal(result.state, "error");
});

test("unknown jobs that have not run yet do not make the tile an error", () => {
  const result = tile([job("a", "unknown", { lastRun: null }), job("b", "ok")]);
  assert.equal(result.value, "0 failed jobs");
  assert.equal(result.state, "ok");
});

test("only unknown-status jobs never look healthy", () => {
  const result = tile([job("a", "unknown")]);
  assert.equal(result.state, "error");
});

test("running, failed and overdue labels keep their precedence over unknown", () => {
  assert.match(sidebarHtml([job("a", "RUNNING")]), />RUNNING</);
  assert.match(sidebarHtml([job("a", "failed")]), />FAILED</);
  const overdue = job("a", "overdue", { nextRun: new Date(Date.now() - 60_000).toISOString() });
  assert.match(sidebarHtml([overdue]), />OVERDUE</);
});

test("cronCellState itself: fetch error, failed, counted unknown, healthy and loading", () => {
  assert.equal(cronCellState("HTTP 503", 0, 0, true), "error");
  assert.equal(cronCellState(null, 1, 0, true), "error");
  assert.equal(cronCellState(null, 0, 1, true), "error");
  assert.equal(cronCellState(null, 0, 0, true), "ok");
  assert.equal(cronCellState(null, 0, 0, false), "loading");
  assert.equal(cronCellState("HTTP 503", 0, 0, false), "error");
});

test("the Cron tile literal wires failed and unknown counts and the error state", () => {
  const dashboard = readFileSync(file, "utf8");
  assert.match(dashboard, /cronHealth\(cron\?\.jobs/);
  assert.match(dashboard, /state: cronCellState\(cronError, failedCron, unknownCron, Boolean\(cron\)\)/);
  assert.match(dashboard, /cronCellText\(failedCron, unknownCron\)/);
});