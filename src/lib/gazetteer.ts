import { z } from "zod";
import type { Country } from "./countries";
import { bboxExtent, type Geo } from "./georef";

export const GEONAMES_URL = "https://secure.geonames.org/searchJSON";
export const GEONAMES_LICENCE = "Data © GeoNames, CC BY 4.0";
export type Candidate = { name: string; lat: number; lng: number; type: string; recordUrl: string | null; bbox: [number, number, number, number] | null; geojson?: Geo; query: string; country?: string; recordId?: string };
const rowSchema = z.object({
  name: z.string(), lat: z.coerce.number().min(-90).max(90), lng: z.coerce.number().min(-180).max(180),
  geonameId: z.number().int().positive(), fcl: z.string().optional(), fcode: z.string().optional(),
  adminName1: z.string().optional(), adminName2: z.string().optional(), countryName: z.string().optional(), countryCode: z.string().optional(),
  bbox: z.object({ south: z.coerce.number().min(-90).max(90), north: z.coerce.number().min(-90).max(90), west: z.coerce.number().min(-180).max(180), east: z.coerce.number().min(-180).max(180) }).nullish(),
});

export function candidateExtent(c: Candidate): number | null { return c.bbox ? bboxExtent({ lat: c.lat, lng: c.lng }, c.bbox) : null; }

export class GazetteerError extends Error {
  constructor(message: string, public readonly retryAfterSeconds: number | null = null) { super(message); }
}

/** GeoNames response adapter; no guessed coordinates, extents or boundaries. */
export function parseGeoNames(payload: unknown, query: string, country: Country | null): Candidate[] {
  const data = z.object({ geonames: z.array(rowSchema).max(50) }).parse(payload);
  return data.geonames.filter((r) => !country || r.countryCode?.toLowerCase() === country.code).map((r) => ({
    name: [r.name, r.adminName2, r.adminName1, r.countryName].filter((v, i, a) => v && a.indexOf(v) === i).join(", "),
    lat: r.lat, lng: r.lng, type: [r.fcl, r.fcode].filter(Boolean).join("/"), recordUrl: `https://www.geonames.org/${r.geonameId}/`,
    bbox: r.bbox ? [r.bbox.south, r.bbox.north, r.bbox.west, r.bbox.east] : null, query,
    ...(r.countryName ? { country: r.countryName } : {}), recordId: String(r.geonameId),
  }));
}

/** Server use only via shared cache/throttle orchestration. */
export async function searchGeoNames(q: string, country: Country | null, username: string): Promise<Candidate[]> {
  const url = new URL(GEONAMES_URL);
  for (const [key, value] of Object.entries({ q, username, maxRows: "5", style: "FULL", inclBbox: "true", lang: "en", isNameRequired: "true" })) url.searchParams.set(key, value);
  if (country) url.searchParams.set("country", country.code.toUpperCase());
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  // GeoNames returns account errors as JSON with HTTP 401 as well as HTTP 200.
  const payload: unknown = await res.json().catch(() => null);
  const status = z.object({ status: z.object({ value: z.number(), message: z.string().optional() }) }).safeParse(payload);
  if (status.success) {
    const code = status.data.status.value;
    const now = new Date();
    const retry = code === 18 ? Math.ceil((Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1) - now.getTime()) / 1000) : code === 19 ? 3600 - now.getUTCMinutes() * 60 - now.getUTCSeconds() : code === 20 ? 86400 : null;
    throw new GazetteerError(code === 10 ? "GeoNames account is invalid or web services are not enabled." : `GeoNames service error (${code}).`, retry);
  }
  if (!res.ok) {
    const raw = res.headers.get("retry-after");
    const retry = raw && /^\d+$/.test(raw) ? Number(raw) : raw ? Math.ceil((Date.parse(raw) - Date.now()) / 1000) : 60;
    throw new GazetteerError(`Gazetteer search failed (${res.status})`, res.status === 429 ? Math.max(1, Number.isFinite(retry) ? retry : 60) : null);
  }
  return parseGeoNames(payload, q, country);
}

/** Browser queries go through Cloud so all users share cache and GeoNames quotas. */
export async function searchGazetteer(q: string, country: Country | null): Promise<Candidate[]> {
  const params = new URLSearchParams({ locality: q });
  if (country) params.set("country", country.code);
  const response = await fetch(`/api/public/gazetteer?${params}`);
  if (!response.ok) throw new GazetteerError(`Gazetteer service failed (${response.status}).`);
  const data = await response.json() as { status: string; candidates?: Candidate[]; message?: string; retryAfterSeconds?: number };
  if (data.status === "ok" || data.status === "no_match") return data.candidates ?? [];
  throw new GazetteerError(data.message ?? (data.status === "rate_limited" ? `GeoNames limit reached. Retry in ${data.retryAfterSeconds ?? 60} seconds.` : "GeoNames search failed."), data.retryAfterSeconds ?? null);
}

export function fallbackQueries(text: string): string[] {
  const parts = text.split(",").map((p) => p.trim()).filter(Boolean);
  return parts.slice(1).map((_, i) => parts.slice(i + 1).join(", "));
}