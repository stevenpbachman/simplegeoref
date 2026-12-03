import { afterEach, describe, expect, it, vi } from "vitest";
import { decisionStatus, reviewedBatchCsv, occurrenceElevation, occurrenceInitial, occurrenceYear, hasCoordinates, originalReview, reviewFlag, withOriginalRemarks, searchAllOccurrences, searchOccurrences, searchSpecies, batchCsv, type Occurrence, type Review } from "@/lib/batch";
import { toDarwinCore } from "@/lib/darwin-core";
import type { Result } from "@/lib/resolve";

const original: Occurrence = { key: 123, catalogNumber: "K-456", countryCode: "MW", verbatimLocality: "Mulanje", locality: "processed", minimumElevationInMeters: 1500, maximumElevationInMeters: 1800, decimalLatitude: -15.9, decimalLongitude: 35.6, coordinateUncertaintyInMeters: 400, georeferenceRemarks: "Original note" };
const chosen = { name: "Mulanje, Malawi", country: "Malawi", lat: -15.93, lng: 35.6, type: "place/town", query: "Mulanje", recordId: "node/123", recordUrl: "https://www.openstreetmap.org/node/123", bbox: null };
const result: Result = { point: { lat: -15.93, lng: 35.6 }, radius: 2000, wkt: "", areaWkt: null, chosen, candidates: [chosen], parsed: { queries: ["Mulanje"], offset: null, elevation: { min: 1500, max: 1800 }, is_area: false }, reasoning: "Gazetteer match", usedAi: false, model: null, queriesTried: ["Mulanje"], evidence: [], licence: "ODbL" };
const standard = toDarwinCore({ result, verbatimLocality: "Mulanje", selectedCountry: "Malawi", point: result.point, radius: 2000, footprintWkt: "", georeferencedDate: "2026-11-30T14:00:00Z" });
afterEach(() => vi.unstubAllGlobals());
describe("GBIF batch rules", () => {
  it("records not valid without a disabled precision choice", () => {
    expect(decisionStatus(false, false)).toBe("not valid");
    expect(decisionStatus(false, true)).toBe("not valid");
  });
  it("concatenates valid with good as it gets", () => {
    expect(decisionStatus(true, false)).toBe("valid · good as it gets");
  });
  it("concatenates valid with could be improved", () => {
    expect(decisionStatus(true, true)).toBe("valid · could be improved");
  });
  it("exports decisions for records without coordinates without inventing a point", () => {
    const csv = reviewedBatchCsv([{ occurrence: { key: 1, catalogNumber: "SB-1" }, review: null, status: "not valid · could be improved" }]);
    expect(csv).toContain('"reviewStatus"');
    expect(csv).toContain('"not valid · could be improved"');
    const fields = csv.split("\r\n")[0]?.split(",");
    const values = csv.split("\r\n")[1]?.split(",");
    expect(values?.[fields?.indexOf('"decimalLatitude"') ?? -1]).toBe('""');
    expect(values?.[fields?.indexOf('"decimalLongitude"') ?? -1]).toBe('""');
  });
  it("prefills the original locality, country and elevation", () => {
    expect(occurrenceInitial(original)).toMatchObject({ locality: "Mulanje", country: "Malawi", elevation: { min: 1500, max: 1800 }, autoFind: false, review: { point: { lat: -15.9, lng: 35.6 }, radius: 400 } });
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
    expect(fetcher.mock.calls[0]?.[0]).toBe("https://api.gbif.org/v1/occurrence/search?taxonKey=2891772&offset=50&limit=300&country=MW");
    await searchSpecies(" Impatiens walleriana ");
    expect(fetcher.mock.calls[1]?.[0]).toContain("q=Impatiens+walleriana&rank=SPECIES");
  });
  it("flags newly georeferenced specimens as first_georef", () => {
    expect(reviewFlag({ key: 1 }, standard)).toBe("first_georef");
    expect(occurrenceInitial({ key: 1, locality: "Mulanje" }).autoFind).toBe(true);
  });
  it("loads the full GBIF result set automatically rather than just the first page", async () => {
    const fetcher = vi.fn().mockImplementation(async (url: string) => {
      const offset = Number(new URL(url).searchParams.get("offset"));
      return { ok: true, json: async () => ({ count: 650, endOfRecords: offset === 600, results: Array.from({ length: Math.min(300, 650 - offset) }, (_, i) => ({ key: offset + i })) }) };
    });
    vi.stubGlobal("fetch", fetcher);
    const progress = vi.fn();
    const all = await searchAllOccurrences(2891772, progress);
    expect(all.results).toHaveLength(650);
    expect(all.results[649]?.key).toBe(649);
    expect(all.endOfRecords).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(progress.mock.calls.map(([page]) => page.results.length)).toEqual([300, 600, 650]);
  });
  it("caps batch loading at 1,000 records while preserving the full GBIF total", async () => {
    const fetcher = vi.fn().mockImplementation(async (url: string) => {
      const params = new URL(url).searchParams;
      const offset = Number(params.get("offset"));
      return { ok: true, json: async () => ({ count: 8514, endOfRecords: false, results: Array.from({ length: Number(params.get("limit")) }, (_, i) => ({ key: offset + i })) }) };
    });
    vi.stubGlobal("fetch", fetcher);
    const all = await searchAllOccurrences(1, () => {});
    expect(all.results).toHaveLength(1000);
    expect(all.count).toBe(8514);
    expect(all.endOfRecords).toBe(false);
    expect(fetcher).toHaveBeenCalledTimes(4);
    expect(fetcher).toHaveBeenLastCalledWith("https://api.gbif.org/v1/occurrence/search?taxonKey=1&offset=900&limit=100", {});
  });
  it("stops automatic GBIF loading when cancelled", async () => {
    const controller = new AbortController();
    const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ count: 650, endOfRecords: false, results: [{ key: 1 }] }) });
    vi.stubGlobal("fetch", fetcher);
    await expect(searchAllOccurrences(1, () => controller.abort(), controller.signal)).rejects.toThrow();
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("flags unchanged existing coordinates as validated without inventing metadata or footprint", () => {
    const review = originalReview(original);
    if (!review) throw new Error("Missing original review");
    expect(reviewFlag(original, review.standard)).toBe("validated");
    expect(review.standard.footprintWKT).toBe("");
    expect(review.standard.geodeticDatum).toBe("");
    expect(review.standard.georeferenceSources).toBe("");
  });
  it("flags edits to coordinates, uncertainty, elevation, locality and selected footprint as georef_edited", () => {
    const review = originalReview(original);
    if (!review) throw new Error("Missing original review");
    for (const change of [{ decimalLatitude: "-15.93" }, { coordinateUncertaintyInMeters: "250" }, { minimumElevationInMeters: "1600" }, { verbatimLocality: "Mulanje summit" }, { footprintWKT: "POLYGON ((35 -16,36 -16,36 -15,35 -16))" }]) {
      expect(reviewFlag(original, { ...review.standard, ...change })).toBe("georef_edited");
    }
  });
  it("flags can_be_improved even when coordinates were edited", () => {
    expect(reviewFlag(original, standard, true)).toBe("can_be_improved");
  });
  it("preserves an original footprint and missing uncertainty for validation", () => {
    const wkt = "POLYGON ((35 -16,36 -16,36 -15,35 -16))";
    const review = originalReview({ key: 1, decimalLatitude: 0, decimalLongitude: 0, footprintWKT: wkt, footprintSRS: "EPSG:4326" });
    expect(review?.radius).toBeNull();
    expect(review?.mode).toBe("area");
    expect(review?.standard.footprintWKT).toBe(wkt);
    expect(review?.result.areaWkt).toBe(wkt);
    expect(hasCoordinates({ key: 1, decimalLatitude: 0, decimalLongitude: 0 })).toBe(true);
    expect(hasCoordinates({ key: 1, decimalLatitude: 91, decimalLongitude: 0 })).toBe(false);
    expect(hasCoordinates({ key: 1, decimalLatitude: 1 })).toBe(false);
  });
  it("exports collector, collector number, collection year, selected WKT and review flag", () => {
    const wkt = "POLYGON ((35 -16,36 -16,36 -15,35 -16))";
    const csv = batchCsv([{ occurrence: { key: 1, recordedBy: "S. Bachman", recordNumber: "SB-42", year: 1998 }, review: { result, standard: { ...standard, footprintWKT: wkt }, point: result.point, radius: 2000, mode: "area", band: { on: false, min: 0, max: 0 }, flag: "validated" } }]);
    expect(csv).toContain('"S. Bachman","SB-42","1998","validated"');
    expect(csv).toContain(wkt);
    expect(occurrenceYear({ key: 1, eventDate: "2001-06-12" })).toBe("2001");
  });
});
import { parseOccurrenceFile as parseUpload, occurrenceTemplateCsv, TEMPLATE_FIELDS } from "@/lib/batch";
describe("specimen template", () => {
  it("offers every column the uploader accepts, with a parseable example row", () => {
    const csv = occurrenceTemplateCsv();
    const header = csv.split("\r\n")[0]?.split(",").map((cell) => cell.replaceAll('"', ""));
    if (!header) throw new Error("Template has no header row");
    expect(header).toEqual([...TEMPLATE_FIELDS]);
    for (const field of ["gbifID", "locality", "decimalLatitude", "decimalLongitude", "recordedBy", "recordNumber", "catalogNumber", "year", "country", "coordinateUncertaintyInMeters", "footprintWKT"]) {
      expect(header).toContain(field);
    }
    const rows = parseUpload(csv, "template.csv");
    expect(rows).toHaveLength(1);
    const row = rows[0];
    if (!row) throw new Error("Template example row did not parse");
    expect(row.locality).toBe("Mulanje Massif");
    expect(row.verbatimLocality).toBe("Mulanje Massif, forest edge near Likhubula Falls");
    expect(row.decimalLatitude).toBe(-15.910880);
    expect(row.year).toBe(1998);
    expect(row.recordedBy).toBe("S. Bachman");
    expect(row.footprintWKT).toContain("POLYGON");
    expect(row.key).toBeLessThan(0);
  });
});
describe("uploaded specimen files", () => {
  it("reads GBIF tab-separated downloads with gbifID keys and numbers", () => {
    const rows = parseUpload("gbifID\tlocality\tdecimalLatitude\tdecimalLongitude\trecordedBy\tyear\n123\tZomba\t-15.38\t35.31\tBachman\t1990\n");
    expect(rows).toEqual([{ key: 123, locality: "Zomba", decimalLatitude: -15.38, decimalLongitude: 35.31, recordedBy: "Bachman", year: 1990 }]);
  });
  it("reads quoted CSV and gives rows without gbifID distinct local keys", () => {
    const rows = parseUpload('catalogNumber,locality,country\r\nK1,"Mulanje, near ""Likhubula""",Malawi\r\nK2,Zomba,\r\n', "kew.csv");
    expect(rows[0]?.locality).toBe('Mulanje, near "Likhubula"');
    expect(rows[1]?.country).toBeUndefined();
    expect(rows[0]!.key).toBeLessThan(0);
    expect(rows[0]!.key).not.toBe(rows[1]!.key);
  });
  it("rejects files without locality or coordinate columns", () => {
    expect(() => parseUpload("name,notes\na,b\n")).toThrow(/column names/);
  });
});
