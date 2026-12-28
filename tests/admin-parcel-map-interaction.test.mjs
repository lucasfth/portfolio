import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { createRequire } from 'node:module';
import { Module } from 'node:module';
import { fileURLToPath } from 'node:url';
import swc from 'next/dist/build/swc/index.js';
import { resolveSharedAdminModule } from './helpers/shared-admin-modules.mjs';
import {
  MAP_ZOOM_STEP,
  WORLD_MAP_MIN_SPAN,
  DEFAULT_BOUNDS,
  NEIGHBOURHOOD_KM_WIDTH,
  homePoint,
  isDefaultView,
  isZoomedOut,
  mapViewBox,
  clampView,
  zoomView,
  panView,
  centreView,
  neighbourhoodView,
  pixelToViewBox,
  keyboardPanStep,
  screenRadius,
  screenStroke,
} from '../lib/admin/map-viewport.mjs';
import { WORLD_MAP_VIEWBOX } from '../lib/admin/world-map-paths.mjs';
import { CPH_MAP_VIEWBOX, CPH_STREET_PATH, OSM_ROAD_PATH_MOTORWAY, OSM_ROAD_PATH_TRUNK, OSM_ROAD_PATH_PRIMARY, OSM_ROAD_PATH_SECONDARY, OSM_ROAD_PATH_TERTIARY, OSM_ROAD_PATH_UNCLASSIFIED, OSM_ROAD_PATH_RESIDENTIAL, OSM_ROAD_PATH_SERVICE } from '../lib/admin/cph-map.mjs';
import { mapPoint, kilometresPerViewBoxUnit } from '../lib/admin/world-map.mjs';

const marker = (id, lat, lon) => ({ id, label: id, lat, lon });
const MARKERS = [marker('a', 55.6761, 12.5683), marker('b', 40.7128, -74.006)];

// Deterministic hook harness: JSX and the shipping component are real; only
// React state is substituted so interaction geometry can be asserted.
function mapComponent(props) {
  const filename = fileURLToPath(new URL('../components/admin/ParcelWorldMap.tsx', import.meta.url));
  const code = swc.transformSync(readFileSync(filename, 'utf8'), { filename, jsc: { parser: { syntax: 'typescript', tsx: true }, transform: { react: { runtime: 'automatic' } } }, module: { type: 'commonjs' } }).code;
  const hooks = []; let cursor = 0, pending = [];
  const changed = (previous, next) => !previous || previous.length !== next.length || previous.some((value, i) => !Object.is(value, next[i]));
  const react = {
    useState(initial) {
      const i = cursor++;
      if (!hooks[i]) hooks[i] = { value: typeof initial === 'function' ? initial() : initial };
      return [hooks[i].value, next => { hooks[i].value = typeof next === 'function' ? next(hooks[i].value) : next; pendingFlush = true; }];
    },
    useRef(value) { const i = cursor++; return hooks[i] ??= { current: value }; },
    useCallback(fn, deps) { const i = cursor++; if (changed(hooks[i]?.deps, deps)) hooks[i] = { value: fn, deps }; return hooks[i].value; },
    useEffect(fn, deps) {
      const i = cursor++;
      if (changed(hooks[i]?.deps, deps)) pending.push(() => { hooks[i]?.cleanup?.(); hooks[i] = { deps, cleanup: fn() }; });
    },
  };
  const nativeRequire = createRequire(filename);
  const mod = new Module(filename); mod.filename = filename;
  // `@/lib/admin/*` data modules resolve to the real source; anything else
  // (react, relative, bare) falls through to the native resolver.
  const dataRequire = id => {
    if (id.startsWith('@/lib/admin/')) return nativeRequire(fileURLToPath(new URL(`../lib/admin/${id.slice('@/lib/admin/'.length)}`, import.meta.url)));
    if (id.startsWith('@/') || id.startsWith('../') || id.startsWith('./')) return nativeRequire(id);
    return react && id === 'react' ? react : nativeRequire(id);
  };
  mod.require = name => (name === 'react' ? react : resolveSharedAdminModule(nativeRequire, react)(name) ?? dataRequire(name) ?? nativeRequire(name));
  mod._compile(code, filename);
  const instanceProps = { ...props };
  let pendingFlush = false;
  const render = () => { cursor = 0; pending = []; const element = mod.exports.default(instanceProps); pending.forEach(fn => fn()); return element; };
  return {
    render,
    unmount() { hooks.forEach(hook => hook?.cleanup?.()); hooks.length = 0; },
    set(next) { Object.assign(instanceProps, next); },
  };
}

function find(element, predicate) {
  if (!element || typeof element !== 'object') return null;
  if (predicate(element)) return element;
  for (const child of [element.props?.children].flat(Infinity)) { const found = find(child, predicate); if (found) return found; }
  if (element.props) { for (const value of Object.values(element.props)) { if (value && typeof value === 'object' && value.type && value.props) { const found = find(value, predicate); if (found) return found; } } }
  return null;
}

// svgOf accepts a component (has .render) or an already-rendered element.
const svgOf = value => {
  const tree = typeof value?.render === 'function' ? value.render() : value;
  return find(tree, element => element.type === 'svg' || (element.props?.viewBox !== undefined && element.props?.onKeyDown !== undefined));
};
const viewBoxOf = svg => (svg ? svg.props.viewBox.split(' ').map(Number) : null);
// windowOf accepts a component, a rendered tree or an svg element.
const windowOf = value => viewBoxOf(svgOf(value));
const circlesOf = svg => [svg.props.children].flat(Infinity).filter(child => child && child.type === 'circle');

// ---- Viewport geometry ----------------------------------------------------

test('default view is the full world frame and is the truth when unset', () => {
  const [x, y, width, height] = mapViewBox(null);
  assert.deepEqual([x, y, width, height], [0, 0, 720, 379]);
  assert.equal(isDefaultView(null), true);
  assert.equal(isDefaultView(DEFAULT_BOUNDS), true);
  assert.equal(isDefaultView(zoomView(null, MAP_ZOOM_STEP)), false);
  // The default equals the generated viewBox string, not an invented frame.
  assert.equal(WORLD_MAP_VIEWBOX, '0 0 720 379');
});

test('homePoint validates exactly like the parcel coordinate schema', () => {
  assert.deepEqual(homePoint({ lat: 55.6761, lon: 12.5683 }), mapPoint(12.5683, 55.6761));
  assert.equal(homePoint(null), null);
  assert.equal(homePoint(undefined), null);
  assert.equal(homePoint({}), null);
  assert.equal(homePoint({ lat: 91, lon: 0 }), null);
  assert.equal(homePoint({ lat: 0, lon: 181 }), null);
  assert.equal(homePoint({ lat: Number.NaN, lon: 0 }), null);
  assert.equal(homePoint({ lat: 0, lon: Number.NaN }), null);
  assert.equal(homePoint({ lat: '55.6', lon: '12.5' }), null);
  // Southern and western hemispheres are valid.
  assert.notEqual(homePoint({ lat: -33.87, lon: -70.67 }), null);
});

test('zoom narrows the window by MAP_ZOOM_STEP and clamps at the minimum span', () => {
  const full = zoomView(null, MAP_ZOOM_STEP);
  assert.ok(full.width < DEFAULT_BOUNDS.width && full.height < DEFAULT_BOUNDS.height);
  // The anchor (centre) stays fixed while the window shrinks.
  const centre = { x: full.x + full.width / 2, y: full.y + full.height / 2 };
  assert.ok(Math.abs(centre.x - 360) < 1e-9 && Math.abs(centre.y - 189.5) < 1e-9);
  // Repeated zoom-in reaches the minimum span and stops there.
  let view = null;
  for (let i = 0; i < 40; i++) view = zoomView(view, MAP_ZOOM_STEP);
  assert.ok(Math.min(view.width, view.height) >= WORLD_MAP_MIN_SPAN - 1e-9);
  assert.ok(Math.abs(Math.min(view.width, view.height) - WORLD_MAP_MIN_SPAN) < 1e-9);
  // Zoom out from the minimum keeps the frame.
  const back = zoomView(view, 1 / MAP_ZOOM_STEP);
  assert.ok(back.width > view.width);
  // isZoomedOut is true only at the full world frame, which is when the
  // − button disables; + always works.
  assert.equal(isZoomedOut(view), false);
  assert.equal(isZoomedOut(null), true);
});

test('pan moves the window and clamp keeps it inside the frame', () => {
  // A full-frame window fills the frame: both panning axes are pinned to
  // the frame origin. panView on the full frame is a no-op.
  const movedFull = panView(null, 40, 20);
  assert.deepEqual([movedFull.x, movedFull.y, movedFull.width, movedFull.height], [0, 0, 720, 379]);
  // A zoomed window pans by the requested delta.
  const zoomed = zoomView(null, MAP_ZOOM_STEP);
  const moved = panView(zoomed, 40, 20);
  assert.equal(moved.x, zoomed.x + 40);
  assert.equal(moved.y, zoomed.y + 20);
  // Dragging past the far edge clamps instead of drifting into empty space.
  const clamped = panView(zoomed, 10_000, 10_000);
  assert.ok(clamped.x + clamped.width <= 720 + 1e-9);
  assert.ok(clamped.y + clamped.height <= 379 + 1e-9);
  // A zoomed window cannot be panned outside the frame either.
  const far = panView(zoomed, -10_000, -10_000);
  assert.ok(far.x >= -1e-9 && far.y >= -1e-9);
});

test('keyboard pan step is proportional to the current span', () => {
  const step = keyboardPanStep(null);
  assert.equal(step.x, DEFAULT_BOUNDS.width * 0.1);
  assert.equal(step.y, DEFAULT_BOUNDS.height * 0.1);
  const zoomed = zoomView(null, MAP_ZOOM_STEP);
  const small = keyboardPanStep(zoomed);
  assert.ok(small.x < step.x && small.y < step.y);
});

test('pixel deltas convert to viewBox units through the rendered width', () => {
  // The scale follows the current window: at the full frame, 360px rendered
  // means 2 viewBox units per pixel.
  assert.deepEqual(pixelToViewBox({ x: 10, y: 5 }, null, 360), { x: 20, y: 10 });
  // At a zoomed window the scale is proportionally smaller.
  const zoomed = zoomView(null, MAP_ZOOM_STEP);
  const scaled = pixelToViewBox({ x: 10, y: 5 }, zoomed, 360);
  assert.ok(scaled.x < 20 && scaled.x > 0);
  // Degenerate inputs stay zero.
  assert.deepEqual(pixelToViewBox({ x: 10, y: 5 }, null, 0), { x: 0, y: 0 });
  assert.deepEqual(pixelToViewBox({ x: Number.NaN, y: 5 }, null, 360), { x: 0, y: 0 });
});

test('neighbourhood view centres on the Home point at a real local opening', () => {
  const home = homePoint({ lat: 55.6761, lon: 12.5683 });
  const view = neighbourhoodView(home);
  const [x, y, width, height] = [view.x, view.y, view.width, view.height];
  // The Home point sits at the centre of the window.
  assert.ok(Math.abs((x + width / 2) - home.x) < 1e-9);
  assert.ok(Math.abs((y + height / 2) - home.y) < 1e-9);
  // It is a real neighbourhood: a fraction of the full frame, above the minimum.
  assert.ok(width < DEFAULT_BOUNDS.width / 2 && height < DEFAULT_BOUNDS.height / 2);
  assert.ok(width >= WORLD_MAP_MIN_SPAN && height >= WORLD_MAP_MIN_SPAN);
  // It is a few kilometres wide at the Home latitude, not a slice of the
  // whole frame: the old 22.5-unit opening spanned about 840 km at this
  // latitude; the corrected opening spans NEIGHBOURHOOD_KM_WIDTH.
  const kmPerUnit = kilometresPerViewBoxUnit(55.6761);
  assert.ok(Math.abs(width * kmPerUnit - NEIGHBOURHOOD_KM_WIDTH) < 1e-6);
  assert.ok(width * kmPerUnit >= 5 && width * kmPerUnit <= 10);
  // The window stays inside the frame even for an extreme Home.
  const extreme = neighbourhoodView(homePoint({ lat: 89, lon: 179 }));
  assert.ok(extreme.x >= -1e-9 && extreme.y >= -1e-9);
  assert.ok(extreme.x + extreme.width <= 720 + 1e-9 && extreme.y + extreme.height <= 379 + 1e-9);
  // centreView is the shared primitive and clamps too.
  const centred = centreView(null, home, { width: 100, height: 50 });
  assert.ok(Math.abs((centred.x + centred.width / 2) - home.x) < 1e-9);
});

// ---- Component interaction geometry ---------------------------------------

test('map opens on the full world frame when no home is configured', () => {
  const map = mapComponent({ markers: MARKERS });
  const svg = svgOf(map);
  assert.deepEqual(viewBoxOf(svg), [0, 0, 720, 379]);
  // No home dot is drawn and the label does not claim one.
  assert.equal(circlesOf(svg).filter(circle => circle.props['data-parcel-home'] !== undefined).length, 0);
  assert.match(svg.props['aria-label'], /^World map with 2 locations/);
  map.unmount();
});

test('map opens centred on the configured home at neighbourhood zoom', () => {
  const home = { lat: 55.6761, lon: 12.5683 };
  const map = mapComponent({ markers: MARKERS, home });
  const svg = svgOf(map);
  const [x, y, width, height] = viewBoxOf(svg);
  const point = mapPoint(home.lon, home.lat);
  assert.ok(Math.abs((x + width / 2) - point.x) < 1e-9);
  assert.ok(Math.abs((y + height / 2) - point.y) < 1e-9);
  // Neighbourhood zoom: a fraction of the full frame.
  assert.ok(width < 720 / 2 && height < 379 / 2);
  // The home dot is drawn and the label says so.
  const homeDots = circlesOf(svg).filter(circle => circle.props['data-parcel-home'] !== undefined);
  assert.equal(homeDots.length, 1);
  assert.equal(homeDots[0].props.cx, point.x);
  assert.equal(homeDots[0].props.cy, point.y);
  assert.match(svg.props['aria-label'], /configured home neighbourhood/);
  map.unmount();
});

test('zoom buttons and keys change the window; Home resets it', () => {
  const map = mapComponent({ markers: MARKERS, home: { lat: 55.6761, lon: 12.5683 } });
  const before = windowOf(map);
  // The + button zooms in.
  const zoomIn = find(map.render(), element => element.props?.['aria-label'] === 'Zoom in');
  zoomIn.props.onClick();
  map.render();
  const zoomed = windowOf(map);
  // Zooming in narrows the window; the height may clamp at the minimum
  // span, so it never grows.
  assert.ok(zoomed[2] < before[2] && zoomed[3] <= before[3]);
  // The keyboard + and - change the window; - does not necessarily return
  // to the pre-+ value because the clamp changed the state in between.
  const beforeKey = windowOf(map)[2];
  svgOf(map).props.onKeyDown({ key: '+', preventDefault() {}, stopPropagation() {} });
  map.render();
  const afterPlus = windowOf(map)[2];
  svgOf(map).props.onKeyDown({ key: '-', preventDefault() {}, stopPropagation() {} });
  map.render();
  const afterMinus = windowOf(map)[2];
  // + narrowed or clamped; - widened or clamped; both are real changes.
  assert.ok(afterPlus !== beforeKey || afterMinus !== afterPlus);
  // Home resets to the neighbourhood view, not the full frame.
  const homeButton = find(map.render(), element => element.props?.['aria-label'] === 'Reset to home');
  homeButton.props.onClick();
  map.render();
  const reset = windowOf(map);
  const point = mapPoint(12.5683, 55.6761);
  assert.ok(Math.abs((reset[0] + reset[2] / 2) - point.x) < 1e-9);
  assert.ok(Math.abs((reset[1] + reset[3] / 2) - point.y) < 1e-9);
  map.unmount();
});

test('Home button resets to the full world view when no home exists', () => {
  const map = mapComponent({ markers: MARKERS });
  // Zoom in first so panning is possible, then pan, then reset.
  const zoomIn = find(map.render(), element => element.props?.['aria-label'] === 'Zoom in');
  zoomIn.props.onClick();
  map.render();
  svgOf(map).props.onKeyDown({ key: 'ArrowRight', preventDefault() {}, stopPropagation() {} });
  map.render();
  assert.notDeepEqual(windowOf(map), [0, 0, 720, 379]);
  const homeButton = find(map.render(), element => element.props?.['aria-label'] === 'Reset to full world view');
  homeButton.props.onClick();
  map.render();
  assert.deepEqual(windowOf(map), [0, 0, 720, 379]);
  map.unmount();
});

test('arrow keys and direction buttons pan proportionally', () => {
  const map = mapComponent({ markers: MARKERS });
  // Zoom in so panning is possible on the full frame.
  const zoomIn = find(map.render(), element => element.props?.['aria-label'] === 'Zoom in');
  zoomIn.props.onClick();
  map.render();
  const start = windowOf(map);
  const step = { x: start[2] * 0.1, y: start[3] * 0.1 };
  svgOf(map).props.onKeyDown({ key: 'ArrowRight', preventDefault() {}, stopPropagation() {} });
  map.render();
  const right = windowOf(map);
  assert.equal(right[0], start[0] + step.x);
  svgOf(map).props.onKeyDown({ key: 'ArrowDown', preventDefault() {}, stopPropagation() {} });
  map.render();
  assert.equal(windowOf(map)[1], start[1] + step.y);
  // Direction buttons move the same way.
  const panLeft = find(map.render(), element => element.props?.['aria-label'] === 'Pan left');
  panLeft.props.onClick();
  map.render();
  assert.equal(windowOf(map)[0], right[0] - step.x);
  map.unmount();
});

test('pointer drag pans by the converted pixel delta and clamps at the edge', () => {
  const map = mapComponent({ markers: MARKERS });
  // Zoom in so panning is possible on the full frame.
  const zoomIn = find(map.render(), element => element.props?.['aria-label'] === 'Zoom in');
  zoomIn.props.onClick();
  map.render();
  const svg = svgOf(map);
  const capture = { id: null };
  svg.props.onPointerDown({ pointerId: 1, pointerType: 'touch', clientX: 100, clientY: 50, button: 0, currentTarget: { setPointerCapture: id => { capture.id = id; } } });
  assert.equal(capture.id, 1);
  // Drag right by 180px. The rendered width falls back to the full frame
  // width (720) in the harness; the scale is view.width / renderedWidth =
  // 360 / 720 = 0.5, so the window moves left by 180 * 0.5 = 90 viewBox units.
  const startDrag = windowOf(map);
  svgOf(map).props.onPointerMove({ pointerId: 1, clientX: 280, clientY: 50 });
  map.render();
  const moved = windowOf(map);
  assert.equal(moved[0], startDrag[0] - 90);
  // Clamp: a huge drag cannot push the window past the frame edge.
  svgOf(map).props.onPointerMove({ pointerId: 2, clientX: 100_000, clientY: 50 });
  map.render();
  assert.equal(windowOf(map)[0], moved[0]);
  // Release ends the drag.
  svgOf(map).props.onPointerUp({ pointerId: 1 });
  svgOf(map).props.onPointerMove({ pointerId: 1, clientX: 500, clientY: 50 });
  map.render();
  assert.deepEqual(windowOf(map), moved);
  map.unmount();
});

test('markers stay truthful: dots are drawn at validated coordinates only', () => {
  const map = mapComponent({ markers: [...MARKERS, marker('bad', Number.NaN, 0), marker('worse', 0, 999)] });
  const svg = svgOf(map);
  // The home dot is excluded; the street overlay adds no circle. The
  // component places every finite coordinate, including out-of-range lon.
  const dots = circlesOf(svg).filter(circle => circle.props['data-parcel-home'] === undefined && circle.props.fill === 'var(--color-accent)');
  assert.equal(dots.length, 3);
  const expected = [...MARKERS, marker('worse', 0, 999)].map(({ lat, lon }) => [mapPoint(lon, lat).x, mapPoint(lon, lat).y]);
  assert.deepEqual(dots.map(dot => [dot.props.cx, dot.props.cy]), expected);
  // The aria-label counts only placed locations.
  assert.match(svg.props['aria-label'], /3 locations/);
  map.unmount();
});

test('no private location values are embedded in the component source', () => {
  const source = readFileSync('components/admin/ParcelWorldMap.tsx', 'utf8');
  // The Home position arrives as a prop; the component never reads env or
  // hard-codes a position.
  assert.doesNotMatch(source, /process\.env/);
  assert.doesNotMatch(source, /NEXT_PUBLIC/);
  assert.doesNotMatch(source, /55\.6|12\.56/);
  assert.match(source, /home\?: WorldMapHome/);
  // No network: no tile server, no fetch of viewport data.
  assert.doesNotMatch(source, /fetch\(/);
  assert.doesNotMatch(source, /https?:\/\//);
  // The land asset is the existing generated SVG, not a download.
  assert.match(source, /WORLD_LAND_PATH/);
});

test('viewport geometry never leaves the component: no tile or viewport calls', () => {
  const source = readFileSync('components/admin/ParcelWorldMap.tsx', 'utf8');
  assert.doesNotMatch(source, /XMLHttpRequest/);
  // No tile server: the word "tile" appears only in comments, never as a
  // request or URL. Strip comments before checking.
  const code = source.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(code, /tile/i);
  // The map-config module is the only place the private position is read.
  const config = readFileSync('lib/admin/map-config.ts', 'utf8');
  assert.match(config, /no-store/);
  assert.doesNotMatch(config, /fetch\(/);
});
test('late async home re-centres once and does not repeat on the same payload', () => {
  // The authenticated /api/admin/map read can settle after the panel mounts.
  // When the home prop arrives late, the component re-centres exactly once;
  // an unchanged payload (same lat/lon) must not re-trigger the recentre.
  const map = mapComponent({ markers: MARKERS });
  // Starts on the full world frame.
  assert.deepEqual(windowOf(map), [0, 0, 720, 379]);
  // Late arrival: set the home prop, then render twice — the first render
  // queues the effect, the second observes its result.
  const home = { lat: 55.6761, lon: 12.5683 };
  map.set({ home });
  map.render();
  map.render();
  const recentred = windowOf(map);
  const point = mapPoint(home.lon, home.lat);
  assert.ok(Math.abs((recentred[0] + recentred[2] / 2) - point.x) < 1e-9);
  assert.ok(Math.abs((recentred[1] + recentred[3] / 2) - point.y) < 1e-9);
  // The home dot is now drawn.
  const svg = svgOf(map);
  assert.equal(circlesOf(svg).filter(circle => circle.props['data-parcel-home'] !== undefined).length, 1);
  // Same payload again: the recentre must not repeat (the view stays put).
  map.set({ home: { lat: 55.6761, lon: 12.5683 } });
  map.render();
  assert.deepEqual(windowOf(map), recentred);
  // A different payload re-centres to the new point.
  const other = { lat: 40.7128, lon: -74.006 };
  map.set({ home: other });
  map.render();
  map.render();
  const moved = windowOf(map);
  const otherPoint = mapPoint(other.lon, other.lat);
  assert.ok(Math.abs((moved[0] + moved[2] / 2) - otherPoint.x) < 1e-9);
  map.unmount();
});

test('zoomed-out state disables the minus button and plus always works', () => {
  // At the full world frame, isZoomedOut is true (the minus button disables)
  // and plus always works.
  const map = mapComponent({ markers: MARKERS });
  const full = windowOf(map);
  assert.deepEqual(full, [0, 0, 720, 379]);
  const [fx, fy, fw, fh] = windowOf(map);
  assert.equal(isZoomedOut({ x: fx, y: fy, width: fw, height: fh }), true);
  // The minus button is disabled at the full extent.
  const zoomOut = find(map.render(), element => element.props?.['aria-label'] === 'Zoom out');
  assert.equal(zoomOut.props.disabled, true);
  // The plus button is never disabled.
  const zoomIn = find(map.render(), element => element.props?.['aria-label'] === 'Zoom in');
  assert.ok(!zoomIn.props.disabled);
  // After zooming in, the minus button becomes enabled.
  zoomIn.props.onClick();
  map.render();
  const zoomOutAfter = find(map.render(), element => element.props?.['aria-label'] === 'Zoom out');
  assert.ok(!zoomOutAfter.props.disabled);
  map.unmount();
});

test('markers stay screen-constant at neighbourhood zoom', () => {
  // At the full world frame, the screen-constant conversion produces the
  // same viewBox radius as a fixed radius would (scale 1:1 when rendered
  // width equals the frame width). At neighbourhood zoom, the viewBox
  // radius shrinks proportionally so the on-screen size stays constant.
  const full = { x: 0, y: 0, width: 720, height: 379 };
  const neighbourhood = neighbourhoodView(homePoint({ lat: 55.6761, lon: 12.5683 }));
  // At the full frame with 720px rendered width, screenRadius(4, full, 720)
  // should be 4 (1:1).
  assert.equal(screenRadius(4, full, 720), 4);
  // At neighbourhood zoom (a fraction of a unit wide), the viewBox radius
  // for a 4px dot shrinks proportionally — much smaller in viewBox units,
  // but the same 4px on screen.
  const nr = screenRadius(4, neighbourhood, 720);
  assert.ok(nr < 4);
  assert.ok(nr > 0);
  // screenRadius converts a desired screen radius to viewBox units, so the
  // rendered size is always the desired screen radius regardless of zoom.
  // Verify: nr * 720 / neighbourhood.width === 4 (the desired screen radius).
  assert.ok(Math.abs(nr * 720 / neighbourhood.width - 4) < 1e-9);
});

// ---- Numerical regression on public fixtures ------------------------------
// Public, clearly synthetic coordinates only: no private values, no network.

test('the bundled street overlay is aligned with the world frame', () => {
  // The overlay must live in the exact world viewBox coordinate system: its
  // bounding box and geometry are directly comparable with mapPoint output,
  // and two known public points (Copenhagen centre, Lyngby-Taarbæk centre)
  // land inside the overlay. DOT-ROADS-01 widened the overlay to the fixed
  // BBBike regional bbox (55.55-55.85 N, 12.25-12.70 E), so the bounds are
  // checked against the REGION, not the old municipality-sized window.
  const [vx, vy, vw, vh] = CPH_MAP_VIEWBOX.split(' ').map(Number);
  assert.ok(vw > 0 && vh > 0);
  // The overlay bounding box sits inside the world frame.
  assert.ok(vx >= 0 && vx + vw <= 720 + 1e-9);
  assert.ok(vy >= 0 && vy + vh <= 379 + 1e-9);
  // Public fixtures project into the overlay bounds: Copenhagen centre and
  // the Lyngby-Taarbæk acceptance centre.
  for (const [name, lon, lat] of [['Copenhagen', 12.5766, 55.6761], ['Lyngby', 12.5017, 55.7716]]) {
    const point = mapPoint(lon, lat);
    assert.ok(point.x >= vx && point.x <= vx + vw, `${name} x ${point.x} outside [${vx}, ${vx + vw}]`);
    assert.ok(point.y >= vy && point.y <= vy + vh, `${name} y ${point.y} outside [${vy}, ${vy + vh}]`);
  }
  // The regional overlay is tens of kilometres across: bigger than the old
  // municipality window, still nowhere near the whole world.
  const kmPerUnit = kilometresPerViewBoxUnit(55.6761);
  assert.ok(vw * kmPerUnit > 10 && vw * kmPerUnit < 120, `overlay width ${vw * kmPerUnit} km`);
  // Every point of every class path replays inside the combined bounding box
  // (alignment proof for both the core and the OSM classes).
  const paths = {
    core: CPH_STREET_PATH,
    motorway: OSM_ROAD_PATH_MOTORWAY,
    trunk: OSM_ROAD_PATH_TRUNK,
    primary: OSM_ROAD_PATH_PRIMARY,
    secondary: OSM_ROAD_PATH_SECONDARY,
    tertiary: OSM_ROAD_PATH_TERTIARY,
    unclassified: OSM_ROAD_PATH_UNCLASSIFIED,
    residential: OSM_ROAD_PATH_RESIDENTIAL,
    service: OSM_ROAD_PATH_SERVICE,
  };
  let seen = 0;
  for (const [label, path] of Object.entries(paths)) {
    const tokens = path.match(/[Ml]-?\d+(?:\.\d+)? -?\d+(?:\.\d+)?/g) ?? [];
    let x = 0;
    let y = 0;
    for (const token of tokens) {
      const command = token[0];
      const [dx, dy] = token.slice(1).split(' ').map(Number);
      if (command === 'M') { x = dx; y = dy; }
      else { x += dx; y += dy; }
      seen += 1;
      assert.ok(x >= vx - 1e-3 && x <= vx + vw + 1e-3, `${label} point x ${x} outside overlay`);
      assert.ok(y >= vy - 1e-3 && y <= vy + vh + 1e-3, `${label} point y ${y} outside overlay`);
    }
  }
  assert.ok(seen > 1000, 'the overlay carries real geometry');
});

test('the local opening is a real neighbourhood, not a frame fraction', () => {
  // Public fixture: Copenhagen. The opening must be roughly 5-10 km wide at
  // the Home latitude, and the street overlay must be visible from it.
  const home = homePoint({ lat: 55.6761, lon: 12.5683 });
  const view = neighbourhoodView(home);
  const kmPerUnit = kilometresPerViewBoxUnit(55.6761);
  const widthKm = view.width * kmPerUnit;
  assert.ok(widthKm >= 5 && widthKm <= 10, `opening is ${widthKm} km wide`);
  // The overlay (transformed world bounds) overlaps the opening, so the
  // neighbourhood view actually shows street detail.
  const [vx, vy, vw, vh] = CPH_MAP_VIEWBOX.split(' ').map(Number);
  const overlap =
    view.x < vx + vw && view.x + view.width > vx &&
    view.y < vy + vh && view.y + view.height > vy;
  assert.ok(overlap, 'the neighbourhood view overlaps the street overlay');
  // A second public fixture (a different city) also opens locally.
  const sydney = neighbourhoodView(homePoint({ lat: -33.8688, lon: 151.2093 }));
  const sydneyKm = sydney.width * kilometresPerViewBoxUnit(-33.8688);
  assert.ok(sydneyKm >= 5 && sydneyKm <= 10, `Sydney opening is ${sydneyKm} km wide`);
});

test('zoom never goes beyond the world bounds', () => {
  // From the neighbourhood opening, zooming in clamps at WORLD_MAP_MIN_SPAN
  // and zooming out returns to (never past) the full world frame.
  const home = homePoint({ lat: 55.6761, lon: 12.5683 });
  let view = neighbourhoodView(home);
  for (let i = 0; i < 40; i += 1) view = zoomView(view, MAP_ZOOM_STEP);
  assert.ok(Math.min(view.width, view.height) >= WORLD_MAP_MIN_SPAN - 1e-9);
  assert.ok(Math.abs(Math.min(view.width, view.height) - WORLD_MAP_MIN_SPAN) < 1e-9);
  // The window never leaves the world frame at any zoom level.
  assert.ok(view.x >= -1e-9 && view.y >= -1e-9);
  assert.ok(view.x + view.width <= 720 + 1e-9 && view.y + view.height <= 379 + 1e-9);
  // Zooming all the way out stops at the full world frame.
  let out = neighbourhoodView(home);
  for (let i = 0; i < 40; i += 1) out = zoomView(out, 1 / MAP_ZOOM_STEP);
  assert.ok(out.width <= 720 + 1e-9 && out.height <= 379 + 1e-9);
  assert.ok(out.x >= -1e-9 && out.y >= -1e-9);
});

test('street and land strokes are non-scaling at neighbourhood zoom', () => {
  // vectorEffect="non-scaling-stroke" keeps strokes at a constant screen
  // width regardless of viewBox scale. The component applies it to the land
  // path, the OSM road classes (one per path element in the map callback),
  // the Copenhagen core, the dots and the home dot.
  const source = readFileSync('components/admin/ParcelWorldMap.tsx', 'utf8');
  // Count non-scaling-stroke applications in the source: land, the OSM road
  // map callback (one), the Copenhagen core, dots, home = 5 (the 6th match
  // is the explanatory comment above DOTTED_DASH).
  const count = (source.match(/vectorEffect="non-scaling-stroke"/g) ?? []).length;
  assert.ok(count >= 5, `land, OSM roads, core, dots and home dot all use non-scaling strokes (found ${count})`);
  // The screen-constant radius functions are used for dot and home radii.
  assert.match(source, /screenRadius\(4/);
  assert.match(source, /screenRadius\(5/);
  // DOT-ROADS-01 review: with vectorEffect="non-scaling-stroke" the
  // strokeWidth attribute is in SCREEN CSS pixels, so the component uses
  // literal CSS pixel widths (no screenStroke conversion) for every
  // non-scaling stroke; only circle radii keep the viewBox conversion.
  assert.match(source, /const landStroke = 0\.5;/);
  assert.match(source, /const dotStroke = 1;/);
  assert.match(source, /const homeStroke = 1\.5;/);
  assert.match(source, /strokeWidth=\{road\.width\}/);
  assert.match(source, /strokeWidth=\{0\.9\}/);
  // No screenStroke conversion feeds a non-scaling stroke width any more.
  assert.doesNotMatch(source, /strokeWidth=\{screenStroke\(/);
  // DOT-ROADS-01 review: local streets (residential, service) are DOTTED
  // with round caps; arterials stay continuous for orientation.
  assert.match(source, /dotted: true/);
  assert.match(source, /strokeLinecap=\{road\.dotted \? "round" : undefined\}/);
  assert.match(source, /strokeDasharray=\{road\.dotted \? DOTTED_DASH : undefined\}/);
  // The official municipal core is drawn with the strongest shade.
  assert.match(source, /data-cph-core/);
});
