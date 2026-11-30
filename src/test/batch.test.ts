import { afterEach, describe, expect, it, vi } from "vitest";
import { occurrenceElevation, occurrenceInitial, withOriginalRemarks, searchOccurrences, searchSpecies, batchCsv, type Occurrence, type Review } from "@/lib/batch";
import { toDarwinCore } from "@/lib/darwin-core";
import type { Result } from "@/lib/resolve";

const original: Occurrence = { key: 123, catalogNumber: "K-456", countryCode: "MW", verbatimLocality: "Mulanje", locality: "processed", minimumElevationInMeters: 1500, maximumElevationInMeters: 1800, decimalLatitude: -15.9, decimalLongitude: 35.6, coordinateUncertaintyInMeters: 400, georeferenceRemarks: "Original note" };
const chosen = { name: "Mulanje, Malawi", country: "Malawi", lat: -15.93, lng: 35.6, type: "place/town", query: "Mulanje", recordId: "node/123", recordUrl: "https://www.openstreetmap.org/node/123", bbox: null };
const result: Result = { point: { lat: -15.93, lng: 35.6 }, radius: 2000, wkt: "", areaWkt: null, chosen, candidates: [chosen], parsed: { queries: ["Mulanje"], offset: null, elevation: { min: 1500, max: 1800 }, is_area: false }, reasoning: "Gazetteer match", usedAi: false, model: null, queriesTried: ["Mulanje"], evidence: [], licence: "ODbL" };
const standard = toDarwinCore({ result, verbatimLocality: "Mulanje", selectedCountry: "Malawi", point: result.point, radius: 2000, footprintWkt: "", georeferencedDate: "2026-11-30T14:00:00Z" });
afterEach(() => vi.unstubAllGlobals());
describe("GBIF batch rules", () => {
  it("prefills the original locality, country and elevation", () => {
    expect(occurrenceInitial(original)).toEqual({ locality: "Mulanje", country: "Malawi", elevation: { min: 1500, max: 1800 }, autoFind: true });
  });
  it("does not invent missing elevation and preserves zero elevations", () => {
    expect(occurrenceElevation({ key: 1 })).toBeNull();
    expect(occurrenceElevation({ key: 1, minimumElevationInMeters: 0 })).toEqual({ min: 0, max: 0 });
  });
  it("prefills clear verbatim elevation ranges and converts explicit feet to metres", () => {
    expect(occurrenceElevation({ key: 1, verbatimElevation: "1500-2000 m" })).toEqual({ min: 1500, max: 2000 });
    expect(occurrenceElevation({ key: 1, verbatimElevation: "1000 ft" })).toEqual({ min: 304.8, max: 304.8 });
    expect(occurrenceElevation({ key: 1, verbatimElevation: "-50–-20 m" })).toEqual({ min: -50, max: -20 });
    expect(occurrenceElevation({ key: 1, verbatimElevation: "near sea level" })).toBeNull();
  });
  it("records changed coordinates and uncertainty, with old and new values", () => {
    const updated = withOriginalRemarks(original, standard);
    expect(updated.georeferenceRemarks).toContain("Changed decimalLatitude: -15.9 → -15.930000.");
    expect(updated.georeferenceRemarks).toContain("Changed coordinateUncertaintyInMeters: 400 → 2000.");
    expect(updated.georeferenceRemarks).not.toContain("Changed decimalLongitude");
    expect(original.decimalLatitude).toBe(-15.9);
    expect(original.georeferenceRemarks).toBe("Original note");
  });
  it("records new fields separately and preserves original remarks", () => {
    const updated = withOriginalRemarks(original, standard);
    expect(updated.georeferenceRemarks).toContain("Original GBIF remarks: Original note");
    expect(updated.georeferenceRemarks).toContain("New geodeticDatum: WGS84.");
    expect(updated.georeferenceRemarks).toContain("original GBIF record unchanged");
  });
  it("does not run another lookup when reopening a saved review", () => {
    const review: Review = { result, standard, point: result.point, radius: 2000, mode: "radius", band: { on: true, min: 1500, max: 1800 } };
    expect(occurrenceInitial(original, review).autoFind).toBe(false);
    expect(occurrenceInitial(original, review).review?.point.lat).toBe(-15.93);
    expect(batchCsv([{ occurrence: original, review }])).toContain('"123","","","K-456"');
    expect(batchCsv([{ occurrence: original, review }])).toContain("Source: OpenStreetMap (ODbL)");
  });
  it("searches the chosen taxon with paging and the country constraint", async () => {
    const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ results: [], count: 0, endOfRecords: true }) });
    vi.stubGlobal("fetch", fetcher);
    await searchOccurrences(2891772, 50, "mw");
    expect(fetcher.mock.calls[0]?.[0]).toBe("https://api.gbif.org/v1/occurrence/search?taxonKey=2891772&offset=50&limit=50&country=MW");
    await searchSpecies(" Impatiens walleriana ");
    expect(fetcher.mock.calls[1]?.[0]).toContain("q=Impatiens+walleriana&rank=SPECIES");
  });
});