"use client";

import { useEffect, useRef } from "react";
import SidebarNav from "@/components/admin/SidebarNav";

// Navigation links, not ARIA tabs: the hash is the source of truth. The
// active link carries aria-current="page"; no roving tabindex or arrow keys.
// The scrollTo effect keeps the active tab visible on small screens.
export default function AdminTabs({
  active,
  lines,
  faults,
}: {
  active: string;
  lines: Record<string, string>;
  faults: Record<string, boolean>;
}) {
  const navRef = useRef<HTMLElement>(null);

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
