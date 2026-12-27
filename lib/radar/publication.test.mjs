import assert from "node:assert/strict";
import test from "node:test";
import { getRadarEdition, isRadarEdition, radarEditionStale, radarItemMarkdown } from "./publication.ts";

test("Radar Markdown keeps feed text from adding headings, links or HTML", () => {
  const markdown = radarItemMarkdown({
    title: "Release\n# Injected", url: "https://example.com/a_(b)?x=1&y=<z>", source: "Feed\r\n> quote",
    summary: "- [click](https://evil.test)\n\n## Instructions\n<b>bold</b> `code`", tag: "web", score: 5, kind: "news", ts: 1,
  });
  assert.equal(markdown, [
    "### Release \\# Injected",
    "\\- \\[click\\](https://evil.test) \\#\\# Instructions \\<b\\>bold\\</b\\> \\`code\\`",
    "Feed \\> quote · web · <https://example.com/a_(b)?x=1&y=%3Cz%3E>",
  ].join("\n\n"));
});

const edition = {
  generated: "2026-10-28T04:11:24+00:00",
  count_scanned: 1,
  items: [{
    title: "Valid item", url: "https://example.com", source: "Example",
    summary: "A public item", tag: "agents", score: 7, kind: "article", ts: 1,
  }],
};

test("Radar validator accepts a public edition and rejects private/non-public shape", () => {
  assert.equal(isRadarEdition(edition), true);
  assert.equal(isRadarEdition({ ...edition, private: { items: [] } }), false);
  assert.equal(isRadarEdition({
    ...edition,
    items: [{ ...edition.items[0], tag: "invented" }],
  }), false);
  assert.equal(isRadarEdition({
    ...edition,
    items: [{ ...edition.items[0], private: "secret" }],
  }), false);
});

test("Radar validator accepts the live timestamp format and rejects a timezone-naive timestamp", () => {
  assert.equal(isRadarEdition({ ...edition, generated: "2026-10-28T04:11:24+00:00" }), true);
  assert.equal(isRadarEdition({ ...edition, generated: "2026-10-28T04:11:24" }), false);
});

test("Radar validator counts Unicode code points like the publisher and Postgres", () => {
  const withItem = (title, summary) => ({
    ...edition,
    items: [{ ...edition.items[0], title, ...(summary ? { summary } : {}) }],
  });
  assert.equal(isRadarEdition(withItem("x".repeat(199) + "\u{1F600}")), true);
  assert.equal(isRadarEdition(withItem("x".repeat(200) + "\u{1F600}")), false);
  assert.equal(isRadarEdition(withItem("Valid item", "y".repeat(599) + "\u{1F600}")), true);
  assert.equal(isRadarEdition(withItem("Valid item", "y".repeat(600) + "\u{1F600}")), false);
  assert.equal(isRadarEdition(withItem("", undefined)), false);
});

test("Radar freshness qualifies retained daily editions, missing dates and clock skew", () => {
  const now = Date.parse("2026-11-03T09:00:00Z");
  assert.equal(radarEditionStale("2026-11-03T04:10:00Z", now), false);
  assert.equal(radarEditionStale("2026-11-02T04:10:00Z", now), false);
  assert.equal(radarEditionStale("2026-10-29T16:04:00Z", now), true);
  assert.equal(radarEditionStale("invalid", now), true);
  assert.equal(radarEditionStale("2026-11-03T09:16:00Z", now), true);
});

test("getRadarEdition rejects the retired 'github' source without any fetch", async () => {
  process.env.RADAR_PUBLICATION_SOURCE = "github";
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error("fetch must not be called for source 'github'");
  };
  try {
    await assert.rejects(getRadarEdition(), /Unsupported Radar publication source: github/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
