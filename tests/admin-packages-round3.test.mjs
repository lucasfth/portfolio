// Corrections round 3. Failing first: packagesBoardValue does not know
// "announced" yet, and the panel titles still repeat their eyebrows.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { packagesBoardValue } from "../lib/admin/packages.mjs";

// 1. Announced parcels are not "on the way".
test("round 3 item 1: packagesBoardValue counts announced separately", () => {
  assert.equal(packagesBoardValue({ ready: 1, onTheWay: 2, announced: 0 }), "1 ready to collect, 2 on the way");
  assert.equal(packagesBoardValue({ ready: 0, onTheWay: 2, announced: 0 }), "2 on the way");
  assert.equal(packagesBoardValue({ ready: 1, onTheWay: 0, announced: 0 }), "1 ready to collect");
  assert.equal(packagesBoardValue({ ready: 0, onTheWay: 0, announced: 1 }), "1 announced");
  assert.equal(
    packagesBoardValue({ ready: 1, onTheWay: 2, announced: 1 }),
    "1 ready to collect, 2 on the way, 1 announced",
    "fixed part order, zero counts left out",
  );
  assert.equal(packagesBoardValue({ ready: 0, onTheWay: 0, announced: 0 }), "No parcels right now");
});

test("round 3 item 1: the dashboard counts announced parcels; the empty text changes", () => {
  const dashboard = readFileSync("components/AdminDashboard.tsx", "utf8");
  assert.match(dashboard, /packagesBoardValue\(\{ ready: packagesReady, onTheWay: packagesOnTheWay, announced: packagesAnnounced \}\)/);
  assert.match(dashboard, /packagesAnnounced = packages \? packages\.parcels\.filter\(p => p\.status === "announced"\)\.length : 0/);
  assert.match(dashboard, /packagesOnTheWay = packages \? packages\.parcels\.filter\(p => p\.status === "in_transit"\)\.length : 0/);
  const component = readFileSync("components/AdminPackages.tsx", "utf8");
  assert.match(component, /No parcels right now\./);
  assert.doesNotMatch(component, /Nothing on the way\./);
});

// 2. Panel headings do not repeat each other.
test("round 3 item 2: packages panel is titled \"Your parcels\"", () => {
  const dashboard = readFileSync("components/AdminDashboard.tsx", "utf8");
  assert.match(dashboard, /eyebrow="Packages"/);
  assert.match(dashboard, /title="Your parcels"/);
  assert.doesNotMatch(dashboard, /Parcels on the way/);
});

test("round 3 item 2: calendar panel title is \"Today's events\" and the bare word \"Calendar\" is not printed", async () => {
  const { calendarTitleText } = await import("../lib/admin/reports.mjs");
  assert.equal(calendarTitleText({ title: "Calendar" }), null);
  assert.equal(calendarTitleText({ title: " calendar " }), null, "ignoring case and surrounding spaces");
  assert.equal(calendarTitleText({ title: "Calendar 2026" }), "Calendar 2026");
  assert.equal(calendarTitleText({ title: null }), null);
  assert.equal(calendarTitleText(null), null);

  const dashboard = readFileSync("components/AdminDashboard.tsx", "utf8");
  assert.match(dashboard, /eyebrow="Calendar"/);
  assert.match(dashboard, /title="Today's events"/);
  assert.doesNotMatch(dashboard, /Calendar today/);
  // The panel body prints the row title through the shared function.
  const panel = dashboard.slice(dashboard.indexOf('eyebrow="Calendar"'), dashboard.indexOf('eyebrow="Overnight"'));
  assert.match(panel, /calendarTitleText\(calendar\)/);
});