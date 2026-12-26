export type TabId = "today" | "money" | "work" | "radar" | "system";

export declare const TABS: { id: TabId; label: string }[];

export declare function tabForHash(hash: string): TabId;

export declare function tabFaults(
  cells: { code: string; state: string }[] | null | undefined,
): Record<TabId, boolean>;