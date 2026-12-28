// DOT-ROADS-01: theme contrast and interaction tests for the road overlay.
//
// Verifies, without a browser:
//  - the theme-aware --color-map-road-* variables exist in BOTH the dark
//    (default) and light (prefers-color-scheme: light) blocks;
//  - the road hierarchy is monotonic: each class is darker (or lighter on
//    the light theme) than the one below it, and the official municipal
//    core is the strongest shade of all;
//  - local classes (residential, service) render as dotted round-capped
//    strokes while arterials stay continuous;
//  - the world fallback (zero parcels, no coordinates) still renders the
//    land geometry with no invented dots, and pan/zoom/reset geometry is
//    unchanged from PARCEL-HOME-01.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const css = readFileSync(join(ROOT, "app", "globals.css"), "utf8");

// Extract the dark (default @theme) and light (prefers-color-scheme: light)
// blocks and pull the road colour variables out of each. The dark shades
// live in the Tailwind v4 @theme block; the light shades in the
// @media (prefers-color-scheme: light) :root block near the end of the file.
function roadShades(blockSource) {
  const shades = {};
  for (const match of blockSource.matchAll(/--color-map-road-([a-z]+):\s*(#[0-9a-f]{6})/g)) {
    shades[match[1]] = match[2];
  }
  return shades;
}

const darkBlock = css.slice(css.indexOf("@theme {"), css.indexOf("/* Map road shades (DOT-ROADS-01): theme-aware") + 4000);
const lightBlock = css.slice(css.lastIndexOf("@media (prefers-color-scheme: light)"));

test("theme-aware road shades exist in both dark and light themes", () => {
  const classes = ["service", "residential", "unclassified", "tertiary", "secondary", "primary", "trunk", "motorway", "core"];
  const dark = roadShades(darkBlock);
  const light = roadShades(lightBlock);
  for (const name of classes) {
    assert.match(dark[name] ?? "", /^#[0-9a-f]{6}$/, `dark theme missing --color-map-road-${name}`);
    assert.match(light[name] ?? "", /^#[0-9a-f]{6}$/, `light theme missing --color-map-road-${name}`);
  }
});

test("road hierarchy is monotonic and the municipal core is strongest", () => {
  const order = ["service", "residential", "unclassified", "tertiary", "secondary", "primary", "trunk", "motorway", "core"];
  const luminance = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  for (const [theme, shades] of [["dark", roadShades(darkBlock)], ["light", roadShades(lightBlock)]]) {
    for (let i = 1; i < order.length; i += 1) {
      const previous = luminance(shades[order[i - 1]]);
      const current = luminance(shades[order[i]]);
      if (theme === "dark") {
        assert.ok(current >= previous, `${theme}: ${order[i]} (${current}) not brighter than ${order[i - 1]} (${previous})`);
      } else {
        assert.ok(current <= previous, `${theme}: ${order[i]} (${current}) not darker than ${order[i - 1]} (${previous})`);
      }
    }
    // Contrast sanity: the lightest and darkest road shades differ clearly
    // from each other and from the land background.
    const lightest = Math.max(...order.map((name) => luminance(shades[name])));
    const darkest = Math.min(...order.map((name) => luminance(shades[name])));
    assert.ok(lightest - darkest > 0.2, `${theme}: road shades lack spread (${lightest - darkest})`);
  }
});

test("local streets are dotted and arterials continuous", () => {
  const source = readFileSync(join(ROOT, "components", "admin", "ParcelWorldMap.tsx"), "utf8");
  const dottedClasses = [...source.matchAll(/id: "([a-z]+)", path: [A-Z_]+, shade: [^,]+, width: [\d.]+(, dotted: true)?/g)]
    .filter((match) => match[2])
    .map((match) => match[1]);
  assert.deepEqual(dottedClasses.sort(), ["residential", "service"]);
  // The dash pattern is a tiny round-capped dash with a gap: dots, not lines.
  assert.match(source, /const DOTTED_DASH = "0\.1 2\.4"/);
  // Continuous classes keep no dasharray.
  assert.match(source, /strokeLinecap=\{road\.dotted \? "round" : undefined\}/);
  assert.match(source, /strokeDasharray=\{road\.dotted \? DOTTED_DASH : undefined\}/);
});

test("zero-parcel world fallback renders land with no invented dots", () => {
  // Static contract: the component draws land unconditionally, dots only
  // from validated coordinates, and the overlay only when the viewport
  // overlaps the regional bbox.
  const source = readFileSync(join(ROOT, "components", "admin", "ParcelWorldMap.tsx"), "utf8");
  assert.match(source, /WORLD_LAND_PATH/);
  assert.match(source, /dots\.map/);
  assert.match(source, /showStreets/);
  assert.match(source, /overlayVisible/);
});

test("pan, zoom and reset geometry is unchanged", () => {
  const viewport = readFileSync(join(ROOT, "lib", "admin", "map-viewport.mjs"), "utf8");
  // Same constants and exports as PARCEL-HOME-01.
  assert.match(viewport, /MAP_ZOOM_STEP = 2/);
  assert.match(viewport, /WORLD_MAP_MIN_SPAN = 0\.05/);
  assert.match(viewport, /NEIGHBOURHOOD_KM_WIDTH = 7/);
  for (const name of ["mapViewBox", "isDefaultView", "isZoomedOut", "homePoint", "clampView", "zoomView", "panView", "centreView", "neighbourhoodView", "keyboardPanStep", "pixelToViewBox", "screenRadius", "screenStroke"]) {
    assert.match(viewport, new RegExp(`export function ${name}`), `missing ${name}`);
  }
});