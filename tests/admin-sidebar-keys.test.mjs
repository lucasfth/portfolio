import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseHTML } from "linkedom";
import { createSidebarKeyHandler, paneLinks, SIDEBAR_HELP, SIDEBAR_KEYS } from "../lib/admin/sidebar-nav-keys.mjs";

const { TABS } = await import("../lib/admin/tabs.mjs");

// ---- Synchronous controller tests (no React, no act, no DOM dispatch).
// A linkedom fixture builds the nav/content DOM and mirrors the browser focus
// contract the handler relies on: focus() sets document.activeElement. Keys
// are delivered by calling handler.handle(event) directly — linkedom's
// synchronous bubbling with a custom event.target is the hang risk, so no
// dispatchEvent anywhere. The fixture wires getEscapeTarget exactly like the
// production AdminDashboard→AdminTabs path: a stable outside-pane element
// (tabIndex -1, data-sidebar-escape-target), never body, never fixture-only.
function fixture(html = '<nav id="nav"><a class="admin-tab" href="#today" aria-current="page" id="today">Today</a><a class="admin-tab" href="#money" id="money">Money</a><a class="admin-tab" href="#system" id="system">System</a></nav><div id="content"><h1 tabindex="-1">Dashboard</h1><a href="#admin-x" id="anchor">Anchor</a></div>') {
  const { window, document } = parseHTML(`<html><body><div id="before"></div>${html}</body></html>`);
  globalThis.window = window; globalThis.document = document;
  // Mirror the browser: focus() moves document.activeElement. linkedom's own
  // prototypes dispatch a 'focus' event instead, so override them unconditionally.
  const patchFocus = root => {
    for (const el of root.querySelectorAll("*")) {
      el.getClientRects = () => [{ top: 0 }];
      el.focus = () => { document.activeElement = el; };
    }
  };
  patchFocus(document.body);
  patchFocus(document.documentElement);
  for (const name of ["HTMLButtonElement", "HTMLAnchorElement", "HTMLElement", "HTMLInputElement", "HTMLTextAreaElement", "HTMLSelectElement"]) {
    const proto = window[name]?.prototype;
    if (proto) proto.focus = function () { document.activeElement = this; };
  }
  const nav = document.getElementById("nav");
  const content = document.getElementById("content");
  // Production wiring: AdminDashboard passes escapeTargetRef into AdminTabs,
  // which supplies getEscapeTarget returning that stable element.
  const contentEl = content;
  contentEl.tabIndex = -1;
  contentEl.dataset.sidebarEscapeTarget = "";
  const escapeTargetRef = { current: contentEl };
  const getEscapeTarget = () => escapeTargetRef.current;
  const handler = createSidebarKeyHandler({ navRef: { current: nav }, getEscapeTarget });
  // No dispatchEvent anywhere: a direct handler.reset() mirrors the shipped
  // focusin->reset listener on focus changes (see the AdminTabs effect).
  const key = (init, target) => {
    const event = { key: "", metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, repeat: false, isComposing: false, defaultPrevented: false, target: target ?? document.body, preventDefault() { this.defaultPrevented = true; } };
    Object.assign(event, init);
    const before = document.activeElement;
    handler.handle(event);
    const after = document.activeElement;
    if (before !== after) handler.reset();
    return event;
  };
  const links = () => [...document.querySelectorAll("a.admin-tab")];
  const focused = () => document.activeElement;
  const hrefOf = el => el?.getAttribute?.("href") ?? null;
  return { window, document, handler, key, links, focused, hrefOf, nav, content, escapeTargetRef, getEscapeTarget };
}

const enter = { key: "k", metaKey: true, shiftKey: true };

test("entry chord is Cmd+Shift+K only: uppercase K matches, Ctrl variant does not", () => {
  const f = fixture();
  const upper = f.key({ key: "K", metaKey: true, shiftKey: true }); // real Shift delivers uppercase
  assert.equal(upper.defaultPrevented, true);
  assert.equal(f.hrefOf(f.focused()), "#today", "uppercase K enters on the aria-current section");
  const ctrlVariant = f.key({ key: "k", ctrlKey: true, shiftKey: true });
  assert.equal(ctrlVariant.defaultPrevented, false, "Ctrl+Shift+K is not bound (Mac-only)");
  assert.equal(f.hrefOf(f.focused()), "#today", "Ctrl variant left focus alone");
  const metaNoShift = f.key({ key: "k", metaKey: true });
  assert.equal(metaNoShift.defaultPrevented, false);
  const cmdShiftJ = f.key({ key: "j", metaKey: true, shiftKey: true });
  assert.equal(cmdShiftJ.defaultPrevented, false, "Cmd+Shift+J (Downloads) is not owned here");
  assert.deepEqual(SIDEBAR_KEYS.enter, { metaKey: true, shiftKey: true, key: "k" });
});

test("entry lands on the active section; a second chord steps down and wraps", () => {
  const f = fixture();
  const first = f.key(enter);
  assert.equal(first.defaultPrevented, true, "the chord is owned by the pane");
  assert.equal(f.hrefOf(f.focused()), "#today", "entry lands on the aria-current section");
  f.key(enter);
  assert.equal(f.hrefOf(f.focused()), "#money", "second chord steps down");
  f.key({ key: "End" });
  assert.equal(f.hrefOf(f.focused()), "#system");
  f.key(enter);
  assert.equal(f.hrefOf(f.focused()), "#today", "wraps from the last section");
});

test("unmodified j/k and arrows step both directions and wrap; gg/Home first, G/End last", () => {
  const f = fixture();
  f.key(enter);
  f.key({ key: "j" });
  assert.equal(f.hrefOf(f.focused()), "#money");
  f.key({ key: "ArrowDown" });
  assert.equal(f.hrefOf(f.focused()), "#system");
  f.key({ key: "k" });
  assert.equal(f.hrefOf(f.focused()), "#money");
  f.key({ key: "ArrowUp" });
  assert.equal(f.hrefOf(f.focused()), "#today");
  f.key({ key: "k" });
  assert.equal(f.hrefOf(f.focused()), "#system", "upward wrap from the first section");
  f.key({ key: "g" });
  const loneG = f.key({ key: "j" });
  assert.equal(loneG.defaultPrevented, true, "j still steps after an expired g");
  assert.equal(f.hrefOf(f.focused()), "#today", "g then j is not gg; j moved up from #system? no: wrapped");
  // Deterministic: from #today, j steps down.
  f.key({ key: "g" }); f.key({ key: "g" });
  assert.equal(f.hrefOf(f.focused()), "#today");
  f.key({ key: "Home" });
  assert.equal(f.hrefOf(f.focused()), "#today");
  f.key({ key: "j" });
  f.key({ key: "G" });
  assert.equal(f.hrefOf(f.focused()), "#system", "G is last");
  f.key({ key: "Home" });
  assert.equal(f.hrefOf(f.focused()), "#today", "Home is first");
  f.key({ key: "End" });
  assert.equal(f.hrefOf(f.focused()), "#system", "End is last");
});

test("native Enter is not consumed; the handler never claims to activate the link", () => {
  const f = fixture();
  f.key(enter);
  f.key({ key: "j" });
  const event = f.key({ key: "Enter" });
  assert.equal(event.defaultPrevented, false, "native activation must not be intercepted");
  assert.equal(f.hrefOf(f.focused()), "#money", "focus does not move the hash by itself");
  // The handler never touches location: the browser sets the hash when the
  // native link activates. Only prove non-consumption and unchanged focus.
  assert.equal(f.hrefOf(f.focused()), "#money", "focus stayed on the activated link");
});

test("Escape moves real focus back to the remembered pre-entry control", () => {
  const f = fixture();
  const outside = f.document.getElementById("before").appendChild(f.document.createElement("button"));
  outside.focus();
  assert.equal(f.focused(), outside);
  f.key(enter);
  assert.equal(f.focused().tagName, "A", "the pane owns focus after entry");
  const event = f.key({ key: "Escape" });
  assert.equal(event.defaultPrevented, true, "unmodified Escape is owned");
  assert.equal(f.focused(), outside, "focus actually moved back");
  // Modified Escape stays native.
  f.key(enter);
  const modified = f.key({ key: "Escape", metaKey: true });
  assert.equal(modified.defaultPrevented, false, "Cmd+Escape is not consumed");
  assert.equal(f.focused().tagName, "A", "focus unchanged by modified Escape");
  const ctrlEscape = f.key({ key: "Escape", ctrlKey: true });
  assert.equal(ctrlEscape.defaultPrevented, false);
});

test("Escape fallback uses the production getEscapeTarget when the remembered target is gone", () => {
  const f = fixture();
  const outside = f.document.getElementById("before").appendChild(f.document.createElement("button"));
  outside.focus();
  f.key(enter);
  outside.remove(); // remembered control unmounted
  const event = f.key({ key: "Escape" });
  assert.equal(event.defaultPrevented, true);
  assert.equal(f.focused(), f.escapeTargetRef.current, "focus moved to the stable outside-pane target");
  assert.equal(f.focused().tabIndex, -1, "the target is programmatically focusable");
  assert.equal(f.focused().dataset.sidebarEscapeTarget, "", "marked as the Escape target, as in production");
  // Body is never accepted as a remembered target.
  const f2 = fixture();
  f2.document.activeElement = f2.document.body;
  f2.key(enter);
  f2.key({ key: "Escape" });
  assert.equal(f2.focused(), f2.escapeTargetRef.current, "body remembered: fallback still lands on the real target");
});

test("an open modal owns the keyboard even when the event target is outside it", () => {
  const f = fixture();
  f.key(enter);
  const modal = f.document.createElement("div");
  modal.setAttribute("role", "dialog");
  modal.setAttribute("aria-modal", "true");
  modal.id = "modal";
  f.document.body.appendChild(modal);
  // Target outside the modal (e.g. on the page behind) must not unlock the pane.
  const modalKey = f.key({ key: "j" }, f.document.body);
  assert.equal(modalKey.defaultPrevented, false, "j stays native while a modal is open");
  assert.equal(f.hrefOf(f.focused()), "#today", "focus did not move");
  const entryWhileModal = f.key(enter, f.document.body);
  assert.equal(entryWhileModal.defaultPrevented, false, "entry chord also yields to the modal");
  const escapeWhileModal = f.key({ key: "Escape" }, f.document.body);
  assert.equal(escapeWhileModal.defaultPrevented, false, "Escape belongs to the dialog");
  modal.remove();
  f.key({ key: "j" });
  assert.equal(f.hrefOf(f.focused()), "#money", "after the modal closes the pane works again");
});

test("negative guards: typing targets, IME, repeats, modified chords and outside focus stay native", () => {
  const f = fixture();
  const input = f.document.createElement("input");
  f.document.body.appendChild(input);
  input.focus();
  for (const init of [{ key: "j" }, enter, { key: "Escape" }, { key: "g" }]) {
    const event = f.key(init, input);
    assert.equal(event.defaultPrevented, false, `typing target keeps ${init.key} native`);
  }
  // focus() outside the pane while a chord family is armed.
  f.document.activeElement = f.document.body;
  for (const init of [{ key: "j", ctrlKey: true }, { key: "j", altKey: true }, { key: "j", isComposing: true }, { key: "j", repeat: true }]) {
    const event = f.key(init);
    assert.equal(event.defaultPrevented, false, `${JSON.stringify(init)} stays native`);
  }
  const outside = f.key({ key: "j" });
  assert.equal(outside.defaultPrevented, false, "single keys outside the pane do nothing");
  assert.equal(f.focused(), f.document.body);
});

test("the site's public shortcut handler is unchanged: no admin binding leaks into it", () => {
  const site = readFileSync("lib/keyboard-navigation.ts", "utf8");
  assert.doesNotMatch(site, /sidebar-nav-keys|SidebarNav/);
  const shell = readFileSync("components/KeyboardNavigation.tsx", "utf8");
  assert.ok(shell.includes("/^\\/(game|admin)(\\/|$)/.test(pathname)"), "the public handler already blocks /admin");
  assert.doesNotMatch(readFileSync("components/Header.tsx", "utf8"), /sidebar-nav-keys/);
  // Help documents the Mac-only entry chord and every binding the pane owns.
  assert.equal(SIDEBAR_HELP.length, 5);
  assert.ok(SIDEBAR_HELP.some(row => row.keys.includes("⌘⇧K") && !row.keys.includes("Ctrl")), "help documents Mac-only entry");
});

test("pure controller guards: hidden links, absent nav", () => {
  const { document } = parseHTML('<html><body><nav id="n"><a class="admin-tab" href="#a" id="a">A</a><a class="admin-tab" href="#b" id="b">B</a></nav></body></html>');
  globalThis.document = document;
  const nav = document.getElementById("n");
  const [a, b] = [...nav.querySelectorAll("a.admin-tab")];
  a.getClientRects = () => [{ top: 0 }];
  b.getClientRects = () => [{ top: 40 }];
  assert.deepEqual(paneLinks(nav), [a, b]);
  const hidden = document.createElement("div");
  hidden.hidden = true;
  const c = document.createElement("a");
  c.className = "admin-tab";
  c.href = "#c";
  c.getClientRects = () => [{ top: 80 }];
  hidden.appendChild(c);
  nav.appendChild(hidden);
  assert.equal(paneLinks(nav).length, 2, "links inside [hidden] are excluded");
  const handler = createSidebarKeyHandler({ navRef: { current: null } });
  const event = { key: "j", preventDefault() { this.p = true; } };
  handler.handle(event);
  assert.equal(event.p, undefined, "inert without a nav");
});

test("shipped wiring: AdminTabs attaches one window keydown listener and removes it on unmount", () => {
  const source = readFileSync("components/AdminTabs.tsx", "utf8");
  assert.match(source, /window\.addEventListener\("keydown", controller\.handle\)/);
  assert.match(source, /window\.removeEventListener\("keydown", controller\.handle\)/);
  assert.match(source, /controller\.reset\(\)/);
  assert.equal((source.match(/createSidebarKeyHandler\(/g) ?? []).length, 1, "exactly one controller call");
  // Production Escape wiring: the dashboard passes a stable ref into AdminTabs,
  // AdminTabs supplies getEscapeTarget; the controller accepts no contentRef.
  const dashboard = readFileSync("components/AdminDashboard.tsx", "utf8");
  assert.match(dashboard, /escapeTargetRef=\{sidebarEscapeRef\}/, "dashboard supplies the escape target ref");
  assert.match(dashboard, /data-sidebar-escape-target=""/, "the ref target is marked");
  assert.match(source, /getEscapeTarget/, "AdminTabs wires getEscapeTarget into the controller");
  const controllerSource = readFileSync("lib/admin/sidebar-nav-keys.mjs", "utf8");
  assert.match(controllerSource, /getEscapeTarget/);
  assert.doesNotMatch(controllerSource, /contentRef/, "no fixture-only content fallback remains");
  // SidebarNav help is native details: no React state involved.
  const navSource = readFileSync("components/admin/SidebarNav.tsx", "utf8");
  assert.match(navSource, /<details className="admin-sidebar-help">/);
  assert.doesNotMatch(navSource, /useState/);
  // Narrow layout: the help disclosure is display:none below 1000px.
  const css = readFileSync("app/globals.css", "utf8");
  assert.match(css, /\.admin-sidebar-help \{ display: none; \}/);
});

test("static render: help rows, native details and aria-current survive server rendering", async () => {
  const { renderToStaticMarkup } = await import("react-dom/server");
  const React = (await import("react")).default;
  const { Module, createRequire } = await import("node:module");
  const swc = (await import("next/dist/build/swc/index.js")).default;
  const file = process.cwd() + "/components/admin/SidebarNav.tsx";
  const mod = new Module(file); mod.filename = file;
  const require = createRequire(file);
  mod.require = id => {
    if (id === "@/lib/admin/tabs.mjs") return require(process.cwd() + "/lib/admin/tabs.mjs");
    if (id === "@/lib/admin/sidebar-nav-keys.mjs") return require(process.cwd() + "/lib/admin/sidebar-nav-keys.mjs");
    if (id.startsWith("@/")) return {};
    return require(id);
  };
  mod._compile(swc.transformSync(readFileSync(file, "utf8"), { filename: file, jsc: { parser: { syntax: "typescript", tsx: true }, transform: { react: { runtime: "automatic" } }, target: "es2022" }, module: { type: "commonjs" } }).code, file);
  const SidebarNav = mod.exports.default;
  const markup = renderToStaticMarkup(React.createElement(SidebarNav, {
    active: "today",
    lines: { today: "12°C" },
    faults: {},
  }));
  assert.match(markup, /<details class="admin-sidebar-help">/, "help is a native details disclosure");
  assert.match(markup, /<summary[^>]*>Shortcuts<\/summary>/);
  assert.match(markup, /aria-current="page"/);
  for (const row of SIDEBAR_HELP) assert.ok(markup.includes(row.description), `help row rendered: ${row.keys}`);
  assert.ok(markup.includes("⌘⇧K"), "entry chord documented in the rendered help");
  assert.equal((markup.match(/class="admin-tab"/g) ?? []).length, TABS.length, "every tab link still renders");
});