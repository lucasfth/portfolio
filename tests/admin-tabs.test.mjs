import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Module, createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { parseHTML } from "linkedom";
import swc from "next/dist/build/swc/index.js";
import { resolveSharedAdminModule } from "./helpers/shared-admin-modules.mjs";

const { tabForHash, tabFaults, TABS } = await import("../lib/admin/tabs.mjs");

const dashboard = readFileSync("components/AdminDashboard.tsx", "utf8");
const tabsFile = process.cwd() + "/components/AdminTabs.tsx";
const code = swc.transformSync(readFileSync(tabsFile, "utf8"), { filename: tabsFile, jsc: { parser: { syntax: "typescript", tsx: true }, transform: { react: { runtime: "automatic" } }, target: "es2022" }, module: { type: "commonjs" } }).code;
const mod = new Module(tabsFile); mod.filename = tabsFile;
const require = createRequire(tabsFile);
const resolveShared = resolveSharedAdminModule(require, React, id => id === "@/lib/admin/tabs.mjs" ? require("../lib/admin/tabs.mjs") : id === "@/lib/admin/sidebar-nav-keys.mjs" ? require("../lib/admin/sidebar-nav-keys.mjs") : id.startsWith("@/") ? {} : require(id));
mod.require = id => id === "@/lib/admin/tabs.mjs" ? require("../lib/admin/tabs.mjs") : id === "@/lib/admin/sidebar-nav-keys.mjs" ? require("../lib/admin/sidebar-nav-keys.mjs") : id.startsWith("@/") ? (resolveShared(id) ?? {}) : require(id);
mod._compile(code, tabsFile);
const AdminTabs = mod.exports.default;

const cell = (code, state, value) => ({ code, state, value, sub: "", href: "#" });

test("hash maps every documented anchor to exactly one tab; unknown and empty fall back to today", () => {
  assert.deepEqual(TABS.map(t => t.id), ["today", "money", "work", "radar", "system"]);
  const expected = {
    "#today": "today", "#money": "money", "#work": "work", "#radar": "radar", "#system": "system",
    "#admin-finance": "money", "#admin-market": "money",
    "#admin-github": "work", "#admin-fleet": "work",
    "#admin-radar": "radar",
    "#admin-packages": "today", "#admin-calendar": "today",
    "#admin-overnight": "system", "#admin-env": "today",
    "#admin-cron": "system",
  };
  for (const [hash, tab] of Object.entries(expected)) assert.equal(tabForHash(hash), tab, hash);
  assert.equal(tabForHash(""), "today");
  assert.equal(tabForHash("#nonsense"), "today");
  assert.equal(tabForHash("admin-finance"), "today");
  // Every Board href is owned by exactly one tab.
  const hrefs = [...dashboard.matchAll(/href: "#([\w-]+)"/g)].map(m => "#" + m[1]);
  assert.ok(hrefs.length >= 9);
  for (const href of hrefs) assert.ok(Object.hasOwn(expected, href), `unowned Board href ${href}`);
});

test("faults: only state error counts; loading is not a fault", () => {
  // tabFaults returns a per-tab fault map keyed by tab id.
  const faults = tabFaults([cell("Finance", "ok", "x"), cell("Weather", "loading", "y")]);
  assert.deepEqual(faults, { today: false, money: false, work: false, radar: false, system: false });
  const withError = tabFaults([cell("Weather", "error", "y"), cell("GitHub", "ok", "z")]);
  assert.equal(withError.today, true);
  assert.equal(withError.money, false);
  const moneyFault = tabFaults([cell("Finance", "error", "y")]);
  assert.equal(moneyFault.money, true);
  assert.equal(moneyFault.today, false);
  // TODAY-CLEANUP-01: the Overnight report renders in the System schedule
  // stack, so its fault attributes to System; Calendar and Packages stay on
  // Today.
  const overnightFault = tabFaults([cell("Overnight", "error", "y")]);
  assert.equal(overnightFault.system, true);
  assert.equal(overnightFault.today, false);
  const calendarFault = tabFaults([cell("Calendar", "error", "y")]);
  assert.equal(calendarFault.today, true);
  assert.equal(calendarFault.system, false);
  const packagesFault = tabFaults([cell("Packages", "error", "y")]);
  assert.equal(packagesFault.today, true);
  assert.equal(packagesFault.system, false);
});

test("AdminTabs renders one aria-current and a visible fault marker", () => {
  const lines = { today: "12°C", money: "DKK 1", work: "3 PRs", radar: "4 items", system: "0 failed" };
  const faults = { today: false, money: true, work: false, radar: false, system: false };
  const html = renderToStaticMarkup(React.createElement(AdminTabs, { active: "money", lines, faults }));
  const { document } = parseHTML(html);
  const links = [...document.querySelectorAll("a.admin-tab")];
  assert.equal(links.length, 5);
  const current = links.filter(a => a.getAttribute("aria-current") === "page");
  assert.equal(current.length, 1);
  assert.equal(current[0].getAttribute("href"), "#money");
  assert.match(current[0].textContent, /Needs attention/);
  assert.doesNotMatch(links.find(a => a.getAttribute("href") === "#today").textContent, /Needs attention/);
  assert.match(document.querySelector("nav").getAttribute("aria-label"), /Dashboard sections/);
  assert.match(current[0].textContent, /12|DKK 1|3 PRs|4 items|0 failed/);
});

test("each panel appears exactly once in AdminDashboard.tsx", () => {
  const markers = [
    /eyebrow="GitHub"/g, /eyebrow="Packages"/g, /eyebrow="Calendar"/g, /eyebrow="Overnight"/g, /eyebrow="Radar"/g, /eyebrow="Market"/g, /eyebrow="Env"/g,
    /<AdminFleetPanel /g, /<CronSidebar /g, /<AdminFinanceWorkspace /g,
  ];
  for (const re of markers) assert.equal((dashboard.match(re) ?? []).length, 1, String(re));
  // Panels are wrapped per tab and columns collapse per tab.
  assert.match(dashboard, /hidden=\{activeTab !== /);
  assert.match(dashboard, /data-tab=\{activeTab\}/);
});

test("dashboard columns are siblings, so hiding one never hides another", async () => {
  const { parseAst } = await import("vite");
  const { readFileSync } = await import("node:fs");
  const ast = parseAst(readFileSync("components/AdminDashboard.tsx", "utf8"), { lang: "tsx" });
  const parents = {};
  const walk = (node, owner) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) { for (const child of node) walk(child, owner); return; }
    let next = owner;
    if (node.type === "JSXElement") {
      const name = node.openingElement.attributes.find(a => a.name?.name === "className")?.value?.value;
      if (/^admin-(main|context|schedule)$/.test(name ?? "")) parents[name] = owner;
      if (typeof name === "string") next = name;
    }
    for (const value of Object.values(node)) walk(value, next);
  };
  walk(ast, null);
  assert.deepEqual(parents, { "admin-main": "admin-columns", "admin-context": "admin-columns", "admin-schedule": "admin-columns" });
});

test("tab styles keep touch targets, the dotted backdrop and reduced motion", async () => {
  const { readFileSync } = await import("node:fs");
  const css = readFileSync("app/globals.css", "utf8");
  assert.match(css, /\.admin-tab \{[^}]*min-height: 44px/);
  assert.match(css, /\.admin-content \{[^}]*radial-gradient/);
  assert.match(css, /prefers-reduced-motion: reduce\) \{ \.admin-tab \{ transition: none/);
});

test("Today reserves two columns, not a third for the hidden schedule", async () => {
  const { readFileSync } = await import("node:fs");
  const css = readFileSync("app/globals.css", "utf8");
  assert.match(css, /@media \(min-width: 1000px\) \{[^@]*\.admin-columns\[data-tab="today"\] \{ grid-template-columns: minmax\(0, 1\.7fr\) minmax\(280px, 1fr\); \}/);
});

test("finance text never sits on the dots, and the phone tab row shows it scrolls", async () => {
  const { readFileSync } = await import("node:fs");
  const css = readFileSync("app/globals.css", "utf8");
  assert.match(css, /#admin-finance:not\(\.admin-panel\) \{[^}]*background: var\(--color-background\)/);
  assert.doesNotMatch(css, /#admin-finance \{/, "the nested finance card shares this id and must keep its own surface");
  assert.match(css, /@media \(max-width: 999px\) \{[^@]*\.admin-tabs \{[^}]*mask-image: linear-gradient/);
  assert.match(readFileSync("components/AdminTabs.tsx", "utf8"), /scrollTo\(/);
  // Singular/plural wording now lives in the shared cronCellText helper.
  assert.match(readFileSync("components/AdminDashboard.tsx", "utf8"), /failed === 1 \? "job" : "jobs"/);
});
