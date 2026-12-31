// DOT-ROADS-01: deterministic real-render proof in Chromium (Playwright,
// cached browser — no install). This is the final candidate probe: it
// builds a small static page that imports the REAL ParcelWorldMap component
// and the app CSS, mounts it with public fixtures (Lyngby-Taarbæk centre as
// home, plus two synthetic scan dots), and in Chromium:
//
//  - screenshots the map at desktop (840) and narrow (390) widths;
//  - measures the rendered stroke widths and dash pattern of the dotted
//    local-street layers (must be visible CSS pixels, not ~0.001 px);
//  - exercises Zoom In, Pan Right and Home reset through real clicks.
//
// The component is bundled with esbuild from the same node_modules the app
// uses, so this proves the shipped component code, not a copy. Public
// fixtures only: no private Home, no live tiles, no geocoder, no secrets.
//
// Usage: node scripts/verify-map-render.mjs [outdir]
// Exit code 0 only when every check passes.

import { build } from "esbuild";
import postcss from "postcss";
import tailwind from "@tailwindcss/postcss";
import { chromium } from "playwright";
import { mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const OUT = join(ROOT, ".next", "parcel-map-proof");
const ENTRY = join(OUT, "map-entry.tsx");
const BUNDLE = join(OUT, "map-bundle.js");

// Public fixtures only.
const LYSBY = { lat: 55.7716, lon: 12.5017 };
const CPH = { lat: 55.6761, lon: 12.5766 };

const entrySource = `
import React from "react";
import { createRoot } from "react-dom/client";
import ParcelWorldMap from "@/components/admin/ParcelWorldMap";

const LYSBY = { lat: 55.7716, lon: 12.5017 };
const markers = [
  { id: "fixture-a", label: "Public fixture A (Lyngby centre)", lat: 55.7716, lon: 12.5017 },
  { id: "fixture-b", label: "Public fixture B (Copenhagen centre)", lat: 55.6761, lon: 12.5766 },
];

const root = createRoot(document.getElementById("root"));
root.render(React.createElement(ParcelWorldMap, { markers, home: LYSBY }));
`;

async function main() {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(ENTRY, entrySource);

  // Bundle the real component with the app's own React and path alias.
  await build({
    entryPoints: [ENTRY],
    bundle: true,
    outfile: BUNDLE,
    format: "iife",
    jsx: "automatic",
    loader: { ".css": "text" },
    alias: { "@": ROOT },
    define: { "process.env.NODE_ENV": '"production"' },
    logLevel: "silent",
  });

  const from = join(ROOT, "app", "globals.css");
  const { css } = await postcss([tailwind()]).process(readFileSync(from, "utf8"), { from });
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>DOT-ROADS-01 render proof</title>
<style>${css}</style>
</head>
<body>
<div id="root"></div>
<script src="./map-bundle.js"></script>
</body>
</html>`;
  writeFileSync(join(OUT, "index.html"), html);

  const browser = await chromium.launch();
  try {
    await verify(browser);
  } finally {
    await browser.close();
  }
}

async function verify(browser) {
  const results = [];
  const check = (name, fn) => {
    try { fn(); results.push({ name, ok: true }); }
    catch (error) { results.push({ name, ok: false, error: String(error.message ?? error) }); }
  };

  for (const [label, width, height] of [["desktop", 840, 900], ["narrow", 390, 844], ["compact", 320, 700]]) {
    const page = await browser.newPage({ viewport: { width, height }, colorScheme: label === "narrow" ? "light" : "dark" });
    await page.goto(`file://${join(OUT, "index.html")}`, { waitUntil: "load" });
    await page.waitForSelector("svg");
    await page.waitForTimeout(300);

    // Measure rendered geometry of the real component.
    const geometry = await page.evaluate(() => {
      const svg = document.querySelector("svg");
      const streets = svg.querySelector("[data-cph-streets]");
      const layers = streets ? [...streets.querySelectorAll("[data-osm-road]")].map((path) => {
        const computed = getComputedStyle(path);
        return {
          id: path.getAttribute("data-osm-road"),
          strokeWidth: computed.strokeWidth,
          dasharray: computed.strokeDasharray,
          linecap: computed.strokeLinecap,
          vectorEffect: path.getAttribute("vector-effect"),
        };
      }) : [];
      const dots = [...svg.querySelectorAll("circle")].map((circle) => ({
        r: circle.getAttribute("r"),
        home: circle.getAttribute("data-parcel-home") !== null,
      }));
      return {
        viewBox: svg.getAttribute("viewBox"),
        width: svg.getBoundingClientRect().width,
        streetCount: layers.length,
        layers,
        dots,
        homeDots: dots.filter((d) => d.home).length,
      };
    });

    // Checks against the measured, computed (not source) geometry.
    check(`${label}: overlay renders`, () => {
      assert.equal(geometry.streetCount, 8, "eight OSM road classes render");
      assert.ok(geometry.homeDots === 1, "exactly one home dot");
    });
    check(`${label}: dotted local streets are visible CSS-pixel strokes`, () => {
      for (const id of ["residential", "service"]) {
        const layer = geometry.layers.find((l) => l.id === id);
        assert.ok(layer, `${id} layer present`);
        const widthPx = parseFloat(layer.strokeWidth);
        assert.ok(widthPx >= 0.3 && widthPx <= 3, `${id} stroke width ${layer.strokeWidth} not a visible CSS px value`);
        assert.match(layer.dasharray, /^[\d.]+px,? [\d.]+px$/, `${id} dasharray ${layer.dasharray} is a rendered dash pattern`);
        const [dash, gap] = layer.dasharray.split(/,? /).map(parseFloat);
        assert.ok(gap > dash, `${id} gap ${gap} exceeds dash ${dash}`);
        assert.equal(layer.linecap, "round", `${id} round linecaps`);
      }
    });
    check(`${label}: arterials are continuous`, () => {
      for (const id of ["motorway", "trunk", "primary", "secondary", "tertiary", "unclassified"]) {
        const layer = geometry.layers.find((l) => l.id === id);
        assert.ok(layer, `${id} layer present`);
        assert.ok(layer.dasharray === "none" || layer.dasharray === "", `${id} has no dash pattern`);
        const widthPx = parseFloat(layer.strokeWidth);
        assert.ok(widthPx >= 0.3, `${id} stroke width ${layer.strokeWidth} visible`);
      }
    });
    check(`${label}: non-scaling strokes on all overlay layers`, () => {
      for (const layer of geometry.layers) {
        assert.equal(layer.vectorEffect, "non-scaling-stroke", `${layer.id} vector-effect`);
      }
    });

    await page.screenshot({ path: join(OUT, `map-${label}.png`) });

    check(`${label}: map fills its panel`, () => assert.ok(geometry.width >= width - 2, `map only ${geometry.width}px across`));
    {
      // Interaction proof on the real component: zoom in, pan right, reset.
      const before = await page.evaluate(() => document.querySelector("svg").getAttribute("viewBox"));
      const svg = page.locator("svg");
      const box = await svg.boundingBox();
      const readView = () => svg.evaluate(el => [el.viewBox.baseVal.x, el.viewBox.baseVal.y, el.viewBox.baseVal.width, el.viewBox.baseVal.height]);
      assert.equal(await svg.locator("[data-cph-water]").count(), 1);
      const initial = await readView();
      const x = Math.floor(box.x + box.width * 0.3);
      const y = Math.floor(box.y + box.height * 0.6);
      const underCursor = () => svg.evaluate((el, [x, y]) => {
        const p = new DOMPoint(x, y).matrixTransform(el.getScreenCTM().inverse());
        return [p.x, p.y];
      }, [x, y]);
      await page.mouse.move(x, y);
      const point = await underCursor();
      await page.mouse.wheel(0, -100);
      await page.waitForTimeout(300);
      const closer = await readView();
      assert.ok(closer[2] < initial[2], "wheel zooms in");
      const anchored = await underCursor();
      assert.ok(point.every((n, i) => Math.abs(n - anchored[i]) < closer[2] / width));
      results.push({ name: `${label}: wheel zoom anchored at cursor`, ok: true });
      await page.mouse.down();
      await page.mouse.move(x + 45, y - 25, { steps: 5 });
      assert.deepEqual(await readView(), closer, "short drags composite without redrawing the map");
      assert.notEqual(await svg.evaluate(el => el.parentElement.style.transform), "");
      await page.mouse.up();
      await page.waitForTimeout(150);
      const moved = await readView();
      const scale = width / moved[2];
      assert.ok(Math.abs((closer[0] - moved[0]) * scale - 45) < 1);
      assert.ok(Math.abs((moved[1] - closer[1]) * scale - 25) < 1);
      await page.mouse.move(x, y);
      await page.waitForTimeout(100);
      assert.deepEqual(await readView(), moved);
      results.push({ name: `${label}: mouse drag and release`, ok: true });
      const plus = page.getByRole("button", { name: "Zoom in" });
      for (let i = 0; i < 10 && await plus.isEnabled(); i++) await plus.click();
      assert.ok(await plus.isDisabled());
      assert.equal((await svg.boundingBox()).height, box.height);
      const limit = await readView();
      await page.mouse.move(x, y);
      await page.mouse.wheel(0, -500);
      await page.waitForTimeout(150);
      assert.deepEqual(await readView(), limit);
      await page.mouse.wheel(0, 100);
      await page.waitForTimeout(300);
      assert.ok((await readView())[2] > limit[2]);
      results.push({ name: `${label}: stable zoom limit and reverse wheel`, ok: true });
      await page.click('button[aria-label="Reset to home"]');
      await page.click('button[aria-label="Zoom in"]');
      await page.waitForTimeout(150);
      const zoomed = await page.evaluate(() => document.querySelector("svg").getAttribute("viewBox"));
      assert.notEqual(zoomed, before, "zoom in changes the viewBox");
      await page.click('button[aria-label="Pan right"]');
      await page.waitForTimeout(150);
      const panned = await page.evaluate(() => document.querySelector("svg").getAttribute("viewBox"));
      assert.notEqual(panned, zoomed, "pan right changes the viewBox");
      await page.click('button[aria-label="Reset to home"]');
      await page.waitForTimeout(150);
      const reset = await page.evaluate(() => document.querySelector("svg").getAttribute("viewBox"));
      assert.equal(reset, before, "home reset restores the initial view");
      results.push({ name: `${label}: zoom/pan/reset`, ok: true });
      await page.screenshot({ path: join(OUT, `map-${label}-reset.png`) });
      const out = page.getByRole("button", { name: "Zoom out" });
      for (let i = 0; i < 16 && await out.isEnabled(); i++) {
        await out.click();
        if (i === 2) {
          assert.equal(await svg.locator("[data-osm-road]").count(), 3);
          assert.equal(await svg.locator("[data-cph-water]").count(), 1);
          await page.screenshot({ path: join(OUT, `map-${label}-region.png`) });
        }
      }
      assert.ok(await out.isDisabled());
      assert.equal((await svg.boundingBox()).height, box.height);
      assert.ok(await page.getByLabel("Pan right").isDisabled());
      const world = await readView();
      await page.mouse.move(x, y);
      await page.mouse.wheel(0, 500);
      await page.waitForTimeout(150);
      assert.deepEqual(await readView(), world);
      const roads = await page.locator("[data-osm-road]").count();
      check(`${label}: overview hides streets`, () => assert.equal(roads, 0));
      await page.screenshot({ path: join(OUT, `map-${label}-world.png`) });
      await page.reload();
      await page.waitForSelector("[data-parcel-home]");
      assert.equal(await page.locator("svg").getAttribute("viewBox"), before);
      results.push({ name: `${label}: reload`, ok: true });
    }
    await page.close();
  }

  const failed = results.filter((r) => !r.ok);
  const report = { generatedAt: new Date().toISOString(), results, failed: failed.length };
  writeFileSync(join(OUT, "report.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (failed.length) process.exitCode = 1;
}

main().catch((error) => { console.error(error); process.exitCode = 1; });