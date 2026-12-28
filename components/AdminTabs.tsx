"use client";

import { useCallback, useEffect, useRef } from "react";
import SidebarNav from "@/components/admin/SidebarNav";
import { createSidebarKeyHandler } from "@/lib/admin/sidebar-nav-keys.mjs";

// Navigation links, not ARIA tabs: the hash is the source of truth. The
// active link carries aria-current="page". Cmd+Shift+K focuses the sidepane;
// while it owns focus, j/k, arrows, gg/Home/G/End move between sections and
// Enter activates the native hash link (see sidebar-nav-keys). Native Enter
// and Tab are never intercepted.
// The scrollTo effect keeps the active tab visible on small screens.
export default function AdminTabs({
  active,
  lines,
  faults,
  escapeTargetRef,
}: {
  active: string;
  lines: Record<string, string>;
  faults: Record<string, boolean>;
  // Stable outside-pane anchor for Escape. The dashboard provides one; a
  // self-owned fallback keeps this component usable standalone.
  escapeTargetRef?: { current: HTMLElement | null };
}) {
  const navRef = useRef<HTMLElement>(null);
  const ownedEscapeRef = useRef<HTMLElement | null>(null);

  const getEscapeTarget = useCallback((element: HTMLElement) => {
    if (escapeTargetRef?.current) {
      escapeTargetRef.current.dataset.sidebarEscapeTarget = "";
      return escapeTargetRef.current;
    }
    if (!ownedEscapeRef.current || !ownedEscapeRef.current.isConnected) {
      const owned = document.createElement("span");
      owned.tabIndex = -1;
      owned.dataset.sidebarEscapeTarget = "";
      owned.className = "admin-sidebar-escape-target";
      owned.setAttribute("aria-hidden", "true");
      element.before(owned);
      ownedEscapeRef.current = owned;
    }
    return ownedEscapeRef.current;
  }, [escapeTargetRef]);

  // Keyboard navigation for the sidepane only. The listener lives on window so
  // the entry chord works before any link is focused; the controller ignores
  // everything else while the pane does not own focus. No React state: the
  // controller owns focus bookkeeping, so nothing here can re-render mid-test.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const controller = createSidebarKeyHandler({ navRef, getEscapeTarget });
    window.addEventListener("keydown", controller.handle);
    window.addEventListener("blur", controller.reset);
    document.addEventListener("focusin", controller.reset);
    return () => {
      controller.reset();
      window.removeEventListener("keydown", controller.handle);
      window.removeEventListener("blur", controller.reset);
      document.removeEventListener("focusin", controller.reset);
      ownedEscapeRef.current?.remove();
      ownedEscapeRef.current = null;
    };
  }, [getEscapeTarget]);

  useEffect(() => {
    const row = navRef.current;
    const tab = row?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!row || !tab) return;
    row.scrollTo({
      left: row.scrollLeft + tab.getBoundingClientRect().left - row.getBoundingClientRect().left - 16,
    });
  }, [active]);

  return <SidebarNav active={active} lines={lines} faults={faults} navRef={navRef} />;
}
