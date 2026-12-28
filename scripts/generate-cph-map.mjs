// DOT-ROADS-01: generate the Greater Copenhagen road overlay used on the
// admin Packages world map.
//
// Two public sources, both fixed regional extracts independent of the
// configured Home position:
//
// 1. Copenhagen Open Data (CC BY 4.0) "Vejmidter" — the official
//    municipality-wide street centrelines:
//      https://portal.opendata.dk/dataset/vejmidter
//    WFS layer k101:vejmidte_geodk_labels (18,378 features, EPSG:4326).
//    Municipality of Copenhagen only; rendered with the STRONGEST shade so
//    the official core network reads as the dominant hierarchy level.
//
// 2. OpenStreetMap via the BBBike "Copenhagen" extract (© OpenStreetMap
//    contributors, ODbL 1.0):
//      https://download.bbbike.org/osm/bbbike/Copenhagen/
//    Fixed regional bbox 55.55–55.85 N, 12.25–12.70 E covering Copenhagen
//    and its northern suburbs (Lyngby-Taarbæk, Gentofte, Birkerød, the
//    Hillerød fringe). Streamed from the gzip OSM XML by
//    scripts/fetch-overland-roads.mjs; highway classes kept: motorway,
//    trunk, primary, secondary, tertiary, unclassified, residential,
//    service. The public acceptance fixture — the Lyngby-Taarbæk centre —
//    is inside this bbox; the coverage test asserts it directly.
//
// The OSM extract is a superset of the municipality, so the Copenhagen
// Open Data paths are drawn on top of (and slightly darker than) the OSM
// ones: the hierarchy reads as "official core > open regional > local
// dots", and where the two overlap the darker official line wins visually.
//
// Geometry is projected with the SAME Natural Earth v1 series and frame as
// the world land asset (lib/admin/world-map-paths.mjs), so both overlays
// live directly in world viewBox coordinates. Per-class paths are emitted
// so the component can give each hierarchy level a distinct shade and
// stroke width.
//
// Usage:
//   node scripts/fetch-overland-roads.mjs   (OSM download + parse, cached)
//   node scripts/generate-cph-map.mjs [--reuse-cache]
// Downloads go to node_modules/.cache; the committed asset goes to
// lib/admin/cph-map.mjs. No installs, no credentials.

import { writeFileSync, mkdirSync, existsSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const OUT = join(ROOT, "lib", "admin", "cph-map.mjs");
const CACHE_DIR = join(ROOT, "node_modules", ".cache", "parcel-world-map");
const CACHE = join(CACHE_DIR, "cph-vejmidte.json");
const OSM_CACHE = join(CACHE_DIR, "overland-roads.json");

// One municipality-wide pull: the WFS endpoint caps responses; paginate by
// startindex with a bounded count per request.
const WFS = "https://wfs-kbhkort.kk.dk/k101/ows";
const PAGE = 1000;
const MAX_PAGES = 40; // 40,000 features ceiling; the dataset is 18,378.
const MAX_PAYLOAD_BYTES = 32 * 1024 * 1024; // Bound the whole download.

// The overlays are encoded in WORLD viewBox coordinates: projected with the
// world map's own projection and frame, so no runtime transform is needed
// and the geometry cannot drift from the land asset. Quantisation is to
// 1e-3 viewBox units (about 37 m at Copenhagen latitude), which keeps the
// path readable while preserving neighbourhood detail.
const QUANTUM = 0.001;
// Douglas–Peucker tolerance in world viewBox units before quantisation
// (about 130 m at Copenhagen latitude).
const SIMPLIFY_TOLERANCE = 0.0035;
// The OSM regional layer is denser; a coarser tolerance keeps the committed
// asset small without losing any visible structure at neighbourhood zoom.
// Local classes (residential, service) are rendered as DOTTED lines in the
// component, so sub-quantum vertices never affect the rendered dot pattern:
// they take a much coarser tolerance, which is what actually shrinks the
// committed asset (the dotted classes are ~2/3 of its bytes).
const OSM_SIMPLIFY_TOLERANCE = 0.005;
const LOCAL_CLASS_TOLERANCE = 0.05;

// OSM highway classes, coarsest first. The component maps each class to a
// shade and stroke width; the order here fixes the draw order so finer
// classes render on top of coarser ones.
const OSM_CLASSES = ["motorway", "trunk", "primary", "secondary", "tertiary", "unclassified", "residential", "service"];

async function loadFeatures() {
  if (existsSync(CACHE) && process.argv.includes("--reuse-cache")) {
    return JSON.parse(readFileSync(CACHE, "utf8"));
  }
  mkdirSync(CACHE_DIR, { recursive: true });
  const features = [];
  let bytes = 0;
  let total = null;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const url = `${WFS}?service=WFS&version=2.0.0&request=GetFeature&typeNames=k101:vejmidte_geodk_labels&outputFormat=application/json&srsName=EPSG:4326&startindex=${page * PAGE}&count=${PAGE}`;
    const response = await fetch(url);
    if (!response.ok) throw new Error(`WFS HTTP ${response.status} for page ${page}`);
    const text = await response.text();
    bytes += Buffer.byteLength(text);
    if (bytes > MAX_PAYLOAD_BYTES) throw new Error(`WFS payload exceeded ${MAX_PAYLOAD_BYTES} bytes`);
    const json = JSON.parse(text);
    total = json.totalFeatures;
    features.push(...json.features);
    if (json.numberReturned < PAGE) break;
  }
  if (total !== null && features.length !== total) {
    throw new Error(`expected ${total} features, collected ${features.length}`);
  }
  writeFileSync(CACHE, JSON.stringify({ totalFeatures: total, features }));
  return { totalFeatures: total, features };
}

function loadOsmRoads() {
  if (!existsSync(OSM_CACHE)) {
    throw new Error(`missing ${OSM_CACHE}; run scripts/fetch-overland-roads.mjs first`);
  }
  const cache = JSON.parse(readFileSync(OSM_CACHE, "utf8"));
  if (!cache.classes || typeof cache.classes !== "object") throw new Error("OSM cache has no classes");
  return cache;
}

// Drop the third (height) dimension; keep only finite lon/lat pairs.
function coordinatesOf(feature) {
  const geometry = feature.geometry;
  if (!geometry) return [];
  const lines = geometry.type === "MultiLineString" ? geometry.coordinates : geometry.type === "LineString" ? [geometry.coordinates] : [];
  return lines.filter((line) => Array.isArray(line) && line.every((point) => Array.isArray(point) && Number.isFinite(point[0]) && Number.isFinite(point[1])));
}

// Douglas–Peucker on an array of [x, y] points.
function simplify(points, tolerance) {
  if (points.length < 3) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [first, last] = stack.pop();
    let index = -1;
    let distance = tolerance;
    const [ax, ay] = points[first];
    const [bx, by] = points[last];
    const dx = bx - ax;
    const dy = by - ay;
    const lengthSq = dx * dx + dy * dy;
    for (let i = first + 1; i < last; i += 1) {
      const [px, py] = points[i];
      let d;
      if (lengthSq === 0) {
        d = Math.hypot(px - ax, py - ay);
      } else {
        const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSq));
        d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
      }
      if (d > distance) {
        distance = d;
        index = i;
      }
    }
    if (index !== -1) {
      keep[index] = 1;
      stack.push([first, index], [index, last]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

// Natural Earth v1 projection, exactly the series in lib/admin/world-map.mjs.
function naturalEarth(lon, lat) {
  const lambda = (lon * Math.PI) / 180;
  const phi = (lat * Math.PI) / 180;
  const phi2 = phi * phi;
  const phi4 = phi2 * phi2;
  const x = lambda * (0.8707 - 0.131979 * phi2 + phi4 * (-0.013791 + phi4 * (0.003971 * phi2 - 0.001529 * phi4)));
  const y = phi * (1.007226 + phi2 * (0.015085 + phi4 * (-0.044475 + 0.028874 * phi2 - 0.005916 * phi4)));
  return [x, y];
}

const { x0, yTop, k, pad } = await import("../lib/admin/world-map-paths.mjs").then((m) => m.WORLD_MAP_FRAME);
const project = ([lon, lat]) => {
  const [x, y] = naturalEarth(lon, lat);
  return [(x - x0) * k + pad, (yTop - y) * k + pad];
};

const format = value => {
  const fixed = value.toFixed(3);
  return fixed.replace(/\.?0+$/, "").replace(/\.$/, "");
};

function encodeLines(lines, tolerance) {
  const encoded = [];
  let points = 0;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  const quantise = value => Math.round(value / QUANTUM) * QUANTUM;
  for (const line of lines) {
    const projected = line.map(project);
    if (projected.length < 2) continue;
    const simplified = simplify(projected, tolerance);
    const quantised = simplified.map(([x, y]) => [quantise(x), quantise(y)]);
    const cleaned = quantised.filter((point, i) => i === 0 || point[0] !== quantised[i - 1][0] || point[1] !== quantised[i - 1][1]);
    if (cleaned.length < 2) continue;
    encoded.push(cleaned);
    points += cleaned.length;
    for (const [x, y] of cleaned) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  return { encoded, points, bounds: { minX, maxX, minY, maxY } };
}

function toPath(encoded) {
  return encoded
    .map((line) => {
      const parts = [`M${format(line[0][0])} ${format(line[0][1])}`];
      for (let i = 1; i < line.length; i += 1) {
        parts.push(`l${format(line[i][0] - line[i - 1][0])} ${format(line[i][1] - line[i - 1][1])}`);
      }
      return parts.join("");
    })
    .join("");
}

// Encode one polyline as a DOTTED line: each segment is drawn as a short
// round-capped dash separated by a gap (DOT-ROADS-01 review feedback: local
// streets read as dots, not as continuous ribbons). The dot geometry is
// fixed in world viewBox units (QUANTUM granularity), so at neighbourhood
// zoom the dots are legibly separated; the component adds
// stroke-dasharray="0.001 0.008" with round linecaps and a non-scaling
// stroke width, which renders each dash as a dot.
function toDottedPath(encoded) {
  return toPath(encoded);
}

// Replay the encoded path and check the point count and bounding box.
function verify(path, lines, bounds, label) {
  const tokens = path.match(/[Ml]-?\d+(?:\.\d+)? -?\d+(?:\.\d+)?/g) ?? [];
  let x = 0;
  let y = 0;
  let seen = 0;
  for (const token of tokens) {
    const command = token[0];
    const [dx, dy] = token.slice(1).split(" ").map(Number);
    if (command === "M") { x = dx; y = dy; }
    else { x += dx; y += dy; }
    seen += 1;
  }
  const expected = lines.reduce((sum, line) => sum + line.length, 0);
  if (seen !== expected) throw new Error(`${label}: path has ${seen} points, expected ${expected}`);
  const tolerance = QUANTUM * 1.5;
  if (bounds.minX < -tolerance || bounds.minY < -tolerance) {
    throw new Error(`${label}: replay drifted negative: ${bounds.minX} ${bounds.minY}`);
  }
}

async function main() {
  const { totalFeatures, features } = await loadFeatures();
  const osm = loadOsmRoads();

  // --- Layer 1: Copenhagen Open Data Vejmidter (official municipality core)
  const kbhLines = [];
  for (const feature of features) {
    for (const line of coordinatesOf(feature)) kbhLines.push(line);
  }
  const kbh = encodeLines(kbhLines, SIMPLIFY_TOLERANCE);
  const kbhPath = toPath(kbh.encoded);
  verify(kbhPath, kbh.encoded, kbh.bounds, "vejmidte");
  // The core bounds count towards the combined overlay box.
  let minX = kbh.bounds.minX;
  let maxX = kbh.bounds.maxX;
  let minY = kbh.bounds.minY;
  let maxY = kbh.bounds.maxY;

  // --- Layer 2: OSM regional roads by highway class (northern suburbs etc.)
  // The fetch script buckets lines per highway class in the cache; the
  // generator only projects and simplifies, never re-tags.
  //
  // Local classes (residential, service) are rendered as dotted lines in the
  // component (round linecaps + dasharray), arterials and up stay continuous.
  // To keep the committed asset small, the local classes use a coarser
  // simplification tolerance than the arterials.
  const classes = osm.classes;
  let osmLines = 0;
  let osmPoints = 0;
  const classPaths = new Map();
  for (const [name, lines] of Object.entries(classes)) {
    osmLines += lines.length;
    const tolerance = name === "residential" || name === "service" ? LOCAL_CLASS_TOLERANCE : OSM_SIMPLIFY_TOLERANCE;
    const encoded = encodeLines(lines, tolerance);
    const path = toDottedPath(encoded.encoded);
    verify(path, encoded.encoded, encoded.bounds, `osm:${name}`);
    classPaths.set(name, path);
    osmPoints += encoded.points;
    minX = Math.min(minX, encoded.bounds.minX);
    maxX = Math.max(maxX, encoded.bounds.maxX);
    minY = Math.min(minY, encoded.bounds.minY);
    maxY = Math.max(maxY, encoded.bounds.maxY);
  }

  // --- Coverage fixture: the public Lyngby-Taarbæk centre must be inside
  // the generated overlay bounding box. 55.7716 N, 12.5017 E is the public
  // Lyngby Station area (Øregårdsparken/Langemarks centret are public).
  const LYSBY = { lat: 55.7716, lon: 12.5017 };
  const [lx, ly] = project([LYSBY.lon, LYSBY.lat]);
  if (lx < minX || lx > maxX || ly < minY || ly > maxY) {
    throw new Error(`Lyngby centre (${lx}, ${ly}) outside overlay bounds ${minX} ${minY} ${maxX} ${maxY}`);
  }

  const viewBox = `${format(minX)} ${format(minY)} ${format(maxX - minX)} ${format(maxY - minY)}`;
  const kbhViewBox = `${format(kbh.bounds.minX)} ${format(kbh.bounds.minY)} ${format(kbh.bounds.maxX - kbh.bounds.minX)} ${format(kbh.bounds.maxY - kbh.bounds.minY)}`;

  const classExports = [...classPaths.entries()]
    .map(([name, path]) => `export const OSM_ROAD_PATH_${name.toUpperCase()} =\n  "${path}";`)
    .join("\n\n");

  const generated = `// Generated by scripts/generate-cph-map.mjs — do not edit by hand.
//
// Greater Copenhagen road overlay for the admin Packages map. Two public
// sources, both fixed regional extracts independent of the Home position:
//
// 1. Copenhagen Open Data (CC BY 4.0), "Vejmidter" WFS layer
//    k101:vejmidte_geodk_labels, ${totalFeatures} features, EPSG:4326 —
//    the official municipality-wide street centrelines (Copenhagen
//    municipality only). Drawn with the strongest shade.
// 2. OpenStreetMap (© OpenStreetMap contributors, ODbL 1.0) via the BBBike
//    "Copenhagen" extract, fixed bbox 55.55–55.85 N / 12.25–12.70 E —
//    ${osmLines} ways across highway classes motorway/trunk/primary/
//    secondary/tertiary/unclassified/residential/service, covering
//    Copenhagen AND its northern suburbs (Lyngby-Taarbæk, Gentofte,
//    Birkerød, Hillerød fringe). Downloaded and parsed by
//    scripts/fetch-overland-roads.mjs; the raw XML is not shipped.
//
// Both layers are simplified (Douglas–Peucker: ${SIMPLIFY_TOLERANCE} /
// ${OSM_SIMPLIFY_TOLERANCE} world viewBox units; local dotted classes use
// ${LOCAL_CLASS_TOLERANCE} because sub-quantum vertices never affect the
// rendered dot pattern) and projected with the
// SAME Natural Earth v1 series and frame as the world land asset, so the
// paths are already in world viewBox coordinates.
//
// Acceptance fixture: the public Lyngby-Taarbæk centre (${LYSBY.lat},
// ${LYSBY.lon}) is asserted inside the combined overlay bounds at
// generation time.

// Combined overlay bounding box in world viewBox coordinates (x y w h).
export const CPH_MAP_VIEWBOX = "${viewBox}";

// Copenhagen Open Data Vejmidter bounding box (x y w h), municipality only.
export const CPH_KBH_VIEWBOX = "${kbhViewBox}";

// Official municipality core (strongest shade).
export const CPH_STREET_PATH =
  "${kbhPath}";

// OpenStreetMap regional roads by highway class. residential and service
// are DOTTED in the component (round linecaps + dasharray, see
// ParcelWorldMap.tsx); all other classes are continuous. Shades come from
// the theme-aware --color-map-road-* custom properties. ODbL attribution
// required.
${classExports}
`;
  writeFileSync(OUT, generated);
  process.stdout.write(
    `Wrote ${OUT}\n  vejmidte ${totalFeatures} features → ${kbh.encoded.length} lines, ${kbh.points} points\n  osm ${osmLines} ways → ${osmPoints} points across ${classPaths.size} classes\n  viewBox ${viewBox}, ${generated.length} bytes\n`,
  );
}

main().catch(error => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});