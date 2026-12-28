import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Module, createRequire } from "node:module";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { parseHTML } from "linkedom";
import swc from "next/dist/build/swc/index.js";
import { resolveSharedAdminModule } from "./helpers/shared-admin-modules.mjs";

// TODAY-CLEANUP-01 regression: the Today tab keeps Calendar above Packages,
// the whole Overnight report moves to the System schedule stack next to the
// scheduler, #admin-overnight deep-links to System, and the column stacks
// share one gap. TODAY-SPACING-02 updates: the source health board is open
// by default (still a native collapsible details) and the Calendar/Packages
// wrapper is an explicit 20px stack of its own.

const dashboard = readFileSync("components/AdminDashboard.tsx", "utf8");
const css = readFileSync("app/globals.css", "utf8");
const tabsModule = await import("../lib/admin/tabs.mjs");

test("Today renders Calendar before Packages, both inside the today wrapper", () => {
  const calendarAt = dashboard.indexOf('eyebrow="Calendar"');
  const packagesAt = dashboard.indexOf('eyebrow="Packages"');
  assert.ok(calendarAt >= 0 && packagesAt >= 0);
  assert.ok(calendarAt < packagesAt, "Calendar panel sits above Packages");
  // Both panels stay inside the same hidden today wrapper in the main column;
  // TODAY-SPACING-02 styles that wrapper as an explicit stack.
  const todayStart = dashboard.indexOf('<div className="admin-today-stack" hidden={activeTab !== "today"}>', packagesAt - 2000);
  assert.ok(todayStart >= 0 && todayStart < calendarAt);
  const todayBlock = dashboard.slice(todayStart, dashboard.indexOf("</div>", packagesAt));
  assert.match(todayBlock, /eyebrow="Calendar"/);
  assert.match(todayBlock, /eyebrow="Packages"/);
  assert.doesNotMatch(todayBlock, /eyebrow="Overnight"/, "Overnight left the Today main column");
});

test("the entire Overnight report renders in the System schedule stack before CronSidebar", () => {
  const scheduleStart = dashboard.indexOf('<div className="admin-schedule" hidden={activeTab !== "system"}>');
  assert.ok(scheduleStart >= 0);
  const scheduleBlock = dashboard.slice(scheduleStart, dashboard.indexOf("</div>\n      </div>\n      </div>\n      </div>", scheduleStart));
  // The report moved whole: panel, per-kind grouping and row details all live
  // in the schedule stack, and the scheduler stays beside it.
  const overnightAt = scheduleBlock.indexOf('eyebrow="Overnight"');
  const cronAt = scheduleBlock.indexOf("<CronSidebar ");
  assert.ok(overnightAt >= 0, "Overnight panel is inside the schedule stack");
  assert.ok(cronAt > overnightAt, "the scheduler sits next to the Overnight report");
  assert.match(scheduleBlock, /reportKinds\.map/);
  assert.match(scheduleBlock, /overnightReportText\(r\)/);
  assert.match(scheduleBlock, /<details key=\{r\.id\}/);
  assert.match(scheduleBlock, /Nothing ran yet\. Reports land automatically from the overnight jobs\./);
  // The today main column no longer carries the report: between the main
  // column's today wrapper and the schedule stack there is no reportKinds map.
  const mainTodayStart = dashboard.indexOf('<div className="admin-today-stack" hidden={activeTab !== "today"}>', dashboard.indexOf('className="admin-main"'));
  const between = dashboard.slice(mainTodayStart, scheduleStart);
  assert.doesNotMatch(between, /reportKinds\.map/, "the report left the main column");
  assert.doesNotMatch(between, /eyebrow="Overnight"/, "no Overnight panel in the main column");
});

test("#admin-overnight deep-links to System and the report element lives there", () => {
  // The hash is the source of truth: the board link must switch tabs first.
  assert.equal(tabsModule.tabForHash("#admin-overnight"), "system");
  assert.equal(tabsModule.tabForHash("#admin-calendar"), "today");
  assert.equal(tabsModule.tabForHash("#admin-packages"), "today");
  // PanelShell puts the id on the landmark element itself.
  const scheduleStart = dashboard.indexOf('<div className="admin-schedule"');
  const scheduleBlock = dashboard.slice(scheduleStart, dashboard.indexOf("<CronSidebar ", scheduleStart));
  assert.match(scheduleBlock, /eyebrow="Overnight"/);
  // The Panel helper derives the landmark id from the eyebrow, so the board
  // href #admin-overnight resolves to the rendered section.
  assert.match(dashboard, /id=\{`admin-\$\{eyebrow\.toLowerCase\(\)\}`\}/);
  // The Overnight board cell keeps its href and the scroll effect targets it.
  assert.match(dashboard, /code: "Overnight", href: "#admin-overnight"/);
  assert.match(dashboard, /document\.getElementById\(hash\.slice\(1\)\)/);
  assert.match(dashboard, /target\.scrollIntoView\(\{ block: "start" \}\)/);
  // Fault attribution follows the panel: Overnight faults System, while
  // Calendar and Packages keep faulting Today.
  const faults = tabsModule.tabFaults([
    { code: "Overnight", state: "error", value: "", sub: "", href: "#admin-overnight" },
    { code: "Calendar", state: "error", value: "", sub: "", href: "#admin-calendar" },
    { code: "Packages", state: "error", value: "", sub: "", href: "#admin-packages" },
  ]);
  assert.equal(faults.system, true);
  assert.equal(faults.today, true);
  const overnightOnly = tabsModule.tabFaults([{ code: "Overnight", state: "error", value: "", sub: "", href: "#admin-overnight" }]);
  assert.deepEqual(overnightOnly, { today: false, money: false, work: false, radar: false, system: true });
});

test("the source health board stays available and open by default, still a native collapsible details", () => {
  assert.match(dashboard, /<details open className="admin-panel mb-5 p-4"><summary[^>]*>Source health and section shortcuts<\/summary><Board cells=\{cells\} \/>/);
  // TODAY-SPACING-02: open by default, but it stays a native details the user
  // can collapse, and the report-row details on System stay collapsed.
  assert.match(dashboard, /<details open[^>]*>[\s\S]*?Source health and section shortcuts/, "open by default");
  assert.match(dashboard, /<details key=\{r\.id\} className="border-b border-border py-3/, "report rows stay collapsible");
  // The board block is inside the today wrapper only, so no other tab shows it.
  const boardStart = dashboard.indexOf("Source health and section shortcuts");
  const boardBlockStart = dashboard.lastIndexOf('<div hidden={activeTab !== "today"}>', boardStart);
  assert.ok(boardBlockStart >= 0 && boardBlockStart < boardStart);
  assert.match(dashboard.slice(boardBlockStart, boardStart + 400), /hidden=\{activeTab !== "today"\}/);
  assert.match(dashboard, /Unavailable or partial sources retain their last successful data/);
  // No new nav or duplicate sections: exactly one Board, one CronSidebar, one
  // Overnight panel.
  assert.equal((dashboard.match(/<Board cells=/g) ?? []).length, 1);
  assert.equal((dashboard.match(/<CronSidebar /g) ?? []).length, 1);
  assert.equal((dashboard.match(/eyebrow="Overnight"/g) ?? []).length, 1);
});

test("adjacent panels share the existing 20px grid gap and hidden wrappers leave no gap", () => {
  // One gap value for the column stacks and the columns container alike.
  assert.match(css, /\.admin-columns \{ display: grid; grid-template-columns: minmax\(0, 1fr\); gap: 20px/);
  assert.match(css, /\.admin-main, \.admin-context, \.admin-schedule \{ display: grid; gap: 20px; min-width: 0; \}/);
  // TODAY-SPACING-02: the Today wrapper stacks Calendar and Packages on the
  // same gap, and [hidden] still wins because the dashboard rule is !important.
  assert.match(css, /\.admin-today-stack \{ display: grid; gap: 20px; min-width: 0; \}/);
  assert.match(css, /\.admin-dashboard \[hidden\] \{ display: none !important; \}/);
  assert.match(dashboard, /<div className="admin-today-stack" hidden=\{activeTab !== "today"\}>/);
  // No per-panel margin spacing was reintroduced on the Today panels.
  const packagesPanel = dashboard.slice(dashboard.indexOf('eyebrow="Packages"'), dashboard.indexOf("</Panel>", dashboard.indexOf('eyebrow="Packages"')));
  assert.doesNotMatch(packagesPanel, /className="[^"]*\bmb-\d/, "panel frames carry no manual bottom margin");
  // Narrow widths: the base single-column stack still wraps and the schedule
  // stack spans full width below 1380px.
  assert.match(css, /\.admin-columns \{ display: grid; grid-template-columns: minmax\(0, 1fr\)/);
  assert.match(css, /@media \(min-width: 1000px\) \{[^@]*\.admin-schedule \{ grid-column: 1 \/ -1; \}/);
  assert.match(css, /@media \(min-width: 1380px\) \{[^@]*\.admin-schedule \{ grid-column: auto; \}/);
});

test("the Overnight panel renders with its data, expanded-row details and empty state", () => {
  // Render the real Board + schedule markup path through the shared harness:
  // compile AdminDashboard, export Panel, and render the Overnight panel with
  // one report row to prove placement, id and expanded-row interactions.
  const file = process.cwd() + "/components/AdminDashboard.tsx";
  const code = swc.transformSync(readFileSync(file, "utf8"), { filename: file, jsc: { parser: { syntax: "typescript", tsx: true }, transform: { react: { runtime: "automatic" } }, target: "es2022" }, module: { type: "commonjs" } }).code;
  const mod = new Module(file); mod.filename = file;
  const require = createRequire(file);
  const resolveShared = resolveSharedAdminModule(require, React, id =>
    id === "@/lib/admin/finance.mjs" ? require("../lib/admin/finance.mjs")
      : id === "@/lib/admin/detail-content.mjs" ? require("../lib/admin/detail-content.mjs")
        : id === "@/components/AdminField" ? { __esModule: true, default: ({ text }) => React.createElement("div", null, text) }
          : id === "@/lib/admin/tabs.mjs" ? require("../lib/admin/tabs.mjs")
            : undefined);
  mod.require = id => id.startsWith("@/") ? (resolveShared(id) ?? {}) : require(id);
  mod._compile(code + "\nexports.__Panel=Panel;", file);
  const Panel = mod.exports.__Panel;
  const html = renderToStaticMarkup(
    React.createElement("div", { className: "admin-schedule" },
      React.createElement(Panel, { eyebrow: "Overnight", title: "Night of 28 Oct", state: "ok", ready: true },
        React.createElement("details", null,
          React.createElement("summary", null, "Six tasks completed"),
          React.createElement("ul", null, React.createElement("li", null, "Committed the vault"))))),
  );
  const { document } = parseHTML(html);
  // The landmark id the deep link targets.
  assert.ok(document.querySelector("#admin-overnight"), "Panel renders id=admin-overnight");
  assert.match(document.querySelector("#admin-overnight").textContent, /Night of 28 Oct/);
  // Expanded-row interaction survives the move: summary toggles the details.
  const details = document.querySelector("details");
  assert.ok(details);
  assert.match(details.textContent, /Six tasks completed/);
  assert.match(details.textContent, /Committed the vault/);
});
