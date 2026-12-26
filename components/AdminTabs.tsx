"use client";

import { useEffect, useRef } from "react";
import { TABS } from "@/lib/admin/tabs.mjs";

// Navigation links, not ARIA tabs: the hash is the source of truth. The
// active link carries aria-current="page"; no roving tabindex or arrow keys.
export default function AdminTabs({
  active,
  lines,
  faults,
}: {
  active: string;
  lines: Record<string, string>;
  faults: Record<string, boolean>;
}) {
  const nav = useRef<HTMLElement>(null);
  // On small screens the row scrolls sideways; keep the active tab in view
  // without moving the page vertically.
  useEffect(() => {
    const row = nav.current;
    const tab = row?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!row || !tab) return;
    row.scrollTo({ left: row.scrollLeft + tab.getBoundingClientRect().left - row.getBoundingClientRect().left - 16 });
  }, [active]);

  return (
    <nav ref={nav} className="admin-tabs" aria-label="Dashboard sections">
      {TABS.map(tab => (
        <a
          key={tab.id}
          href={`#${tab.id}`}
          className="admin-tab"
          aria-current={active === tab.id ? "page" : undefined}
        >
          <span className="admin-tab-label">{tab.label}</span>
          <span className="admin-tab-line">{lines[tab.id] ?? ""}</span>
          {faults[tab.id] ? <span className="admin-tab-fault">Needs attention</span> : null}
        </a>
      ))}
    </nav>
  );
}