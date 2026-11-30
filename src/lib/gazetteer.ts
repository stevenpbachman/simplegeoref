import { z } from "zod";
import type { Country } from "./countries";
import type { Geo } from "./georef";

export type Candidate = { name: string; lat: number; lng: number; type: string; osmUrl: string | null; bbox: [number, number, number, number]; geojson?: Geo; query: string; country?: string; recordId?: string };
const rowSchema = z.object({
  display_name: z.string(), lat: z.coerce.number().min(-90).max(90), lon: z.coerce.number().min(-180).max(180),
  type: z.string(), category: z.string().optional(), osm_type: z.enum(["node", "way", "relation"]).optional(), osm_id: z.number().optional(),
  boundingbox: z.tuple([z.coerce.number(), z.coerce.number(), z.coerce.number(), z.coerce.number()]),
  address: z.object({ country: z.string().optional(), country_code: z.string().optional() }).optional(),
  geojson: z.object({ type: z.string(), coordinates: z.unknown().optional() }).optional(),
});

export class GazetteerError extends Error {
  constructor(message: string, public readonly retryAfterSeconds: number | null = null) { super(message); }
}

/** Shared browser/server lookup; callers own the upstream throttle. */
export async function searchGazetteer(q: string, country: Country | null, searchUrl = "https://nominatim.openstreetmap.org/search", headers: HeadersInit = {}): Promise<Candidate[]> {
  const url = new URL(searchUrl);
  for (const [key, value] of Object.entries({ format: "jsonv2", limit: "5", polygon_geojson: "1", polygon_threshold: "0.001", addressdetails: "1", q })) url.searchParams.set(key, value);
  if (country) url.searchParams.set("countrycodes", country.code);
  const res = await fetch(url, { headers: { "Accept-Language": "en", ...headers }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) {
    const raw = res.headers.get("retry-after");
    const retry = raw && /^\d+$/.test(raw) ? Number(raw) : raw ? Math.ceil((Date.parse(raw) - Date.now()) / 1000) : 60;
    throw new GazetteerError(`Gazetteer search failed (${res.status})`, res.status === 429 ? Math.max(1, Number.isFinite(retry) ? retry : 60) : null);
  }
  return z.array(rowSchema).max(50).parse(await res.json()).filter((r) => !country || !r.address?.country_code || r.address.country_code.toLowerCase() === country.code).map((r) => ({
    name: r.display_name, lat: r.lat, lng: r.lon, type: [r.category, r.type].filter(Boolean).join("/"),
    osmUrl: r.osm_type && r.osm_id ? `https://www.openstreetmap.org/${r.osm_type}/${r.osm_id}` : null,
    bbox: r.boundingbox, ...(r.geojson ? { geojson: r.geojson } : {}), query: q,
    ...(r.address?.country ? { country: r.address.country } : {}),
    ...(r.osm_type && r.osm_id ? { recordId: `${r.osm_type}/${r.osm_id}` } : {}),
  }));
}

export function fallbackQueries(text: string): string[] {
  const parts = text.split(",").map((p) => p.trim()).filter(Boolean);
  return parts.slice(1).map((_, i) => parts.slice(i + 1).join(", "));
}