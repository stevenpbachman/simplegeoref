import { findCountry } from "./countries";
import { candidateSources } from "./gazetteer";
import type { LatLng } from "./georef";
import type { Result } from "./resolve";

/** Only Darwin Core terms: display-only score/matchedName are kept in remarks. */
export const DARWIN_CORE_FIELDS = [
  "verbatimLocality", "locality", "country", "countryCode", "decimalLatitude", "decimalLongitude",
  "geodeticDatum", "coordinateUncertaintyInMeters", "minimumElevationInMeters", "maximumElevationInMeters",
  "footprintWKT", "footprintSRS", "georeferencedDate", "georeferenceProtocol", "georeferenceSources",
  "georeferenceVerificationStatus", "georeferenceRemarks",
  "georeferencedBy", "georeferenceDocumentedBy", "coordinatePrecision", "pointRadiusSpatialFit",
  "footprintSpatialFit", "verbatimCoordinates", "verbatimLatitude", "verbatimLongitude",
  "verbatimCoordinateSystem", "verbatimSRS",
] as const;
export type DarwinCoreField = typeof DARWIN_CORE_FIELDS[number];
export type DarwinCoreRow = Record<DarwinCoreField, string>;
export type StandardResultInput = {
  result: Result; verbatimLocality: string; selectedCountry: string; point: LatLng;
  radius: number | null; footprintWkt: string; georeferencedDate: string;
};

export function toDarwinCore(input: StandardResultInput): DarwinCoreRow {
  const { result, point, radius, footprintWkt } = input;
  const country = result.chosen.country ?? findCountry(result.chosen.name.split(",").at(-1) ?? "")?.name ?? input.selectedCountry;
  const elevation = result.parsed.elevation;
  const moved = Math.abs(point.lat - result.point.lat) > 1e-8 || Math.abs(point.lng - result.point.lng) > 1e-8;
  const resized = radius !== result.radius;
  const protocol = result.usedAi ? "SimpleGeoRef AI-assisted gazetteer lookup" : "SimpleGeoRef gazetteer lookup";
  const remarks = [
    result.timing ? `Resolved in ${(result.timing.totalMs / 1000).toFixed(2)} s (AI ${((result.timing.parseMs + result.timing.pickMs) / 1000).toFixed(2)} s, gazetteer ${(result.timing.gazetteerMs / 1000).toFixed(2)} s${result.timing.cached ? ", cached" : ""}).` : "",
    `Reference place: ${result.chosen.name}.`, result.reasoning,
    result.usedAi && result.model ? `AI model: ${result.model} via OpenRouter; coordinates from Nominatim / OpenStreetMap.` : "No AI used.",
    result.parsed.offset ? `Offset: ${result.parsed.offset.distance} ${result.parsed.offset.unit} ${result.parsed.offset.direction}.` : "",
    result.evidence.length ? `Evidence: ${result.evidence.join("; ")}.` : "", result.parsed.notes ?? "",
    moved ? "Coordinates manually adjusted after lookup." : "",
    resized ? "Uncertainty radius manually adjusted after lookup." : "",
    radius === null ? (result.radius === null ? "Coordinate uncertainty unavailable; the gazetteer record has no place extent." : "Coordinate uncertainty cleared after lookup.") : "",
    "Gazetteer match is a suggestion, not a verified georeference.",
  ].filter(Boolean).join(" ");
  return {
    verbatimLocality: input.verbatimLocality,
    locality: input.verbatimLocality.trim(), country, countryCode: findCountry(country)?.code.toUpperCase() ?? "",
    decimalLatitude: point.lat.toFixed(6), decimalLongitude: point.lng.toFixed(6), geodeticDatum: "WGS84",
    coordinateUncertaintyInMeters: radius === null ? "" : String(radius),
    minimumElevationInMeters: elevation ? String(Math.min(elevation.min, elevation.max)) : "",
    maximumElevationInMeters: elevation ? String(Math.max(elevation.min, elevation.max)) : "",
    footprintWKT: footprintWkt, footprintSRS: footprintWkt ? "EPSG:4326" : "",
    georeferencedDate: input.georeferencedDate, georeferenceProtocol: protocol + (result.parsed.offset ? "; offset projection" : "") + (radius === null ? "" : "; point-radius method"),
    georeferenceSources: candidateSources(result.chosen), georeferenceVerificationStatus: "unverified", georeferenceRemarks: remarks,
    georeferencedBy: "", georeferenceDocumentedBy: "", coordinatePrecision: "", pointRadiusSpatialFit: "",
    footprintSpatialFit: "", verbatimCoordinates: "", verbatimLatitude: "", verbatimLongitude: "",
    verbatimCoordinateSystem: "", verbatimSRS: "",
  };
}

/** Quote every field; protect spreadsheet formulas without changing numeric coordinates. */
export function csvCell(value: string): string {
  const formula = /^[\s]*[=+@]/.test(value) || /^[\t\r\n]/.test(value) || (/^\s*-/.test(value) && !/^-\d+(\.\d+)?$/.test(value));
  return `"${(formula ? `'${value}` : value).replaceAll('"', '""')}"`;
}
export function darwinCoreCsv(row: DarwinCoreRow): string {
  return `${DARWIN_CORE_FIELDS.map(csvCell).join(",")}\r\n${DARWIN_CORE_FIELDS.map((key) => csvCell(row[key])).join(",")}\r\n`;
}
/** One comma-separated line of values in Darwin Core field order, for pasting straight into a spreadsheet row. */
export function dwcValuesLine(row: DarwinCoreRow): string {
  return DARWIN_CORE_FIELDS.map((key) => csvCell(row[key])).join(",");
}
/** Field names on the first line and values on the second, both comma-separated, for pasting into a spreadsheet. */
export function dwcClipboardText(row: DarwinCoreRow): string {
  return `${DARWIN_CORE_FIELDS.map(csvCell).join(",")}\n${dwcValuesLine(row)}`;
}
export function standardResultsText(row: DarwinCoreRow): string {
  return DARWIN_CORE_FIELDS.map((key) => `${key}: ${row[key]}`).join("\n");
}