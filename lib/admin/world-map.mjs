// Pure helpers for the Packages world map. The land geometry is a static
// asset generated into lib/admin/world-map-paths.mjs from Natural Earth
// 110m data (see scripts/generate-world-map.mjs); nothing here fetches and
// no runtime network is involved. The projection is Natural Earth v1,
// matching d3-geo's naturalEarth1Raw; if the coefficients change here,
// regenerate the asset so markers and land stay in register.

import { WORLD_MAP_FRAME, WORLD_MAP_VIEWBOX } from "./world-map-paths.mjs";

// "Map data: Natural Earth (public domain)" — the asset must carry its
// source wherever it is rendered. The DOT-ROADS-01 road overlay adds two
// more sources; they are stated next to the map whenever the overlay is
// visible (see ParcelWorldMap.tsx), so this string stays accurate for the
// base land geometry.
export const worldMapAttribution = "Map data: Natural Earth (public domain)";

// Road overlay attribution, shown while the Copenhagen road overlay is
// visible. ODbL requires attribution "in a reasonable manner"; a visible
// credit line plus a link to the project satisfies it.
export const worldMapRoadAttribution =
  "Roads: © OpenStreetMap contributors (ODbL) via BBBike; Copenhagen Open Data (CC BY) Vejmidter.";

// The no-location state is stated in words next to the map: the map still
// renders (land only), and nothing about position is invented. No GPS is
// implied and no address is ever geocoded here.
export const worldMapNoLocationsText =
  "No locations yet. A position appears on the map when a carrier scan includes coordinates.";

// Shown only when at least one validated coordinate exists. Dots are single
// positions, never a path: no routes are drawn between them.
export const worldMapLegendText = "Each dot marks a position from the latest carrier scan.";

// Natural Earth v1 spherical projection (Snyder), raw unitless output for
// longitude/latitude in degrees. Coefficients as in d3-geo naturalEarth1.
export function projectLonLat(lon, lat) {
  const lambda = (lon * Math.PI) / 180;
  const phi = (lat * Math.PI) / 180;
  const phi2 = phi * phi;
  const phi4 = phi2 * phi2;
  const x = lambda * (0.8707 - 0.131979 * phi2 + phi4 * (-0.013791 + phi4 * (0.003971 * phi2 - 0.001529 * phi4)));
  const y = phi * (1.007226 + phi2 * (0.015085 + phi4 * (-0.044475 + 0.028874 * phi2 - 0.005916 * phi4)));
  return [x, y];
}

// A lon/lat pair in viewBox units, using the frame the generated geometry
// was fitted to. The frame constants live with the generated asset so the
// two can never drift apart silently. SVG y grows downward, so the raw
// northward-growing y is measured against yTop.
export function mapPoint(lon, lat) {
  const [x, y] = projectLonLat(lon, lat);
  const { x0, yTop, k, pad } = WORLD_MAP_FRAME;
  return { x: (x - x0) * k + pad, y: (yTop - y) * k + pad };
}

// Local east–west scale: great-circle kilometres per viewBox unit at a
// latitude. The Natural Earth x scale shrinks with latitude (the
// coefficients multiply longitude by a φ-dependent factor), so a window of
// a fixed size in viewBox units covers fewer kilometres the closer it is to
// a pole. Derived from the same projection as projectLonLat so the two can
// never drift apart.
export function kilometresPerViewBoxUnit(lat) {
  const phi = (lat * Math.PI) / 180;
  const phi2 = phi * phi;
  const phi4 = phi2 * phi2;
  const xScale = 0.8707 - 0.131979 * phi2 + phi4 * (-0.013791 + phi4 * (0.003971 * phi2 - 0.001529 * phi4));
  const viewBoxUnitsPerDegree = xScale * (Math.PI / 180) * WORLD_MAP_FRAME.k;
  const kilometresPerDegree = 111.32 * Math.cos(phi);
  return viewBoxUnitsPerDegree > 0 ? kilometresPerDegree / viewBoxUnitsPerDegree : Number.POSITIVE_INFINITY;
}

export { WORLD_MAP_VIEWBOX };