// Pure validation and shaping for the "packages" overnight report row.
// The row arrives in admin_reports with details.schemaVersion === 1.
// Nothing here fetches, and no URL is ever taken from the data: the Track
// link is rebuilt from a carrier/tracking allowlist.
//
// Parcels may optionally carry carrier-scan coordinates as
// coords: { lat, lon }. The field is optional and stays schemaVersion 1:
// a present-but-invalid coords is treated as absent (the parcel survives,
// the map shows no dot for it), never as a dropped parcel. Nothing here
// geocodes addresses or implies GPS.

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const TRACKING = /^[A-Z0-9]{8,30}$/i;
const STATUSES = ["announced", "in_transit", "ready"];
const SOURCES = ["mail", "messages", "reminders"];

const nullableString = value => value === null || typeof value === "string";

function parseDate(value) {
  if (typeof value !== "string" || !ISO_DAY.test(value)) return null;
  const time = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value ? value : null;
}

// Same real-date rule as reports.mjs: 2026-02-30 and 2026-12-32 are out.
const validNight = (value) => parseDate(value) !== null;

function validEta(eta) {
  if (eta === null) return true;
  return Boolean(eta) && typeof eta === "object" && !Array.isArray(eta)
    && parseDate(eta.from) !== null && parseDate(eta.to) !== null;
}

function validPickup(pickup) {
  if (pickup === null) return true;
  return Boolean(pickup) && typeof pickup === "object" && !Array.isArray(pickup)
    && nullableString(pickup.place) && nullableString(pickup.address)
    && (pickup.deadline === null || parseDate(pickup.deadline) !== null);
}

// Optional carrier-scan coordinates. Valid means finite numbers within the
// coordinate ranges; anything else reads as "no position", so the parcel
// itself is never dropped over a bad coordinate.
function validCoords(coords) {
  return Boolean(coords) && typeof coords === "object" && !Array.isArray(coords)
    && Number.isFinite(coords.lat) && coords.lat >= -90 && coords.lat <= 90
    && Number.isFinite(coords.lon) && coords.lon >= -180 && coords.lon <= 180;
}

// Every reported parcel carries coords: the validated { lat, lon } or null.
function withCoords(parcel) {
  const coords = parcel.coords;
  return { ...parcel, coords: validCoords(coords) ? { lat: coords.lat, lon: coords.lon } : null };
}

function validParcel(parcel) {
  return Boolean(parcel) && typeof parcel === "object" && !Array.isArray(parcel)
    && typeof parcel.id === "string" && parcel.id.length > 0
    && nullableString(parcel.merchant) && nullableString(parcel.carrier)
    && STATUSES.includes(parcel.status)
    && nullableString(parcel.tracking)
    && validEta(parcel.eta) && validPickup(parcel.pickup)
    && typeof parcel.lastUpdate === "string" && Number.isFinite(Date.parse(parcel.lastUpdate));
}

function validDetails(details) {
  return Boolean(details) && typeof details === "object" && !Array.isArray(details)
    && details.schemaVersion === 1
    && typeof details.generatedAt === "string" && Number.isFinite(Date.parse(details.generatedAt))
    && Boolean(details.sources) && typeof details.sources === "object" && !Array.isArray(details.sources)
    && SOURCES.every(key => ["ok", "unavailable"].includes(details.sources[key]))
    && Array.isArray(details.parcels);
}

function rowOf(report) {
  return report && report.kind === "packages" && report.details && typeof report.details === "object" ? report.details : null;
}

// A collection deadline stated only as "today" or "tomorrow" is emphasised in
// words inside the panel; colour alone never carries it there.
//
// Newest valid "packages" row, or null, chosen by created_at rather than by
// night: this panel is about the latest scan, not the latest night. The rule
// that ignores packages when choosing a night belongs to overnightReports in
// reports.mjs. A row must also carry a usable night to count, so a stray row
// cannot claim a night it does not name. Malformed rows never throw.
export function latestPackages(reports) {
  const candidates = (Array.isArray(reports) ? reports : []).filter(
    (report) => rowOf(report) && validDetails(rowOf(report)) && validNight(report.night),
  );
  candidates.sort((a, b) => (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0));
  const newest = candidates[0];
  if (!newest) return null;
  const details = rowOf(newest);
  const parcels = details.parcels.filter(validParcel).map(withCoords);
  return {
    night: parseDate(newest.night),
    generatedAt: details.generatedAt,
    sources: {
      mail: details.sources.mail,
      messages: details.sources.messages,
      reminders: details.sources.reminders,
    },
    parcels,
    // Entries the list carried that were not readable parcels. A non-zero
    // count means the list was not empty, so "No parcels right now" would
    // be wrong.
    droppedParcels: details.parcels.length - parcels.length,
  };
}

// How a dropped count is said. Zero says nothing; one or more is stated,
// because an all-dropped list is not an empty one.
export function packagesDropText(dropped) {
  const n = Number.isFinite(dropped) && dropped > 0 ? Math.floor(dropped) : 0;
  if (n === 0) return null;
  return `${n} ${n === 1 ? "parcel" : "parcels"} could not be read`;
}

// The Packages panel meta line. An all-dropped row says the drop count
// instead of "0 parcels"; a genuinely empty row keeps "0 parcels".
export function packagesMetaText(report, checkedLabel) {
  const checked = ` \u00b7 checked ${checkedLabel}`;
  if (report.parcels.length === 0 && report.droppedParcels > 0) return `${packagesDropText(report.droppedParcels)}${checked}`;
  return `${report.parcels.length} ${report.parcels.length === 1 ? "parcel" : "parcels"}${checked}`;
}

// True when the payload is older than 90 minutes, or the timestamp is invalid
// or missing.
export function packagesStale(generatedAt, now) {
  const time = typeof generatedAt === "string" ? Date.parse(generatedAt) : Number.NaN;
  if (!Number.isFinite(time)) return true;
  return (now ?? Date.now()) - time > 90 * 60_000;
}


// Rebuilt tracking links for PostNord and GLS only. The data can carry any
// tracking string (including javascript: or quotes); only an alphanumeric id
// matching the allowlist pattern is interpolated, URL-encoded.
export function trackingUrl(carrier, tracking) {
  if (typeof carrier !== "string" || typeof tracking !== "string") return null;
  if (!TRACKING.test(tracking)) return null;
  const id = encodeURIComponent(tracking.toUpperCase());
  if (/^postnord$/i.test(carrier.trim())) return `https://tracking.postnord.com/dk/?id=${id}`;
  if (/^gls$/i.test(carrier.trim())) return `https://gls-group.eu/DK/da/find-pakke?match=${id}`;
  return null;
}

// Cadence wording: packages refreshes about every 30 minutes; it is not an
// overnight scan. Kept here so the panel, meta and board share one string.
export const packagesCadence = "mail and messages, about every 30 min";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const shortDate = day => `${Number(day.slice(8, 10))} ${MONTHS[Number(day.slice(5, 7)) - 1]}`;

const plusDays = (today, days) => new Date(Date.parse(`${today}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

// The line under a parcel: pickup place (and address when present), the ETA
// as readable dates, or — when no ETA exists — "No delivery date yet". A
// tracking number never produces "tracking not confirmed".
export function parcelLine(parcel, today) {
  if (parcel.status === "ready") {
    const place = parcel.pickup?.place ?? null;
    const address = parcel.pickup?.address ?? null;
    if (!place && !address) return "Ready to collect";
    return `Ready at ${[place, address].filter(Boolean).join(", ")}`;
  }
  if (parcel.eta) {
    const { from, to } = parcel.eta;
    if (to < today && from < today) return `Was expected by ${shortDate(to)}`;
    return from === to ? `Expected ${shortDate(from)}` : `Expected ${shortDate(from)} to ${shortDate(to)}`;
  }
  return "No delivery date yet";
}

// Deadline wording; today and tomorrow are emphasised in words, and a past
// deadline says so and is emphasised too.
export function deadlineLabel(deadline, today) {
  if (!deadline) return null;
  const day = deadline.slice(0, 10);
  if (day === today) return { text: `Collect today (${shortDate(day)})`, urgent: true };
  if (day === plusDays(today, 1)) return { text: `Collect by tomorrow (${shortDate(day)})`, urgent: true };
  if (day < today) return { text: `Collection deadline was ${shortDate(day)}`, urgent: true };
  return { text: `Collect by ${shortDate(day)}`, urgent: false };
}

// The carrier is shown only when one exists; "carrier unknown" never appears.
export function carrierLine(merchant, carrier) {
  return carrier ? `carrier ${carrier}` : null;
}

// Board wording: the value keeps the counts; staleness and source faults
// belong to the sub-label. Zero count parts are left out, and an announced
// parcel is not "on the way": it is a parcel the carrier does not have yet.
export function packagesBoardValue({ ready, onTheWay, announced = 0 }) {
  if (ready === 0 && onTheWay === 0 && announced === 0) return "No parcels right now";
  const parts = [];
  if (ready > 0) parts.push(`${ready} ready to collect`);
  if (onTheWay > 0) parts.push(`${onTheWay} on the way`);
  if (announced > 0) parts.push(`${announced} announced`);
  return parts.join(", ");
}


export function packagesBoardSub({ stale, sources }) {
  if (sources.length > 0) return `source unavailable: ${sources.join(", ")}`;
  if (stale) return "data older than expected";
  return packagesCadence;
}
