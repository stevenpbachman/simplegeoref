/** Resolve a locality string: model parses it, Nominatim supplies coordinates, maths gives uncertainty when extent is known. */
import { applyOffset, circleWkt, geojsonToWkt, type LatLng, type Offset } from "./georef";
import { chatJson, type OrSettings } from "./openrouter";
import type { Country } from "./countries";
import { candidateExtent, NOMINATIM_LICENCE, searchGazetteer, type Candidate } from "./gazetteer";

export type { Candidate } from "./gazetteer";
export type Parsed = {
  queries: string[];
  offset: Offset | null;
  elevation: { min: number; max: number } | null;
  is_area: boolean;
  notes?: string;
};
export type Result = {
  point: LatLng;
  radius: number | null;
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
  timing?: { parseMs: number; gazetteerMs: number; pickMs: number; totalMs: number; cached: boolean | null };
};

const PARSE_SYS = `You are an expert biodiversity georeferencer following the Georeferencing Best Practices (Chapman & Wieczorek).
Parse a specimen locality description. NEVER output coordinates.
Return JSON only:
{"queries": string[]  // one gazetteer search string for the reference place, most specific first, each "place, admin area, country" in English/modern spelling,
 "offset": {"distance": number, "unit": "km"|"m"|"mi", "direction": compass word like "N","NNE" or degrees, "distanceText": the number exactly as written} | null,
 "elevation": {"min": number, "max": number} | null  // metres; convert feet; single value => min=max,
 "is_area": boolean  // true when the locality is a named area (park, forest, mountain range, district) rather than a point,
 "notes": string}`;

const PICK_SYS = `You are an expert biodiversity georeferencer. Choose the gazetteer candidate that is the reference place of the locality.
Consider country, admin areas, feature type and context. Return JSON only: {"choice": number (index), "reasoning": string (1-3 sentences explaining why this place and how offsets/elevation fit), "evidence": string[] (short phrases from the locality text and candidate details that support the choice)}`;

export async function resolveLocality(text: string, s: OrSettings | null, elevation: { min: number; max: number } | null = null, country: Country | null = null, signal?: AbortSignal): Promise<Result> {
  const started = performance.now();
  let parseMs = 0, pickMs = 0, cached: boolean | null = null;
  signal?.throwIfAborted();
  const context = country ? `Country constraint: ${country.name} (${country.code}). Only consider places in this country.\nLocality: ${text}` : text;
  let parsed: Parsed = { queries: [text], offset: null, elevation: null, is_area: false };
  const usedAi = !!s?.key;
  if (s?.key) {
    const stage = performance.now();
    parsed = await chatJson<Parsed>(s, PARSE_SYS, context, { ...(signal ? { signal } : {}), retries: false });
    parseMs = performance.now() - stage;
    if (!Array.isArray(parsed.queries) || !parsed.queries.length) parsed.queries = [text];
  }
  if (elevation) parsed.elevation = elevation;
  // One provider lookup per Find action; no fallback searches or retries.
  const query = parsed.queries.find((q) => typeof q === "string" && q.trim())?.trim() ?? text;
  parsed.queries = [query];
  signal?.throwIfAborted();
  const lookupStarted = performance.now();
  const candidates = await searchGazetteer(query, country, (hit) => { cached = hit; });
  const gazetteerMs = performance.now() - lookupStarted;
  signal?.throwIfAborted();
  if (!candidates.length) throw new Error(country ? `No gazetteer match found in ${country.name}. Try rewording the locality or changing the country.` : "No gazetteer match found. Try rewording the locality or adding the country.");

  let evidence: string[] = [];
  let idx = 0, reasoning = usedAi ? "" : "Best gazetteer match for the text (add an OpenRouter key for AI parsing of offsets and elevation).";
  if (s?.key && candidates.length > 1) {
    const list = candidates.map((c, i) => `${i}. ${c.name} [${c.type}]`).join("\n");
    const pickStarted = performance.now();
    const pick = await chatJson<{ choice: number; reasoning: string; evidence?: string[] }>(s, PICK_SYS, `Locality: ${context}\n\nCandidates:\n${list}`, { ...(signal ? { signal } : {}), retries: false });
    pickMs = performance.now() - pickStarted;
    if (Number.isInteger(pick.choice) && candidates[pick.choice]) idx = pick.choice;
    reasoning = pick.reasoning ?? "";
    if (Array.isArray(pick.evidence)) evidence = pick.evidence.filter((x) => typeof x === "string").slice(0, 6);
  } else if (s?.key) reasoning = "Only one gazetteer match was found.";

  const chosen = candidates[idx];
  if (!chosen) throw new Error("No reference place was selected.");
  const base = { lat: chosen.lat, lng: chosen.lng };
  const extent = candidateExtent(chosen);
  const offset = parsed.offset && isFinite(Number(parsed.offset.distance)) && parsed.offset.distance > 0 ? parsed.offset : null;
  const projected = applyOffset(base, extent ?? 0, offset);
  const point = projected.point;
  const radius = extent === null ? null : Math.max(projected.radius, 1);
  const areaWkt = geojsonToWkt(chosen.geojson);
  const wkt = !offset && areaWkt ? areaWkt : radius === null ? "" : circleWkt(point, radius);
  return { point, radius, wkt, areaWkt, chosen, candidates, parsed: { ...parsed, offset }, reasoning, usedAi, model: usedAi ? s?.model ?? null : null, queriesTried: [query], evidence, licence: NOMINATIM_LICENCE, timing: { parseMs, gazetteerMs, pickMs, totalMs: performance.now() - started, cached } };
}
