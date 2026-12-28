export type PackageParcel = {
  id: string;
  merchant: string | null;
  carrier: string | null;
  status: "announced" | "in_transit" | "ready";
  tracking: string | null;
  eta: { from: string; to: string } | null;
  pickup: { place: string | null; address: string | null; deadline: string | null } | null;
  lastUpdate: string;
  // Optional carrier-scan coordinates, normalised by latestPackages: the
  // validated { lat, lon } or null. Invalid or absent coords read as null;
  // the parcel itself is never dropped over a bad coordinate.
  coords: { lat: number; lon: number } | null;
};

export type PackagesReport = {
  night: string | null;
  generatedAt: string;
  sources: { mail: "ok" | "unavailable"; messages: "ok" | "unavailable"; reminders: "ok" | "unavailable" };
  parcels: PackageParcel[];
  // How many entries in the newest row's parcels list were not readable
  // parcels. Non-zero means the list was not empty but partly unreadable,
  // so "No parcels right now" must not be claimed.
  droppedParcels: number;
};

export declare function latestPackages(reports: unknown[] | null | undefined): PackagesReport | null;

export declare function packagesDropText(dropped: number): string | null;

export declare function packagesMetaText(report: PackagesReport, checkedLabel: string): string;

export declare function packagesStale(generatedAt: unknown, now?: number): boolean;

export declare function trackingUrl(carrier: unknown, tracking: unknown): string | null;

export declare const packagesCadence: string;

export declare function parcelLine(parcel: PackageParcel, today: string): string;

export declare function deadlineLabel(deadline: string | null, today: string): { text: string; urgent: boolean } | null;

export declare function carrierLine(merchant: string | null, carrier: string | null): string | null;

export declare function packagesBoardValue(counts: { ready: number; onTheWay: number; announced?: number }): string;

export declare function packagesBoardSub(faults: { stale: boolean; sources: string[] }): string;