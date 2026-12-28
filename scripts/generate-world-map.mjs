#!/usr/bin/env node
// Regenerates lib/admin/world-map-paths.mjs — the static land geometry for
// the Packages world map — from the official Natural Earth dataset.
//
//   node scripts/generate-world-map.mjs [--input <path>]
//
// Source data: "Natural Earth" v4 download, 1:110m scale admin-0 countries
// (ne_110m_admin_0_countries), public domain — https://www.naturalearthdata.com
// Official vector repository copy of that dataset:
//   https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_110m_admin_0_countries.geojson
// Without --input the file is cached under node_modules/.cache and downloaded
// once (development-time network only; the shipped app never fetches).
//
// The projection below duplicates projectLonLat() in lib/admin/world-map.mjs
// (Natural Earth v1, as in d3-geo naturalEarth1Raw) so this script can run
// before the generated asset exists. Keep the two in register: a golden test
// in tests/admin-packages-world-map.test.mjs pins mapPoint() against the
// generated frame.

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = resolve(ROOT, "lib/admin/world-map-paths.mjs");
const DATASET_URL =
  "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_110m_admin_0_countries.geojson";
const CACHE = resolve(ROOT, "node_modules/.cache/parcel-world-map/ne_110m_admin_0_countries.geojson");

// ViewBox fitted to the projected geometry: fixed width, integer quantisation,
// small pad so the coastline is never clipped at the frame edge.
const WIDTH = 720;
const PAD = 6;

function project(lon, lat) {
  const lambda = (lon * Math.PI) / 180;
  const phi = (lat * Math.PI) / 180;
  const phi2 = phi * phi;
  const phi4 = phi2 * phi2;
  const x = lambda * (0.8707 - 0.131979 * phi2 + phi4 * (-0.013791 + phi4 * (0.003971 * phi2 - 0.001529 * phi4)));
  const y = phi * (1.007226 + phi2 * (0.015085 + phi4 * (-0.044475 + 0.028874 * phi2 - 0.005916 * phi4)));
  return [x, y];
}

function argInput() {
  const argv = process.argv.slice(2);
  const i = argv.indexOf("--input");
  if (i >= 0 && argv[i + 1]) return resolve(argv[i + 1]);
  return null;
}

async function loadGeojson() {
  const explicit = argInput();
  if (explicit) return readFileSync(explicit, "utf8");
  try {
    return readFileSync(CACHE, "utf8");
  } catch {
    process.stderr.write(`Downloading ${DATASET_URL}\n`);
    const response = await fetch(DATASET_URL);
    if (!response.ok) throw new Error(`download failed: ${response.status}`);
    const text = await response.text();
    mkdirSync(dirname(CACHE), { recursive: true });
    writeFileSync(CACHE, text);
    process.stderr.write(`Cached ${CACHE}\n`);
    return text;
  }
}

// All rings of every feature, projected and quantised. The GeoJSON rings are
// closed (first point repeated); the repeat is dropped because "z" closes.
function collectRings(geojson) {
  const rings = [];
  for (const feature of geojson.features) {
    const geometry = feature.geometry;
    const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
    for (const polygon of polygons) {
      for (const ring of polygon) {
        const open = ring.slice(0, -1);
        if (open.length < 2) continue;
        rings.push(open.map(([lon, lat]) => project(lon, lat)));
      }
    }
  }
  return rings;
}

// Compact path data: absolute "M" per ring, then relative "l" chains of
// integer deltas (a sign acts as its own separator). The raw projection y
// grows northward while SVG y grows downward, so y is measured against
// yTop. Quantising first keeps the deltas exact, so replaying the path
// reproduces the quantised points.
function encodeRing(points, x0, yTop, k) {
  const q = points.map(([x, y]) => [Math.round((x - x0) * k + PAD), Math.round((yTop - y) * k + PAD)]);
  let d = `M${q[0][0]} ${q[0][1]}`;
  for (let i = 1; i < q.length; i += 1) {
    const dx = q[i][0] - q[i - 1][0];
    const dy = q[i][1] - q[i - 1][1];
    d += `l${dx}${dy < 0 ? "" : " "}${dy}`;
  }
  return `${d}z`;
}

function verify(d, rings, x0, yTop, k, height) {
  // Every quantised point must sit inside the viewBox.
  for (const ring of rings) {
    for (const [x, y] of ring) {
      const qx = (x - x0) * k + PAD;
      const qy = (yTop - y) * k + PAD;
      if (qx < 0 || qx > WIDTH || qy < PAD - 1 || qy > height) throw new Error(`point outside viewBox: ${qx} ${qy}`);
    }
  }
  // The encoded data must contain one "M" and one "z" per ring.
  const mCount = (d.match(/M/g) ?? []).length;
  const zCount = (d.match(/z/g) ?? []).length;
  if (mCount !== rings.length || zCount !== rings.length) {
    throw new Error(`ring count mismatch: ${mCount} M, ${zCount} z, expected ${rings.length}`);
  }
  // Replay: reconstruct absolute points from the encoded string and compare
  // against the quantised source points.
  let expected = 0;
  for (const ring of rings) expected += ring.length;
  const numbers = d.match(/-?\d+/g) ?? [];
  // Per ring: 2 numbers for M, 2 per delta pair. Total numbers must equal
  // 2*rings + 2*sum(points-1) = 2*expected.
  if (numbers.length !== 2 * expected) {
    throw new Error(`number count mismatch: ${numbers.length} vs ${2 * expected}`);
  }
  // Structured replay: split on "z" and walk each ring's absolute start and
  // relative deltas.
  const ringStrings = d.split("z").filter(Boolean);
  if (ringStrings.length !== rings.length) throw new Error("ring split mismatch");
  for (let r = 0; r < rings.length; r += 1) {
    const nums = (ringStrings[r].match(/-?\d+/g) ?? []).map(Number);
    let px = nums[0];
    let py = nums[1];
    if (px !== Math.round((rings[r][0][0] - x0) * k + PAD) || py !== Math.round((yTop - rings[r][0][1]) * k + PAD)) {
      throw new Error(`ring ${r} start mismatch`);
    }
    const source = rings[r].map(([x, y]) => [Math.round((x - x0) * k + PAD), Math.round((yTop - y) * k + PAD)]);
    for (let i = 1; i < nums.length / 2; i += 1) {
      px += nums[2 * i];
      py += nums[2 * i + 1];
      if (px !== source[i][0] || py !== source[i][1]) {
        throw new Error(`ring ${r} point ${i} mismatch: ${px} ${py} vs ${source[i][0]} ${source[i][1]}`);
      }
    }
    if (nums.length / 2 !== source.length) throw new Error(`ring ${r} length mismatch`);
  }
}

async function main() {
  const text = await loadGeojson();
  const geojson = JSON.parse(text);
  const rings = collectRings(geojson);

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const ring of rings) {
    for (const [x, y] of ring) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  const k = (WIDTH - 2 * PAD) / (maxX - minX);
  const height = Math.ceil((maxY - minY) * k) + 2 * PAD;
  const x0 = minX;
  const yTop = maxY;

  const path = rings.map((ring) => encodeRing(ring, x0, yTop, k)).join(" ");
  verify(path, rings, x0, yTop, k, height);

  const sha256 = createHash("sha256").update(text).digest("hex");
  const generated = `// Generated by scripts/generate-world-map.mjs — do not edit by hand.
//
// Land geometry for the Packages world map, from the official Natural Earth
// dataset (public domain, https://www.naturalearthdata.com): file
// ne_110m_admin_0_countries.geojson, 1:110m scale, sha256 ${sha256}.
// Projected with Natural Earth v1 (lib/admin/world-map.mjs), fitted to the
// viewBox below and quantised to integer viewBox units.

export const WORLD_MAP_VIEWBOX = "0 0 ${WIDTH} ${height}";

// Raw-projected to viewBox transform: x' = (x - x0) * k + pad; y is flipped
// for SVG's downward axis: y' = (yTop - y) * k + pad.
export const WORLD_MAP_FRAME = { x0: ${x0}, yTop: ${yTop}, k: ${k}, pad: ${PAD} };

// One path holding every country ring (289 rings at 110m). Exterior rings
// wind one way and holes the other, so the default nonzero fill rule keeps
// holes open; no fill-rule override is needed.
export const WORLD_LAND_PATH =
  "${path}";
`;
  writeFileSync(OUT, generated);
  const points = rings.reduce((sum, ring) => sum + ring.length, 0);
  process.stdout.write(
    `Wrote ${OUT}\n  features ${geojson.features.length}, rings ${rings.length}, points ${points}\n  viewBox 0 0 ${WIDTH} ${height}, ${generated.length} bytes\n`,
  );
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});