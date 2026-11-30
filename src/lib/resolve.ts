/** Resolve a locality string: model parses it, Nominatim supplies real coordinates, maths gives uncertainty. */
import { applyOffset, bboxExtent, circleWkt, geojsonToWkt, type Geo, type LatLng, type Offset } from "./georef";
import { chatJson, type OrSettings } from "./openrouter";
import type { Country } from "./countries";

export type Candidate = { name: string; lat: number; lng: number; type: string; osmUrl: string | null; bbox: [number, number, number, number]; geojson?: Geo; query: string };
export type Parsed = {
  queries: string[];
  offset: Offset | null;
  elevation: { min: number; max: number } | null;
  is_area: boolean;
  notes?: string;
};
export type Result = {
  point: LatLng;
  radius: number;
  wkt: string;            // place outline when the locality is an area, otherwise the uncertainty circle
  areaWkt: string | null; // outline of the chosen place, when the gazetteer has one
  chosen: Candidate;
  candidates: Candidate[];
  parsed: Parsed;
  reasoning: string;
  usedAi: boolean;
  model: string | null;
  queriesTried: string[];
  evidence: string[];
  licence: string;
};

let lastCall = 0;
async function nominatim(q: string, country: Country | null): Promise<Candidate[]> {
  // Nominatim usage policy: at most one request per second.
  const wait = lastCall + 1100 - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastCall = Date.now();
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&polygon_geojson=1&polygon_threshold=0.001&q=${encodeURIComponent(q)}${country ? `&countrycodes=${encodeURIComponent(country.code)}` : ""}`;
  const res = await fetch(url, { headers: { "Accept-Language": "en" } });
  if (!res.ok) throw new Error(`Gazetteer search failed (${res.status})`);
  const rows = (await res.json()) as { display_name: string; lat: string; lon: string; type: string; category?: string; osm_type?: string; osm_id?: number; boundingbox: string[]; geojson?: Geo }[];
  return rows.map((r) => ({
    name: r.display_name, lat: Number(r.lat), lng: Number(r.lon), type: [r.category, r.type].filter(Boolean).join("/"), osmUrl: r.osm_type && r.osm_id ? `https://www.openstreetmap.org/${r.osm_type}/${r.osm_id}` : null,
    bbox: r.boundingbox.map(Number) as [number, number, number, number], ...(r.geojson ? { geojson: r.geojson } : {}), query: q,
  }));
}

const PARSE_SYS = `You are an expert biodiversity georeferencer following the Georeferencing Best Practices (Chapman & Wieczorek).
Parse a specimen locality description. NEVER output coordinates.
Return JSON only:
{"queries": string[]  // 1-4 gazetteer search strings for the reference place, most specific first, each "place, admin area, country" in English/modern spelling,
 "offset": {"distance": number, "unit": "km"|"m"|"mi", "direction": compass word like "N","NNE" or degrees, "distanceText": the number exactly as written} | null,
 "elevation": {"min": number, "max": number} | null  // metres; convert feet; single value => min=max,
 "is_area": boolean  // true when the locality is a named area (park, forest, mountain range, district) rather than a point,
 "notes": string}`;

const PICK_SYS = `You are an expert biodiversity georeferencer. Choose the gazetteer candidate that is the reference place of the locality.
Consider country, admin areas, feature type and context. Return JSON only: {"choice": number (index), "reasoning": string (1-3 sentences explaining why this place and how offsets/elevation fit), "evidence": string[] (short phrases from the locality text and candidate details that support the choice)}`;

export async function resolveLocality(text: string, s: OrSettings | null, elevation: { min: number; max: number } | null = null, country: Country | null = null): Promise<Result> {
  const context = country ? `Country constraint: ${country.name} (${country.code}). Only consider places in this country.\nLocality: ${text}` : text;
  let parsed: Parsed = { queries: [text], offset: null, elevation: null, is_area: false };
  const usedAi = !!s?.key;
  if (s?.key) {
    parsed = await chatJson<Parsed>(s, PARSE_SYS, context);
    if (!Array.isArray(parsed.queries) || !parsed.queries.length) parsed.queries = [text];
  }
  if (elevation) parsed.elevation = elevation;
  const candidates: Candidate[] = [];
  const tried = new Set<string>();
  const tryQ = async (q: string) => { if (tried.has(q)) return; tried.add(q); candidates.push(...(await nominatim(q, country))); };
  for (const q of parsed.queries.slice(0, 4)) { await tryQ(q); if (candidates.length >= 5) break; }
  // Fallback: drop the leading comma-separated part until something matches.
  const parts = text.split(",").map((p) => p.trim()).filter(Boolean);
  for (let i = 1; !candidates.length && i < parts.length; i++) await tryQ(parts.slice(i).join(", "));
  if (!candidates.length) throw new Error(country ? `No gazetteer match found in ${country.name}. Try rewording the locality or changing the country.` : "No gazetteer match found. Try rewording the locality or adding the country.");

  let evidence: string[] = [];
  let idx = 0, reasoning = usedAi ? "" : "Best gazetteer match for the text (add an OpenRouter key for AI parsing of offsets and elevation).";
  if (s?.key && candidates.length > 1) {
    const list = candidates.map((c, i) => `${i}. ${c.name} [${c.type}]`).join("\n");
    const pick = await chatJson<{ choice: number; reasoning: string; evidence?: string[] }>(s, PICK_SYS, `Locality: ${context}\n\nCandidates:\n${list}`);
    if (Number.isInteger(pick.choice) && candidates[pick.choice]) idx = pick.choice;
    reasoning = pick.reasoning ?? "";
    if (Array.isArray(pick.evidence)) evidence = pick.evidence.filter((x) => typeof x === "string").slice(0, 6);
  } else if (s?.key) reasoning = "Only one gazetteer match was found.";

  const chosen = candidates[idx];
  if (!chosen) throw new Error("No reference place was selected.");
  const base = { lat: chosen.lat, lng: chosen.lng };
  const extent = bboxExtent(base, chosen.bbox);
  const offset = parsed.offset && isFinite(Number(parsed.offset.distance)) && parsed.offset.distance > 0 ? parsed.offset : null;
  const { point, radius } = applyOffset(base, extent, offset);
  const areaWkt = geojsonToWkt(chosen.geojson);
  const wkt = !offset && areaWkt ? areaWkt : circleWkt(point, Math.max(radius, 1));
  return { point, radius: Math.max(radius, 1), wkt, areaWkt, chosen, candidates, parsed: { ...parsed, offset }, reasoning, usedAi, model: usedAi ? s?.model ?? null : null, queriesTried: [...tried], evidence, licence: "Data © OpenStreetMap contributors, ODbL 1.0" };
}
