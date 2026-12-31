// PARCEL-HOME-01: pure view geometry for the interactive Packages world map.
//
// The map is an SVG viewBox window over the static land geometry. Everything
// here is arithmetic on plain numbers: no DOM, no network, no credentials,
// no private location values. The default when no Home is configured is the
// full world frame, labelled accurately by the caller — no home is invented.
//
// A configured Home opens the map at a real neighbourhood: a window roughly
// NEIGHBOURHOOD_KM_WIDTH kilometres wide at the Home latitude, computed from
// the same Natural Earth projection as the land geometry. That is what
// "opens at neighborhood zoom centered on configurable Home dot" means
// geometrically — a few kilometres, not a fraction of the whole frame.

import { mapPoint, kilometresPerViewBoxUnit, WORLD_MAP_VIEWBOX } from "./world-map.mjs";
import { WORLD_MAP_FRAME } from "./world-map-paths.mjs";

export const DEFAULT_VIEWBOX = WORLD_MAP_VIEWBOX;

// Zoom step: each press multiplies the window scale by this factor; the
// maximum keeps at least WORLD_MAP_MIN_SPAN viewBox units across.
export const MAP_ZOOM_STEP = 2;
// The deepest zoom: no window goes below this many viewBox units on either
// axis. At Copenhagen latitude 0.05 units is roughly 1.9 km, so the
// neighbourhood opening can still be zoomed into further.
export const WORLD_MAP_MIN_SPAN = 0.05;
// The neighbourhood opening is a real local window: roughly this many
// kilometres wide at the Home latitude. The height follows the frame aspect
// ratio so the window keeps the map's shape.
export const NEIGHBOURHOOD_KM_WIDTH = 7;

const DEFAULT_BOUNDS = (() => {
  const parts = String(WORLD_MAP_VIEWBOX).trim().split(/\s+/).map(Number);
  return parts.length === 4 && parts.every(Number.isFinite) ? { x: parts[0], y: parts[1], width: parts[2], height: parts[3] } : { x: 0, y: 0, width: 720, height: 379 };
})();

// The viewBox as a window: [x, y, width, height] in viewBox units.
export function mapViewBox(view) {
  const bounds = view ?? DEFAULT_BOUNDS;
  return [bounds.x, bounds.y, bounds.width, bounds.height];
}

// The default is the full generated frame: useful regional view of the whole
// world, with no home dot and no invented position.
export function isDefaultView(view) {
  const [x, y, width, height] = mapViewBox(view);
  const [dx, dy, dw, dh] = mapViewBox(null);
  return x === dx && y === dy && width === dw && height === dh;
}

// True when the window is at the full world frame: zooming out further
// would do nothing, so the − button is disabled. the opposite limit disables +.
export function isZoomedOut(view) {
  const [x, y, width, height] = mapViewBox(view);
  const [dx, dy, dw, dh] = mapViewBox(null);
  return x === dx && y === dy && width === dw && height === dh;
}

// The Home dot's position from a configured { lat, lon }, or null when no
// valid Home exists. Validation mirrors the parcel coordinate schema: finite
// numbers within lat ±90 and lon ±180.
export function homePoint(home) {
  if (!home || typeof home !== "object") return null;
  const { lat, lon } = home;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
  return mapPoint(lon, lat);
}

// Clamp a window so it cannot drift away from the land geometry: the window
// stays inside the default frame, and a window larger than the frame is
// pinned to the frame origin on that axis.
export function clampView(view) {
  const { x, y, width, height } = view;
  const { x: dx, y: dy, width: dw, height: dh } = DEFAULT_BOUNDS;
  const clampedX = width >= dw ? dx : Math.min(Math.max(x, dx), dx + dw - width);
  const clampedY = height >= dh ? dy : Math.min(Math.max(y, dy), dy + dh - height);
  return { x: clampedX, y: clampedY, width, height };
}

// Zoom by a factor about an anchor point (viewBox units). Factor > 1 narrows
// the window (zoom in). The window never exceeds the frame and never goes
// below WORLD_MAP_MIN_SPAN; the anchor stays fixed while the window shrinks.
export function zoomView(view, factor, anchor) {
  const current = view ?? DEFAULT_BOUNDS;
  const { x, y, width, height } = current;
  if (!Number.isFinite(factor) || factor <= 0) return current;
  // Use one scale for both axes. Independent limits made the map square.
  const ratio = DEFAULT_BOUNDS.width / DEFAULT_BOUNDS.height;
  const nextHeight = Math.max(WORLD_MAP_MIN_SPAN, height / factor);
  if (nextHeight >= DEFAULT_BOUNDS.height) return DEFAULT_BOUNDS;
  if (nextHeight === height) return current;
  const nextWidth = nextHeight * ratio;
  const ax = anchor ? anchor.x : x + width / 2;
  const ay = anchor ? anchor.y : y + height / 2;
  const fx = width > 0 ? (ax - x) / width : 0.5;
  const fy = height > 0 ? (ay - y) / height : 0.5;
  return clampView({
    x: ax - fx * nextWidth,
    y: ay - fy * nextHeight,
    width: nextWidth,
    height: nextHeight,
  });
}

// Pan by a vector in viewBox units, clamped to the frame. Drag deltas are
// converted to viewBox units by the caller using the rendered size.
export function panView(view, dx, dy) {
  const current = view ?? DEFAULT_BOUNDS;
  return clampView({ ...current, x: current.x + dx, y: current.y + dy });
}

// Centre the window on a point (viewBox units) at the current span.
export function centreView(view, point, span) {
  const current = view ?? DEFAULT_BOUNDS;
  const width = span?.width ?? current.width;
  const height = span?.height ?? current.height;
  return clampView({ x: point.x - width / 2, y: point.y - height / 2, width, height });
}

// The neighbourhood window: centred on the point, roughly
// NEIGHBOURHOOD_KM_WIDTH kilometres wide at the point's latitude (clamped to
// the frame and to WORLD_MAP_MIN_SPAN). Used for the initial view when a
// Home position is configured. The height follows the frame aspect ratio so
// the window keeps the map's shape.
export function neighbourhoodView(point) {
  const kmPerUnit = kilometresPerViewBoxUnit(latitudeOf(point));
  const width = Math.min(DEFAULT_BOUNDS.width, Math.max(WORLD_MAP_MIN_SPAN * DEFAULT_BOUNDS.width / DEFAULT_BOUNDS.height, NEIGHBOURHOOD_KM_WIDTH / (kmPerUnit > 0 ? kmPerUnit : 1)));
  const height = Math.min(DEFAULT_BOUNDS.height, Math.max(WORLD_MAP_MIN_SPAN, width * (DEFAULT_BOUNDS.height / DEFAULT_BOUNDS.width)));
  return centreView(DEFAULT_BOUNDS, point, { width, height });
}

// The latitude of a viewBox point, inverted from the projection's y scale.
// Used only to pick the local kilometre scale for the neighbourhood window.
function latitudeOf(point) {
  const { yTop, k, pad } = WORLD_MAP_FRAME;
  const rawY = yTop - (point.y - pad) / k;
  let lat = (rawY * 180) / Math.PI;
  for (let i = 0; i < 32; i += 1) {
    const phi = (lat * Math.PI) / 180;
    const phi2 = phi * phi;
    const phi4 = phi2 * phi2;
    const y = phi * (1.007226 + phi2 * (0.015085 + phi4 * (-0.044475 + 0.028874 * phi2 - 0.005916 * phi4)));
    const h = 1e-6;
    const phiH = ((lat + h) * Math.PI) / 180;
    const phiH2 = phiH * phiH;
    const phiH4 = phiH2 * phiH2;
    const yH = phiH * (1.007226 + phiH2 * (0.015085 + phiH4 * (-0.044475 + 0.028874 * phiH2 - 0.005916 * phiH4)));
    const slope = (yH - y) / h;
    if (Math.abs(slope) < 1e-12) break;
    lat -= (y - rawY) / slope;
    if (Math.abs(y - rawY) < 1e-12) break;
  }
  return Math.max(-90, Math.min(90, lat));
}

// Convert a pointer delta (CSS pixels) to a viewBox-unit delta for panning.
// The scale follows the CURRENT window: viewBox units per rendered pixel is
// view.width / renderedWidth, so a drag tracks the finger at every zoom
// level. Both axes share the scale because the rendered SVG keeps the
// window's aspect ratio.
export function pixelToViewBox(deltaPx, view, renderedWidth) {
  if (!Number.isFinite(deltaPx?.x) || !Number.isFinite(deltaPx?.y) || !Number.isFinite(renderedWidth) || renderedWidth <= 0) return { x: 0, y: 0 };
  const scale = (view?.width ?? DEFAULT_BOUNDS.width) / renderedWidth;
  return { x: deltaPx.x * scale, y: deltaPx.y * scale };
}

// Keyboard pan step in viewBox units: 10% of the current span, so panning
// stays proportional at every zoom level.
export function keyboardPanStep(view) {
  const current = view ?? DEFAULT_BOUNDS;
  return { x: current.width * 0.1, y: current.height * 0.1 };
}

export { DEFAULT_BOUNDS };
// Screen-constant marker radius: convert a desired on-screen radius (CSS px)
// to viewBox units for the current window, so dots and strokes stay the same
// visual size at every zoom level. The scale is viewBox units per rendered
// pixel, the inverse of pixelToViewBox's direction.
export function screenRadius(radiusPx, view, renderedWidth) {
  if (!Number.isFinite(radiusPx) || radiusPx <= 0) return 0;
  const width = view?.width ?? DEFAULT_BOUNDS.width;
  const rw = Number.isFinite(renderedWidth) && renderedWidth > 0 ? renderedWidth : DEFAULT_BOUNDS.width;
  return (radiusPx * width) / rw;
}

// Screen-constant stroke width: same conversion as screenRadius, for strokes.
export function screenStroke(widthPx, view, renderedWidth) {
  return screenRadius(widthPx, view, renderedWidth);
}
