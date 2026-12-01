import { findCountry } from "./countries";
import { csvCell, DARWIN_CORE_FIELDS, type DarwinCoreRow } from "./darwin-core";
import type { Result } from "./resolve";
import type { LatLng } from "./georef";

export type Occurrence = {
  key: number; scientificName?: string; catalogNumber?: string; country?: string; countryCode?: string;
  locality?: string; verbatimLocality?: string; stateProvince?: string; county?: string; municipality?: string;
  institutionCode?: string; collectionCode?: string; recordedBy?: string; recordNumber?: string; year?: number; eventDate?: string; basisOfRecord?: string;
  minimumElevationInMeters?: number | string; maximumElevationInMeters?: number | string; elevation?: number;
  verbatimElevation?: string; decimalLatitude?: number; decimalLongitude?: number;
  coordinateUncertaintyInMeters?: number; geodeticDatum?: string; footprintWKT?: string; footprintSRS?: string;
  georeferenceRemarks?: string; georeferenceSources?: string; georeferenceProtocol?: string; georeferencedDate?: string;
  georeferenceVerificationStatus?: string; datasetName?: string; occurrenceID?: string;
  georeferencedBy?: string; georeferenceDocumentedBy?: string; coordinatePrecision?: number | string;
  pointRadiusSpatialFit?: number | string; footprintSpatialFit?: number | string; verbatimCoordinates?: string;
  verbatimLatitude?: string; verbatimLongitude?: string; verbatimCoordinateSystem?: string; verbatimSRS?: string;
};
export type ReviewFlag = "first_georef" | "validated" | "georef_edited" | "can_be_improved";
export type Review = {
  result: Result; standard: DarwinCoreRow; point: LatLng; radius: number | null;
  mode: "radius" | "circle" | "area"; band: { on: boolean; min: number; max: number };
  flag?: ReviewFlag;
};
export type ReviewInitial = {
  locality: string; country: string; elevation: { min: number; max: number } | null;
  review?: Review; autoFind: boolean; aiEnabled?: boolean;
};
export const BATCH_REVIEWS_KEY = "simplegeoref:gbif-reviews:v1";
export type ReviewStatus = "valid" | "not valid" | "valid · good as it gets" | "valid · could be improved" | "not valid · good as it gets" | "not valid · could be improved";
export type ReviewSubmission = { review: Review | null; status: ReviewStatus };
export type SavedBatchReview = ReviewSubmission & { occurrence: Occurrence; taxonKey?: number };
export function decisionStatus(valid: boolean, couldBeImproved: boolean): ReviewStatus {
  return valid ? couldBeImproved ? "valid · could be improved" : "valid · good as it gets" : "not valid";
}
export function reviewedBatchCsv(rows: SavedBatchReview[]): string {
  const fields = ["gbifID", "occurrenceID", "scientificName", "catalogNumber", "recordedBy", "recordNumber", "year", "reviewStatus", ...DARWIN_CORE_FIELDS];
  return [fields.map(csvCell).join(","), ...rows.map(({ occurrence, review, status }) => [String(occurrence.key), occurrence.occurrenceID ?? "", occurrence.scientificName ?? "", occurrence.catalogNumber ?? "", occurrence.recordedBy ?? "", occurrence.recordNumber ?? "", occurrenceYear(occurrence), status, ...DARWIN_CORE_FIELDS.map((key) => review?.standard[key] ?? (occurrence[key] === undefined ? "" : String(occurrence[key])))].map(csvCell).join(","))].join("\r\n") + "\r\n";
}
export function occurrenceLocality(row: Occurrence): string {
  return row.verbatimLocality?.trim() || row.locality?.trim() || "";
}
function finite(value: unknown): number | null {
  if (value === "" || value === null || value === undefined) return null;
  const n = Number(value); return Number.isFinite(n) ? n : null;
}
export function occurrenceElevation(row: Occurrence): { min: number; max: number } | null {
  const min = finite(row.minimumElevationInMeters) ?? finite(row.elevation);
  const max = finite(row.maximumElevationInMeters) ?? finite(row.elevation);
  if (min === null && max === null) {
    const match = row.verbatimElevation?.trim().replaceAll(",", "").match(/^(-?\d+(?:\.\d+)?)\s*(?:(?:-|–|—|to)\s*(-?\d+(?:\.\d+)?))?\s*(m|metres?|meters?|ft|feet|foot)?$/i);
    if (!match?.[1]) return null;
    const factor = /^(ft|feet|foot)$/i.test(match[3] ?? "") ? 0.3048 : 1;
    const low = Number(match[1]) * factor, high = Number(match[2] ?? match[1]) * factor;
    return { min: Math.min(low, high), max: Math.max(low, high) };
  }
  return { min: Math.min(min ?? max ?? 0, max ?? min ?? 0), max: Math.max(min ?? max ?? 0, max ?? min ?? 0) };
}
export function occurrenceInitial(row: Occurrence, review?: Review): ReviewInitial {
  const existing = review ?? originalReview(row);
  return {
    locality: review?.standard.verbatimLocality ?? occurrenceLocality(row),
    country: review?.standard.country ?? findCountry(row.countryCode ?? row.country ?? "")?.name ?? row.country ?? "",
    elevation: occurrenceElevation(row), autoFind: !existing,
    ...(existing ? { review: existing } : {}),
  };
}
export function hasCoordinates(row: Occurrence): boolean {
  return typeof row.decimalLatitude === "number" && Number.isFinite(row.decimalLatitude) && Math.abs(row.decimalLatitude) <= 90
    && typeof row.decimalLongitude === "number" && Number.isFinite(row.decimalLongitude) && Math.abs(row.decimalLongitude) <= 180;
}
export function occurrenceYear(row: Occurrence): string {
  return row.year !== undefined ? String(row.year) : row.eventDate?.match(/^\d{4}/)?.[0] ?? "";
}
/** Existing coordinates are evidence from GBIF, never a fabricated gazetteer match. */
export function originalReview(row: Occurrence): Review | undefined {
  if (!hasCoordinates(row) || row.decimalLatitude === undefined || row.decimalLongitude === undefined) return undefined;
  const point = { lat: row.decimalLatitude, lng: row.decimalLongitude };
  const radius = typeof row.coordinateUncertaintyInMeters === "number" && Number.isFinite(row.coordinateUncertaintyInMeters) && row.coordinateUncertaintyInMeters >= 0 ? row.coordinateUncertaintyInMeters : null;
  const country = findCountry(row.countryCode ?? row.country ?? "")?.name ?? row.country ?? "";
  const standard = Object.fromEntries(DARWIN_CORE_FIELDS.map((field) => [field, row[field] === undefined ? "" : String(row[field])])) as DarwinCoreRow;
  standard.verbatimLocality = occurrenceLocality(row);
  standard.locality = row.locality ?? standard.verbatimLocality;
  standard.country = country;
  standard.countryCode = findCountry(country)?.code.toUpperCase() ?? row.countryCode ?? "";
  const chosen = { name: occurrenceLocality(row) || `GBIF occurrence ${row.key}`, country, lat: point.lat, lng: point.lng, type: "gbif/occurrence", query: "", recordId: String(row.key), recordUrl: `https://www.gbif.org/occurrence/${row.key}`, bbox: null };
  const elevation = occurrenceElevation(row);
  const result: Result = { point, radius, wkt: row.footprintWKT ?? "", areaWkt: row.footprintWKT || null, chosen, candidates: [], parsed: { queries: [], offset: null, elevation, is_area: !!row.footprintWKT }, reasoning: "Original specimen coordinates supplied by GBIF; no gazetteer lookup performed.", usedAi: false, model: null, queriesTried: [], evidence: [], licence: "Original GBIF record" };
  return { standard, result, point, radius, mode: row.footprintWKT ? "area" : "radius", band: { on: !!elevation, min: elevation?.min ?? 500, max: elevation?.max ?? 1500 } };
}
const GEO_FIELDS = DARWIN_CORE_FIELDS.filter((field) => !["verbatimLocality", "locality", "country", "countryCode", "georeferenceRemarks", "georeferenceVerificationStatus"].includes(field));
function sameValue(before: string, after: string): boolean {
  return before === after || (before !== "" && after !== "" && finite(before) !== null && finite(before) === finite(after));
}
export function reviewFlag(row: Occurrence, standard: DarwinCoreRow, canBeImproved = false): ReviewFlag {
  if (canBeImproved) return "can_be_improved";
  const baseline = originalReview(row);
  if (!baseline) return "first_georef";
  const fields = [...GEO_FIELDS, "verbatimLocality", "locality", "country", "countryCode"] as const;
  return fields.some((field) => !sameValue(baseline.standard[field], standard[field])) ? "georef_edited" : "validated";
}
/** Compare with the untouched GBIF snapshot, not the last local edit. */
export function withOriginalRemarks(row: Occurrence, standard: DarwinCoreRow): DarwinCoreRow {
  const changes: string[] = [];
  for (const field of GEO_FIELDS) {
    const before = row[field] === undefined || row[field] === null ? "" : String(row[field]);
    const after = standard[field];
    if (sameValue(before, after)) continue;
    if (field === "footprintWKT") {
      changes.push(!before ? "New footprintWKT: polygon footprint added." : !after ? "Cleared original footprintWKT." : "Changed footprintWKT: original polygon footprint replaced.");
      continue;
    }
    changes.push(!before ? `New ${field}: ${after || "not supplied"}.` : !after ? `Cleared ${field} (original: ${before}).` : `Changed ${field}: ${before} → ${after}.`);
  }
  const oldLocality = occurrenceLocality(row);
  if (oldLocality !== standard.verbatimLocality) changes.push(`Changed locality: ${oldLocality || "not supplied"} → ${standard.verbatimLocality}.`);
  const country = findCountry(row.countryCode ?? row.country ?? "")?.name ?? row.country ?? "";
  if (country !== standard.country) changes.push(`Changed country: ${country || "not supplied"} → ${standard.country}.`);
  return { ...standard, georeferenceRemarks: [
    row.georeferenceRemarks ? `Original GBIF remarks: ${row.georeferenceRemarks}` : "",
    standard.georeferenceRemarks,
    `Reviewed from GBIF occurrence ${row.key}.`,
    ...changes,
    "Saved locally in SimpleGeoRef; original GBIF record unchanged.",
  ].filter(Boolean).join(" ") };
}

export type Species = { key: number; scientificName: string; rank?: string; status?: string };
const GBIF_API = "https://api.gbif.org/v1";
async function gbifJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`${GBIF_API}${path}`, signal ? { signal } : {});
  if (!response.ok) throw new Error("GBIF is unavailable. Please try again later.");
  return response.json() as Promise<T>;
}
export function searchSpecies(name: string): Promise<Species[]> {
  return gbifJson(`/species/suggest?${new URLSearchParams({ q: name.trim(), rank: "SPECIES", limit: "12" })}`);
}
export type OccurrencePage = { count: number; endOfRecords: boolean; results: Occurrence[] };
export const OCCURRENCE_PAGE_SIZE = 300;
export const GBIF_SEARCH_LIMIT = 100000;
export function searchOccurrences(key: number, offset: number, country: string, signal?: AbortSignal): Promise<OccurrencePage> {
  const params = new URLSearchParams({ taxonKey: String(key), offset: String(offset), limit: String(Math.min(OCCURRENCE_PAGE_SIZE, GBIF_SEARCH_LIMIT - offset)) });
  if (country) params.set("country", country.toUpperCase());
  return gbifJson(`/occurrence/search?${params}`, signal);
}
/** GBIF pages are fetched automatically, never by scrolling or by gazetteer lookups. */
export async function searchAllOccurrences(key: number, onProgress: (page: OccurrencePage) => void, signal?: AbortSignal): Promise<OccurrencePage> {
  const rows: Occurrence[] = [];
  const seen = new Set<number>();
  let offset = 0;
  let count = 0;
  let endOfRecords = false;
  while (offset < GBIF_SEARCH_LIMIT) {
    signal?.throwIfAborted();
    const page = await searchOccurrences(key, offset, "", signal);
    count = page.count;
    for (const row of page.results) {
      if (!seen.has(row.key)) { seen.add(row.key); rows.push(row); }
    }
    offset += page.results.length;
    endOfRecords = page.endOfRecords || offset >= count;
    const progress = { results: [...rows], count, endOfRecords };
    onProgress(progress);
    if (endOfRecords || page.results.length === 0) return progress;
  }
  return { results: rows, count, endOfRecords };
}
export function batchCsv(rows: { occurrence: Occurrence; review: Review }[]): string {
  const fields = ["gbifID", "occurrenceID", "scientificName", "catalogNumber", "recordedBy", "recordNumber", "year", "reviewFlag", ...DARWIN_CORE_FIELDS];
  return [fields.map(csvCell).join(","), ...rows.map(({ occurrence, review }) => [String(occurrence.key), occurrence.occurrenceID ?? "", occurrence.scientificName ?? "", occurrence.catalogNumber ?? "", occurrence.recordedBy ?? "", occurrence.recordNumber ?? "", occurrenceYear(occurrence), review.flag ?? "", ...DARWIN_CORE_FIELDS.map((key) => review.standard[key] ?? "")].map(csvCell).join(","))].join("\r\n") + "\r\n";
}