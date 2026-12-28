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

const { TABS } = await import("../lib/admin/tabs.mjs");

// ---- SidebarNav tests ----

const sidebarFile = process.cwd() + "/components/admin/SidebarNav.tsx";
const sidebarCode = swc.transformSync(readFileSync(sidebarFile, "utf8"), {
  filename: sidebarFile,
  jsc: { parser: { syntax: "typescript", tsx: true }, transform: { react: { runtime: "automatic" } }, target: "es2022" },
  module: { type: "commonjs" },
}).code;
const sidebarMod = new Module(sidebarFile); sidebarMod.filename = sidebarFile;
const sidebarRequire = createRequire(sidebarFile);
const sidebarResolve = resolveSharedAdminModule(sidebarRequire, React, id =>
  id === "@/lib/admin/tabs.mjs" ? sidebarRequire(process.cwd() + "/lib/admin/tabs.mjs") : id.startsWith("@/") ? {} : sidebarRequire(id)
);
sidebarMod.require = id =>
  id === "@/lib/admin/tabs.mjs" ? sidebarRequire(process.cwd() + "/lib/admin/tabs.mjs")
    : id === "@/lib/admin/sidebar-nav-keys.mjs" ? sidebarRequire(process.cwd() + "/lib/admin/sidebar-nav-keys.mjs")
    : id.startsWith("@/") ? (sidebarResolve(id) ?? {})
    : sidebarRequire(id);
sidebarMod._compile(sidebarCode, sidebarFile);
const SidebarNav = sidebarMod.exports.default;

test("SidebarNav group order and every tab link present", () => {
  const lines = { today: "12°C", money: "DKK 1", work: "3 PRs", radar: "4 items", system: "0 failed" };
  const faults = { today: false, money: false, work: false, radar: false, system: false };
  const html = renderToStaticMarkup(React.createElement(SidebarNav, { active: "today", lines, faults }));
  const { document } = parseHTML(html);
  const links = [...document.querySelectorAll("a.admin-tab")];
  assert.equal(links.length, 5);
  // Check group order: Daily (today, money), Projects (work, radar), Operations (system)
  const groupLabels = [...document.querySelectorAll(".admin-sidebar-group-label")].map(el => el.textContent);
  assert.deepEqual(groupLabels, ["Daily", "Projects", "Operations"]);
  // Every TABS entry has a link
  for (const tab of TABS) {
    const link = links.find(a => a.getAttribute("href") === `#${tab.id}`);
    assert.ok(link, `missing link for #${tab.id}`);
    assert.match(link.textContent, new RegExp(tab.label));
  }
});

test("SidebarNav aria-current and fault text", () => {
  const lines = { today: "12°C", money: "DKK 1", work: "3 PRs", radar: "4 items", system: "0 failed" };
  const faults = { today: false, money: true, work: false, radar: false, system: false };
  const html = renderToStaticMarkup(React.createElement(SidebarNav, { active: "money", lines, faults }));
  const { document } = parseHTML(html);
  const links = [...document.querySelectorAll("a.admin-tab")];
  const current = links.filter(a => a.getAttribute("aria-current") === "page");
  assert.equal(current.length, 1);
  assert.equal(current[0].getAttribute("href"), "#money");
  assert.match(current[0].textContent, /Needs attention/);
  assert.doesNotMatch(links.find(a => a.getAttribute("href") === "#today").textContent, /Needs attention/);
  assert.match(document.querySelector("nav").getAttribute("aria-label"), /Dashboard sections/);
});

// ---- AgendaList tests ----

const agendaFile = process.cwd() + "/components/admin/AgendaList.tsx";
const agendaCode = swc.transformSync(readFileSync(agendaFile, "utf8"), {
  filename: agendaFile,
  jsc: { parser: { syntax: "typescript", tsx: true }, transform: { react: { runtime: "automatic" } }, target: "es2022" },
  module: { type: "commonjs" },
}).code;
const agendaMod = new Module(agendaFile); agendaMod.filename = agendaFile;
const agendaRequire = createRequire(agendaFile);
agendaMod.require = id => id.startsWith("@/") ? {} : agendaRequire(id);
agendaMod._compile(agendaCode, agendaFile);
const AgendaList = agendaMod.exports.default;

test("AgendaList timed line, range, untimed line and no lost text", () => {
  const lines = [
    "09:00 Standup meeting",
    "14:00-15:00 Sprint review",
    "14:00\u201315:00 Sprint retro",
    "No time prefix here",
  ];
  const html = renderToStaticMarkup(React.createElement(AgendaList, { lines }));
  const { document } = parseHTML(html);
  const items = [...document.querySelectorAll("ol > li")];
  assert.equal(items.length, 4);

  // Timed line: time in left column, rest beside it
  assert.match(items[0].querySelector("span").textContent, /09:00/);
  assert.match(items[0].textContent, /Standup meeting/);

  // Range with hyphen
  assert.match(items[1].textContent, /14:00/);
  assert.match(items[1].textContent, /15:00/);
  assert.match(items[1].textContent, /Sprint review/);

  // Range with en dash
  assert.match(items[2].textContent, /14:00/);
  assert.match(items[2].textContent, /15:00/);
  assert.match(items[2].textContent, /Sprint retro/);

  // Untimed line: whole line unchanged
  assert.match(items[3].textContent, /No time prefix here/);

  // No text lost: check that meaningful content words from each line appear in the output.
  // Time prefixes like "14:00-15:00" are parsed into the time column, so we check
  // the non-time words instead.
  const expectedTexts = [
    ["09:00", "Standup", "meeting"],
    ["14:00", "15:00", "Sprint", "review"],
    ["14:00", "15:00", "Sprint", "retro"],
    ["No", "time", "prefix", "here"],
  ];
  for (let i = 0; i < lines.length; i++) {
    for (const w of expectedTexts[i]) {
      assert.ok(items[i].textContent.includes(w), `lost text "${w}" from line "${lines[i]}"`);
    }
  }
});

// ---- ChartCard tests ----

const chartCardFile = process.cwd() + "/components/admin/ChartCard.tsx";
const chartCardCode = swc.transformSync(readFileSync(chartCardFile, "utf8"), {
  filename: chartCardFile,
  jsc: { parser: { syntax: "typescript", tsx: true }, transform: { react: { runtime: "automatic" } }, target: "es2022" },
  module: { type: "commonjs" },
}).code;
const chartCardMod = new Module(chartCardFile); chartCardMod.filename = chartCardFile;
const chartCardRequire = createRequire(chartCardFile);
const chartCardResolve = resolveSharedAdminModule(chartCardRequire, React);
chartCardMod.require = id => id.startsWith("@/") ? (chartCardResolve(id) ?? chartCardRequire(id)) : chartCardRequire(id);
chartCardMod._compile(chartCardCode, chartCardFile);
const ChartCard = chartCardMod.exports.default;

test("ChartCard omits absent optional parts", () => {
  // Only required props
  const html1 = renderToStaticMarkup(
    React.createElement(ChartCard, { title: "Test", children: React.createElement("p", null, "content") })
  );
  assert.match(html1, /Test/);
  assert.match(html1, /content/);
  assert.doesNotMatch(html1, /text-2xl/); // no headline

  // With description
  const html2 = renderToStaticMarkup(
    React.createElement(ChartCard, { title: "Test", description: "Desc", children: React.createElement("p", null, "c") })
  );
  assert.match(html2, /Desc/);

  // With headline
  const html3 = renderToStaticMarkup(
    React.createElement(ChartCard, { title: "Test", headline: "DKK 100", children: React.createElement("p", null, "c") })
  );
  assert.match(html3, /DKK 100/);

  // With footer
  const html4 = renderToStaticMarkup(
    React.createElement(ChartCard, { title: "Test", footer: React.createElement("p", null, "footer"), children: React.createElement("p", null, "c") })
  );
  assert.match(html4, /footer/);
});

// ---- DataTable tests ----

const dataTableFile = process.cwd() + "/components/admin/DataTable.tsx";
const dataTableCode = swc.transformSync(readFileSync(dataTableFile, "utf8"), {
  filename: dataTableFile,
  jsc: { parser: { syntax: "typescript", tsx: true }, transform: { react: { runtime: "automatic" } }, target: "es2022" },
  module: { type: "commonjs" },
}).code;
const dataTableMod = new Module(dataTableFile); dataTableMod.filename = dataTableFile;
const dataTableRequire = createRequire(dataTableFile);
const dataTableResolve = resolveSharedAdminModule(dataTableRequire, React);
dataTableMod.require = id => id.startsWith("@/") ? (dataTableResolve(id) ?? dataTableRequire(id)) : dataTableRequire(id);
dataTableMod._compile(dataTableCode, dataTableFile);
const DataTable = dataTableMod.exports.default;

const testColumns = [
  { key: "name", header: "Name", render: (r) => r.name, sortValue: (r) => r.name },
  { key: "qty", header: "Quantity", numeric: true, align: "right", render: (r) => String(r.qty), sortValue: (r) => r.qty },
  { key: "value", header: "Value", numeric: true, align: "right", render: (r) => r.value == null ? "Not valued" : String(r.value), sortValue: (r) => r.value },
];

const testRows = [
  { name: "Beta", qty: 5, value: 100 },
  { name: "Alpha", qty: 10, value: null },
  { name: "Gamma", qty: 3, value: 300 },
];

test("DataTable default order, ascending and descending sort, nulls last, aria-sort", () => {
  // Default order (no sort applied)
  const html0 = renderToStaticMarkup(
    React.createElement(DataTable, { columns: testColumns, rows: testRows, sortable: true, caption: "Test" })
  );
  const { document: doc0 } = parseHTML(html0);
  const cells0 = [...doc0.querySelectorAll("tbody tr:first-child td:first-child")];
  assert.equal(cells0[0].textContent, "Beta"); // first row in original order

  // Ascending sort by name
  const htmlAsc = renderToStaticMarkup(
    React.createElement(DataTable, { columns: testColumns, rows: testRows, sortable: true, caption: "Test", defaultSortKey: "name", defaultSortDir: "asc" })
  );
  const { document: docAsc } = parseHTML(htmlAsc);
  const namesAsc = [...docAsc.querySelectorAll("tbody tr td:first-child")].map(td => td.textContent);
  assert.deepEqual(namesAsc, ["Alpha", "Beta", "Gamma"]);

  // Descending sort by name
  const htmlDesc = renderToStaticMarkup(
    React.createElement(DataTable, { columns: testColumns, rows: testRows, sortable: true, caption: "Test", defaultSortKey: "name", defaultSortDir: "desc" })
  );
  const { document: docDesc } = parseHTML(htmlDesc);
  const namesDesc = [...docDesc.querySelectorAll("tbody tr td:first-child")].map(td => td.textContent);
  assert.deepEqual(namesDesc, ["Gamma", "Beta", "Alpha"]);

  // Nulls last: sort by value ascending
  const htmlNulls = renderToStaticMarkup(
    React.createElement(DataTable, { columns: testColumns, rows: testRows, sortable: true, caption: "Test", defaultSortKey: "value", defaultSortDir: "asc" })
  );
  const { document: docNulls } = parseHTML(htmlNulls);
  const valuesAsc = [...docNulls.querySelectorAll("tbody tr td:nth-child(3)")].map(td => td.textContent);
  assert.deepEqual(valuesAsc, ["100", "300", "Not valued"]); // null sorts last

  // aria-sort on sorted column
  const sortedTh = docAsc.querySelectorAll("th[aria-sort]");
  assert.ok(sortedTh.length > 0);
  const nameTh = [...docAsc.querySelectorAll("th")].find(th => th.textContent.includes("Name"));
  assert.equal(nameTh.getAttribute("aria-sort"), "ascending");
});

test("DataTable caption and th scope preserved", () => {
  const html = renderToStaticMarkup(
    React.createElement(DataTable, { columns: testColumns, rows: testRows, caption: "Holdings table", sortable: true })
  );
  const { document } = parseHTML(html);
  assert.match(document.querySelector("caption").textContent, /Holdings table/);
  const ths = [...document.querySelectorAll("th")];
  assert.ok(ths.every(th => th.getAttribute("scope") === "col" || th.getAttribute("scope") === "row"));
});
test("DataTable nulls last when descending", () => {
  const html = renderToStaticMarkup(
    React.createElement(DataTable, { columns: testColumns, rows: testRows, sortable: true, caption: "Test", defaultSortKey: "value", defaultSortDir: "desc" })
  );
  const { document } = parseHTML(html);
  // Nulls sort last even when descending (the null handling precedes the direction flip).
  const values = [...document.querySelectorAll("tbody tr td:nth-child(3)")].map(td => td.textContent);
  assert.deepEqual(values, ["300", "100", "Not valued"]);
});

test("DataTable aria-sort descending and none", () => {
  const html = renderToStaticMarkup(
    React.createElement(DataTable, { columns: testColumns, rows: testRows, sortable: true, caption: "Test", defaultSortKey: "name", defaultSortDir: "desc" })
  );
  const { document } = parseHTML(html);
  const ths = [...document.querySelectorAll("th[scope='col']")];
  assert.equal(ths.find(th => th.textContent.includes("Name")).getAttribute("aria-sort"), "descending");
  assert.equal(ths.find(th => th.textContent.includes("Quantity")).getAttribute("aria-sort"), "none");
  // Non-sortable columns (no sortValue) carry no aria-sort at all.
  const plainHtml = renderToStaticMarkup(
    React.createElement(DataTable, {
      columns: [{ key: "name", header: "Name", render: (r) => r.name }],
      rows: testRows, sortable: true, caption: "Test",
    })
  );
  const { document: plainDoc } = parseHTML(plainHtml);
  assert.equal(plainDoc.querySelectorAll("th[aria-sort]").length, 0);
});

test("DataTable row header th is text-left", () => {
  const html = renderToStaticMarkup(
    React.createElement(DataTable, { columns: testColumns, rows: testRows, sortable: true, rowHeader: true, caption: "Test" })
  );
  const { document } = parseHTML(html);
  const ths = [...document.querySelectorAll("th[scope='row']")];
  assert.ok(ths.length > 0);
  assert.ok(ths.every(th => th.getAttribute("class").includes("text-left")));
});

test("DataTable numeric order compares numbers, not strings", () => {
  const html = renderToStaticMarkup(
    React.createElement(DataTable, {
      columns: [{ key: "qty", header: "Quantity", numeric: true, render: (r) => String(r.qty), sortValue: (r) => r.qty }],
      rows: [{ qty: 10 }, { qty: 5 }, { qty: 3 }],
      sortable: true, caption: "Test", defaultSortKey: "qty", defaultSortDir: "asc",
    })
  );
  const { document } = parseHTML(html);
  const qty = [...document.querySelectorAll("tbody tr td:first-child")].map(td => td.textContent);
  // String comparison would give 10, 3, 5; numeric comparison gives 3, 5, 10.
  assert.deepEqual(qty, ["3", "5", "10"]);
});

test("AgendaList preserves the original hyphen and en dash", () => {
  const lines = ["14:00-15:00 Sprint review", "14:00–15:00 Sprint retro"];
  const html = renderToStaticMarkup(React.createElement(AgendaList, { lines }));
  const { document } = parseHTML(html);
  const items = [...document.querySelectorAll("ol > li")];
  assert.equal(items.length, 2);
  const timeOf = (li) => li.querySelector("span").textContent;
  assert.equal(timeOf(items[0]), "14:00-15:00");
  assert.equal(timeOf(items[1]), "14:00–15:00");
});

test("AgendaList shows invalid times whole and unchanged", () => {
  const lines = ["25:99 text", "24:00 text", "13:61 bad minutes", "no time here"];
  const html = renderToStaticMarkup(React.createElement(AgendaList, { lines }));
  const { document } = parseHTML(html);
  const items = [...document.querySelectorAll("ol > li")];
  assert.equal(items.length, 4);
  items.forEach((li, i) => assert.equal(li.textContent, lines[i]));
  // None of the invalid lines are split into a time span and a body span.
  assert.equal(document.querySelectorAll("ol > li > span").length, 0);
});

test("AgendaList keeps spaced en dash range exactly as written", () => {
  const line = "14:00 – 15:00 Spaced en dash";
  const html = renderToStaticMarkup(React.createElement(AgendaList, { lines: [line] }));
  const { document } = parseHTML(html);
  const li = document.querySelector("ol > li");
  const timeOf = (el) => el.querySelector("span").textContent;
  assert.equal(timeOf(li), "14:00 – 15:00");
  assert.match(li.textContent, /14:00 – 15:00Spaced en dash/);
});

test("Finance workspace: sr-only captions on Holdings and Observed valuations", () => {
  const workspace = readFileSync(process.cwd() + "/components/AdminFinanceWorkspace.tsx", "utf8");
  // Holdings table keeps its caption but hides it visually.
  assert.match(workspace, /<DataTable rowHeader sortable captionClassName="sr-only" caption="Saxo holdings[^"]*"/);
  // Observed valuations table likewise.
  assert.match(workspace, /<DataTable captionClassName="sr-only" caption="Observed valuations · DKK"/);
  // No table other than Holdings keeps sortValue.
  const sortableTables = workspace.match(/sortable/g) ?? [];
  assert.equal(sortableTables.length, 1, "only the Holdings table is sortable");
});

test("DataTable sort button click changes the row order", () => {
  // Stateful harness: useState is cursor-indexed like tests/admin-finance-chart.test.mjs.
  const file = process.cwd() + "/components/admin/DataTable.tsx";
  const req = createRequire(file), mod = new Module(file); mod.filename = file;
  const state = []; let cursor = 0;
  const reactStub = {
    ...React,
    useState(initial) {
      const i = cursor++;
      if (!(i in state)) state[i] = typeof initial === 'function' ? initial() : initial;
      return [state[i], next => { state[i] = typeof next === 'function' ? next(state[i]) : next; }];
    },
    useCallback(fn) { return fn; },
  };
  const resolveShared = resolveSharedAdminModule(req, reactStub);
  mod.require = id => id === 'react' ? reactStub : id.startsWith('@/') ? (resolveShared(id) ?? req(id)) : req(id);
  mod._compile(swc.transformSync(readFileSync(file, "utf8"), { filename: file, jsc: { parser: { syntax: "typescript", tsx: true }, transform: { react: { runtime: "automatic" } } }, module: { type: "commonjs" } }).code, file);
  const DataTableLive = mod.exports.default;

  const columns = [
    { key: "name", header: "Name", render: (r) => r.name, sortValue: (r) => r.name },
    { key: "qty", header: "Quantity", numeric: true, align: "right", render: (r) => String(r.qty), sortValue: (r) => r.qty },
  ];
  const rows = [{ name: "Beta", qty: 5 }, { name: "Alpha", qty: 10 }, { name: "Gamma", qty: 3 }];
  const props = { columns, rows, sortable: true, rowHeader: true, caption: "Test" };

  function renderOnce() {
    cursor = 0;
    const tree = DataTableLive(props);
    return renderToStaticMarkup(tree);
  }

  const before = parseHTML(renderOnce()).document;
  const beforeNames = [...before.querySelectorAll("tbody tr th[scope='row']")].map(el => el.textContent);

  // Find the Name sort button's onClick in the element tree and invoke it.
  function findProps(el, pred) {
    if (!el || typeof el !== "object") return null;
    if (Array.isArray(el)) { for (const child of el) { const r = findProps(child, pred); if (r) return r; } return null; }
    if (el.props && pred(el)) return el.props;
    if (el.props) { const r = findProps(el.props.children, pred); if (r) return r; }
    return null;
  }
  cursor = 0;
  const tree = DataTableLive(props);
  const buttonProps = findProps(tree, (el) => el.type === "button");
  assert.ok(buttonProps && typeof buttonProps.onClick === "function", "sort button has an onClick");
  buttonProps.onClick();

  const after = parseHTML(renderOnce()).document;
  const afterNames = [...after.querySelectorAll("tbody tr th[scope='row']")].map(el => el.textContent);
  assert.notDeepEqual(afterNames, beforeNames, "clicking the sort button changes the row order");
  assert.deepEqual(afterNames, ["Alpha", "Beta", "Gamma"]);
  assert.equal([...after.querySelectorAll("th[scope='col']")].find(th => th.textContent.includes("Name")).getAttribute("aria-sort"), "ascending");
});
