"use client";

import { type Ref } from "react";
import { Home, Wallet, Briefcase, Radar, Server, type LucideIcon } from "lucide-react";
import { TABS } from "@/lib/admin/tabs.mjs";

// Adapted from the free shadcnblocks.com block sidebar1. See components/ui/NOTICE.md
// for provenance and licensing. The original rendered a decorative sidebar with
// group labels and menu items; this adapts the group-label + icon+label shape
// for the /admin tab navigation.

interface NavGroup {
  label: string;
  tabIds: string[];
}

const GROUPS: NavGroup[] = [
  { label: "Daily", tabIds: ["today", "money"] },
  { label: "Projects", tabIds: ["work", "radar"] },
  { label: "Operations", tabIds: ["system"] },
];

const ICONS: Record<string, LucideIcon> = {
  today: Home,
  money: Wallet,
  work: Briefcase,
  radar: Radar,
  system: Server,
};

export default function SidebarNav({
  active,
  lines,
  faults,
  navRef,
}: {
  active: string;
  lines: Record<string, string>;
  faults: Record<string, boolean>;
  navRef?: Ref<HTMLElement>;
}) {
  const groupedIds = new Set(GROUPS.flatMap((g) => g.tabIds));
  const ungrouped = TABS.filter((t) => !groupedIds.has(t.id));

  const renderTab = (tabId: string) => {
    const tab = TABS.find((t) => t.id === tabId);
    if (!tab) return null;
    const Icon = ICONS[tab.id];
    return (
      <a
        key={tab.id}
        href={`#${tab.id}`}
        className="admin-tab"
        aria-current={active === tab.id ? "page" : undefined}
      >
        {Icon ? <Icon size={16} aria-hidden className="admin-tab-icon" /> : null}
        <span className="admin-tab-body">
          <span className="admin-tab-label">{tab.label}</span>
          <span className="admin-tab-line">{lines[tab.id] ?? ""}</span>
          {faults[tab.id] ? <span className="admin-tab-fault">Needs attention</span> : null}
        </span>
      </a>
    );
  };

  return (
    <nav ref={navRef} className="admin-tabs" aria-label="Dashboard sections">
      {GROUPS.map((group) => (
        <div key={group.label} className="admin-sidebar-group" role="group" aria-labelledby={`admin-group-${group.label.toLowerCase()}`}>
          <p id={`admin-group-${group.label.toLowerCase()}`} className="admin-sidebar-group-label">{group.label}</p>
          <div className="admin-sidebar-items">
            {group.tabIds.map(renderTab)}
          </div>
        </div>
      ))}
      {ungrouped.length > 0 && (
        <div className="admin-sidebar-items">
          {ungrouped.map((t) => renderTab(t.id))}
        </div>
      )}
    </nav>
  );
}
