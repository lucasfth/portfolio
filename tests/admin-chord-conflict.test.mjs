// ADMIN-CHORD-01: the site-search chord in Header.tsx and the admin sidepane
// entry chord in sidebar-nav-keys.mjs both listen on window keydown. A real
// Cmd+Shift+K delivers uppercase "K" with shiftKey, so the Header matcher must
// ignore Shift — otherwise it preventDefaults the event before the sidebar
// controller (registered after Header on /admin) ever sees it. This test runs
// both real handlers in the order the browser delivers them and asserts the
// resulting focus and search state, not a mocked copy of either matcher.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseHTML } from "linkedom";
import swc from "next/dist/build/swc/index.js";
import { createSidebarKeyHandler } from "../lib/admin/sidebar-nav-keys.mjs";

// ---- Fixture: one linkedom document, both shipped listeners attached.
function fixture() {
  const { window, document } = parseHTML(
    '<html><body><div id="pre"></div>' +
    '<nav id="nav"><a class="admin-tab" href="#today" aria-current="page" id="today">Today</a>' +
    '<a class="admin-tab" href="#money" id="money">Money</a></nav>' +
    '<div id="content" tabindex="-1" data-sidebar-escape-target="true"></div>' +
    '<input id="field">' +
    '</body></html>'
  );
  for (const el of document.querySelectorAll("*")) {
    el.focus = () => { document.activeElement = el; };
    el.getClientRects = () => [{ top: 0 }];
    el.scrollIntoView = () => {};
  }
  window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  globalThis.window = window; globalThis.document = document;

  // The sidebar controller, attached exactly like components/AdminTabs.tsx.
  const navRef = { current: document.getElementById("nav") };
  const getEscapeTarget = () => document.getElementById("content");
  const sidebar = createSidebarKeyHandler({ navRef, getEscapeTarget });

  // The Header chord matcher, extracted from the shipped effect so the test
  // exercises the real predicate and callback, not a copy.
  const header = readFileSync("components/Header.tsx", "utf8");
  const effect = header.match(/const onKey = \(e: KeyboardEvent\) => \{[\s\S]*?\n    \};/);
  assert.ok(effect, "Header keydown effect found");
  const searchOpens = [];
  const openSearch = () => { searchOpens.push("search"); };
  const setOpen = () => {};
  const setSearchOpen = () => {};
  const compiled = swc.transformSync(effect[0], {
    filename: "header-onKey.ts",
    jsc: { parser: { syntax: "typescript" }, target: "es2022" },
    module: { type: "commonjs" },
  }).code;
  const headerOnKey = new Function("openSearch", "setOpen", "setSearchOpen",
    `${compiled.replace("const onKey", "const onKey")}
return onKey;`)(
    openSearch, setOpen, setSearchOpen);

  // Both handlers in the order the browser delivers them on /admin: Header
  // mounts in app/layout.tsx before the admin content, so its effect runs
  // first and its listener is registered first.
  const listeners = { keydown: [headerOnKey, sidebar.handle] };

  const key = (init, target) => {
    const event = {
      key: "", metaKey: false, ctrlKey: false, altKey: false, shiftKey: false,
      repeat: false, isComposing: false, defaultPrevented: false,
      // A real keydown carries the focused element as target; mirror that
      // so the shipped typing guards see what the browser would deliver.
      target: target ?? document.activeElement ?? document.body,
      preventDefault() { this.defaultPrevented = true; },
    };
    Object.assign(event, init);
    for (const fn of [...(listeners.keydown ?? [])]) fn(event);
    return event;
  };
  const focused = () => document.activeElement;
  const hrefOf = el => el?.getAttribute?.("href") ?? null;
  return { window, document, key, focused, hrefOf, searchOpens, navRef, sidebar };
}

test("Cmd+Shift+K (uppercase K) belongs to the sidepane: focus moves, search does not open", () => {
  const f = fixture();
  const event = f.key({ key: "K", metaKey: true, shiftKey: true });
  assert.equal(f.hrefOf(f.focused()), "#today", "sidebar entry focuses the aria-current section");
  assert.equal(event.defaultPrevented, true, "the sidebar owns the chord");
  assert.deepEqual(f.searchOpens, [], "Header ignores Shift, so site search never opens");
});

test("Cmd+K and Ctrl+K still open site search and are not consumed by the sidebar", () => {
  for (const init of [{ key: "k", metaKey: true }, { key: "k", ctrlKey: true }, { key: "K", metaKey: true }]) {
    const f = fixture();
    const event = f.key(init);
    assert.deepEqual(f.searchOpens, ["search"], `${JSON.stringify(init)} opens search`);
    assert.equal(event.defaultPrevented, true, "Header prevents the default");
    assert.equal(f.hrefOf(f.focused()), null, "the sidebar does not move focus");
  }
});

test("Ctrl+Shift+K falls through both handlers: Header ignores Shift, the sidebar is Mac-only", () => {
  const f = fixture();
  const event = f.key({ key: "K", ctrlKey: true, shiftKey: true });
  // Header now ignores any Shift chord; the sidebar entry is Cmd+Shift+K only
  // (no Ctrl alternative), so nothing claims Ctrl+Shift+K.
  assert.equal(event.defaultPrevented, false, "Ctrl+Shift+K stays native");
  assert.deepEqual(f.searchOpens, [], "no search");
  assert.equal(f.hrefOf(f.focused()), null, "no sidebar focus");
});

test("existing guards survive: Alt, composition and prevented events stay native", () => {
  const f = fixture();
  for (const init of [
    { key: "k", metaKey: true, altKey: true },
    { key: "K", metaKey: true, shiftKey: true, altKey: true },
    { key: "k", metaKey: true, isComposing: true },
  ]) {
    const event = f.key(init);
    assert.equal(event.defaultPrevented, false, `${JSON.stringify(init)} stays native`);
  }
  assert.deepEqual(f.searchOpens, [], "none of these open search");
});

test("the sidebar typing guard still holds: the entry chord never moves focus from a field", () => {
  const f = fixture();
  const field = f.document.getElementById("field");
  field.focus();
  // The sidebar controller ignores typing targets, so focus stays in the
  // input. With the Shift fix, Header no longer claims Cmd+Shift+K either,
  // so nothing fires while typing.
  f.key({ key: "K", metaKey: true, shiftKey: true });
  assert.equal(f.focused(), field, "focus stays in the input");
  assert.deepEqual(f.searchOpens, [], "no search while typing");
});
