import { z } from "zod";
import { findCountry } from "./countries";
import { candidateExtent, GEONAMES_LICENCE, type Candidate } from "./gazetteer";

export const apiQuerySchema = z.object({ locality: z.string().trim().min(1).max(300), country: z.string().trim().max(100).default("") });
export type ApiQuery = z.infer<typeof apiQuerySchema>;
export type ApiStatus = "ok" | "no_match" | "error" | "rate_limited";
export type ApiMatch = {
  decimalLatitude: number | null; decimalLongitude: number | null; coordinateUncertaintyInMeters: number | null;
  geodeticDatum: "WGS84"; matchedName: string | null; matchedCountry: string | null;
  georeferenceSources: string | null; georeferenceProtocol: "SimpleGeoRef gazetteer lookup"; score: number | null;
};
export type ApiResponse = ApiMatch & { status: ApiStatus; query: ApiQuery; alternatives: ApiMatch[]; message?: string; retryAfterSeconds?: number };
export const CORS_HEADERS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, OPTIONS", "Access-Control-Allow-Headers": "Content-Type, Accept", "Access-Control-Max-Age": "86400", "Cache-Control": "no-store" };
export function apiJson(body: ApiResponse): Response { return Response.json(body, { status: 200, headers: CORS_HEADERS }); }
export function cacheKey(query: ApiQuery) { return { locality: query.locality.trim().toLowerCase(), country: query.country.trim().toLowerCase() }; }
export function emptyResponse(query: ApiQuery, status: ApiStatus, message?: string): ApiResponse {
  return { status, query, decimalLatitude: null, decimalLongitude: null, coordinateUncertaintyInMeters: null, geodeticDatum: "WGS84", matchedName: null, matchedCountry: null, georeferenceSources: null, georeferenceProtocol: "SimpleGeoRef gazetteer lookup", score: null, alternatives: [], ...(message ? { message } : {}) };
}
export function matchFields(c: Candidate): ApiMatch {
  const terms = c.query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const name = c.name.toLowerCase();
  const score = terms.length ? Math.round(100 * terms.filter((t) => name.includes(t)).length / terms.length) : 0;
  const extent = candidateExtent(c);
  return { decimalLatitude: c.lat, decimalLongitude: c.lng, coordinateUncertaintyInMeters: extent === null ? null : Math.max(1, Math.round(extent)), geodeticDatum: "WGS84", matchedName: c.name,
    matchedCountry: c.country ?? findCountry(c.name.split(",").at(-1) ?? "")?.name ?? null,
    georeferenceSources: `GeoNames; geonameId ${c.recordId ?? "unavailable"}; ${c.recordUrl ?? "https://www.geonames.org/"}; ${GEONAMES_LICENCE}`, georeferenceProtocol: "SimpleGeoRef gazetteer lookup", score };
}
export function resultResponse(query: ApiQuery, candidates: Candidate[]): ApiResponse {
  const seen = new Set<string>();
  const matches = candidates.filter((c) => { const key = c.recordId ?? `${c.name}:${c.lat}:${c.lng}`; if (seen.has(key)) return false; seen.add(key); return true; });
  const best = matches[0];
  if (!best) return emptyResponse(query, "no_match");
  return { status: "ok", query, ...matchFields(best), alternatives: matches.slice(1, 4).map(matchFields) };
}