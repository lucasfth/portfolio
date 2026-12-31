"use client";

// Parcel list for the /admin Packages panel. Everything shown here was
// validated by lib/admin/packages.mjs; nothing is fetched and no URL comes
// from the report data.

import { trackingUrl, parcelLine, deadlineLabel, carrierLine, packagesDropText } from "@/lib/admin/packages.mjs";
import type { PackageParcel, PackagesReport } from "@/lib/admin/packages.mjs";
import { worldMapAttribution, worldMapRoadAttribution, worldMapLegendText, worldMapNoLocationsText } from "@/lib/admin/world-map.mjs";
import StatusBadge from "@/components/admin/StatusBadge";
import EmptyState from "@/components/admin/EmptyState";
import ParcelWorldMap from "@/components/admin/ParcelWorldMap";

const MONO = "font-mono";
const SOURCES = ["mail", "messages", "reminders"] as const;

// Copenhagen calendar day, the reference the dashboard uses for "today".
const cphToday = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Copenhagen", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

const statusLabel = (parcel: PackageParcel) =>
  parcel.status === "ready" ? "Ready to collect" : parcel.status === "in_transit" ? "On the way" : "Announced";
// Presentation only: the badge stays neutral like the previous muted status
// text; the existing urgent deadline styling is what carries amber.
const statusTone = (_parcel: PackageParcel): "neutral" => "neutral";

function ParcelRow({ parcel, today }: { parcel: PackageParcel; today: string }) {
  const track = trackingUrl(parcel.carrier, parcel.tracking);
  const name = parcel.merchant ?? parcel.carrier ?? "Parcel";
  const deadline = deadlineLabel(parcel.pickup?.deadline ?? null, today);
  const carrier = carrierLine(parcel.merchant, parcel.carrier);
  return (
    <li className="border-b border-border py-3 last:border-b-0">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
        <span className="min-w-0 text-sm font-medium [overflow-wrap:anywhere]">{name}</span>
        <StatusBadge tone={statusTone(parcel)} label={statusLabel(parcel)} className="mt-0.5" />
      </div>
      <p className={`${MONO} mt-1 block text-[10px] text-muted-foreground`}>{parcelLine(parcel, today)}</p>
      {deadline ? (
        <p className={`mt-1 block text-xs ${deadline.urgent ? "border-l-2 border-amber-400 pl-3 font-medium text-foreground" : "text-foreground/80"}`}>
          {deadline.text}
        </p>
      ) : null}
      <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
        {track ? (
          <a href={track} target="_blank" rel="noopener noreferrer" className={`${MONO} text-[10px] text-foreground underline`}>
            Track
          </a>
        ) : null}
        {carrier ? <span className={`${MONO} text-[10px] text-muted-foreground`}>{carrier}</span> : null}
      </div>
    </li>
  );
}

// The map always renders inside Packages, even with zero parcels: it shows
// land only, and the no-location state is said in words below it. Dots come
// only from validated carrier-scan coordinates; nothing is geocoded and no
// route is invented.
function ParcelWorldMapSection({ report, home }: { report: PackagesReport | null; home?: { lat: number; lon: number } | null }) {
  const located = (report?.parcels ?? []).filter(
    (parcel): parcel is PackageParcel & { coords: { lat: number; lon: number } } => parcel.coords !== null,
  );
  return (
    <div className="space-y-1.5">
      <ParcelWorldMap
        markers={located.map((parcel) => ({
          id: parcel.id,
          label: parcel.merchant ?? parcel.carrier ?? "Parcel",
          lat: parcel.coords.lat,
          lon: parcel.coords.lon,
        }))}
        home={home ?? null}
      />
      {report && <p className="text-xs text-muted-foreground">{located.length === 0 ? worldMapNoLocationsText : worldMapLegendText}</p>}
      <p className="text-[10px] text-muted-foreground">
        {worldMapAttribution}
        {" "}
        <a href="https://www.openstreetmap.org/copyright" className="underline decoration-dotted" rel="noreferrer">
          {worldMapRoadAttribution}
        </a>
      </p>
    </div>
  );
}

export default function AdminPackages({ report, home }: { report: PackagesReport | null; home?: { lat: number; lon: number } | null }) {
  return (
    <div className="space-y-3">
      <ParcelWorldMapSection report={report} home={home} />
      {report && <ParcelList report={report} />}
    </div>
  );
}

function ParcelList({ report }: { report: PackagesReport }) {
  const unavailable = SOURCES.filter((source) => report.sources[source] !== "ok");
  const dropped = report.droppedParcels ?? 0;
  const dropText = packagesDropText(dropped);
  const today = cphToday();
  return (
    <>
      {unavailable.length > 0 ? (
        <p role="status" className="text-sm text-foreground">
          {unavailable.join(", ")} {unavailable.length === 1 ? "source was" : "sources were"} unavailable for this report; the rest is shown.
        </p>
      ) : null}
      {dropText ? (
        <p className="text-sm text-muted-foreground">{dropText}.</p>
      ) : null}
      {report.parcels.length === 0 ? (
        // An all-dropped list says the drop count instead: the parcels were
        // there, they just could not be read.
        dropText ? null : <EmptyState>No parcels right now.</EmptyState>
      ) : (
        <ul className="list-none">
          {report.parcels.map((parcel) => (
            <ParcelRow key={parcel.id} parcel={parcel} today={today} />
          ))}
        </ul>
      )}
    </>
  );
}