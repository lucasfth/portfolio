export type WorldMapPoint = { x: number; y: number };

export declare function projectLonLat(lon: number, lat: number): [number, number];

export declare function mapPoint(lon: number, lat: number): WorldMapPoint;

export declare function kilometresPerViewBoxUnit(lat: number): number;

export declare const worldMapAttribution: string;

export declare const worldMapRoadAttribution: string;

export declare const worldMapNoLocationsText: string;

export declare const worldMapLegendText: string;

export declare const WORLD_MAP_VIEWBOX: string;
