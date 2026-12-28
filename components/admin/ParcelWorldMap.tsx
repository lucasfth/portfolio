// The Packages world map: a static land asset (Natural Earth 110m, generated
// into lib/admin/world-map-paths.mjs) rendered inline so it follows the site
// theme through CSS variables, plus one dot per validated carrier-scan
// coordinate. No routes are drawn between dots, nothing is fetched at
// runtime, and the no-location state is stated in words by the caller.

import { WORLD_LAND_PATH, WORLD_MAP_VIEWBOX } from "@/lib/admin/world-map-paths.mjs";
import { mapPoint } from "@/lib/admin/world-map.mjs";

export type WorldMapMarker = { id: string; label: string; lat: number; lon: number };

// Dots are positioned from validated coordinates only. A non-finite point
// would put "NaN" into the markup, so it is skipped rather than rendered.
function placed(markers: WorldMapMarker[]) {
  const placed: Array<WorldMapMarker & { x: number; y: number }> = [];
  for (const marker of markers) {
    if (!Number.isFinite(marker.lat) || !Number.isFinite(marker.lon)) continue;
    const point = mapPoint(marker.lon, marker.lat);
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
    placed.push({ ...marker, x: point.x, y: point.y });
  }
  return placed;
}

export default function ParcelWorldMap({ markers }: { markers: WorldMapMarker[] }) {
  const dots = placed(markers);
  return (
    <svg
      viewBox={WORLD_MAP_VIEWBOX}
      role="img"
      aria-label={dots.length === 0 ? "World map with no locations yet" : `World map with ${dots.length} ${dots.length === 1 ? "location" : "locations"} from carrier scans`}
      className="mx-auto block h-44 w-auto max-w-full"
    >
      <path d={WORLD_LAND_PATH} fill="var(--color-muted)" stroke="var(--color-border)" strokeWidth={0.5} strokeLinejoin="round" />
      {dots.map((dot) => (
        <circle key={dot.id} cx={dot.x} cy={dot.y} r={6} fill="var(--color-accent)" stroke="var(--color-background)" strokeWidth={1.5}>
          <title>{dot.label}</title>
        </circle>
      ))}
    </svg>
  );
}