// PARCEL-WORLD-01: the explicit requested world map inside Packages.
// Additive tests only: the optional carrier-scan coordinate schema, the
// static Natural Earth asset, the projection, and the component contracts.
// All fixtures are clearly synthetic.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire, Module } from "node:module";
import { fileURLToPath } from "node:url";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { parseHTML } from "linkedom";
import swc from "next/dist/build/swc/index.js";
import { resolveSharedAdminModule } from "./helpers/shared-admin-modules.mjs";
import { latestPackages } from "../lib/admin/packages.mjs";
import {
  WORLD_LAND_PATH,
  WORLD_MAP_FRAME,
  WORLD_MAP_VIEWBOX,
} from "../lib/admin/world-map-paths.mjs";
import {
  mapPoint,
  projectLonLat,
  worldMapAttribution,
  worldMapLegendText,
  worldMapNoLocationsText,
} from "../lib/admin/world-map.mjs";

// ---- Fixtures: clearly synthetic parcels and rows -------------------------

const synthParcel = (overrides = {}) => ({
  id: "synthetic-1",
  merchant: "Synthetic shop",
  carrier: "Synthetic carrier",
  status: "in_transit",
  tracking: "SYN12345678",
  eta: { from: "2026-11-02", to: "2026-11-04" },
  pickup: { place: "Synthetic shop", address: null, deadline: null },
  lastUpdate: "2026-11-01T06:00:00.000Z",
  ...overrides,
});

const synthRow = (parcels) => ({
  id: 1,
  night: "2026-11-01",
  kind: "packages",
  title: "Packages",
  summary: null,
  created_at: "2026-11-01T06:00:00.000Z",
  details: {
    schemaVersion: 1,
    generatedAt: "2026-11-01T06:00:00.000Z",
    sources: { mail: "ok", messages: "ok", reminders: "ok" },
    parcels,
  },
});

// ---- The optional, validated coordinate schema ----------------------------

test("coords: a valid synthetic coordinate survives latestPackages untouched", () => {
  const report = latestPackages([synthRow([synthParcel({ coords: { lat: 55.6761, lon: 12.5683 } })])]);
  assert.equal(report.parcels.length, 1);
  assert.deepEqual(report.parcels[0].coords, { lat: 55.6761, lon: 12.5683 });
});

test("coords: range boundaries are valid", () => {
  for (const coords of [
    { lat: 90, lon: 180 },
    { lat: -90, lon: -180 },
    { lat: 0, lon: 0 },
  ]) {
    const report = latestPackages([synthRow([synthParcel({ coords })])]);
    assert.deepEqual(report.parcels[0].coords, coords, JSON.stringify(coords));
  }
});

test("coords: absent, null and invalid coordinates read as null and never drop the parcel", () => {
  const invalid = [
    undefined, // absent entirely
    null,
    { lat: 91, lon: 0 }, // out of range
    { lat: 0, lon: 181 },
    { lat: -90.5, lon: 0 },
    { lat: "55.6", lon: "12.5" }, // strings, not numbers
    { lat: Number.NaN, lon: 12 },
    { lon: 12 }, // missing lat
    { lat: 55 }, // missing lon
    "not-a-coord",
    [],
    42,
  ];
  for (const coords of invalid) {
    const parcel = synthParcel(coords === undefined ? {} : { coords });
    const report = latestPackages([synthRow([parcel])]);
    assert.equal(report.parcels.length, 1, `parcel kept for ${JSON.stringify(coords)}`);
    assert.equal(report.parcels[0].coords, null, `coords null for ${JSON.stringify(coords)}`);
    assert.equal(report.droppedParcels, 0);
  }
});

test("coords: the panel's located list is exactly the parcels with validated coordinates", () => {
  // Mirrors what AdminPackages renders: dots only for validated coords.
  const report = latestPackages([
    synthRow([
      synthParcel({ id: "synthetic-a", coords: { lat: 10, lon: 20 } }),
      synthParcel({ id: "synthetic-b", coords: { lat: 200, lon: 20 } }), // invalid
      synthParcel({ id: "synthetic-c" }), // absent
    ]),
  ]);
  const located = report.parcels.filter((parcel) => parcel.coords !== null);
  assert.deepEqual(
    located.map((parcel) => parcel.id),
    ["synthetic-a"],
  );
});

// ---- The static Natural Earth asset ---------------------------------------

test("the generated land asset is a compact static path with a stated source", () => {
  assert.match(WORLD_MAP_VIEWBOX, /^0 0 \d+ \d+$/);
  assert.ok(WORLD_LAND_PATH.length > 10_000, "the land geometry is present");
  assert.ok(WORLD_LAND_PATH.startsWith("M"), "the path starts with a moveto");
  assert.ok(WORLD_LAND_PATH.includes("z"), "rings are closed");
  // One moveto and one close per ring; 110m carries 289 rings.
  const mCount = (WORLD_LAND_PATH.match(/M/g) ?? []).length;
  const zCount = (WORLD_LAND_PATH.match(/z/g) ?? []).length;
  assert.equal(mCount, 289);
  assert.equal(zCount, 289);
  // The asset must say where it came from, and it must never fetch anything.
  assert.match(worldMapAttribution, /Natural Earth/);
  assert.match(worldMapAttribution, /public domain/i);
  const asset = readFileSync("lib/admin/world-map-paths.mjs", "utf8");
  assert.match(asset, /naturalearthdata\.com/);
  assert.doesNotMatch(asset, /https?:\/\/(?!www\.naturalearthdata\.com)/, "no other URL is embedded");
});

test("every quantised point of the land path sits inside the viewBox", () => {
  const [, , , heightText] = WORLD_MAP_VIEWBOX.split(" ");
  const height = Number(heightText);
  const { x0, yTop, k, pad } = WORLD_MAP_FRAME;
  let x = 0;
  let y = 0;
  const tokens = WORLD_LAND_PATH.match(/[Ml]|-?\d+/g) ?? [];
  let command = "";
  for (const token of tokens) {
    if (token === "M") {
      command = "M";
      continue;
    }
    if (token === "l") {
      command = "l";
      continue;
    }
    const value = Number(token);
    if (command === "M") {
      // The first number after M is absolute x; the second absolute y.
      x = value;
      command = "y";
      continue;
    }
    if (command === "y") {
      y = value;
      command = "l";
      continue;
    }
    // Relative delta pair.
    if (command === "l") {
      x += value;
      command = "d";
      continue;
    }
    y += value;
    command = "l";
    assert.ok(x >= 0 && x <= 720, `x within width: ${x}`);
    assert.ok(y >= 0 && y <= height, `y within height: ${y}`);
    assert.ok(x >= pad - 1 && y >= pad - 1, "inside the pad");
  }
});

// ---- The projection --------------------------------------------------------

test("projectLonLat and mapPoint place known points correctly in the viewBox", () => {
  // Golden values: these pin the generated frame against the runtime
  // projection. If the asset and the helper drift apart, this fails.
  const copenhagen = mapPoint(12.5683, 55.6761);
  assert.ok(Math.abs(copenhagen.x - 381.1) < 0.5, `copenhagen x ${copenhagen.x}`);
  assert.ok(Math.abs(copenhagen.y - 59.0) < 0.5, `copenhagen y ${copenhagen.y}`);

  const sydney = mapPoint(151.2093, -33.8688);
  assert.ok(sydney.x > copenhagen.x, "Sydney is east of Copenhagen");
  assert.ok(sydney.y > copenhagen.y, "Sydney is south of Copenhagen in SVG coordinates");

  // Equator/prime meridian: north of the equator means a smaller SVG y.
  const north = mapPoint(0, 10);
  const south = mapPoint(0, -10);
  assert.ok(north.y < south.y);

  // Extreme corners stay within the viewBox.
  for (const [lon, lat] of [
    [-180, 90],
    [180, 90],
    [-180, -90],
    [180, -90],
  ]) {
    const point = mapPoint(lon, lat);
    assert.ok(point.x >= 0 && point.x <= 720, `x for ${lon},${lat}: ${point.x}`);
    assert.ok(point.y >= 0 && point.y <= 379, `y for ${lon},${lat}: ${point.y}`);
  }

  // The raw projection matches the Natural Earth v1 polynomial at a known
  // point (independent of the frame): lambda*0.8707-ish at the equator.
  const [rawX] = projectLonLat(180, 0);
  assert.ok(Math.abs(rawX - Math.PI * 0.8707) < 1e-9);
});

test("land and water sanity: central Europe is land, the South Atlantic is water", () => {
  // Decodes the generated path and runs a ray-casting point-in-polygon
  // check, so projection and geometry are proven against each other.
  const rings = [];
  for (const segment of WORLD_LAND_PATH.split("z")) {
    const nums = (segment.match(/-?\d+/g) ?? []).map(Number);
    if (!nums.length) continue;
    const points = [[nums[0], nums[1]]];
    for (let i = 1; i < nums.length / 2; i += 1) {
      const [px, py] = points[points.length - 1];
      points.push([px + nums[2 * i], py + nums[2 * i + 1]]);
    }
    rings.push(points);
  }
  const inside = (point) => {
    let hit = false;
    for (const ring of rings) {
      let prev = ring[ring.length - 1];
      for (const cur of ring) {
        if ((cur[1] > point.y) !== (prev[1] > point.y)) {
          const xInt = cur[0] + ((point.y - cur[1]) / (prev[1] - cur[1])) * (prev[0] - cur[0]);
          if (point.x < xInt) hit = !hit;
        }
        prev = cur;
      }
    }
    return hit;
  };
  assert.ok(inside(mapPoint(10, 50)), "central Europe is land");
  assert.ok(inside(mapPoint(9, 56)), "Denmark (Jutland) is land");
  assert.ok(!inside(mapPoint(-10, -30)), "South Atlantic is water");
  assert.ok(!inside(mapPoint(-140, 0)), "Pacific is water");
});

// ---- Wording: no invented positions, no GPS implication --------------------

test("the no-location and legend wording says what it is and invents nothing", () => {
  assert.match(worldMapNoLocationsText, /carrier scan/i);
  assert.match(worldMapNoLocationsText, /coordinates/i);
  assert.doesNotMatch(worldMapNoLocationsText, /GPS|live|real-?time|route/i);
  assert.match(worldMapLegendText, /carrier scan/i);
  assert.doesNotMatch(worldMapLegendText, /GPS|live|real-?time/i);
  // The map never implies a path between dots.
  assert.doesNotMatch(worldMapLegendText, /route|path between|between dots/i);
});

// ---- Component contracts ---------------------------------------------------

test("AdminPackages renders the map inside the panel with the stated states", () => {
  const source = readFileSync("components/AdminPackages.tsx", "utf8");
  assert.match(source, /ParcelWorldMap/);
  assert.match(source, /worldMapNoLocationsText/);
  assert.match(source, /worldMapLegendText/);
  assert.match(source, /worldMapAttribution/);
  // Dots come from validated coordinates only.
  assert.match(source, /parcel\.coords/);
  // The map renders even with zero parcels: it is not inside the
  // report.parcels.length branch.
  const mapAt = source.indexOf("<ParcelWorldMapSection report={report} home={home} />");
  const emptyAt = source.indexOf("No parcels right now.");
  assert.ok(mapAt >= 0 && emptyAt >= 0);
  assert.ok(mapAt < emptyAt, "the map section precedes the empty-state branch");
  // Existing status and privacy behaviour is untouched.
  assert.match(source, /No parcels right now\./);
  assert.match(source, /packagesDropText/);
});

test("ParcelWorldMap is a static inline SVG: theme variables, no network, no routes", () => {
  const source = readFileSync("components/admin/ParcelWorldMap.tsx", "utf8");
  // Theme responsive: fills and strokes come from the site's CSS variables.
  assert.match(source, /var\(--color-muted\)/);
  assert.match(source, /var\(--color-border\)/);
  assert.match(source, /var\(--color-accent\)/);
  assert.match(source, /var\(--color-background\)/);
  // Static: the geometry is imported, never fetched or computed at runtime.
  assert.match(source, /WORLD_LAND_PATH/);
  assert.doesNotMatch(source, /fetch\(|XMLHttpRequest|https?:\/\//);
  // No routes: dots are circles only; no connecting lines or polylines.
  assert.match(source, /<circle/);
  assert.doesNotMatch(source, /<polyline|<line\b|stroke-dasharray/);
  // No GPS implication in the accessible name.
  assert.match(source, /carrier scans/);
  assert.doesNotMatch(source, /GPS|real-?time/i);
  // Non-finite coordinates are skipped, never rendered as NaN.
  assert.match(source, /Number\.isFinite/);
});

test("the world-map helpers never fetch and carry no credentials", () => {
  for (const file of ["lib/admin/world-map.mjs", "lib/admin/world-map-paths.mjs"]) {
    const source = readFileSync(file, "utf8");
    assert.doesNotMatch(source, /fetch\(/);
    assert.doesNotMatch(source, /localStorage|sessionStorage|token|password/i);
  }
});

// ---- Rendered through the real component pipeline --------------------------
// The actual AdminPackages is compiled with swc and rendered to static
// markup, the same harness the other admin component tests use. This is the
// consumer-visible proof: the map markup, the dots and the no-location state
// come out of the shipping component, not a simulation of it.

function loadAdminPackages() {
  const file = fileURLToPath(new URL("../components/AdminPackages.tsx", import.meta.url));
  const req = createRequire(file);
  // `@/lib/admin/*.mjs` data modules stay with this mapping; shared `@/`
  // components (including ParcelWorldMap) resolve through the helper, whose
  // nested data-module imports also route through `data`.
  const data = (id) =>
    id.startsWith("@/lib/admin/") && id.endsWith(".mjs") ? req(`../lib/admin/${id.split("/").at(-1)}`) : undefined;
  const mod = new Module(file);
  mod.filename = file;
  mod.require = (id) =>
    data(id) ?? resolveSharedAdminModule(req, null, data)(id) ?? (id.startsWith("@/") ? {} : req(id));
  mod._compile(
    swc.transformSync(readFileSync(file, "utf8"), {
      filename: file,
      jsc: { parser: { syntax: "typescript", tsx: true }, transform: { react: { runtime: "automatic" } } },
      module: { type: "commonjs" },
    }).code,
    file,
  );
  return mod.exports.default;
}

const renderPackages = (report) =>
  parseHTML(renderToStaticMarkup(React.createElement(loadAdminPackages(), { report }))).document;

test("map and credits do not depend on a successful parcel scan", () => {
  const doc = renderPackages(null);
  assert.ok(doc.querySelector('svg[role="img"]'), 'missing map while waiting for reports');
  assert.ok(doc.documentElement.textContent.includes(worldMapAttribution));
  assert.doesNotMatch(doc.documentElement.textContent, /No parcels right now/);
  assert.equal(doc.querySelectorAll('circle').length, 0);
});

test("rendered AdminPackages shows the map with dots at projected positions when coordinates exist", () => {
  const report = latestPackages([
    synthRow([
      synthParcel({ id: "synthetic-a", coords: { lat: 55.6761, lon: 12.5683 } }),
      synthParcel({ id: "synthetic-b", coords: { lat: -33.8688, lon: 151.2093 } }),
      synthParcel({ id: "synthetic-c", coords: { lat: 400, lon: 0 } }), // invalid: no dot
    ]),
  ]);
  const doc = renderPackages(report);
  const svg = doc.querySelector("svg");
  assert.ok(svg, "the map renders inside Packages");
  assert.equal(svg.getAttribute("viewBox"), WORLD_MAP_VIEWBOX);
  // The land geometry is the static asset, inline.
  const land = svg.querySelector("path");
  assert.ok(land);
  assert.equal(land.getAttribute("d"), WORLD_LAND_PATH);
  assert.equal(land.getAttribute("fill"), "var(--color-muted)");
  assert.equal(land.getAttribute("stroke"), "var(--color-border)");
  // One dot per validated coordinate, at the projected position, with the
  // One dot per validated coordinate, at the projected position, with the
  // parcel name as its accessible title. The invalid coordinate adds none.
  const circles = [...svg.querySelectorAll("circle")];
  assert.equal(circles.length, 2);
  const expectedA = mapPoint(12.5683, 55.6761);
  const expectedB = mapPoint(151.2093, -33.8688);
  assert.ok(Math.abs(Number(circles[0].getAttribute("cx")) - expectedA.x) < 0.01);
  assert.ok(Math.abs(Number(circles[0].getAttribute("cy")) - expectedA.y) < 0.01);
  assert.ok(Math.abs(Number(circles[1].getAttribute("cx")) - expectedB.x) < 0.01);
  assert.ok(Math.abs(Number(circles[1].getAttribute("cy")) - expectedB.y) < 0.01);
  // The street overlay adds titles of its own (one per OSM road class plus
  // the municipal core); the dot titles are the parcel names, in document
  // order after the overlay. The invalid coordinate adds none.
  const overlayTitles = new Set([
    "Copenhagen street centrelines (Copenhagen Open Data, CC BY)",
    ...["service", "residential", "unclassified", "tertiary", "secondary", "primary", "trunk", "motorway"].map((name) => `OSM ${name} roads (© OpenStreetMap contributors, ODbL)`),
  ]);
  const titles = [...svg.querySelectorAll("title")].map((node) => node.textContent).filter((title) => !overlayTitles.has(title));
  assert.deepEqual(titles, ["Synthetic shop", "Synthetic shop"]);
  // Legend and attribution are stated; the no-location text is not.
  const text = doc.documentElement.textContent;
  assert.ok(text.includes(worldMapLegendText));
  assert.ok(text.includes(worldMapAttribution));
  assert.ok(!text.includes(worldMapNoLocationsText));
  // The parcel list itself is untouched by the map.
  assert.match(text, /On the way/);
  assert.match(text, /Synthetic shop/);
});

test("rendered AdminPackages shows the map with a stated no-location state at zero parcels", () => {
  // A healthy zero-parcel report: the map still renders (land only), the
  // no-location state is said in words, and nothing is invented.
  const report = latestPackages([synthRow([])]);
  assert.equal(report.parcels.length, 0);
  const doc = renderPackages(report);
  const svg = doc.querySelector("svg");
  assert.ok(svg, "the map renders even with zero parcels");
  assert.equal(svg.querySelector("path").getAttribute("d"), WORLD_LAND_PATH);
  assert.equal(svg.querySelectorAll("circle").length, 0, "no dots are invented");
  const text = doc.documentElement.textContent;
  assert.ok(text.includes(worldMapNoLocationsText));
  assert.ok(text.includes(worldMapAttribution));
  assert.ok(!text.includes(worldMapLegendText));
  assert.match(text, /No parcels right now\./);
});

test("rendered AdminPackages keeps source and drop wording alongside the map", () => {
  const row = synthRow([
    synthParcel({ id: "synthetic-d", merchant: null, carrier: null, status: "announced", tracking: null, eta: null, pickup: null }),
    { id: "unreadable" }, // dropped: not a valid parcel
  ]);
  row.details.sources.messages = "unavailable";
  const report = latestPackages([row]);
  const doc = renderPackages(report);
  const text = doc.documentElement.textContent;
  assert.ok(doc.querySelector("svg"), "the map renders with partial sources");
  assert.match(text, /messages source was unavailable/);
  assert.match(text, /1 parcel could not be read/);
  assert.match(text, /No delivery date yet/);
  assert.ok(text.includes(worldMapNoLocationsText), "no coordinates means the no-location state");
});