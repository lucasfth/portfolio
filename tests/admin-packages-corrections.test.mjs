// Corrections brief items 3, 4 and 5. Failing first: the wording functions
// and the board-cell shape do not exist yet.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { packagesCadence, packagesBoardValue, packagesBoardSub, packagesMetaText } from "../lib/admin/packages.mjs";

test("item 3: packages cadence wording says mail and messages, about every 30 min", () => {
  assert.equal(packagesCadence, "mail and messages, about every 30 min");
  const dashboard = readFileSync("components/AdminDashboard.tsx", "utf8");
  assert.doesNotMatch(dashboard, /overnight scan/i, "packages is not an overnight scan");
  // The dashboard references the shared cadence constant.
  assert.match(dashboard, /packagesCadence\}/);
  // "checked <time>", never "collected <time>", which reads as parcels picked up.
  // Round 5: the meta line is built by packagesMetaText, so the word appears
  // in the shared helper and the dashboard calls it.
  assert.match(dashboard, /packagesMetaText\(/);
  assert.match(packagesMetaText({ parcels: [{ id: "p" }], droppedParcels: 0 }, "06:30"), / checked /);
  assert.doesNotMatch(packagesMetaText({ parcels: [{ id: "p" }], droppedParcels: 0 }, "06:30"), /collected/);
  const packagesPanel = dashboard.slice(dashboard.indexOf('eyebrow="Packages"'), dashboard.indexOf('</Panel>', dashboard.indexOf('eyebrow="Packages"')));
  assert.doesNotMatch(packagesPanel, /collected/);
});

test("item 4: the board value keeps counts; staleness and source faults move to the sub-label", () => {
  assert.equal(packagesBoardValue({ ready: 1, onTheWay: 2, announced: 0 }), "1 ready to collect, 2 on the way");
  assert.equal(packagesBoardValue({ ready: 0, onTheWay: 2, announced: 0 }), "2 on the way");
  assert.equal(packagesBoardValue({ ready: 1, onTheWay: 0, announced: 0 }), "1 ready to collect");
  assert.equal(packagesBoardValue({ ready: 0, onTheWay: 0, announced: 0 }), "No parcels right now");
  assert.equal(packagesBoardSub({ stale: false, sources: [] }), "mail and messages, about every 30 min");
  assert.equal(packagesBoardSub({ stale: true, sources: [] }), "data older than expected");
  assert.equal(packagesBoardSub({ stale: false, sources: ["mail"] }), "source unavailable: mail");
  // A fault outranks staleness in the sub-label.
  assert.equal(packagesBoardSub({ stale: true, sources: ["messages"] }), "source unavailable: messages");

  const dashboard = readFileSync("components/AdminDashboard.tsx", "utf8");
  assert.match(dashboard, /packagesBoardValue\(/);
  assert.match(dashboard, /packagesBoardSub\(/);
  // The sub carries the fault; the value must not double it.
  const cell = dashboard.slice(dashboard.indexOf('code: "Packages"'), dashboard.indexOf('code: "Overnight"'));
  assert.doesNotMatch(cell, /data older than expected|source unavailable/);
});

test("item 5: parcel wording functions take today's date and match the brief exactly", async () => {
  const { parcelLine, deadlineLabel, carrierLine } = await import("../lib/admin/packages.mjs");

  // Ready parcels: "Ready at <place>", address shown when present.
  assert.equal(parcelLine({ status: "ready", pickup: { place: "PostNord shop", address: null } }, "2026-12-26"), "Ready at PostNord shop");
  assert.equal(parcelLine({ status: "ready", pickup: { place: "PostNord shop", address: "Sommervej 1" } }, "2026-12-26"), "Ready at PostNord shop, Sommervej 1");
  assert.equal(parcelLine({ status: "ready", pickup: { place: null, address: null } }, "2026-12-26"), "Ready to collect");
  assert.equal(parcelLine({ status: "ready", pickup: null }, "2026-12-26"), "Ready to collect");

  // ETAs are readable dates, never raw ISO.
  assert.equal(parcelLine({ status: "in_transit", eta: { from: "2026-12-24", to: "2026-12-28" } }, "2026-12-26"), "Expected 24 Dec to 28 Dec");
  assert.equal(parcelLine({ status: "in_transit", eta: { from: "2026-12-28", to: "2026-12-28" } }, "2026-12-26"), "Expected 28 Dec");
  // A window that has already passed.
  assert.equal(parcelLine({ status: "in_transit", eta: { from: "2026-12-20", to: "2026-12-24" } }, "2026-12-26"), "Was expected by 24 Dec");

  // No tracking number and no ETA.
  assert.equal(parcelLine({ status: "in_transit", tracking: null, eta: null }, "2026-12-26"), "No delivery date yet");
  // A tracking number exists: never say "tracking not confirmed".
  assert.equal(parcelLine({ status: "in_transit", tracking: "PN123456789DK", eta: null }, "2026-12-26"), "No delivery date yet");
  // Announced parcels follow the same rule.
  assert.equal(parcelLine({ status: "announced", tracking: null, eta: null }, "2026-12-26"), "No delivery date yet");

  // Deadlines: today and tomorrow are emphasised in words.
  assert.deepEqual(deadlineLabel("2026-12-26", "2026-12-26"), { text: "Collect today (26 Dec)", urgent: true });
  assert.deepEqual(deadlineLabel("2026-12-27", "2026-12-26"), { text: "Collect by tomorrow (27 Dec)", urgent: true });
  assert.deepEqual(deadlineLabel("2026-12-30", "2026-12-26"), { text: "Collect by 30 Dec", urgent: false });
  // A past deadline says so and is emphasised.
  assert.deepEqual(deadlineLabel("2026-12-24", "2026-12-26"), { text: "Collection deadline was 24 Dec", urgent: true });
  assert.equal(deadlineLabel(null, "2026-12-26"), null);

  // Carrier: shown only when present, never "carrier unknown".
  assert.equal(carrierLine("Power", "PostNord"), "carrier PostNord");
  assert.equal(carrierLine("Power", null), null);
  assert.equal(carrierLine(null, "GLS"), "carrier GLS");
  assert.equal(carrierLine(null, null), null);

  const component = readFileSync("components/AdminPackages.tsx", "utf8");
  assert.doesNotMatch(component, /carrier unknown/);
  assert.doesNotMatch(component, /Ready for \$\{/);
  assert.doesNotMatch(component, /tracking not confirmed/i);
  // The component renders the wording through the shared pure functions.
  assert.match(component, /parcelLine\(parcel, today\)/);
  assert.match(component, /deadlineLabel\(parcel\.pickup\?\.deadline \?\? null, today\)/);
  assert.match(component, /carrierLine\(parcel\.merchant, parcel\.carrier\)/);
});