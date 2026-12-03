import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveLocality } from "@/lib/resolve";
import { lookupGazetteer } from "@/lib/gazetteer.functions";
import { chatJson } from "@/lib/openrouter";
import { toDarwinCore } from "@/lib/darwin-core";
import { reviewedBatchCsv } from "@/lib/batch";

vi.mock("@/lib/gazetteer.functions", () => ({ lookupGazetteer: vi.fn() }));
vi.mock("@/lib/openrouter", () => ({ chatJson: vi.fn() }));
const chosen = { name: "Mulanje, Malawi", lat: -15.9, lng: 35.6, country: "Malawi", type: "place/town", bbox: null, recordUrl: null, query: "Mulanje" };
afterEach(() => vi.restoreAllMocks());

describe("search timing", () => {
  it("records gazetteer-only time and cache hits without AI calls", async () => {
    vi.spyOn(performance, "now").mockReturnValueOnce(0).mockReturnValueOnce(10).mockReturnValueOnce(510).mockReturnValueOnce(520);
    vi.mocked(lookupGazetteer).mockResolvedValue({ status: "ok", candidates: [chosen], cached: true });
    const result = await resolveLocality("Mulanje", null);
    expect(result.timing).toEqual({ parseMs: 0, pickMs: 0, gazetteerMs: 500, totalMs: 520, cached: true });
    expect(chatJson).not.toHaveBeenCalled();
    const standard = toDarwinCore({ result, verbatimLocality: "Mulanje", selectedCountry: "Malawi", point: result.point, radius: result.radius, footprintWkt: "", georeferencedDate: "2026-12-03" });
    expect(standard.georeferenceRemarks).toContain("Resolved in 0.52 s (AI 0.00 s, gazetteer 0.50 s, cached).");
    const csv = reviewedBatchCsv([{ occurrence: { key: 1 }, status: "not valid", review: { result, standard, point: result.point, radius: null, mode: "radius", band: { on: false, min: 0, max: 0 } } }]);
    expect(csv.split("\r\n")[0]).toContain('"searchSeconds"');
    expect(csv.split("\r\n")[1]).toContain('"0.520"');
  });
  it("records AI parsing and selection separately with no retry option", async () => {
    vi.spyOn(performance, "now").mockReturnValueOnce(0).mockReturnValueOnce(10).mockReturnValueOnce(110).mockReturnValueOnce(120).mockReturnValueOnce(620).mockReturnValueOnce(630).mockReturnValueOnce(830).mockReturnValueOnce(840);
    vi.mocked(chatJson).mockResolvedValueOnce({ queries: ["Mulanje"], offset: null, elevation: null, is_area: false }).mockResolvedValueOnce({ choice: 0, reasoning: "Matched" });
    vi.mocked(lookupGazetteer).mockResolvedValue({ status: "ok", candidates: [chosen, { ...chosen, name: "Other" }], cached: false });
    const result = await resolveLocality("Mulanje", { key: "test", model: "test-model" });
    expect(result.timing).toEqual({ parseMs: 100, gazetteerMs: 500, pickMs: 200, totalMs: 840, cached: false });
    expect(vi.mocked(chatJson).mock.calls.at(-1)?.[3]).toEqual({ retries: false });
  });
});