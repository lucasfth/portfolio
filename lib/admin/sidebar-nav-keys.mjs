// Pure keyboard controller for the /admin sidepane (SidebarNav). The nav
// element owns focus while the pane is active; every other key stays native.
// The URL hash remains the source of truth: moving focus never changes it by
// itself — Enter activates the native link and the browser sets the hash.
//
// Bindings (matching the site's existing gg/G conventions):
//   Cmd+Shift+K        enter the pane from the admin page (focus the active
//                      section), or step down when the pane already owns focus
//   j / k / ArrowDown / ArrowUp   next / previous section (wraps at the ends)
//   gg / Home          first section;   G / End   last section
//   Enter              activate the focused native hash link (not consumed)
//   Escape             leave the pane: move focus to the control recorded on
//                      entry while it is still visible, otherwise a focusable
//                      content anchor. Modified Escape chords stay native.
//
// Mac-only entry chord: Cmd+Shift+K. Ctrl+Shift+K is deliberately not bound —
// the site's public shortcut model treats Ctrl as a separate modifier family.
// Tab order and ids come from lib/admin/tabs.mjs via the rendered nav.

const TYPING_SELECTOR = 'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="combobox"], [role="slider"], [role="spinbutton"]';

// The entry chord, exactly. A real Shift delivers uppercase "K".
export const SIDEBAR_KEYS = { enter: { metaKey: true, shiftKey: true, key: "k" } };

// Every key the pane handler recognises, for help text and tests.
export const SIDEBAR_HELP = [
  { keys: "⌘⇧K", description: "Focus the sidepane; again steps down" },
  { keys: "j / k / ↓ / ↑", description: "Next / previous section" },
  { keys: "gg / Home · G / End", description: "First / last section" },
  { keys: "Enter", description: "Open the focused section" },
  { keys: "Esc", description: "Leave the sidepane" },
];

// Cmd+Shift+K only: no Ctrl alternative (Mac-only as requested).
const isEnter = event =>
  event.key.toLowerCase() === SIDEBAR_KEYS.enter.key &&
  event.metaKey === true && event.shiftKey === true && !event.ctrlKey && !event.altKey;

const isModified = event => event.ctrlKey || event.metaKey || event.altKey || event.isComposing;

const typingTarget = target => Boolean(target && "closest" in target && target.closest(TYPING_SELECTOR));

// Visible links in DOM order; hidden panels keep their links out of the cycle.
export function paneLinks(nav) {
  return [...nav.querySelectorAll("a.admin-tab")].filter(link =>
    !link.closest("[hidden], [inert]") && link.getClientRects().length > 0);
}

const isVisible = element =>
  element != null &&
  element.isConnected !== false &&
  (typeof element.closest !== "function" || !element.closest("[hidden], [inert]")) &&
  (typeof element.getClientRects !== "function" || element.getClientRects().length > 0);

// Stable outside-pane focus target for Escape when the remembered pre-entry
// control is gone. AdminTabs supplies a real element (dashboard-provided or
// self-owned, tabIndex=-1) through getEscapeTarget(nav). Body is never a
// remembered target: it is not a real focus location.

export function createSidebarKeyHandler({ navRef, getEscapeTarget, onFocusChange = () => {} }) {
  let pending = false;
  let started = 0;
  let remembered = null; // focus captured before entry, for Escape

  const reset = () => { pending = false; };

  const focusLink = link => {
    if (!link) return;
    link.focus();
    if (typeof link.scrollIntoView === "function") link.scrollIntoView({ block: "nearest" });
  };

  // Remembered focus is only a real, visible element outside body; body is
  // never accepted as a focus location.
  const usableRemembered = element =>
    element != null && element !== document.body &&
    element.tagName !== "BODY" &&
    typeof element.focus === "function" &&
    isVisible(element);

  const handle = event => {
    if (event.defaultPrevented || event.isComposing || event.repeat || typingTarget(event.target)) { reset(); return; }
    const nav = navRef.current;
    if (!nav) return;
    const focused = nav.contains(document.activeElement);

    // An open modal owns the keyboard; the pane steps aside entirely.
    if (document.querySelector('[role="dialog"][aria-modal="true"], dialog[open]')) {
      if (focused) reset();
      return;
    }

    // Entry chord: works from anywhere on the admin page.
    if (isEnter(event)) {
      event.preventDefault();
      reset();
      const links = paneLinks(nav);
      if (!links.length) return;
      if (!focused) {
        const active = document.activeElement;
        remembered = active && active !== document.body ? active : null;
        const current = links.find(link => link.getAttribute("aria-current") === "page");
        focusLink(current ?? links[0]);
        // Verify the focus actually moved before claiming pane ownership.
        onFocusChange(nav.contains(document.activeElement));
      } else {
        // Already inside: step down from the focused section, wrapping.
        const current = links.indexOf(document.activeElement);
        focusLink(links[current < 0 ? 0 : (current + 1) % links.length]);
      }
      return;
    }

    // Everything below only runs while the pane owns focus.
    if (!focused) { reset(); return; }

    // Escape without modifiers leaves the pane; modified chords stay native.
    if (event.key === "Escape" && !isModified(event)) {
      reset();
      event.preventDefault();
      const target = usableRemembered(remembered)
        ? remembered
        : (typeof getEscapeTarget === "function" ? getEscapeTarget(nav) : null);
      remembered = null;
      if (target && typeof target.focus === "function") {
        target.focus();
        // Accept the target only once activeElement actually moved there.
        onFocusChange(nav.contains(document.activeElement));
      } else {
        onFocusChange(false);
      }
      return;
    }
    if (event.key === "Escape") { reset(); return; } // modified Escape: native

    if (isModified(event)) { reset(); return; } // other chords not defined here stay native

    if (event.key === "Enter") { reset(); return; } // native activation of the focused link

    if (pending && Date.now() - started >= 1000) reset();

    // gg sequence (site-wide convention), then Home first / G, End last.
    if (!pending && event.key === "g") {
      pending = true;
      started = Date.now();
      event.preventDefault();
      return;
    }
    if (pending && event.key === "g") {
      reset();
      event.preventDefault();
      focusLink(paneLinks(nav)[0]);
      return;
    }
    if (event.key === "j" || event.key === "ArrowDown") {
      reset();
      event.preventDefault();
      const links = paneLinks(nav);
      const current = links.indexOf(document.activeElement);
      focusLink(links[current < 0 ? 0 : (current + 1) % links.length]);
      return;
    }
    if (event.key === "k" || event.key === "ArrowUp") {
      reset();
      event.preventDefault();
      const links = paneLinks(nav);
      const current = links.indexOf(document.activeElement);
      focusLink(links[current < 0 ? links.length - 1 : (current - 1 + links.length) % links.length]);
      return;
    }
    if (event.key === "Home" || event.key === "H") {
      reset();
      event.preventDefault();
      focusLink(paneLinks(nav)[0]);
      return;
    }
    if (event.key === "G" || event.key === "End") {
      reset();
      event.preventDefault();
      const links = paneLinks(nav);
      focusLink(links[links.length - 1]);
      return;
    }
    reset();
  };

  return { handle, reset };
}