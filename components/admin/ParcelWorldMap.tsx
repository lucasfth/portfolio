"use client";

// PARCEL-HOME-01 / DOT-ROADS-01: the interactive Packages world map.
// Same static Natural Earth land asset and validated carrier-scan dots;
// the window is a pan/zoom viewport over that geometry
// (lib/admin/map-viewport.mjs).
//
// DOT-ROADS-01: at neighbourhood zoom the Greater Copenhagen road overlay
// (lib/admin/cph-map.mjs) is drawn underneath the dots so the view carries
// actual geographic detail: OpenStreetMap roads (ODbL) by highway class
// with a stronger hierarchy/shade, plus the Copenhagen Open Data Vejmidter
// core (CC BY) with the strongest shade. The optional Home position
// arrives as a prop from the authenticated /api/admin/map no-store read;
// when it is absent the map opens on the full world frame and no home dot
// is drawn. Nothing is fetched inside this component and no tile server
// is contacted, so no viewport is revealed.

import { useCallback, useEffect, useRef, useState } from "react";
import Flatbush from "flatbush";
import { CPH_WATER, WATER_CREDIT } from "@/lib/admin/cph-water.mjs";
import { WORLD_LAND_PATH } from "@/lib/admin/world-map-paths.mjs";
import {
  CPH_MAP_VIEWBOX,
  CPH_STREET_PATH,
  OSM_ROAD_PATH_MOTORWAY,
  OSM_ROAD_PATH_TRUNK,
  OSM_ROAD_PATH_PRIMARY,
  OSM_ROAD_PATH_SECONDARY,
  OSM_ROAD_PATH_TERTIARY,
  OSM_ROAD_PATH_UNCLASSIFIED,
  OSM_ROAD_PATH_RESIDENTIAL,
  OSM_ROAD_PATH_SERVICE,
} from "@/lib/admin/cph-map.mjs";
import { mapPoint } from "@/lib/admin/world-map.mjs";
import {
  MAP_ZOOM_STEP,
  WORLD_MAP_MIN_SPAN,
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

// Road hierarchy: class → { path, shade, width }. The shade and stroke grow
// with road importance so the hierarchy reads visually: motorway/trunk are
// the strongest, service the lightest. The Copenhagen Open Data Vejmidter
// core is drawn last with the strongest shade of all (it is the official
// municipal network). Theme-aware: the colours are CSS custom properties
// defined per prefers-color-scheme, so charcoal dots on light and light
// strokes on dark both keep contrast.
const OSM_ROADS = [
  { id: "service", path: OSM_ROAD_PATH_SERVICE, shade: "var(--color-map-road-service)", width: 0.4, dotted: true },
  { id: "residential", path: OSM_ROAD_PATH_RESIDENTIAL, shade: "var(--color-map-road-residential)", width: 0.5, dotted: true },
  { id: "unclassified", path: OSM_ROAD_PATH_UNCLASSIFIED, shade: "var(--color-map-road-unclassified)", width: 0.6 },
  { id: "tertiary", path: OSM_ROAD_PATH_TERTIARY, shade: "var(--color-map-road-tertiary)", width: 0.8 },
  { id: "secondary", path: OSM_ROAD_PATH_SECONDARY, shade: "var(--color-map-road-secondary)", width: 1.0 },
  { id: "primary", path: OSM_ROAD_PATH_PRIMARY, shade: "var(--color-map-road-primary)", width: 1.3 },
  { id: "trunk", path: OSM_ROAD_PATH_TRUNK, shade: "var(--color-map-road-trunk)", width: 1.7 },
  { id: "motorway", path: OSM_ROAD_PATH_MOTORWAY, shade: "var(--color-map-road-motorway)", width: 2.1 },
];

// Dotted-line dash pattern in CSS pixel units (DOT-ROADS-01 review: with
// vectorEffect="non-scaling-stroke" the dash pattern is measured in the
// stroke's rendered units, so a viewBox-unit dash like "0.001 0.008"
// collapses to a continuous line. A ~0.1 px round-capped dash every 2.4 px
// renders as separated dots at any zoom level).
const DOTTED_DASH = "0.1 2.4";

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

// Generated roads use absolute M and relative l. Index once, then send only
// nearby subpaths to SVG (dashing the whole region stalls pointer events).
function indexRoads(path: string) {
  const segments = path.split("M").slice(1);
  const tree = new Flatbush(segments.length);
  for (const segment of segments) {
    const [start, ...steps] = segment.split("l");
    let [x, y] = start.split(" ").map(Number);
    let left = x, right = x, top = y, bottom = y;
    for (const step of steps) {
      const [dx, dy] = step.split(" ").map(Number);
      x += dx;
      y += dy;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
    tree.add(left, top, right, bottom);
  }
  tree.finish();
  return { tree, segments };
}
const indexed = new Map<string, ReturnType<typeof indexRoads>>();
function visibleRoads(path: string, view: typeof DEFAULT_BOUNDS) {
  if (view.width >= 0.6) return path;
  let lines = indexed.get(path);
  if (!lines) {
    lines = indexRoads(path);
    indexed.set(path, lines);
  }
  const { x, y, width, height } = view;
  // Allow for stroke caps and vertical space on the narrowest screens.
  const { tree, segments } = lines;
  return tree.search(x - width / 3, y - height, x + width * 4 / 3, y + 2 * height)
    .map(i => "M" + segments[i]).join("");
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
  const preview = useRef<typeof view | null>(null);
  const dots = placed(markers);
  const [vx, vy, vw, vh] = mapViewBox(view);

  // When a Home position arrives after mount (the authenticated read can
  // settle later than the panel), re-centre exactly once. An unchanged
  // payload (same key) does not repeat.
  useEffect(() => {
    if (!homePosition) {
      if (centredHome.current !== null) setView(DEFAULT_BOUNDS);
      centredHome.current = null;
      return;
    }
    const key = `${homePosition.x},${homePosition.y}`;
    if (centredHome.current === key) return;
    centredHome.current = key;
    setView(neighbourhoodView(homePosition));
  }, [homePosition]);

  const [canvasWidth, setCanvasWidth] = useState(DEFAULT_BOUNDS.width);
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width > 0) setCanvasWidth(entry.contentRect.width);
    });
    observer.observe(svg);
    return () => observer.disconnect();
  }, []);

  // Screen-constant marker geometry. DOT-ROADS-01 review: with
  // vectorEffect="non-scaling-stroke" the stroke-width attribute is
  // interpreted in SCREEN CSS pixels, not viewBox units — feeding it the
  // screenStroke() viewBox conversion collapsed every stroke to ~0.001 px
  // at neighbourhood zoom. Strokes therefore use literal CSS pixel widths;
  // only circle radii keep the viewBox conversion (r is not
  // non-scaling-stroke affected).
  const dotRadius = screenRadius(4, view, canvasWidth);
  const dotStroke = 1;
  const homeRadius = screenRadius(5, view, canvasWidth);
  const homeStroke = 1.5;
  const landStroke = 0.5;

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    function wheel(event: WheelEvent) {
      if (!svg || drag.current || event.metaKey || event.altKey || event.ctrlKey || !event.deltaY) return;
      const rect = svg.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      event.preventDefault();
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? rect.height : 1;
      const factor = 2 ** Math.max(-1, Math.min(1, -event.deltaY * unit / 320));
      const dx = (event.clientX - rect.left - rect.width / 2) / rect.width;
      const dy = (event.clientY - rect.top - rect.height / 2) / rect.width;
      setView(previous => zoomView(previous, factor, {
        x: previous.x + previous.width * (0.5 + dx),
        y: previous.y + previous.height / 2 + previous.width * dy,
      }));
    }
    svg.addEventListener("wheel", wheel, { passive: false });
    return () => svg.removeEventListener("wheel", wheel);
  }, []);

  const zoomBy = useCallback((factor: number) => setView(previous => zoomView(previous, factor)), []);
  const panBy = useCallback((dx: number, dy: number) => setView(previous => panView(previous, dx, dy)), []);

  const onPointerDown = (event: React.PointerEvent<SVGSVGElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if (drag.current || isZoomedOut(view)) return;
    event.preventDefault?.();
    drag.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, width: event.currentTarget.getBoundingClientRect?.().width || canvasWidth };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const onPointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId) return;
    // The scale follows the current window, so the drag tracks the finger at
    // every zoom level.
    const delta = pixelToViewBox({ x: event.clientX - active.x, y: event.clientY - active.y }, view, active.width);
    // Composite the overscanned street layer during a drag instead of
    // repeatedly tessellating thousands of dotted paths. Rebase long drags.
    const svg = svgRef.current;
    if (svg?.parentElement && showStreets && Math.max(Math.abs(delta.x), Math.abs(delta.y)) < view.width / 4) {
      preview.current = panView(view, -delta.x, -delta.y);
      const scale = active.width / view.width;
      svg.parentElement.style.transform = `translate3d(${(view.x - preview.current.x) * scale}px, ${(view.y - preview.current.y) * scale}px, 0)`;
      return;
    }
    if (svg?.parentElement) svg.parentElement.style.transform = "";
    preview.current = null;
    drag.current = { ...active, x: event.clientX, y: event.clientY };
    panBy(-delta.x, -delta.y);
  };
  const onPointerUp = (event: React.PointerEvent<SVGSVGElement>) => {
    if (drag.current?.pointerId !== event.pointerId) return;
    drag.current = null;
    if (svgRef.current?.parentElement) svgRef.current.parentElement.style.transform = "";
    if (preview.current) setView(preview.current);
    preview.current = null;
  };

  const onKeyDown = (event: React.KeyboardEvent<SVGSVGElement>) => {
    // Do not hijack site-level shortcuts: modifier combinations (Ctrl/Cmd/Alt)
    // belong to the dashboard, not the map.
    if (drag.current || event.ctrlKey || event.metaKey || event.altKey) return;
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

  const resetHome = () => {
    drag.current = null;
    preview.current = null;
    if (svgRef.current?.parentElement) svgRef.current.parentElement.style.transform = "";
    setView(homePosition ? neighbourhoodView(homePosition) : DEFAULT_BOUNDS);
  };

  const zoomedOut = isZoomedOut(view);
  const atDefault = isDefaultView(view);
  // Avoid compressing the whole city into a bright spot at world scale.
  const showStreets = CPH_BOUNDS && vw <= CPH_BOUNDS.width * 4 && overlayVisible(view);
  const local = CPH_BOUNDS && vw <= CPH_BOUNDS.width;
  const roads = local ? OSM_ROADS : OSM_ROADS.filter(road => ["primary", "trunk", "motorway"].includes(road.id));
  const label = homePosition
    ? `World map centred on the configured home neighbourhood, with ${dots.length} ${dots.length === 1 ? "location" : "locations"} from carrier scans`
    : `World map with ${dots.length} ${dots.length === 1 ? "location" : "locations"} from carrier scans`;

  return (
    <div className="space-y-1">
      <div className={`relative overflow-hidden rounded-lg ${showStreets ? "bg-muted" : "bg-map-water"}`}>
        <div style={showStreets ? { willChange: "transform", clipPath: "inset(-50% -25%)" } : undefined}>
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
          onLostPointerCapture={onPointerUp}
          onKeyDown={onKeyDown}
          className={`block h-auto w-full cursor-grab touch-none select-none rounded-lg active:cursor-grabbing min-h-64 pointer-events-auto ${showStreets ? "overflow-visible bg-muted" : "bg-map-water"}`}
        >
          {/* The coarse world coastline cuts through local streets at neighbourhood scale. */}
          {!showStreets && <path d={WORLD_LAND_PATH} fill="var(--color-muted)" stroke="var(--color-border)" strokeWidth={landStroke} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />}
          {showStreets ? (
            <g data-cph-streets="" pointerEvents="none">
              <path d={CPH_WATER} fill="var(--color-map-water)" fillRule="evenodd" data-cph-water="" />
              {local && (
                <path d={visibleRoads(CPH_STREET_PATH, view)} fill="none" stroke="var(--color-map-road-core)" strokeWidth={0.9} strokeOpacity={0.32} strokeLinejoin="round" vectorEffect="non-scaling-stroke" data-cph-core="">
                  <title>Copenhagen street centrelines (Copenhagen Open Data, CC BY)</title>
                </path>
              )}
              {roads.map((road) => (
                <path
                  key={road.id}
                  d={visibleRoads(road.path, view)}
                  fill="none"
                  stroke={road.shade}
                  strokeWidth={road.width}
                  strokeLinejoin="round"
                  strokeLinecap={road.dotted ? "round" : undefined}
                  strokeDasharray={road.dotted ? DOTTED_DASH : undefined}
                  vectorEffect="non-scaling-stroke"
                  data-osm-road={road.id}
                >
                  <title>{`OSM ${road.id} roads (© OpenStreetMap contributors, ODbL)`}</title>
                </path>
              ))}
            </g>
          ) : null}
          {dots.map((dot) => (
            <circle key={dot.id} cx={dot.x} cy={dot.y} r={dotRadius} fill="var(--color-accent)" stroke="var(--color-background)" strokeWidth={dotStroke} vectorEffect="non-scaling-stroke">
              <title>{dot.label}</title>
            </circle>
          ))}
          {homePosition ? (
            <circle cx={homePosition.x} cy={homePosition.y} r={homeRadius} fill="none" style={{ filter: "drop-shadow(0 0 1px var(--color-background))" }} stroke="var(--color-accent)" strokeWidth={homeStroke} vectorEffect="non-scaling-stroke" data-parcel-home="">
              <title>Configured home</title>
            </circle>
          ) : null}
        </svg>
        </div>
        <div className="absolute right-1 top-1 flex gap-1 [&>button]:min-h-10 [&>button]:min-w-10">
          <button type="button" onClick={() => zoomBy(MAP_ZOOM_STEP)} disabled={view.height <= WORLD_MAP_MIN_SPAN} aria-label="Zoom in" className="rounded border border-border bg-background px-2 text-sm leading-6 disabled:opacity-50">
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
      <div className="flex flex-wrap gap-1 [&>button]:min-h-10 [&>button]:min-w-10" role="group" aria-label="Map navigation">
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
            disabled={zoomedOut}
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
          ? "Road detail: OpenStreetMap contributors (ODbL) for Greater Copenhagen including the northern suburbs; Copenhagen Open Data (CC BY) for the municipal core. " + WATER_CREDIT
          : ""}
        {!homePosition && !atDefault
          ? "Full world view. No home is configured; the Home button returns to this view."
          : ""}
      </p>
    </div>
  );
}