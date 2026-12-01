import { describe, expect, it } from "vitest";
import { DARWIN_CORE_FIELDS, csvCell, darwinCoreCsv, dwcClipboardText, dwcValuesLine, standardResultsText, toDarwinCore, type StandardResultInput } from "@/lib/darwin-core";
import type { Result } from "@/lib/resolve";
import { attributedResult } from "@/lib/osm";

const chosen = { name: "Mulanje, Malawi", lat: -15.93, lng: 35.6, type: "place/town", recordId: "node/925789", recordUrl: "https://www.openstreetmap.org/node/925789", bbox: null, country: "Malawi", query: "Mulanje" };
const result: Result = {
  point: { lat: -15.93, lng: 35.6 }, radius: 2000, wkt: "POLYGON((35 -15, 36 -15, 35 -15))", areaWkt: null,
  chosen, candidates: [chosen], parsed: { queries: ["Mulanje"], offset: null, elevation: { min: 1500, max: 1800 }, is_area: false },
  reasoning: "Matching locality and country.", usedAi: false, model: null, queriesTried: ["Mulanje"], evidence: [], licence: "© OpenStreetMap contributors, ODbL; Nominatim",
};
const input: StandardResultInput = { result, verbatimLocality: "  Mulanje, Malawi  ", selectedCountry: "Malawi", point: result.point, radius: 2000, footprintWkt: result.wkt, georeferencedDate: "2026-11-30T13:47:00.000Z" };

describe("Darwin Core result mapping", () => {
  it("keeps the required ODbL provenance in exported and copied georeferences", () => {
    const row = toDarwinCore(input);
    expect(row.georeferenceSources).toContain("Source: OpenStreetMap (ODbL)");
    expect(darwinCoreCsv(row)).toContain("Source: OpenStreetMap (ODbL)");
    expect(standardResultsText(row)).toContain("Source: OpenStreetMap (ODbL)");
    expect(attributedResult("-15.930000, 35.600000")).toBe("-15.930000, 35.600000\nSource: OpenStreetMap (ODbL)");
  });
  it("exports coordinates, datum, uncertainty and country under Darwin Core terms", () => {
    expect(toDarwinCore(input)).toMatchObject({ decimalLatitude: "-15.930000", decimalLongitude: "35.600000", geodeticDatum: "WGS84", coordinateUncertaintyInMeters: "2000", country: "Malawi", countryCode: "MW" });
  });
  it("preserves original locality while using a trimmed locality description", () => {
    expect(toDarwinCore(input).verbatimLocality).toBe("  Mulanje, Malawi  ");
    expect(toDarwinCore(input).locality).toBe("Mulanje, Malawi");
  });
  it("uses current manual adjustments instead of the original result", () => {
    const row = toDarwinCore({ ...input, point: { lat: -15.94, lng: 35.61 }, radius: 3000, footprintWkt: "POLYGON((0 0, 1 1, 0 0))" });
    expect(row.decimalLatitude).toBe("-15.940000");
    expect(row.decimalLongitude).toBe("35.610000");
    expect(row.coordinateUncertaintyInMeters).toBe("3000");
    expect(row.footprintWKT).toBe("POLYGON((0 0, 1 1, 0 0))");
    expect(row.georeferenceRemarks).toContain("Coordinates manually adjusted");
    expect(row.georeferenceRemarks).toContain("radius manually adjusted");
  });
  it("leaves unavailable uncertainty and footprint blank, never zero or null text", () => {
    const row = toDarwinCore({ ...input, result: { ...result, radius: null }, radius: null, footprintWkt: "" });
    expect(row.coordinateUncertaintyInMeters).toBe("");
    expect(row.footprintWKT).toBe("");
    expect(row.footprintSRS).toBe("");
  });
  it("exports elevation bounds in metres and preserves unknown elevation as blank", () => {
    expect(toDarwinCore(input)).toMatchObject({ minimumElevationInMeters: "1500", maximumElevationInMeters: "1800" });
    const row = toDarwinCore({ ...input, result: { ...result, parsed: { ...result.parsed, elevation: null } } });
    expect(row.minimumElevationInMeters).toBe("");
    expect(row.maximumElevationInMeters).toBe("");
  });
  it("exports source IDs and the actual georeference date without claiming verification", () => {
    const row = toDarwinCore(input);
    expect(row.georeferenceSources).toContain("Nominatim / OpenStreetMap; record node/925789");
    expect(row.georeferencedDate).toBe("2026-11-30T13:47:00.000Z");
    expect(row.georeferenceVerificationStatus).toBe("unverified");
    expect(row.georeferenceProtocol).toContain("SimpleGeoRef gazetteer lookup");
  });
  it("records AI-assisted methods separately from gazetteer-only methods", () => {
    const row = toDarwinCore({ ...input, result: { ...result, usedAi: true, model: "open-model" } });
    expect(row.georeferenceProtocol).toContain("AI-assisted");
    expect(row.georeferenceRemarks).toContain("open-model via OpenRouter");
  });
});

describe("standard result serialization", () => {
  it("CSV has only the standard headers and quotes commas, quotes and line breaks", () => {
    const row = toDarwinCore({ ...input, verbatimLocality: 'Mulanje, "ridge"\nnorth' });
    const csv = darwinCoreCsv(row);
    expect(csv.split("\r\n")[0]).toBe(DARWIN_CORE_FIELDS.map((key) => `"${key}"`).join(","));
    expect(csv).toContain('"Mulanje, ""ridge""\nnorth"');
    expect(csv).toContain('"-15.930000"');
  });
  it("neutralises spreadsheet formula input but preserves real negative coordinates", () => {
    const row = toDarwinCore({ ...input, verbatimLocality: '=HYPERLINK("https://example.com")' });
    const csv = darwinCoreCsv(row);
    expect(csv).toContain("'=HYPERLINK");
    expect(csv).not.toContain("'-15.930000");
  });
  it("copies field names above values, both comma-separated in Darwin Core order", () => {
    const row = toDarwinCore(input);
    const [header, values, ...rest] = dwcClipboardText(row).split("\n");
    expect(rest).toHaveLength(0);
    expect(header).toBe(DARWIN_CORE_FIELDS.map(csvCell).join(","));
    expect(values).toBe(dwcValuesLine(row));
    expect(values).toContain('"-15.930000","35.600000","WGS84","2000"');
    expect(values).toContain("Source: OpenStreetMap (ODbL)");
  });
  it("keeps commas and quotes inside one quoted value in the copied values line", () => {
    const [, values] = dwcClipboardText(toDarwinCore({ ...input, verbatimLocality: 'Mulanje, "ridge"' })).split("\n");
    expect(values).toContain('"Mulanje, ""ridge"""');
  });
  it("clipboard serialization contains the same standard field values", () => {
    const text = standardResultsText(toDarwinCore(input));
    expect(text).toContain("decimalLatitude: -15.930000");
    expect(text).toContain("coordinateUncertaintyInMeters: 2000");
    expect(text).toContain("countryCode: MW");
  });
});