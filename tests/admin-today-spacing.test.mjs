import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Module, createRequire } from "node:module";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import swc from "next/dist/build/swc/index.js";
import { chromium } from "playwright";
import { resolveSharedAdminModule } from "./helpers/shared-admin-modules.mjs";

// TODAY-SPACING-02: Source health is open by default while native details stay
// collapsible, and Calendar and Packages are actually separated inside the
// Today wrapper. Geometry proof runs against a local fixture — the shipping
// admin CSS rules extracted verbatim from app/globals.css plus the real
// React-rendered Panel/Board markup, laid out by headless Chromium. Tailwind
// utilities are inert in the fixture; the measured gap comes from the shipped
// grid rules, not from a production browser.

const dashboard = readFileSync("components/AdminDashboard.tsx", "utf8");
const cssSource = readFileSync("app/globals.css", "utf8");

// The stylesheet keeps one rule per line, so extracting the admin rules the
// fixture layout needs is exact. Media-query lines come out unwrapped and stay
// harmless at the 900px fixture viewport.
const ADMIN_RULE = /^\.(admin-columns|admin-main|admin-context|admin-schedule|admin-today-stack|admin-panel|admin-shell|admin-content|admin-overview|admin-board-value|admin-board-sub|admin-dashboard)\b/;
const fixtureCss = cssSource.split("\n").filter(line => ADMIN_RULE.test(line)).join("\n");

// Render the Today path of the real components: the source-health block in
// its today wrapper above the columns, and the admin-today-stack wrapper
// inside admin-main carrying Calendar and Packages. Other tabs' wrappers and
// the System stack stay hidden exactly as the shipping markup renders them
// (React omits hidden={false}, so the today wrappers carry no attribute).
function renderTodayFixture() {
  const file = process.cwd() + "/components/AdminDashboard.tsx";
  const code = swc.transformSync(readFileSync(file, "utf8"), { filename: file, jsc: { parser: { syntax: "typescript", tsx: true }, transform: { react: { runtime: "automatic" } }, target: "es2022" }, module: { type: "commonjs" } }).code;
  const mod = new Module(file); mod.filename = file;
  const require = createRequire(file);
  const resolveShared = resolveSharedAdminModule(require, React, id =>
    id === "@/lib/admin/finance.mjs" ? require("../lib/admin/finance.mjs")
      : id === "@/components/AdminField" ? { __esModule: true, default: ({ text }) => React.createElement("div", null, text) }
        : undefined);
  mod.require = id => id.startsWith("@/") ? (resolveShared(id) ?? {}) : require(id);
  mod._compile(code + "\nexports.__Panel=Panel;exports.__Board=Board;", file);
  const { __Panel: Panel, __Board: Board } = mod.exports;
  const cells = [
    { code: "Calendar", state: "ok", value: "3 events", sub: "calendar, today", href: "#admin-calendar" },
    { code: "Packages", state: "ok", value: "2 parcels on the way", sub: "parcels", href: "#admin-packages" },
  ];
  return renderToStaticMarkup(
    React.createElement("div", { className: "admin-dashboard" },
      React.createElement("div", { className: "admin-shell" },
        React.createElement("div", { className: "admin-content" },
          React.createElement("div", { hidden: false },
            React.createElement("details", { open: true, "data-fixture": "source-health", className: "admin-panel mb-5 p-4" },
              React.createElement("summary", { className: "mb-3 cursor-pointer text-sm font-medium" }, "Source health and section shortcuts"),
              React.createElement(Board, { cells }),
              React.createElement("p", { className: "mt-3 text-xs text-muted-foreground" }, "Unavailable or partial sources retain their last successful data."),
              React.createElement("details", { "data-fixture": "nested-detail" },
                React.createElement("summary", null, "Native detail stays collapsible"),
                React.createElement("p", null, "Nested body")))),
          React.createElement("div", { className: "admin-columns", "data-tab": "today" },
            React.createElement("div", { className: "admin-main" },
              React.createElement("div", { className: "admin-today-stack" },
                React.createElement(Panel, { eyebrow: "Calendar", title: "Today's events", state: "ok", ready: true },
                  React.createElement("p", null, "Calendar entries")),
                React.createElement(Panel, { eyebrow: "Packages", title: "Your parcels", state: "ok", ready: true },
                  React.createElement("p", null, "Parcel rows"))),
              React.createElement("div", { hidden: true, "data-fixture": "work-wrapper" }, "Work wrapper"),
            ),
            React.createElement("div", { className: "admin-context", hidden: true }, "Context column"),
            React.createElement("div", { className: "admin-schedule", hidden: true }, "Overnight on System"),
          ),
        ),
      ),
    ),
  );
}

test("the shipping CSS keeps the today stack on the 20px gap and [hidden] on top", () => {
  assert.match(cssSource, /\.admin-today-stack \{ display: grid; gap: 20px; min-width: 0; \}/);
  assert.match(cssSource, /\.admin-dashboard \[hidden\] \{ display: none !important; \}/);
  // The stack rule carries no !important, so it never overrides [hidden].
  const stackRule = cssSource.split("\n").find(line => line.startsWith(".admin-today-stack"));
  assert.ok(stackRule && !stackRule.includes("!important"));
  // The wrapper keeps its hidden toggle and only gains the class.
  assert.match(dashboard, /<div className="admin-today-stack" hidden=\{activeTab !== "today"\}>/);
  assert.match(fixtureCss, /\.admin-today-stack \{ display: grid; gap: 20px; min-width: 0; \}/);
  assert.match(fixtureCss, /\.admin-dashboard \[hidden\] \{ display: none !important; \}/);
});

test("Chromium geometry: panels separated by exactly 20px, source health open, hidden wrappers removed", async () => {
  const html = renderTodayFixture();
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 800 } });
    await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>
:root { --media-radius: 16px; --color-card: #181825; --color-border: #313244; --color-border-strong: #45475a; --color-foreground: #cdd6f4; --color-muted-foreground: #a6adc8; --color-background: #11111b; --color-muted: #313244; --color-accent: #89b4fa; --color-ring: #89b4fa; }
body { margin: 0; background: var(--color-background); color: var(--color-foreground); font-family: sans-serif; }
${fixtureCss}
</style></head><body>${html}</body></html>`);
    const measured = await page.evaluate(() => {
      const stack = document.querySelector(".admin-today-stack");
      const calendar = document.getElementById("admin-calendar");
      const packages = document.getElementById("admin-packages");
      const sourceHealth = document.querySelector('[data-fixture="source-health"]');
      const nested = document.querySelector('[data-fixture="nested-detail"]');
      const work = document.querySelector('[data-fixture="work-wrapper"]');
      const schedule = document.querySelector(".admin-schedule");
      const context = document.querySelector(".admin-context");
      const c = calendar.getBoundingClientRect();
      const p = packages.getBoundingClientRect();
      const stackStyle = getComputedStyle(stack);
      // Prove [hidden] still wins over the stack rule: hiding the wrapper
      // removes it from layout without any override.
      const beforeHidden = stackStyle.display;
      stack.setAttribute("hidden", "");
      const afterHidden = getComputedStyle(stack).display;
      stack.removeAttribute("hidden");
      return {
        stackDisplay: beforeHidden,
        stackGap: stackStyle.rowGap,
        afterHidden,
        gapPx: p.top - c.bottom,
        sameColumn: c.left === p.left && c.width === p.width,
        sourceHealthOpen: sourceHealth.open,
        sourceHealthBodyVisible: sourceHealth.querySelector("p").checkVisibility(),
        boardVisible: sourceHealth.querySelector("nav").getBoundingClientRect().height > 0,
        nestedOpen: nested.open,
        // This Chromium lays out closed-details content with a measurable
        // rect, so visibility is the correct proof: checkVisibility() is
        // false inside a closed details and true inside the open one.
        nestedBodyVisible: nested.querySelector("p").checkVisibility(),
        workHidden: getComputedStyle(work).display === "none",
        scheduleHidden: getComputedStyle(schedule).display === "none",
        contextHidden: getComputedStyle(context).display === "none",
      };
    });
    assert.equal(measured.stackDisplay, "grid");
    assert.equal(measured.stackGap, "20px");
    assert.equal(measured.afterHidden, "none", "[hidden] beats the stack rule");
    assert.ok(Math.abs(measured.gapPx - 20) < 0.5, `Calendar and Packages separated by 20px, got ${measured.gapPx}`);
    assert.ok(measured.sameColumn, "the stack spans one column");
    assert.equal(measured.sourceHealthOpen, true, "source health open by default");
    assert.ok(measured.boardVisible, "the board content is visible while open");
    assert.equal(measured.nestedOpen, false, "native details stay collapsible");
    assert.equal(measured.nestedBodyVisible, false, "a closed details hides its body");
    assert.ok(measured.sourceHealthBodyVisible, "the open source health shows its body");
    assert.ok(measured.workHidden && measured.scheduleHidden && measured.contextHidden, "hidden wrappers leave the layout");
  } finally {
    await browser.close();
  }
});