// Pure tab/hash mapping for the /admin dashboard. The URL hash is the source
// of truth; no component state duplicates it beyond a cached read.

export const TABS = [
  { id: "today", label: "Today" },
  { id: "money", label: "Money" },
  { id: "work", label: "Work" },
  { id: "radar", label: "Radar" },
  { id: "system", label: "System" },
];

const HASH_TO_TAB = {
  "#today": "today",
  "#money": "money",
  "#work": "work",
  "#radar": "radar",
  "#system": "system",
  "#admin-finance": "money",
  "#admin-market": "money",
  "#admin-github": "work",
  "#admin-fleet": "work",
  "#admin-radar": "radar",
  "#admin-packages": "today",
  "#admin-calendar": "today",
  "#admin-overnight": "system",
  "#admin-env": "today",
  "#admin-cron": "system",
};

export function tabForHash(hash) {
  return HASH_TO_TAB[hash] ?? "today";
}

// Panels whose source cells belong to each tab, for fault aggregation.
const TAB_CODES = {
  today: ["Weather", "Packages", "Calendar"],
  money: ["Finance", "Market"],
  work: ["GitHub"],
  radar: ["Radar"],
  // The Overnight report renders in the System schedule stack, so its fault
  // belongs to System next to Cron.
  system: ["Cron", "Overnight"],
};

// A tab is faulty only when one of its cells has state === "error".
// "loading" is not a fault.
export function tabFaults(cells) {
  const faults = {};
  for (const [tabId, codes] of Object.entries(TAB_CODES)) {
    faults[tabId] = (cells ?? []).some(cell => codes.includes(cell?.code) && cell?.state === "error");
  }
  return faults;
}