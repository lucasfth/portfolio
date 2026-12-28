"use client";

// PARCEL-HOME-01: the interactive Packages world map. Same static Natural
// Earth land asset and validated carrier-scan dots as before; the window is
// now a pan/zoom viewport over that geometry (lib/admin/map-viewport.mjs).
// At neighbourhood zoom the Copenhagen street-centreline overlay
// (lib/admin/cph-map.mjs, Copenhagen Open Data CC BY) is drawn underneath
// the dots so the view carries actual geographic detail; when the window is
// outside the overlay extent the overlay is not drawn. The optional Home
// position arrives as a prop from the authenticated /api/admin/map no-store
// read; when it is absent the map opens on the full world frame and no home
// dot is drawn. Nothing is fetched inside this component and no tile server
// is contacted, so no viewport is revealed.

import { useCallback, useEffect, useRef, useState } from "react";
import { WORLD_LAND_PATH } from "@/lib/admin/world-map-paths.mjs";
import { CPH_MAP_VIEWBOX, CPH_STREET_PATH } from "@/lib/admin/cph-map.mjs";
import { mapPoint } from "@/lib/admin/world-map.mjs";
import {
  MAP_ZOOM_STEP,
  DEFAULT_BOUNDS,
  homePoint,
  isDefaultView,
  isZoomedOut,
  neighbourhoodView,
  panView,
  zoomView,
  pixelToViewBox,
  keyboardPanStep,
  mapViewBox,
  screenRadius,
  screenStroke,
} from "@/lib/admin/map-viewport.mjs";

export type WorldMapMarker = { id: string; label: string; lat: number; lon: number };
export type WorldMapHome = { lat: number; lon: number } | null;

// The overlay's transformed bounds, parsed once from the generated viewBox
// string. The overlay geometry is already expressed in world viewBox
// coordinates (the generator projects it with the world map's own projection
// and frame), so these bounds are directly comparable with the viewport.
const CPH_BOUNDS = (() => {
  const parts = CPH_MAP_VIEWBOX.trim().split(/\s+/).map(Number);
  return parts.length === 4 && parts.every(Number.isFinite) ? { x: parts[0], y: parts[1], width: parts[2], height: parts[3] } : null;
})();

// True when the window overlaps the overlay extent. Overlap, not containment:
// a partial neighbourhood view still shows the streets that are inside it.
function overlayVisible(view: { x: number; y: number; width: number; height: number }) {
  if (!CPH_BOUNDS) return false;
  return (
    view.x < CPH_BOUNDS.x + CPH_BOUNDS.width &&
    view.x + view.width > CPH_BOUNDS.x &&
    view.y < CPH_BOUNDS.y + CPH_BOUNDS.height &&
    view.y + view.height > CPH_BOUNDS.y
  );
}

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

export default function ParcelWorldMap({ markers, home }: { markers: WorldMapMarker[]; home?: WorldMapHome }) {
  const homePosition = homePoint(home ?? null);
  const [view, setView] = useState(() => (homePosition ? neighbourhoodView(homePosition) : DEFAULT_BOUNDS));
  // Track the home key the view was last centred on, so a late arrival
  // re-centres exactly once and an unchanged payload does not repeat.
  const centredHome = useRef<string | null>(homePosition ? `${homePosition.x},${homePosition.y}` : null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const drag = useRef<{ pointerId: number; x: number; y: number; width: number } | null>(null);
  const dots = placed(markers);
  const [vx, vy, vw, vh] = mapViewBox(view);

  // When a Home position arrives after mount (the authenticated read can
  // settle later than the panel), re-centre exactly once. An unchanged
  // payload (same key) does not repeat.
  useEffect(() => {
    if (!homePosition) return;
    const key = `${homePosition.x},${homePosition.y}`;
    if (centredHome.current === key) return;
    centredHome.current = key;
    setView(neighbourhoodView(homePosition));
  }, [homePosition]);

  const renderedWidth = () => svgRef.current?.getBoundingClientRect().width || DEFAULT_BOUNDS.width;

  // Screen-constant marker geometry: radii and strokes are converted from
  // desired CSS pixel sizes to viewBox units for the current window, so dots
  // and streets stay the same visual size at every zoom level.
  const dotRadius = screenRadius(4, view, renderedWidth());
  const dotStroke = screenStroke(1, view, renderedWidth());
  const homeRadius = screenRadius(5, view, renderedWidth());
  const homeStroke = screenStroke(1.5, view, renderedWidth());
  const streetStroke = screenStroke(0.6, view, renderedWidth());
  const landStroke = screenStroke(0.5, view, renderedWidth());

  const zoomBy = useCallback((factor: number) => setView(previous => zoomView(previous, factor)), []);
  const panBy = useCallback((dx: number, dy: number) => setView(previous => panView(previous, dx, dy)), []);

  const onPointerDown = (event: React.PointerEvent<SVGSVGElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    drag.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, width: renderedWidth() };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const onPointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId) return;
    // The scale follows the current window, so the drag tracks the finger at
    // every zoom level.
    const delta = pixelToViewBox({ x: event.clientX - active.x, y: event.clientY - active.y }, view, active.width);
    drag.current = { ...active, x: event.clientX, y: event.clientY };
    // Dragging right moves the content right: the window moves left.
    panBy(-delta.x, -delta.y);
  };
  const onPointerUp = (event: React.PointerEvent<SVGSVGElement>) => {
    if (drag.current?.pointerId === event.pointerId) drag.current = null;
  };

  const onKeyDown = (event: React.KeyboardEvent<SVGSVGElement>) => {
    // Do not hijack site-level shortcuts: modifier combinations (Ctrl/Cmd/Alt)
    // belong to the dashboard, not the map.
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const step = keyboardPanStep(view);
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-step.x, 0],
      ArrowRight: [step.x, 0],
      ArrowUp: [0, -step.y],
      ArrowDown: [0, step.y],
    };
    const move = moves[event.key];
    if (move) {
      event.preventDefault();
      event.stopPropagation();
      panBy(move[0], move[1]);
      return;
    }
    if (event.key === "+" || event.key === "=") {
      event.preventDefault();
      event.stopPropagation();
      zoomBy(MAP_ZOOM_STEP);
    } else if (event.key === "-") {
      event.preventDefault();
      event.stopPropagation();
      zoomBy(1 / MAP_ZOOM_STEP);
    }
  };

  const resetHome = () => setView(homePosition ? neighbourhoodView(homePosition) : DEFAULT_BOUNDS);

  const zoomedOut = isZoomedOut(view);
  const atDefault = isDefaultView(view);
  const showStreets = overlayVisible(view);
  const label = homePosition
    ? `World map centred on the configured home neighbourhood, with ${dots.length} ${dots.length === 1 ? "location" : "locations"} from carrier scans`
    : `World map with ${dots.length} ${dots.length === 1 ? "location" : "locations"} from carrier scans`;

  return (
    <div className="space-y-1">
      <div className="relative">
        <svg
          ref={svgRef}
          viewBox={`${vx} ${vy} ${vw} ${vh}`}
          role="img"
          aria-label={label}
          tabIndex={0}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onKeyDown={onKeyDown}
          className="mx-auto block h-44 w-auto max-w-full cursor-grab touch-none select-none"
        >
          <path d={WORLD_LAND_PATH} fill="var(--color-muted)" stroke="var(--color-border)" strokeWidth={landStroke} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          {showStreets ? (
            <path d={CPH_STREET_PATH} fill="none" stroke="var(--color-border)" strokeWidth={streetStroke} strokeLinejoin="round" vectorEffect="non-scaling-stroke" data-cph-streets="">
              <title>Copenhagen street centrelines (Copenhagen Open Data, CC BY)</title>
            </path>
          ) : null}
          {dots.map((dot) => (
            <circle key={dot.id} cx={dot.x} cy={dot.y} r={dotRadius} fill="var(--color-accent)" stroke="var(--color-background)" strokeWidth={dotStroke} vectorEffect="non-scaling-stroke">
              <title>{dot.label}</title>
            </circle>
          ))}
          {homePosition ? (
            <circle cx={homePosition.x} cy={homePosition.y} r={homeRadius} fill="none" stroke="var(--color-accent)" strokeWidth={homeStroke} vectorEffect="non-scaling-stroke" data-parcel-home="">
              <title>Configured home</title>
            </circle>
          ) : null}
        </svg>
        <div className="absolute right-0 top-0 flex gap-1">
          <button type="button" onClick={() => zoomBy(MAP_ZOOM_STEP)} aria-label="Zoom in" className="rounded border border-border bg-background px-2 text-sm leading-6">
            +
          </button>
          <button type="button" onClick={() => zoomBy(1 / MAP_ZOOM_STEP)} disabled={zoomedOut} aria-label="Zoom out" className="rounded border border-border bg-background px-2 text-sm leading-6 disabled:opacity-50">
            −
          </button>
          <button type="button" onClick={resetHome} aria-label={homePosition ? "Reset to home" : "Reset to full world view"} className="rounded border border-border bg-background px-2 text-sm leading-6">
            Home
          </button>
        </div>
      </div>
      <div className="flex flex-wrap gap-1" role="group" aria-label="Map navigation">
        {(
          [
            ["Up", "ArrowUp"],
            ["Down", "ArrowDown"],
            ["Left", "ArrowLeft"],
            ["Right", "ArrowRight"],
          ] as const
        ).map(([name, key]) => (
          <button
            key={key}
            type="button"
            aria-label={`Pan ${name.toLowerCase()}`}
            onClick={() => {
              const step = keyboardPanStep(view);
              const delta = key === "ArrowLeft" ? [-step.x, 0] : key === "ArrowRight" ? [step.x, 0] : key === "ArrowUp" ? [0, -step.y] : [0, step.y];
              panBy(delta[0], delta[1]);
            }}
            className="rounded border border-border bg-background px-2 text-xs leading-6"
          >
            {name}
          </button>
        ))}
      </div>
      <p className="text-[10px] text-muted-foreground">
        {showStreets
          ? "Street detail: Copenhagen Open Data (CC BY); municipality of Copenhagen only, not the suburbs. "
          : ""}
        {!homePosition && !atDefault
          ? "Full world view. No home is configured; the Home button returns to this view."
          : ""}
      </p>
    </div>
  );
}