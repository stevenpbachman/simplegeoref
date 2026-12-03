import { z } from "zod";
import type { Country } from "./countries";
import { bboxExtent, type Geo, type LatLng } from "./georef";
import { lookupGazetteer } from "./gazetteer.functions";
import { OSM_SOURCE } from "./osm";

export const NOMINATIM_LICENCE = "© OpenStreetMap contributors, ODbL; Nominatim";
export type Candidate = { name: string; lat: number; lng: number; type: string; recordUrl: string | null; bbox: [number, number, number, number] | null; geojson?: Geo; query: string; country?: string; recordId?: string; countryCode?: string; stateProvince?: string };
const rowSchema = z.object({
  display_name: z.string(), lat: z.coerce.number().min(-90).max(90), lon: z.coerce.number().min(-180).max(180),
  type: z.string(), category: z.string().optional(), osm_type: z.enum(["node", "way", "relation"]).optional(), osm_id: z.number().int().positive().optional(),
  boundingbox: z.tuple([z.coerce.number().min(-90).max(90), z.coerce.number().min(-90).max(90), z.coerce.number().min(-180).max(180), z.coerce.number().min(-180).max(180)]).nullish(),
  address: z.object({ country: z.string().optional(), country_code: z.string().optional(), state: z.string().optional() }).optional(),
  geojson: z.object({ type: z.string(), coordinates: z.unknown().optional() }).optional(),
});

export function candidateExtent(c: Candidate): number | null { return c.bbox ? bboxExtent({ lat: c.lat, lng: c.lng }, c.bbox) : null; }

export class GazetteerError extends Error {
  constructor(message: string, public readonly retryAfterSeconds: number | null = null) { super(message); }
}

/** Coordinates, boundaries and record IDs always come from Nominatim, not AI. */
export function parseNominatim(payload: unknown, query: string, country: Country | null): Candidate[] {
  return z.array(rowSchema).max(50).parse(payload).filter((r) => !country || r.address?.country_code?.toLowerCase() === country.code).map((r) => ({
    name: r.display_name, lat: r.lat, lng: r.lon, type: [r.category, r.type].filter(Boolean).join("/"),
    recordUrl: r.osm_type && r.osm_id ? `https://www.openstreetmap.org/${r.osm_type}/${r.osm_id}` : null,
    bbox: r.boundingbox ?? null, query,
    ...(r.geojson ? { geojson: r.geojson } : {}),
    ...(r.address?.country_code ? { countryCode: r.address.country_code } : {}),
    ...(r.address?.state ? { stateProvince: r.address.state } : {}),
    ...(r.address?.country ? { country: r.address.country } : {}),
    ...(r.osm_type && r.osm_id ? { recordId: `${r.osm_type}/${r.osm_id}` } : {}),
  }));
}

/** Server use only via shared cache/throttle orchestration. */
export async function searchNominatim(q: string, country: Country | null, searchUrl: string, reverse?: LatLng): Promise<Candidate[]> {
  const url = new URL(searchUrl);
  if (url.protocol !== "https:" || url.username || url.password) throw new GazetteerError("Invalid Nominatim service configuration.");
  for (const [key, value] of Object.entries({ q, format: "jsonv2", limit: "5", polygon_geojson: "1", polygon_threshold: "0.001", addressdetails: "1" })) url.searchParams.set(key, value);
  if (country) url.searchParams.set("countrycodes", country.code);
  if (reverse) {
    url.pathname = url.pathname.replace(/\/search\/?$/, "/reverse");
    url.searchParams.delete("q"); url.searchParams.delete("countrycodes");
    url.searchParams.set("lat", String(reverse.lat)); url.searchParams.set("lon", String(reverse.lng));
  }
  const res = await fetch(url, { headers: { "Accept-Language": "en", "User-Agent": "SimpleGeoRef/1.0 (s.bachman@kew.org)", "Referer": "https://simplegeoref.lovable.app/" }, redirect: "manual", signal: AbortSignal.timeout(8000) });
  if (!res.ok) {
    const raw = res.headers.get("retry-after");
    const retry = raw && /^\d+$/.test(raw) ? Number(raw) : raw ? Math.ceil((Date.parse(raw) - Date.now()) / 1000) : 60;
    throw new GazetteerError(`Gazetteer search failed (${res.status})`, res.status === 429 ? Math.max(1, Number.isFinite(retry) ? retry : 60) : null);
  }
  const payload: unknown = await res.json();
  return parseNominatim(reverse ? (payload && typeof payload === "object" && "error" in payload ? [] : [payload]) : payload, q, reverse ? null : country);
}

export function candidateSources(c: Candidate): string {
  return `Nominatim / OpenStreetMap; record ${c.recordId ?? "unavailable"}; ${c.recordUrl ?? "https://www.openstreetmap.org/"}; ${NOMINATIM_LICENCE}; ${OSM_SOURCE}`;
}

/** User-triggered web lookups share a cache and a global upstream throttle. */
export async function searchGazetteer(q: string, country: Country | null, onCache?: (cached: boolean) => void, reverse?: LatLng): Promise<Candidate[]> {
  const data = await lookupGazetteer({ data: { locality: q, country: country?.code ?? "", ...(reverse ? { reverse } : {}) } });
  onCache?.(data.cached ?? false);
  if (data.status === "ok" || data.status === "no_match") return data.candidates ?? [];
  throw new GazetteerError(data.message ?? (data.status === "rate_limited" ? `Gazetteer is busy. Retry in ${data.retryAfterSeconds ?? 60} seconds.` : "Nominatim search failed."), data.retryAfterSeconds ?? null);
}

