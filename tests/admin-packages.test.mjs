import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { latestPackages, packagesStale, trackingUrl } from "../lib/admin/packages.mjs";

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

const report = (overrides = {}) => ({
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
    parcels: [parcel()],
  },
  ...overrides,
});

test("latestPackages validates the row, drops invalid parcels and never throws", () => {
  const result = latestPackages([report()]);
  assert.equal(result.night, "2026-10-28");
  assert.equal(result.parcels.length, 1);

  const mixed = report({
    details: {
      ...report().details,
      parcels: [parcel(), parcel({ id: "bad" }) && { ...parcel({ id: "bad2" }), status: "shipped" }, null, "junk", { id: "ok2", merchant: null, carrier: null, status: "ready", tracking: null, eta: null, pickup: null, lastUpdate: "2026-10-28T07:00:00.000Z" }],
    },
  });
  const second = latestPackages([mixed, report({ id: 2, created_at: "2026-10-28T05:00:00.000Z" })]);
  assert.equal(second.parcels.length, 2, "invalid parcels are dropped, valid ones kept");
  assert.equal(second.night, "2026-10-28");

  for (const input of [null, undefined, [], [null], [{}], [{ kind: "packages", details: {} }], [{ kind: "tasks", details: { schemaVersion: 1 } }]]) {
    assert.equal(latestPackages(input), null, JSON.stringify(input));
  }
  // A row with the wrong schema version is not a packages payload.
  assert.equal(latestPackages([report({ details: { ...report().details, schemaVersion: 2 } })]), null);
  // Missing or unusable sources block the whole row.
  assert.equal(latestPackages([report({ details: { ...report().details, sources: { mail: "ok", messages: "broken", reminders: "ok" } } })]), null);
});

// Rule, stated once: latestPackages takes the newest valid row by
// created_at. It does not choose a night; that rule (ignoring packages) is
// overnightReports' and is asserted in tests/admin-reports.test.mjs.
test("latestPackages takes the newest valid row by created_at, whatever its night", () => {
  const older = report({ id: 1, created_at: "2026-10-28T04:00:00.000Z" });
  const newer = report({ id: 2, created_at: "2026-10-28T06:30:00.000Z" });
  assert.equal(latestPackages([older, newer]).generatedAt, "2026-10-28T06:00:00.000Z");

  // Written just after midnight: newest created_at wins and the row reports
  // its own night; the earlier night's row does not displace it.
  const afterMidnight = report({ id: 3, night: "2026-10-29", created_at: "2026-10-29T00:05:00.000Z" });
  const prior = report({ id: 4, night: "2026-10-28", created_at: "2026-10-28T23:50:00.000Z" });
  const result = latestPackages([afterMidnight, prior]);
  assert.equal(result.night, "2026-10-29", "the newest row's night is reported");
  assert.equal(result.generatedAt, "2026-10-28T06:00:00.000Z", "newest created_at wins regardless of night");

  // Input order must not matter.
  assert.equal(latestPackages([prior, afterMidnight]).generatedAt, "2026-10-28T06:00:00.000Z");

  // A row whose night is unusable is not a packages payload, so it cannot win.
  const badNight = report({ id: 5, night: "28-10-2026", created_at: "2026-10-30T00:00:00.000Z" });
  assert.equal(latestPackages([badNight, report({ id: 6, created_at: "2026-10-28T05:00:00.000Z" })]).night, "2026-10-28");
  assert.equal(latestPackages([report({ night: "2026-13-45" })]), null, "an unparseable night leaves nothing to report");
  assert.equal(latestPackages([report({ night: null })]), null);
});

test("packagesStale is true past 90 minutes and on invalid timestamps", () => {
  const now = Date.parse("2026-10-28T12:00:00.000Z");
  assert.equal(packagesStale("2026-10-28T11:00:00.000Z", now), false, "60 minutes is fresh");
  assert.equal(packagesStale("2026-10-28T10:30:00.000Z", now), false, "90 minutes exactly is not older than");
  assert.equal(packagesStale("2026-10-28T10:29:00.000Z", now), true, "91 minutes is stale");
  assert.equal(packagesStale("not-a-date", now), true);
  assert.equal(packagesStale(null, now), true);
  assert.equal(packagesStale(undefined), true, "missing generatedAt is stale");
});

test("trackingUrl allowlists PostNord and GLS and URL-encodes the id", () => {
  assert.equal(trackingUrl("PostNord", "PN123456789DK"), "https://tracking.postnord.com/dk/?id=PN123456789DK");
  assert.equal(trackingUrl("post nord", "ABC12345"), null, "multi-word carriers are not on the allowlist");
  assert.equal(trackingUrl("GLS", "835097463"), "https://gls-group.eu/DK/da/find-pakke?match=835097463");
  // javascript: and quotes never become a URL; only allowlisted carriers do.
  assert.equal(trackingUrl("PostNord", 'javascript:alert("x")'), null);
  assert.equal(trackingUrl("PostNord", "PN12345678'OR'1=1"), null);
  assert.equal(trackingUrl("PostNord", "PN12345678 OR 1=1"), null);
  assert.equal(trackingUrl("DHL", "JD123456789"), null);
  assert.equal(trackingUrl(null, "PN123456789DK"), null);
  assert.equal(trackingUrl("PostNord", null), null);
  assert.equal(trackingUrl("PostNord", "short"), null, "under 8 characters");
  assert.equal(trackingUrl("PostNord", `A${"1".repeat(30)}`), null, "over 30 characters");
  // A tracking id that is alphanumeric but has punctuation-lookalikes is refused.
  assert.equal(trackingUrl("GLS", "8350 9746 3"), null);
  // Encoding happens for ids that match the pattern in mixed case.
  assert.equal(trackingUrl("gls", "ab12cd34ef56"), "https://gls-group.eu/DK/da/find-pakke?match=AB12CD34EF56");
  assert.equal(trackingUrl("GLS anything", "ABC12345"), null, "only the carrier name GLS is allowlisted");
  assert.equal(trackingUrl("GLS France", "ABC12345"), null);
  assert.equal(trackingUrl("PostNord Sweden", "ABC12345"), null);
});

// Component contract: the empty state, source names and words-over-colour.
test("AdminPackages states empty state, unavailable sources and word-emphasised deadlines", () => {
  const source = readFileSync("components/AdminPackages.tsx", "utf8");
  assert.match(source, /No parcels right now\./);
  for (const label of ["mail", "messages", "reminders"]) assert.ok(source.includes(label), `names the ${label} source`);
  // The deadline words live in the shared pure functions, tested there.
  assert.match(source, /deadlineLabel\(parcel\.pickup\?\.deadline \?\? null, today\)/);
  assert.match(source, /parcelLine\(parcel, today\)/);
  assert.match(source, /carrierLine\(parcel\.merchant, parcel\.carrier\)/);
  assert.match(source, /Announced/);
  assert.match(source, /On the way/);
  assert.match(source, /Ready to collect/);
  assert.match(source, /rel="noopener noreferrer"/);
  assert.match(source, /target="_blank"/);
  assert.match(source, /trackingUrl/);
  assert.match(source, /latestPackages|parcels/);
});

// The dashboard owns the stale warning and the not-yet-reported empty state.
test("AdminDashboard renders Packages above Overnight with stale and empty wording", () => {
  const dashboard = readFileSync("components/AdminDashboard.tsx", "utf8");
  const packagesAt = dashboard.indexOf('eyebrow="Packages"');
  const overnightAt = dashboard.indexOf('eyebrow="Overnight"');
  assert.ok(packagesAt >= 0 && overnightAt >= 0);
  assert.ok(packagesAt < overnightAt, "Packages panel sits above Overnight");
  assert.match(dashboard, /Package tracking has not reported yet\./);
  assert.match(dashboard, /Package data is older than expected/);
  assert.match(dashboard, /from "@\/components\/AdminPackages"/);
  assert.match(dashboard, /latestPackages\(reports\)/);
  // Board cells for the two new panels use existing states.
  assert.match(dashboard, /code: "Packages", href: "#admin-packages"/);
  assert.match(dashboard, /code: "Calendar", href: "#admin-calendar"/);
  // No packages row after a successful read is an empty state, not a fault and
  // not a spinner: reportsLoaded keeps the panel in the ready state.
  assert.match(dashboard, /const reportsLoaded = Array\.isArray\(reports\);/);
  assert.match(dashboard, /packages \|\| reportsLoaded \? "ok"/);
  // Unavailable package sources are a fault, so the board agrees with the panel.
  assert.match(dashboard, /packagesSourceFault/);
  assert.match(dashboard, /packagesSourceFault \? "error"/);
  // The board value keeps counts through the shared wording function; the
  // zero parts are omitted there.
  assert.match(dashboard, /packagesCell/);
  assert.match(dashboard, /packagesReady[\s\S]*?status === "ready"[\s\S]*?length/);
  assert.match(dashboard, /packagesBoardValue\(\{ ready: packagesReady, onTheWay: packagesOnTheWay, announced: packagesAnnounced \}\)/);
  assert.match(dashboard, /Package tracking is unavailable: the overnight reports could not be read\./);
  assert.match(dashboard, /the overnight reports could not be read\./);
});