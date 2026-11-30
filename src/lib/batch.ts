import { findCountry } from "./countries";
import { csvCell, DARWIN_CORE_FIELDS, type DarwinCoreRow } from "./darwin-core";
import type { Result } from "./resolve";
import type { LatLng } from "./georef";

export type Occurrence = {
  key: number; scientificName?: string; catalogNumber?: string; country?: string; countryCode?: string;
  locality?: string; verbatimLocality?: string; stateProvince?: string; county?: string; municipality?: string;
  institutionCode?: string; collectionCode?: string; recordedBy?: string; eventDate?: string; basisOfRecord?: string;
  minimumElevationInMeters?: number | string; maximumElevationInMeters?: number | string; elevation?: number;
  verbatimElevation?: string; decimalLatitude?: number; decimalLongitude?: number;
  coordinateUncertaintyInMeters?: number; geodeticDatum?: string; footprintWKT?: string; footprintSRS?: string;
  georeferenceRemarks?: string; georeferenceSources?: string; georeferenceProtocol?: string; georeferencedDate?: string;
  georeferenceVerificationStatus?: string; datasetName?: string; occurrenceID?: string;
};
export type Review = {
  result: Result; standard: DarwinCoreRow; point: LatLng; radius: number | null;
  mode: "radius" | "circle" | "area"; band: { on: boolean; min: number; max: number };
};
export type ReviewInitial = {
  locality: string; country: string; elevation: { min: number; max: number } | null;
  review?: Review; autoFind: boolean; aiEnabled?: boolean;
};
export const BATCH_REVIEWS_KEY = "simplegeoref:gbif-reviews:v1";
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
  return {
    locality: review?.standard.verbatimLocality ?? occurrenceLocality(row),
    country: review?.standard.country ?? findCountry(row.countryCode ?? row.country ?? "")?.name ?? row.country ?? "",
    elevation: occurrenceElevation(row), autoFind: !review,
    ...(review ? { review } : {}),
  };
}
const GEO_FIELDS = ["decimalLatitude", "decimalLongitude", "coordinateUncertaintyInMeters", "geodeticDatum", "minimumElevationInMeters", "maximumElevationInMeters", "footprintWKT", "footprintSRS", "georeferenceProtocol", "georeferenceSources", "georeferencedDate"] as const;
/** Compare with the untouched GBIF snapshot, not the last local edit. */
export function withOriginalRemarks(row: Occurrence, standard: DarwinCoreRow): DarwinCoreRow {
  const changes: string[] = [];
  for (const field of GEO_FIELDS) {
    const before = row[field] === undefined || row[field] === null ? "" : String(row[field]);
    const after = standard[field];
    if (before === after || (before !== "" && after !== "" && finite(before) !== null && finite(before) === finite(after))) continue;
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
export const OCCURRENCE_PAGE_SIZE = 50;
export function searchOccurrences(key: number, offset: number, country: string): Promise<OccurrencePage> {
  const params = new URLSearchParams({ taxonKey: String(key), offset: String(offset), limit: String(OCCURRENCE_PAGE_SIZE) });
  if (country) params.set("country", country.toUpperCase());
  return gbifJson(`/occurrence/search?${params}`);
}
export function batchCsv(rows: { occurrence: Occurrence; review: Review }[]): string {
  const fields = ["gbifID", "occurrenceID", "scientificName", "catalogNumber", ...DARWIN_CORE_FIELDS];
  return [fields.map(csvCell).join(","), ...rows.map(({ occurrence, review }) => [String(occurrence.key), occurrence.occurrenceID ?? "", occurrence.scientificName ?? "", occurrence.catalogNumber ?? "", ...DARWIN_CORE_FIELDS.map((key) => review.standard[key])].map(csvCell).join(","))].join("\r\n") + "\r\n";
}