// DOT-ROADS-01: public road geometry for the Greater Copenhagen overlay.
//
// Source: OpenStreetMap via the BBBike fixed extract "Copenhagen" (the
// probe-verified route; Overpass mirrors proved unreliable with 504/406):
//   https://download.bbbike.org/osm/bbbike/Copenhagen/
// The extract is a fixed broad regional bbox, deliberately independent of
// the configured Home position: 55.55–55.85 N, 12.25–12.70 E (per the
// extract's Copenhagen.poly). That covers Copenhagen and its northern
// suburbs — Lyngby-Taarbæk, Gentofte, Birkerød and the Hillerød fringe —
// without any private coordinate. Public acceptance fixture: the Lyngby
// centre (publicly known ~55.77 N, 12.50 E) sits inside this bbox.
//
// Download: Copenhagen.osm.gz (OSM XML gzip, ~101 MB;
// md5 bdc002a750a3ba9b4a6f8d3fe42edd26 per the extract's CHECKSUM.txt).
// Streamed with python3 gzip + ElementTree iterparse: only OSM elements
// and their tags are read; user metadata and changeset noise are never
// parsed into the output, and the raw XML is never shipped.
//
// Road classes kept (OSM highway=*): motorway, trunk, primary, secondary,
// tertiary, unclassified, residential, service. Pedestrian/cycle-only ways
// are excluded: this map shows roads, not footpaths.
//
// Output: node_modules/.cache/parcel-world-map/overland-roads.json
//   { totalFeatures, bbox, downloadedAt,
//     classes: { <highway>: [[lon, lat], ...][] } }
// (each inner array is one way's coordinate list, bucketed by highway
// class so the generator can emit one path per hierarchy level).
//
// Usage: node scripts/fetch-overland-roads.mjs [path-to-Copenhagen.osm.gz]
// Without an argument the script uses a staged copy under $TMPDIR if
// present, else downloads to node_modules/.cache and parses in place.
// No install, no credentials, no browser, no private Home values.

import { writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const CACHE_DIR = join(ROOT, "node_modules", ".cache", "parcel-world-map");
const OUT = join(CACHE_DIR, "overland-roads.json");
const DOWNLOADED = join(CACHE_DIR, "bbbike-copenhagen.osm.gz");

const URL = "https://download.bbbike.org/osm/bbbike/Copenhagen/Copenhagen.osm.gz";
// Fixed regional bbox of the BBBike extract (55.55–55.85 N, 12.25–12.70 E).
const BBOX = { south: 55.55, west: 12.25, north: 55.85, east: 12.7 };

// First pass: keep the nd refs of every way tagged with a kept highway
// class. Prints a JSON array of ref arrays.
const WAY_PARSER = `
import gzip, json, sys
import xml.etree.ElementTree as ET

KEEP = {"motorway", "trunk", "primary", "secondary", "tertiary",
        "unclassified", "residential", "service"}

def main():
    classes = {name: [] for name in KEEP}
    with gzip.open(sys.argv[1], "rb") as fh:
        for _, elem in ET.iterparse(fh, events=("end",)):
            if elem.tag != "way":
                continue
            highway = None
            nds = []
            for tag in elem:
                if tag.tag == "tag" and tag.get("k") == "highway":
                    highway = tag.get("v")
                elif tag.tag == "nd":
                    nds.append(int(tag.get("ref")))
            if highway in KEEP and len(nds) >= 2:
                classes[highway].append(nds)
            elem.clear()
    json.dump(classes, sys.stdout)

main()
`;

// Second pass: node id → [lon, lat] for every node inside the bbox. Node
// coordinates are only needed for the kept ways, but a single pass over
// nodes is cheaper than filtering refs during parsing.
const NODE_PARSER = `
import gzip, json, sys
import xml.etree.ElementTree as ET

SOUTH, WEST, NORTH, EAST = 55.55, 12.25, 55.85, 12.70

def main():
    out = {}
    with gzip.open(sys.argv[1], "rb") as fh:
        for _, elem in ET.iterparse(fh, events=("end",)):
            if elem.tag != "node":
                continue
            lon = elem.get("lon")
            lat = elem.get("lat")
            if lon is not None and lat is not None:
                lon = float(lon)
                lat = float(lat)
                if SOUTH <= lat <= NORTH and WEST <= lon <= EAST:
                    out[elem.get("id")] = [lon, lat]
            elem.clear()
    json.dump(out, sys.stdout)

main()
`;

async function main() {
  let source = process.argv[2];
  if (!source) {
    const staged = join(tmpdir(), "parcel-bbbike-copenhagen.bdrw8J");
    source = existsSync(staged) ? staged : existsSync(DOWNLOADED) ? DOWNLOADED : null;
  }
  if (!source) {
    mkdirSync(CACHE_DIR, { recursive: true });
    console.log(`downloading ${URL} → ${DOWNLOADED}`);
    const response = await fetch(URL);
    if (!response.ok) throw new Error(`BBBike HTTP ${response.status}`);
    const buffer = Buffer.from(await response.arrayBuffer());
    writeFileSync(DOWNLOADED, buffer);
    source = DOWNLOADED;
  }
  console.log(`parsing ${source}`);
  // One pass keeps ways per highway class; a second collects node
  // coordinates; refs are then resolved to [lon, lat] lines per class.
  const classWays = JSON.parse(execFileSync("python3", ["-c", WAY_PARSER, source], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  }));
  const nodeMap = JSON.parse(execFileSync("python3", ["-c", NODE_PARSER, source], {
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  }));
  const map = new Map(Object.entries(nodeMap));
  const classes = {};
  let total = 0;
  let droppedWays = 0;
  for (const [name, ways] of Object.entries(classWays)) {
    const lines = [];
    for (const refs of ways) {
      const line = [];
      let complete = true;
      for (const ref of refs) {
        const point = map.get(String(ref));
        if (point === undefined) { complete = false; break; }
        line.push(point);
      }
      if (complete && line.length >= 2) { lines.push(line); total += 1; }
      else droppedWays += 1;
    }
    classes[name] = lines;
  }
  mkdirSync(CACHE_DIR, { recursive: true });
  writeFileSync(OUT, JSON.stringify({
    totalFeatures: total,
    droppedWays,
    bbox: BBOX,
    downloadedAt: new Date().toISOString(),
    classes,
  }));
  console.log(`wrote ${OUT}: ${total} ways across ${Object.keys(classes).length} classes (${droppedWays} dropped)`);
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });
