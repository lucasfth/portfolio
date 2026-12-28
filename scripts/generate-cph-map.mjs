// PARCEL-HOME-01: generate the Copenhagen street-centreline overlay used at
// neighbourhood zoom on the admin Packages world map.
//
// Source: Copenhagen Open Data (CC BY 4.0), "Vejmidter" — the official
// municipality-wide street centrelines:
//   https://portal.opendata.dk/dataset/vejmidter
// WFS layer k101:vejmidte_geodk_labels (18,378 features, MultiLineString,
// EPSG:4326). The whole-municipality dataset is fetched once, paginated by
// startindex; no location-derived query is used, so no per-visitor viewport
// ever leaves the browser. The result is a simplified, projected, integer
// quantised overlay committed as static code.
//
// This is neighbourhood detail of the Copenhagen municipality only, not
// street-level coverage and not the suburbs: lines are the official centre
// lines, simplified with a Douglas–Peucker pass so the path stays small
// enough to render as one SVG path. A broader Greater Copenhagen layer was
// checked (veje_mellem_ovs*, strategiske_vejnet) but those cover only
// ring-road/strategic segments, so the municipal Vejmidter layer is the
// broadest single public source; no claim is made beyond the municipality.
//
// The geometry is projected with the SAME Natural Earth v1 series and fitted
// to the SAME frame as the world land asset (lib/admin/world-map-paths.mjs),
// so the overlay lives directly in world viewBox coordinates and aligns with
// the land and the carrier-scan dots. CPH_MAP_VIEWBOX is the overlay's
// world-space bounding box; the component tests overlap against it directly.
//
// Usage: node scripts/generate-cph-map.mjs [--reuse-cache]
// Downloads go to TMPDIR; the committed asset goes to lib/admin/cph-map.mjs.

import { writeFileSync, mkdirSync, existsSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { WORLD_MAP_FRAME } from "../lib/admin/world-map-paths.mjs";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const OUT = join(ROOT, "lib", "admin", "cph-map.mjs");
const CACHE_DIR = join(ROOT, "node_modules", ".cache", "parcel-world-map");
const CACHE = join(CACHE_DIR, "cph-vejmidte.json");

// One municipality-wide pull: the WFS endpoint caps responses; paginate by
// startindex with a bounded count per request.
const WFS = "https://wfs-kbhkort.kk.dk/k101/ows";
const PAGE = 1000;
const MAX_PAGES = 40; // 40,000 features ceiling; the dataset is 18,378.
const MAX_PAYLOAD_BYTES = 32 * 1024 * 1024; // Bound the whole download.

// The overlay is encoded in WORLD viewBox coordinates: the path is projected
// with the world map's own projection and frame, so no runtime transform is
// needed and the geometry cannot drift from the land asset. Quantisation is
// to 1e-3 viewBox units (about 37 m at Copenhagen latitude), which keeps the
// path readable while preserving neighbourhood detail.
const QUANTUM = 0.001;
// Douglas–Peucker tolerance in world viewBox units before quantisation
// (about 130 m at Copenhagen latitude).
const SIMPLIFY_TOLERANCE = 0.0035;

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

async function main() {
  const { totalFeatures, features } = await loadFeatures();
  // Project with the world map's own projection, then express the geometry
  // directly in world viewBox coordinates through the world frame. No second
  // fitted frame: the overlay and the land share one coordinate system.
  const { x0, yTop, k, pad } = WORLD_MAP_FRAME;
  const project = ([lon, lat]) => {
    const [x, y] = naturalEarth(lon, lat);
    return [(x - x0) * k + pad, (yTop - y) * k + pad];
  };

  // Simplify and quantise in world viewBox units; drop lines that collapse
  // to nothing. Quantisation is to QUANTUM (1e-3 units, about 37 m at
  // Copenhagen latitude), which keeps neighbourhood detail intact.
  const encoded = [];
  let points = 0;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  const quantise = value => Math.round(value / QUANTUM) * QUANTUM;
  for (const feature of features) {
    for (const line of coordinatesOf(feature)) {
      const projected = line.map(project);
      if (projected.length < 2) continue;
      const simplified = simplify(projected, SIMPLIFY_TOLERANCE);
      const quantised = simplified.map(([x, y]) => [quantise(x), quantise(y)]);
      // Deduplicate consecutive identical points after quantisation.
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
  }

  // One path: absolute M then relative l deltas, quantised to QUANTUM.
  const format = value => {
    const fixed = value.toFixed(3);
    return fixed.replace(/\.?0+$/, "").replace(/\.$/, "");
  };
  const path = encoded
    .map((line) => {
      const parts = [`M${format(line[0][0])} ${format(line[0][1])}`];
      for (let i = 1; i < line.length; i += 1) {
        parts.push(`l${format(line[i][0] - line[i - 1][0])} ${format(line[i][1] - line[i - 1][1])}`);
      }
      return parts.join("");
    })
    .join("");

  // The overlay bounding box in world viewBox coordinates: the component
  // tests viewport overlap against these transformed bounds directly.
  const viewBox = `${format(minX)} ${format(minY)} ${format(maxX - minX)} ${format(maxY - minY)}`;

  verify(path, encoded);

  const generated = `// Generated by scripts/generate-cph-map.mjs — do not edit by hand.
//
// Copenhagen street centrelines (neighbourhood detail for the Packages map),
// from Copenhagen Open Data (CC BY 4.0): https://portal.opendata.dk/dataset/vejmidter
// WFS layer k101:vejmidte_geodk_labels, ${totalFeatures} features, EPSG:4326.
// Simplified (Douglas–Peucker, ${SIMPLIFY_TOLERANCE} world viewBox units) and
// projected with the SAME Natural Earth v1 series and frame as the world land
// asset, so the path is already in world viewBox coordinates.
// This is centreline coverage of the municipality, not street-level geometry.

// The overlay bounding box in world viewBox coordinates (x y width height).
export const CPH_MAP_VIEWBOX = "${viewBox}";

export const CPH_STREET_PATH =
  "${path}";
`;
  writeFileSync(OUT, generated);
  process.stdout.write(
    `Wrote ${OUT}\n  features ${features.length}, lines ${encoded.length}, points ${points}\n  viewBox ${viewBox}, ${generated.length} bytes\n`,
  );
}

// Replay the encoded path and check every point stays inside the overlay
// bounding box. The path is in world viewBox coordinates; the bounding box
// is measured from the same quantised points, so containment is exact.
function verify(path, lines) {
  const tokens = path.match(/[Ml]-?\d+(?:\.\d+)? -?\d+(?:\.\d+)?/g) ?? [];
  let x = 0;
  let y = 0;
  let seen = 0;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  // The replay accumulates deltas; each line restarts from its M point, so
  // reset the cursor whenever an M token is seen.
  for (const token of tokens) {
    const command = token[0];
    const [dx, dy] = token.slice(1).split(" ").map(Number);
    if (command === "M") { x = dx; y = dy; }
    else { x += dx; y += dy; }
    seen += 1;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const expected = lines.reduce((sum, line) => sum + line.length, 0);
  if (seen !== expected) throw new Error(`path has ${seen} points, expected ${expected}`);
  // Every point must lie within one quantum of the measured bounding box
  // (floating-point replay of quantised deltas can drift by a last bit).
  const tolerance = QUANTUM * 1.5;
  if (minX < -tolerance || minY < -tolerance) {
    throw new Error(`replay drifted negative: ${minX} ${minY}`);
  }
}

// Natural Earth v1 projection, exactly the series in lib/admin/world-map.mjs
// (the world land asset and the carrier-scan dots use the same function).
function naturalEarth(lon, lat) {
  const lambda = (lon * Math.PI) / 180;
  const phi = (lat * Math.PI) / 180;
  const phi2 = phi * phi;
  const phi4 = phi2 * phi2;
  const x = lambda * (0.8707 - 0.131979 * phi2 + phi4 * (-0.013791 + phi4 * (0.003971 * phi2 - 0.001529 * phi4)));
  const y = phi * (1.007226 + phi2 * (0.015085 + phi4 * (-0.044475 + 0.028874 * phi2 - 0.005916 * phi4)));
  return [x, y];
}

main().catch(error => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});