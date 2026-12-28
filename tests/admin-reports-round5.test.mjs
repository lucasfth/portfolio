// Corrections round 5: malformed rows. Failing first — calendarText, the
// agreed cell label, dropped-parcel reporting and real calendar nights do
// not exist yet.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { calendarText, calendarCellLabel, overnightReports, calendarTitleText, todaysCalendar, nightLabel } from "../lib/admin/reports.mjs";
import { latestPackages, packagesBoardValue, packagesDropText, packagesMetaText } from "../lib/admin/packages.mjs";

// Fault 1: calendarText is the single source of printable text. The panel
// maps over it once; the board cell counts the same valid lines.

test("calendarText returns the non-blank string lines, or the summary, or nothing", () => {
  assert.deepEqual(calendarText({ details: { lines: [null, 42, { a: 1 }, "", "ok"] } }), ["ok"]);
  assert.deepEqual(calendarText({ details: { lines: ["a", " b "] } }), ["a", " b "], "whitespace inside a line is content");
  assert.deepEqual(calendarText({ details: { lines: [] }, summary: "Quiet day" }), ["Quiet day"]);
  assert.deepEqual(calendarText({ details: { lines: ["a"] }, summary: "Quiet day" }), ["a"], "the summary never repeats the lines");
  assert.deepEqual(calendarText({ details: { lines: [null, ""] }, summary: "Quiet day" }), ["Quiet day"], "no valid line: the summary stands");
  assert.deepEqual(calendarText({ details: { lines: null }, summary: "Quiet day" }), ["Quiet day"]);
  assert.deepEqual(calendarText({ details: { lines: "not-an-array" }, summary: 7 }), []);
  assert.deepEqual(calendarText({ details: {}, summary: "" }), [], "an empty summary is not text");
  assert.deepEqual(calendarText({ details: {}, summary: "   " }), [], "a whitespace summary is not text");
  assert.deepEqual(calendarText({ details: { summary: "in details" } }), [], "only report.summary counts, never details.summary");
  assert.deepEqual(calendarText({ summary: "Quiet day" }), ["Quiet day"], "missing details never throws");
  assert.deepEqual(calendarText({}), []);
  assert.deepEqual(calendarText(null), []);
  assert.deepEqual(calendarText(undefined), []);
  assert.deepEqual(calendarText("junk"), []);
  assert.deepEqual(calendarText({ details: "junk", summary: 42 }), []);
});

test("calendarCellLabel agrees with calendarText line for line", () => {
  // Same rows as the panel text above.
  assert.equal(calendarCellLabel({ details: { lines: [null, 42, { a: 1 }, "", "ok"] }, summary: "x" }), "1 event");
  assert.equal(calendarCellLabel({ details: { lines: ["a", "b", "c"] }, summary: "x" }), "3 events");
  assert.equal(calendarCellLabel({ details: { lines: [] }, summary: "Quiet day" }), "Quiet day");
  assert.equal(calendarCellLabel({ details: { lines: [null, 42, { a: 1 }, "", "ok"] }, summary: "Quiet day" }), "1 event", "valid lines count, not array length");
  // An empty or whitespace-only summary is no text at all.
  assert.equal(calendarCellLabel({ details: { lines: [] }, summary: "" }), "no lines");
  assert.equal(calendarCellLabel({ details: { lines: [] }, summary: "   " }), "no lines");
  assert.equal(calendarCellLabel({ details: {}, summary: null }), "no lines");
  assert.equal(calendarCellLabel(null), "no lines");
  // Agreement between the two helpers: whenever calendarText has valid
  // lines, the cell label counts exactly those lines.
  for (const lines of [[], [null, ""], ["a"], ["a", "b"], [null, 42, { a: 1 }, "", "ok"], ["a", 5]]) {
    const texts = calendarText({ details: { lines } });
    const validLines = lines.filter(l => typeof l === "string" && l.trim() !== "");
    assert.equal(texts.length, Math.max(validLines.length, 0) || 0, "calendarText prints exactly the valid lines");
    const label = calendarCellLabel({ details: { lines } });
    if (validLines.length > 0) assert.equal(label, validLines.length === 1 ? "1 event" : `${validLines.length} events`, `cell counts the same lines for ${JSON.stringify(lines)}`);
  }
});

test("the calendar title is safe when it is not a string", () => {
  assert.equal(calendarTitleText({ title: "Calendar 2026" }), "Calendar 2026");
  assert.equal(calendarTitleText({ title: null }), null);
  assert.equal(calendarTitleText({ title: 42 }), null, "a non-string title prints nothing");
  assert.equal(calendarTitleText({ title: { a: 1 } }), null);
  assert.equal(calendarTitleText(null), null);
});

test("the Calendar panel renders calendarText once, with no inline type guards, and shows one muted line when empty", () => {
  const dashboard = readFileSync("components/AdminDashboard.tsx", "utf8");
  const panel = dashboard.slice(dashboard.indexOf('eyebrow="Calendar"'), dashboard.indexOf('eyebrow="Packages"'));
  assert.match(panel, /calendarText\(calendar\)/);
  // One AgendaList over the agreed text; the reviewer's inline guards are gone.
  assert.match(panel, /<AgendaList lines=\{calendarText\(calendar\)\} \/>/);
  assert.doesNotMatch(panel, /rawLines/);
  assert.doesNotMatch(panel, /Array\.isArray\(/, "no inline type guards in the panel body");
  assert.match(panel, /The calendar report has no readable entries\./);
});

// Fault 2: a packages row whose parcels list is non-empty but contains no
// valid parcel must not claim "No parcels right now".

const parcel = (overrides = {}) => ({
  id: "p1",
  merchant: "Power",
  carrier: "PostNord",
  status: "in_transit",
  tracking: "PN123456789DK",
  eta: { from: "2026-10-28", to: "2026-10-30" },
  pickup: { place: "PostNord shop", address: null, deadline: "2026-10-29" },
  lastUpdate: "2026-10-28T06:00:00.000Z",
  ...overrides,
});

const packagesReport = (parcels, overrides = {}) => ({
  id: 1,
  night: "2026-10-28",
  kind: "packages",
  title: "Packages",
  summary: null,
  created_at: "2026-10-28T06:00:00.000Z",
  details: {
    schemaVersion: 1,
    generatedAt: "2026-10-28T06:00:00.000Z",
    sources: { mail: "ok", messages: "ok", reminders: "ok" },
    parcels,
  },
  ...overrides,
});

test("latestPackages reports how many entries could not be read", () => {
  // Some dropped: the count of entries was non-empty but not all valid.
  const some = latestPackages([packagesReport([parcel(), { id: "bad", status: "shipped" }, null, "junk"])]);
  assert.equal(some.parcels.length, 1);
  assert.equal(some.droppedParcels, 3, "three of four entries could not be read");
  // All dropped: entries existed, so this is not an empty list.
  const all = latestPackages([packagesReport([{ id: "bad", status: "shipped" }, null])]);
  assert.equal(all.parcels.length, 0);
  assert.equal(all.droppedParcels, 2);
  // Genuinely empty keeps the empty state.
  const empty = latestPackages([packagesReport([])]);
  assert.equal(empty.parcels.length, 0);
  assert.equal(empty.droppedParcels, 0, "an empty list dropped nothing");
  // All valid drops nothing.
  const clean = latestPackages([packagesReport([parcel(), parcel({ id: "p2" })])]);
  assert.equal(clean.droppedParcels, 0);
});

test("packagesDropText and the board agree: dropped parcels are said, emptiness is not claimed", () => {
  assert.equal(typeof packagesDropText, "function", "packages.mjs must export packagesDropText");
  assert.equal(packagesDropText(0), null, "nothing dropped says nothing");
  assert.equal(packagesDropText(1), "1 parcel could not be read");
  assert.equal(packagesDropText(2), "2 parcels could not be read");
  assert.equal(packagesDropText(11), "11 parcels could not be read");
  // The board value for an all-dropped row must not claim there are no
  // parcels: the counts are all zero but the list was not empty.
  const all = latestPackages([packagesReport([{ id: "bad", status: "shipped" }, null])]);
  const boardValue = all.parcels.length === 0 && all.droppedParcels > 0
    ? packagesDropText(all.droppedParcels)
    : packagesBoardValue({
        ready: all.parcels.filter(p => p.status === "ready").length,
        onTheWay: all.parcels.filter(p => p.status === "in_transit").length,
        announced: all.parcels.filter(p => p.status === "announced").length,
      });
  assert.equal(boardValue, "2 parcels could not be read", "all-dropped states the drop count");
  assert.notEqual(boardValue, "No parcels right now", "all-dropped is not 'no parcels'");
  // A genuinely empty list keeps the empty state.
  const empty = latestPackages([packagesReport([])]);
  const emptyValue = empty.parcels.length === 0 && empty.droppedParcels > 0
    ? packagesDropText(empty.droppedParcels)
    : packagesBoardValue({
        ready: empty.parcels.filter(p => p.status === "ready").length,
        onTheWay: empty.parcels.filter(p => p.status === "in_transit").length,
        announced: empty.parcels.filter(p => p.status === "announced").length,
      });
  assert.equal(emptyValue, "No parcels right now");
});

test("the Packages panel and board say how many parcels could not be read", () => {
  const dashboard = readFileSync("components/AdminDashboard.tsx", "utf8");
  assert.match(dashboard, /droppedParcels/);
  assert.match(dashboard, /packagesDropText\(/);
  const component = readFileSync("components/AdminPackages.tsx", "utf8");
  assert.match(component, /droppedParcels/);
  assert.match(component, /packagesDropText\(/);
  // The all-dropped case must not print the empty state.
  assert.match(component, /droppedParcels > 0[\s\S]*?packagesDropText|could not be read/);
});

test("the Packages meta line never says 0 parcels for an all-dropped row", () => {
  // The meta line is built from packages.parcels.length; for an all-dropped
  // row that is 0, so the meta must switch to the drop text instead of
  // claiming "0 parcels".
  const dashboard = readFileSync("components/AdminDashboard.tsx", "utf8");
  const panel = dashboard.slice(dashboard.indexOf('eyebrow="Packages"'), dashboard.indexOf('</Panel>', dashboard.indexOf('eyebrow="Packages"')));
  // The meta line comes from the shared pure helper; the dashboard calls it.
  assert.match(panel, /packagesMetaText\(/, "the Packages panel meta must use the drop text helper");
  // The all-dropped condition lives in the helper the dashboard calls.
  const packagesSrc = readFileSync("lib/admin/packages.mjs", "utf8");
  assert.match(packagesSrc, /parcels\.length === 0[\s\S]*?droppedParcels > 0[\s\S]*?packagesDropText/, "the all-dropped condition must gate the drop text");
  // Behaviour: packagesMetaText is the pure function the component calls,
  // so the test checks the real shipped logic, not a re-implementation.
  const all = latestPackages([packagesReport([{ id: "bad", status: "shipped" }, null])]);
  const metaText = packagesMetaText(all, "06:30");
  assert.doesNotMatch(metaText, /0 parcels/, `all-dropped meta says the drop count: ${metaText}`);
  assert.match(metaText, /^2 parcels could not be read/);
  assert.match(metaText, / \u00b7 checked /);
  // A genuinely empty row keeps "0 parcels".
  const empty = latestPackages([packagesReport([])]);
  assert.match(packagesMetaText(empty, "06:30"), /^0 parcels \u00b7 checked /);
  // A row with parcels keeps its count.
  const some = latestPackages([packagesReport([parcel(), { id: "bad", status: "shipped" }])]);
  assert.match(packagesMetaText(some, "06:30"), /^1 parcel \u00b7 checked /);
});

// Fault 3: validNight accepts only real calendar dates.

test("nights must be real calendar dates", () => {
  const row = (kind, night) => ({ id: kind, kind, night, title: `${kind} ${night}`, summary: null, details: {}, created_at: `${night}T02:00:00.000Z` });
  // Impossible dates never choose a night and never match today's calendar.
  const impossible = ["2026-12-32", "2026-02-30", "2026-13-01", "2026-00-10", "2026-04-31"];
  for (const night of impossible) {
    const { latestNight, tonight } = overnightReports([row("tasks", night), row("tasks", "2026-10-28")]);
    assert.equal(latestNight, "2026-10-28", `${night} must not choose the night`);
    assert.deepEqual(tonight.map(r => r.night), ["2026-10-28"]);
  }
  // A night of impossible dates alone gives nothing.
  assert.equal(overnightReports([row("tasks", "2026-12-32")]).latestNight, null);
  // todaysCalendar refuses them too, and accepts real ones.
  const cal = night => ({ id: "c", kind: "calendar", night, title: "Calendar", summary: null, details: {}, created_at: `${night}T02:00:00.000Z` });
  for (const night of ["2026-12-32", "2026-02-30", "2026-04-31"]) {
    assert.equal(todaysCalendar([cal(night)], night), null, `${night} is not a real date`);
  }
  assert.equal(todaysCalendar([cal("2026-10-28")], "2026-10-28")?.night, "2026-10-28");
  // Leap days: 2028 is a leap year, 2026 is not.
  assert.equal(todaysCalendar([cal("2028-02-29")], "2028-02-29")?.night, "2028-02-29", "2028-02-29 is real");
  assert.equal(todaysCalendar([cal("2026-02-29")], "2026-02-29"), null, "2026-02-29 is not");
  assert.equal(todaysCalendar([cal("2026-12-31")], "2026-12-31")?.night, "2026-12-31", "the last day of a year is real");
  // nightLabel agrees: an impossible date has no label.
  assert.equal(nightLabel("2026-12-32"), "");
  assert.equal(nightLabel("2026-02-30"), "");
  assert.equal(nightLabel("2028-02-29"), "29 Feb");
});